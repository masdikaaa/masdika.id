import nodemailer from 'nodemailer';
import { prisma } from '@/lib/prisma';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';

const FROM_EMAIL = process.env.SMTP_FROM_EMAIL || 'no-reply@masdika.id';
const FROM_NAME = process.env.SMTP_FROM_NAME || 'Masdika.ID';

let transporterInstance: ReturnType<typeof nodemailer.createTransport> | null = null;

export const logEmailRecord = async ({
  userId,
  to,
  subject,
  html,
  type = 'system',
  status = 'SENT',
  error,
}: {
  userId?: number | null;
  to: string;
  subject: string;
  html: string;
  type?: string;
  status?: string;
  error?: string;
}) => {
  try {
    let resolvedUserId = userId;
    const recipientStr = (to || '').trim();
    const cleanEmail = /<([^>]+)>/.exec(recipientStr)?.[1] || recipientStr;

    if (!resolvedUserId && cleanEmail) {
      const user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: cleanEmail },
            { email: encryptDeterministic(cleanEmail) }
          ]
        },
        select: { id: true }
      });
      if (user) resolvedUserId = user.id;
    }

    const emailLog = await prisma.emailLog.create({
      data: {
        userId: resolvedUserId || null,
        to: recipientStr,
        subject: subject || '(No Subject)',
        body: html || '',
        type,
        status,
        error: error || null,
      }
    });

    if (resolvedUserId && status === 'SENT') {
      await prisma.clientActivityLog.create({
        data: {
          userId: resolvedUserId,
          description: `Email Sent to ${recipientStr} (${subject || 'No Subject'}) - Client ID: ${resolvedUserId}`,
          username: "System",
          ipAddress: "127.0.0.1",
          category: "email",
        }
      }).catch(() => {});
    }

    return emailLog;
  } catch (err) {
    console.warn('Failed to log email to database:', err);
    return null;
  }
};

// Create a transporter config based on .env
export const getTransporter = () => {
  if (!transporterInstance) {
    const port = parseInt(process.env.SMTP_PORT || '465', 10);
    transporterInstance = nodemailer.createTransport({
      pool: true, // Use persistent connection pooling for rapid email dispatch
      maxConnections: 10, // Maximum simultaneous connections to SMTP
      maxMessages: Infinity, // Keep pooled connections alive indefinitely
      connectionTimeout: 5000, // 5s connection timeout
      greetingTimeout: 5000, // 5s greeting timeout
      socketTimeout: 10000, // 10s socket timeout
      host: process.env.SMTP_HOST || '',
      port,
      secure: port === 465, // True for 465, false for 587
      auth: {
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
      },
      tls: {
        rejectUnauthorized: false, // Prevents certificate chain stalls
        minVersion: 'TLSv1.2',
      },
    });

    // Wrap sendMail to automatically record email logs
    const originalSendMail = transporterInstance.sendMail.bind(transporterInstance);
     
    (transporterInstance as any).sendMail = async function (mailOptions: any, callback?: any) {
      try {
        const result = await originalSendMail(mailOptions, callback);
        const to = Array.isArray(mailOptions.to) ? mailOptions.to.join(', ') : (mailOptions.to || '');
        const subject = mailOptions.subject || '';
        const html = (mailOptions.html || mailOptions.text || '').toString();
        logEmailRecord({ to, subject, html, status: 'SENT', userId: mailOptions.userId }).catch(() => {});
        return result;
      } catch (err: any) {
        const to = Array.isArray(mailOptions.to) ? mailOptions.to.join(', ') : (mailOptions.to || '');
        const subject = mailOptions.subject || '';
        const html = (mailOptions.html || mailOptions.text || '').toString();
        logEmailRecord({ to, subject, html, status: 'FAILED', error: err?.message || String(err), userId: mailOptions.userId }).catch(() => {});
        throw err;
      }
    };

    // Background verify connection pool to warm up sockets
    transporterInstance.verify().catch((err: any) => {
      console.warn('SMTP connection pool warm-up warning:', err?.message || err);
    });
  }
  return transporterInstance;
};

export const sendTicketCreatedEmail = async (email: string, userName: string, ticketId: string, subject: string, isAdminEmail: boolean) => {
  const decEmail = decryptDeterministic(email);
  const decName = decryptDeterministic(userName);
  
  const content = isAdminEmail ? `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">New Support Ticket</h2>
    <p>A new support ticket has been opened by <strong>${decName}</strong>.</p>
    <p><strong>Ticket ID:</strong> #${ticketId}<br/>
    <strong>Subject:</strong> ${subject}</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/admin/tickets/${ticketId}" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">View Ticket</a>
    </div>
  ` : `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">Support Ticket Opened</h2>
    <p>Hello <strong>${decName}</strong>,</p>
    <p>We have received your support ticket (<strong>#${ticketId}</strong>). Our team will review it and get back to you shortly.</p>
    <p><strong>Subject:</strong> ${subject}</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/tickets/${ticketId}" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">View Ticket</a>
    </div>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[Ticket #${ticketId}] ${subject}`,
    html: getBaseHtml(content),
  });
};

export const sendTicketReplyEmail = async (email: string, userName: string, ticketId: string, subject: string, isAdminEmail: boolean) => {
  const decEmail = decryptDeterministic(email);
  const decName = decryptDeterministic(userName);
  
  const content = isAdminEmail ? `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">Customer Replied to Ticket</h2>
    <p><strong>${decName}</strong> has replied to ticket <strong>#${ticketId}</strong>.</p>
    <p><strong>Subject:</strong> ${subject}</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/admin/tickets/${ticketId}" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">View Reply</a>
    </div>
  ` : `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">New Reply to Your Ticket</h2>
    <p>Hello <strong>${decName}</strong>,</p>
    <p>Our support team has replied to your ticket (<strong>#${ticketId}</strong>).</p>
    <p><strong>Subject:</strong> ${subject}</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/tickets/${ticketId}" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">View Reply</a>
    </div>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[Ticket #${ticketId}] New Reply: ${subject}`,
    html: getBaseHtml(content),
  });
};

export const sendBillingReminderEmail = async (email: string, userName: string, planName: string, serviceName: string, expiresAt: Date) => {
  const dateStr = expiresAt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });
  const content = `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">Subscription Expiring Tomorrow!</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>This is a quick reminder that your subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> is set to expire tomorrow on <strong>${dateStr}</strong>.</p>
    <p>To ensure uninterrupted access to your services, please log in to your dashboard and complete your renewal payment.</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/billing" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Renew Subscription Now</a>
    </div>
    <p>If you have already paid, please ignore this email. Otherwise, failure to pay will result in temporary suspension of your service.</p>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `Action Required: Your ${serviceName.replace('_', ' ')} Subscription Expires Tomorrow`,
    html: getBaseHtml(content),
  });
};

export const sendPaygSuspendedEmail = async (email: string, userName: string, planName: string, serviceName: string) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;
  const content = `
    <h2 style="color: #ef4444; margin-bottom: 20px;">Service Suspended: Insufficient Balance</h2>
    <p>Hello <strong>${decName}</strong>,</p>
    <p>Your "Pay as You Go" subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> has been suspended because your account balance is insufficient for the next hourly billing cycle.</p>
    <div style="background-color: #030712; padding: 16px 20px; border-radius: 10px; margin: 20px 0; border: 1px solid #1e293b; border-left: 4px solid #f59e0b;">
      <p style="color: #f59e0b; margin: 0; font-weight: bold; font-size: 14px;">3-Day Grace Period Active</p>
      <p style="color: #cbd5e1; margin: 6px 0 0 0; font-size: 13px; line-height: 1.5;">
        You have a <strong>3-day grace period</strong> to top up your account balance. As soon as sufficient funds are added, your service will automatically resume. If no top-up is completed within 3 days, this service will be permanently terminated.
      </p>
    </div>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/billing/topup" style="background-color: #ef4444; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Top Up Balance</a>
    </div>
    <p style="color: #94a3b8; font-size: 13px;">Once you have sufficient balance, your service will automatically resume at the next billing cycle, or you can reactivate it manually in the dashboard.</p>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[Service Suspended] Insufficient Balance for ${planName} (3-Day Grace Period)`,
    html: getBaseHtml(content),
  });
};

export interface VpsSuspendedGracePeriodEmailParams {
  email: string;
  userName: string;
  vpsHostname: string;
  terminationDate: Date;
  hourlyRate?: number;
  reason?: string;
  vpcName?: string | null;
}

export const sendVpsSuspendedGracePeriodEmail = async ({
  email,
  userName,
  vpsHostname,
  terminationDate,
  hourlyRate,
  reason,
  vpcName,
}: VpsSuspendedGracePeriodEmailParams) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;

  const deadlineStr = terminationDate.toLocaleString('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }) + ' WIB';

  const formattedRate = hourlyRate && hourlyRate > 0
    ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(hourlyRate) + '/hr'
    : null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';

  const vpcNotice = vpcName
    ? `<li style="margin-bottom: 8px;"><strong>Private VPC Network (${vpcName}):</strong> Your private VPC network will remain secured during the grace period. However, if the 3-day grace period expires without top up and this VPS is deleted, the VPC will also be <strong>automatically deleted</strong> to free resources.</li>`
    : `<li style="margin-bottom: 8px;"><strong>Associated VPC Network:</strong> If this server is connected to a private VPC and no other active servers remain, the VPC will also be <strong>automatically deleted</strong> upon VPS termination.</li>`;

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        Suspension Notice (Suspended)
      </span>
    </div>

    <h2 style="color: #ef4444; margin-top: 0; margin-bottom: 16px; font-size: 22px;">VPS Service Suspended: Insufficient Balance</h2>
    
    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${decName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Your Cloud VPS service with hostname <strong style="color: #38bdf8; font-family: monospace;">${vpsHostname}</strong> has been suspended (<strong>SUSPENDED</strong>) because your Masdika account balance is insufficient for recurring billing deductions (${reason || 'Billing cycle failed due to insufficient balance'}).
    </p>

    <div style="background-color: #030712; padding: 20px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #f59e0b;">
      <h3 style="color: #f59e0b; margin-top: 0; margin-bottom: 14px; font-size: 15px; font-weight: 700; text-transform: uppercase;">3-Day Grace Period</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="160">VPS Hostname:</td>
          <td style="padding: 6px 0; color: #38bdf8; font-weight: 700; font-family: monospace;">${vpsHostname}</td>
        </tr>
        ${formattedRate ? `<tr>
          <td style="padding: 6px 0; color: #94a3b8;">Service Rate:</td>
          <td style="padding: 6px 0; color: #e2e8f0; font-weight: 600;">${formattedRate}</td>
        </tr>` : ''}
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Current Status:</td>
          <td style="padding: 6px 0; color: #ef4444; font-weight: 700;">SUSPENDED (VM Stopped)</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; color: #f59e0b; font-weight: 700;">Top Up Deadline:</td>
          <td style="padding: 8px 0; color: #f59e0b; font-weight: 800; font-size: 15px;">${deadlineStr}</td>
        </tr>
      </table>
    </div>

    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 10px; padding: 18px 20px; margin: 25px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 10px; font-size: 15px;">Auto-Unsuspend (Automatic Reactivation)</h3>
      <ul style="color: #cbd5e1; font-size: 13.5px; line-height: 1.6; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;"><strong>Server Data is Safe:</strong> All server configurations, disk storage, and IP addresses remain completely intact during this 3-day grace period. The server is only temporarily powered off to prevent ongoing charges.</li>
        <li style="margin-bottom: 8px;"><strong>Simply Top Up:</strong> As soon as you top up your account balance with sufficient funds, our system will <strong>automatically unsuspend and boot up your VM</strong> with no manual intervention required.</li>
        ${vpcNotice}
      </ul>
    </div>

    <div style="background-color: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 10px; padding: 16px 20px; margin: 25px 0;">
      <p style="color: #f87171; margin: 0; font-size: 13px; line-height: 1.5;">
        <strong>IMPORTANT:</strong> If your account is not topped up before <strong>${deadlineStr}</strong> (3 days), the VPS service along with all stored data will be <strong>permanently terminated</strong>. Any empty VPC network will also be removed. Terminated data cannot be recovered.
      </p>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/billing/topup" style="background-color: #06b6d4; color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block;">Top Up Balance Now</a>
    </div>

    <p style="color: #94a3b8; font-size: 13px; line-height: 1.5;">
      If you need assistance or special grace arrangements, please contact our support team via Support Tickets in your dashboard.
    </p>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[IMPORTANT] VPS Service ${vpsHostname} Suspended (3-Day Grace Period) - Masdika Cloud`,
    html: getBaseHtml(content),
  });
};

function escapeEmailHtml(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface NatVpsResourceSuspendedEmailParams {
  email: string;
  userName: string;
  vpsId: number;
  vpsName: string;
  currentPlanLabel: string;
  recommendedPlanLabel?: string | null;
  recommendedMonthlyPrice?: number | null;
  cpuPercent: number;
  ramPercent: number;
  memoryUsedMb: number;
  memoryLimitMb: number;
  offender?: string | null;
  terminationDate?: Date | null;
}

export const sendNatVpsResourceSuspendedEmail = async ({
  email,
  userName,
  vpsId,
  vpsName,
  currentPlanLabel,
  recommendedPlanLabel,
  recommendedMonthlyPrice,
  cpuPercent,
  ramPercent,
  memoryUsedMb,
  memoryLimitMb,
  offender,
  terminationDate,
}: NatVpsResourceSuspendedEmailParams) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;

  const safeName = escapeEmailHtml(decName);
  const safeVpsName = escapeEmailHtml(vpsName);
  const safeCurrentPlan = escapeEmailHtml(currentPlanLabel);
  const safeRecommendedPlan = recommendedPlanLabel ? escapeEmailHtml(recommendedPlanLabel) : null;
  const safeOffender = offender ? escapeEmailHtml(offender) : null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const formattedNextPrice =
    recommendedMonthlyPrice && recommendedMonthlyPrice > 0
      ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(
          recommendedMonthlyPrice
        ) + '/mo'
      : null;

  const cpuHit = cpuPercent >= 99;
  const ramHit = ramPercent >= 99;
  const limitSummary = [
    cpuHit ? `CPU reached ${cpuPercent}% (limit 99%)` : null,
    ramHit ? `RAM reached ${ramPercent}% (${memoryUsedMb} / ${memoryLimitMb} MB, limit 99%)` : null,
  ]
    .filter(Boolean)
    .join(' & ');

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.35); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        Resource Limit Reached (Upgrade Required)
      </span>
    </div>

    <h2 style="color: #f59e0b; margin-top: 0; margin-bottom: 16px; font-size: 22px;">NAT VPS Suspended: Package Resources Full</h2>

    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${safeName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Your NAT VPS container <strong style="color: #38bdf8; font-family: monospace;">${safeVpsName}</strong> has been automatically paused (<strong>SUSPENDED</strong>) because its resource usage exceeded safe container thresholds (${escapeEmailHtml(limitSummary || `CPU ${cpuPercent}% / RAM ${ramPercent}%`)}).
    </p>

    <div style="background-color: #030712; padding: 20px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #06b6d4; margin-top: 0; margin-bottom: 14px; font-size: 15px; font-weight: 700; text-transform: uppercase;">Resource Telemetry &amp; Upgrade Path</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="175">Instance Name:</td>
          <td style="padding: 6px 0; color: #38bdf8; font-weight: 700; font-family: monospace;">${safeVpsName}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Current Plan:</td>
          <td style="padding: 6px 0; color: #e2e8f0; font-weight: 600;">${safeCurrentPlan}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Recorded Load:</td>
          <td style="padding: 6px 0; color: #f87171; font-weight: 700;">CPU ${cpuPercent}% &bull; RAM ${ramPercent}% (${memoryUsedMb} / ${memoryLimitMb} MB)</td>
        </tr>
        ${
          safeOffender
            ? `<tr>
          <td style="padding: 6px 0; color: #94a3b8;">Top Process:</td>
          <td style="padding: 6px 0; color: #fbbf24; font-family: monospace; font-size: 13px;">${safeOffender}</td>
        </tr>`
            : ''
        }
        ${
          safeRecommendedPlan
            ? `<tr>
          <td style="padding: 6px 0; color: #94a3b8;">Recommended Upgrade:</td>
          <td style="padding: 6px 0; color: #22d3ee; font-weight: 700;">${safeRecommendedPlan}${formattedNextPrice ? ` (${formattedNextPrice})` : ''}</td>
        </tr>`
            : ''
        }
      </table>
    </div>

    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 10px; padding: 18px 20px; margin: 25px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 10px; font-size: 15px;">Zero Data Loss Self-Service Upgrade</h3>
      <ul style="color: #cbd5e1; font-size: 13.5px; line-height: 1.6; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;"><strong>Your Data &amp; Ports Are Intact:</strong> All persistent files, installed applications, SSH keys, and port forwards are preserved safely (no auto-deletion).</li>
        <li style="margin-bottom: 8px;"><strong>Instant Reactivation Upon Upgrade:</strong> Upgrade directly to a higher NAT VPS tier from your dashboard and your container will immediately start back up with expanded vCPU and RAM.</li>
      </ul>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/nat-vps/${vpsId}?upgrade=1" style="background-color: #06b6d4; color: #0f172a; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 800; font-size: 15px; display: inline-block;">Upgrade Package Now</a>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[ACTION REQUIRED] NAT VPS ${safeVpsName} Suspended (Resource Full - Upgrade Plan) - Masdika Cloud`,
    html: getBaseHtml(content),
  });
};

export interface NatVpsHighResourceWarningEmailParams {
  email: string;
  userName: string;
  vpsId: number;
  vpsName: string;
  currentPlanLabel: string;
  recommendedPlanLabel?: string | null;
  recommendedMonthlyPrice?: number | null;
  cpuPercent: number;
  ramPercent: number;
  memoryUsedMb: number;
  memoryLimitMb: number;
  thresholdPercent?: number;
  offender?: string | null;
}

export const sendNatVpsHighResourceWarningEmail = async ({
  email,
  userName,
  vpsId,
  vpsName,
  currentPlanLabel,
  recommendedPlanLabel,
  recommendedMonthlyPrice,
  cpuPercent,
  ramPercent,
  memoryUsedMb,
  memoryLimitMb,
  thresholdPercent,
  offender,
}: NatVpsHighResourceWarningEmailParams) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;

  const safeName = escapeEmailHtml(decName);
  const safeVpsName = escapeEmailHtml(vpsName);
  const safeCurrentPlan = escapeEmailHtml(currentPlanLabel);
  const safeRecommendedPlan = recommendedPlanLabel ? escapeEmailHtml(recommendedPlanLabel) : null;
  const safeOffender = offender ? escapeEmailHtml(offender) : null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const formattedNextPrice =
    recommendedMonthlyPrice && recommendedMonthlyPrice > 0
      ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(
          recommendedMonthlyPrice
        ) + '/mo'
      : null;

  const threshold = Number.isFinite(thresholdPercent) ? Math.round(Number(thresholdPercent)) : 85;
  const cpuWarn = cpuPercent >= threshold;
  const ramWarn = ramPercent >= threshold;
  const warnSummary = [
    cpuWarn ? `CPU at ${cpuPercent}%` : null,
    ramWarn ? `RAM at ${ramPercent}% (${memoryUsedMb} / ${memoryLimitMb} MB)` : null,
  ]
    .filter(Boolean)
    .join(' & ');

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.35); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        High Resource Usage Warning (&ge; ${threshold}%)
      </span>
    </div>

    <h2 style="color: #f59e0b; margin-top: 0; margin-bottom: 16px; font-size: 22px;">High Resource Usage Detected on Your NAT VPS</h2>

    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${safeName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Your NAT VPS container <strong style="color: #38bdf8; font-family: monospace;">${safeVpsName}</strong> is currently experiencing high resource utilization (${escapeEmailHtml(warnSummary || `CPU ${cpuPercent}% / RAM ${ramPercent}%`)}). Your server is still <strong>ONLINE</strong>, but sustained usage at <strong>99% or higher</strong> can trigger automatic suspension to protect cluster stability.
    </p>

    <div style="background-color: #030712; padding: 20px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #06b6d4; margin-top: 0; margin-bottom: 14px; font-size: 15px; font-weight: 700; text-transform: uppercase;">Live Resource Telemetry</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="175">Instance Name:</td>
          <td style="padding: 6px 0; color: #38bdf8; font-weight: 700; font-family: monospace;">${safeVpsName}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Current Plan:</td>
          <td style="padding: 6px 0; color: #e2e8f0; font-weight: 600;">${safeCurrentPlan}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Current Load:</td>
          <td style="padding: 6px 0; color: #fbbf24; font-weight: 700;">CPU ${cpuPercent}% &bull; RAM ${ramPercent}% (${memoryUsedMb} / ${memoryLimitMb} MB)</td>
        </tr>
        ${
          safeOffender
            ? `<tr>
          <td style="padding: 6px 0; color: #94a3b8;">Top Process:</td>
          <td style="padding: 6px 0; color: #fbbf24; font-family: monospace; font-size: 13px;">${safeOffender}</td>
        </tr>`
            : ''
        }
        ${
          safeRecommendedPlan
            ? `<tr>
          <td style="padding: 6px 0; color: #94a3b8;">Recommended Upgrade:</td>
          <td style="padding: 6px 0; color: #22d3ee; font-weight: 700;">${safeRecommendedPlan}${formattedNextPrice ? ` (${formattedNextPrice})` : ''}</td>
        </tr>`
            : ''
        }
      </table>
    </div>

    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 10px; padding: 18px 20px; margin: 25px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 10px; font-size: 15px;">Recommended Actions</h3>
      <ul style="color: #cbd5e1; font-size: 13.5px; line-height: 1.6; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;"><strong>Inspect Running Processes:</strong> Open your Web Terminal or SSH and run <code style="color: #38bdf8;">htop</code> or <code style="color: #38bdf8;">ps aux --sort=-%mem</code> to check if a stuck or runaway process is consuming CPU/RAM.</li>
        <li style="margin-bottom: 8px;"><strong>Upgrade Your Spec (Zero Data Loss):</strong> If your workload legitimately requires more compute or memory, upgrade to a higher NAT VPS plan before usage hits 99% and triggers auto-suspension.</li>
      </ul>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/nat-vps/${vpsId}?upgrade=1" style="background-color: #06b6d4; color: #0f172a; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 800; font-size: 15px; display: inline-block;">Check &amp; Upgrade NAT VPS</a>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[WARNING] High Resource Usage (${Math.max(cpuPercent, ramPercent).toFixed(0)}%) on ${vpsName} - Check or Upgrade - Masdika Cloud`,
    html: getBaseHtml(content),
  });
};

export interface DatabaseSuspendedGracePeriodEmailParams {
  email: string;
  userName: string;
  dbName: string;
  dbType: string;
  terminationDate: Date;
  hourlyRate: number;
  reason?: string;
}

export const sendDatabaseSuspendedGracePeriodEmail = async ({
  email,
  userName,
  dbName,
  dbType,
  terminationDate,
  hourlyRate,
  reason,
}: DatabaseSuspendedGracePeriodEmailParams) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;

  const deadlineStr = terminationDate.toLocaleString('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }) + ' WIB';

  const formattedRate = hourlyRate && hourlyRate > 0
    ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(hourlyRate) + '/hr'
    : null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        Suspension Notice (Suspended)
      </span>
    </div>

    <h2 style="color: #ef4444; margin-top: 0; margin-bottom: 16px; font-size: 22px;">Managed Database Suspended: Insufficient Balance</h2>
    
    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${decName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Your Managed Database service (<strong style="color: #38bdf8; font-family: monospace;">${dbName}</strong> - ${dbType}) has been suspended (<strong>SUSPENDED</strong>) because your Masdika account balance is insufficient for hourly Pay-As-You-Go deductions (${reason || 'Billing failed due to insufficient balance'}).
    </p>

    <div style="background-color: #030712; padding: 20px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #f59e0b;">
      <h3 style="color: #f59e0b; margin-top: 0; margin-bottom: 14px; font-size: 15px; font-weight: 700; text-transform: uppercase;">3-Day Grace Period</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="160">Database Name:</td>
          <td style="padding: 6px 0; color: #38bdf8; font-weight: 700; font-family: monospace;">${dbName} (${dbType})</td>
        </tr>
        ${formattedRate ? `
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Hourly Rate (PAYG):</td>
          <td style="padding: 6px 0; color: #e2e8f0; font-weight: 600;">${formattedRate}</td>
        </tr>
        ` : ''}
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Service Status:</td>
          <td style="padding: 6px 0; color: #ef4444; font-weight: 700;">SUSPENDED (Pod Paused)</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; color: #f59e0b; font-weight: 700;">Top Up Deadline:</td>
          <td style="padding: 8px 0; color: #f59e0b; font-weight: 800; font-size: 15px;">${deadlineStr}</td>
        </tr>
      </table>
    </div>

    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 10px; padding: 18px 20px; margin: 25px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 10px; font-size: 15px;">Auto-Unsuspend (Automatic Reactivation)</h3>
      <ul style="color: #cbd5e1; font-size: 13.5px; line-height: 1.6; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;"><strong>Database Data is Safe:</strong> All your tables, database records, and persistent SSD storage volumes remain completely intact during this 3-day grace period. The container pod is only temporarily paused to stop ongoing billing charges.</li>
        <li style="margin-bottom: 8px;"><strong>Simply Top Up:</strong> As soon as you top up your account balance with sufficient funds, our system will <strong>automatically unsuspend and resume your database pod</strong> with no manual intervention required.</li>
      </ul>
    </div>

    <div style="background-color: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 10px; padding: 16px 20px; margin: 25px 0;">
      <p style="color: #f87171; margin: 0; font-size: 13px; line-height: 1.5;">
        <strong>IMPORTANT:</strong> If your account is not topped up before <strong>${deadlineStr}</strong> (3 days), the Database service along with all persistent SSD storage volumes and data will be <strong>permanently terminated</strong>. Terminated data cannot be recovered.
      </p>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/topup" style="background-color: #06b6d4; color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block;">Top Up Balance Now</a>
    </div>

    <p style="color: #94a3b8; font-size: 13px; line-height: 1.5;">
      If you need assistance or have questions regarding your service, please contact our support team via Support Tickets in your dashboard.
    </p>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[IMPORTANT] Database Service ${dbName} Suspended (3-Day Grace Period) - Masdika Cloud`,
    html: getBaseHtml(content),
  });
};

export interface AppSuspendedGracePeriodEmailParams {
  email: string;
  userName: string;
  appName: string;
  appType: string;
  terminationDate: Date;
  hourlyRate: number;
  reason?: string;
}

export const sendAppSuspendedGracePeriodEmail = async ({
  email,
  userName,
  appName,
  appType,
  terminationDate,
  hourlyRate,
  reason,
}: AppSuspendedGracePeriodEmailParams) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;

  const deadlineStr = terminationDate.toLocaleString('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }) + ' WIB';

  const formattedRate = hourlyRate && hourlyRate > 0
    ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(hourlyRate) + '/hr'
    : null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        Suspension Notice (Suspended)
      </span>
    </div>

    <h2 style="color: #ef4444; margin-top: 0; margin-bottom: 16px; font-size: 22px;">Managed Application Suspended: Insufficient Balance</h2>
    
    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${decName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Your Managed Application service (<strong style="color: #38bdf8; font-family: monospace;">${appName}</strong> - ${appType}) has been suspended (<strong>SUSPENDED</strong>) because your Masdika account balance is insufficient for hourly Pay-As-You-Go deductions (${reason || 'Billing failed due to insufficient balance'}).
    </p>

    <div style="background-color: #030712; padding: 20px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #f59e0b;">
      <h3 style="color: #f59e0b; margin-top: 0; margin-bottom: 14px; font-size: 15px; font-weight: 700; text-transform: uppercase;">3-Day Grace Period</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="160">Application Name:</td>
          <td style="padding: 6px 0; color: #38bdf8; font-weight: 700; font-family: monospace;">${appName} (${appType})</td>
        </tr>
        ${formattedRate ? `
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Hourly Rate (PAYG):</td>
          <td style="padding: 6px 0; color: #e2e8f0; font-weight: 600;">${formattedRate}</td>
        </tr>
        ` : ''}
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Service Status:</td>
          <td style="padding: 6px 0; color: #ef4444; font-weight: 700;">SUSPENDED (Pod Paused)</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; color: #f59e0b; font-weight: 700;">Top Up Deadline:</td>
          <td style="padding: 8px 0; color: #f59e0b; font-weight: 800; font-size: 15px;">${deadlineStr}</td>
        </tr>
      </table>
    </div>

    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 10px; padding: 18px 20px; margin: 25px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 10px; font-size: 15px;">Auto-Unsuspend (Automatic Reactivation)</h3>
      <ul style="color: #cbd5e1; font-size: 13.5px; line-height: 1.6; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;"><strong>Application State is Safe:</strong> Your application runtime workspace, configuration, and persistent storage remain intact during this 3-day grace period. The pod is only temporarily paused to stop ongoing compute charges.</li>
        <li style="margin-bottom: 8px;"><strong>Simply Top Up:</strong> As soon as you top up your account balance with sufficient funds, our system will <strong>automatically unsuspend and resume your application pod</strong> with no manual intervention required.</li>
      </ul>
    </div>

    <div style="background-color: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 10px; padding: 16px 20px; margin: 25px 0;">
      <p style="color: #f87171; margin: 0; font-size: 13px; line-height: 1.5;">
        <strong>IMPORTANT:</strong> If your account is not topped up before <strong>${deadlineStr}</strong> (3 days), the Application service along with all persistent storage volumes and configuration will be <strong>permanently terminated</strong>. Terminated data cannot be recovered.
      </p>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/topup" style="background-color: #06b6d4; color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block;">Top Up Balance Now</a>
    </div>

    <p style="color: #94a3b8; font-size: 13px; line-height: 1.5;">
      If you need assistance or have questions regarding your service, please contact our support team via Support Tickets in your dashboard.
    </p>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[IMPORTANT] Application Service ${appName} Suspended (3-Day Grace Period) - Masdika Cloud`,
    html: getBaseHtml(content),
  });
};

export interface DatabaseProvisionedEmailParams {
  email: string;
  userName: string;
  instanceName: string;
  dbType: string;
  version: string;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  password: string;
  rootPassword?: string | null;
  planName: string;
  storageGb: number;
  hourlyRate?: number;
  monthlyPrice?: number;
  webToolName?: string | null;
  webToolUrl?: string | null;
  connectionUri?: string;
  databaseId: number;
}

export const sendDatabaseProvisionedEmail = async ({
  email,
  userName,
  instanceName,
  dbType,
  version,
  host,
  port,
  databaseName,
  username,
  password,
  rootPassword,
  planName,
  storageGb,
  webToolName,
  webToolUrl,
  connectionUri,
  databaseId,
}: DatabaseProvisionedEmailParams) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(6, 182, 212, 0.15); color: #06b6d4; border: 1px solid rgba(6, 182, 212, 0.3); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        Managed Database Ready
      </span>
    </div>

    <h2 style="color: #06b6d4; margin-top: 0; margin-bottom: 16px; font-size: 22px;">Your Database Service is Active!</h2>
    
    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${decName}</strong>,
    </p>
    
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Your Managed Database instance (<strong style="color: #38bdf8;">${instanceName}</strong>) running <strong>${dbType} ${version}</strong> on our Kubernetes cluster has been successfully provisioned and is ready to accept application connections.
    </p>

    <!-- Credential Box -->
    <div style="background-color: #030712; padding: 22px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 16px; font-size: 16px; font-weight: 700;">
        Direct Database Connection Credentials (TCP)
      </h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', 'Plus Jakarta Sans', monospace; font-size: 13px;">
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;" width="180">Host / Server:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${host}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Port:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #38bdf8; font-weight: 700; text-align: right;">${port}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Database Name:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${databaseName}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Username:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${username}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Password:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #fbbf24; font-weight: 700; text-align: right;">${password}</td>
        </tr>
        ${rootPassword ? `
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Root / Admin Password:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #fbbf24; font-weight: 700; text-align: right;">${rootPassword}</td>
        </tr>
        ` : ''}
        <tr>
          <td style="padding: 8px 0; color: #94a3b8;">Plan & Storage:</td>
          <td style="padding: 8px 0; color: #ffffff; font-weight: 600; text-align: right;">${planName} (${storageGb} GB SSD)</td>
        </tr>
      </table>
    </div>

    ${webToolUrl && webToolName ? `
    <!-- Web GUI Box -->
    <div style="background-color: #082f49; padding: 20px 22px; border-radius: 12px; margin: 25px 0; border: 1px solid #0284c7; border-left: 4px solid #38bdf8;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 12px; font-size: 15px; font-weight: 700;">
        Web GUI Access (${webToolName})
      </h3>
      <p style="margin: 0 0 12px 0; color: #e2e8f0; font-size: 13px; line-height: 1.5;">
        Visually manage your database from your web browser without installing local client software:
      </p>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', monospace; font-size: 13px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="180">Web GUI URL:</td>
          <td style="padding: 6px 0; text-align: right;"><a href="${webToolUrl}" target="_blank" style="color: #38bdf8; font-weight: 700; text-decoration: underline;">${webToolUrl}</a></td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Login Server:</td>
          <td style="padding: 6px 0; color: #ffffff; text-align: right;">${host}:${port}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Login Username:</td>
          <td style="padding: 6px 0; color: #ffffff; text-align: right;">${username}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Login Password:</td>
          <td style="padding: 6px 0; color: #fbbf24; font-weight: 700; text-align: right;">${password}</td>
        </tr>
      </table>
    </div>
    ` : ''}

    ${connectionUri ? `
    <!-- Quick Connection URI -->
    <div style="background-color: #0a0a0c; padding: 18px 20px; border-radius: 10px; margin: 20px 0; border: 1px solid #27272a;">
      <div style="color: #a1a1aa; font-size: 12px; font-weight: 700; text-transform: uppercase; margin-bottom: 8px;">
        Quick Connection String (URI):
      </div>
      <div style="background-color: #18181b; padding: 10px 14px; border-radius: 8px; font-family: monospace; font-size: 12px; color: #38bdf8; word-break: break-all;">
        ${connectionUri}
      </div>
    </div>
    ` : ''}

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/database/${databaseId}" style="background-color: #06b6d4; color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block;">
        Open Managed Database Panel
      </a>
    </div>

    <p style="color: #94a3b8; font-size: 12px; line-height: 1.5; border-top: 1px solid #1e293b; padding-top: 16px;">
      <strong>Security:</strong> Please keep these credentials confidential. You can monitor vCPU, RAM, SSD usage, import/export data dumps, and perform container power actions anytime via the Masdika Cloud dashboard.
    </p>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `[Credentials] Managed Database ${instanceName} is Ready - Masdika Cloud`,
    html: getBaseHtml(content),
  });
};

export const sendRenewalInvoiceEmail = async (email: string, userName: string, planName: string, serviceName: string, expiresAt: Date, invoiceNumber: string, amount: number) => {
  const dateStr = expiresAt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });
  const formattedAmount = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(amount);
  
  const content = `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">Renewal Invoice Generated</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>Your subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> is due for renewal on <strong>${dateStr}</strong>.</p>
    <p>We have automatically generated a renewal invoice for you (<strong>#${invoiceNumber}</strong>). Please complete the payment of <strong>${formattedAmount}</strong> to avoid any interruption to your service.</p>
    <div style="background-color: #030712; padding: 22px 24px; border-radius: 10px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 16px; font-size: 16px; font-weight: 700;">Invoice Details</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', 'Plus Jakarta Sans', monospace; font-size: 14px;">
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;" width="180">Invoice Number:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${invoiceNumber}</td></tr>
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Due Date:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 600; text-align: right;">${dateStr}</td></tr>
        <tr><td style="padding: 10px 0; color: #94a3b8;">Total Amount:</td><td style="padding: 10px 0; color: #34d399; font-weight: 800; font-size: 16px; text-align: right;">${formattedAmount}</td></tr>
      </table>
    </div>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/billing" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Pay Invoice Now</a>
    </div>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `Renewal Invoice #${invoiceNumber} - ${serviceName.replace('_', ' ')}`,
    html: getBaseHtml(content),
  });
};

export const sendLowBalanceAlertEmail = async ({
  email,
  userName,
  balance,
  totalHourlyBurn,
  remainingHours,
  remainingDays,
  services,
}: {
  email: string;
  userName: string;
  balance: number;
  totalHourlyBurn: number;
  remainingHours: number;
  remainingDays: number;
  services: {
    name: string;
    type: string;
    hourlyRate: number;
    ipAddress?: string | null;
    publicIp?: string | null;
    vpsHostname?: string | null;
  }[];
}) => {
  const formattedBalance = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(balance);
  const formattedBurn = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalHourlyBurn);

  const timeEstimateStr = remainingHours < 24
    ? `~${remainingHours} hours left`
    : `~${remainingDays} days (${remainingHours} hours) left`;

  const servicesRowsHtml = services.map(s => {
    const rate = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(s.hourlyRate);

    let ipBadgesHtml = '';
    let badgeBg = '#0e3b52';
    let badgeColor = '#38bdf8';

    if (s.type === 'VPS') {
      badgeBg = '#1e3a8a';
      badgeColor = '#60a5fa';
      if (s.ipAddress) {
        ipBadgesHtml += `<span style="display: inline-block; font-family: monospace; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: #1e293b; color: #94a3b8; border: 1px solid #334155; margin-left: 6px;">${s.ipAddress}</span>`;
      }
      if (s.publicIp) {
        ipBadgesHtml += `<span style="display: inline-block; font-family: monospace; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: rgba(6, 182, 212, 0.15); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.3); font-weight: 600; margin-left: 6px;">🌐 ${s.publicIp}</span>`;
      }
    } else if (s.type === 'Reserved IP') {
      badgeBg = '#0e3b52';
      badgeColor = '#38bdf8';
      if (s.publicIp) {
        ipBadgesHtml += `<span style="display: inline-block; font-family: monospace; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: rgba(6, 182, 212, 0.15); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.3); font-weight: 600; margin-left: 6px;">🌐 ${s.publicIp}</span>`;
      }
      if (s.vpsHostname) {
        ipBadgesHtml += `<span style="display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: #1e293b; color: #94a3b8; margin-left: 6px;">→ ${s.vpsHostname}</span>`;
      }
    } else if (s.type === 'Database') {
      badgeBg = '#064e3b';
      badgeColor = '#34d399';
      if (s.ipAddress) {
        ipBadgesHtml += `<span style="display: inline-block; font-family: monospace; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: #1e293b; color: #94a3b8; border: 1px solid #334155; margin-left: 6px;">${s.ipAddress}</span>`;
      }
    } else if (s.type === 'Managed App') {
      badgeBg = '#3b0764';
      badgeColor = '#c084fc';
      if (s.publicIp) {
        ipBadgesHtml += `<span style="display: inline-block; font-family: monospace; font-size: 11px; padding: 1px 6px; border-radius: 4px; background: rgba(6, 182, 212, 0.15); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.3); font-weight: 600; margin-left: 6px;">🌐 ${s.publicIp}</span>`;
      }
    }

    return `<tr>
      <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #e2e8f0;">
        <span style="display: inline-block; font-size: 11px; padding: 2px 6px; border-radius: 4px; background: ${badgeBg}; color: ${badgeColor}; font-weight: 600; margin-right: 6px;">${s.type}</span>
        <strong>${s.name}</strong>
        ${ipBadgesHtml}
      </td>
      <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #f59e0b; font-weight: 700; text-align: right; font-family: monospace; white-space: nowrap;">
        ${rate}/hr
      </td>
    </tr>`;
  }).join('');

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://www.masdika.id';

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        ⚠️ Critical Low Balance Warning
      </span>
    </div>

    <h2 style="color: #f59e0b; margin-top: 0; margin-bottom: 16px; font-size: 22px;">Your Account Balance is Running Low</h2>
    
    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hello <strong>${userName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      Our system detected that your Masdika.ID account balance is currently <strong>${formattedBalance}</strong>. With active service usage totaling <strong>${formattedBurn}/hr</strong>, your estimated remaining runtime is <strong>${timeEstimateStr}</strong> before funds are exhausted.
    </p>

    <div style="background-color: #030712; padding: 22px 24px; border-radius: 12px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #f59e0b;">
      <h3 style="color: #f59e0b; margin-top: 0; margin-bottom: 16px; font-size: 15px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Balance & Burn Summary</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px;">
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;" width="180">Current Balance:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #f59e0b; font-weight: 800; font-size: 16px; text-align: right;">${formattedBalance}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Total Burn Rate:</td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #38bdf8; font-weight: 700; text-align: right;">${formattedBurn}/hr</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; color: #94a3b8;">Estimated Runtime:</td>
          <td style="padding: 8px 0; color: #fbbf24; font-weight: 700; text-align: right;">${timeEstimateStr}</td>
        </tr>
      </table>

      ${services.length > 0 ? `
        <h4 style="color: #94a3b8; margin-top: 20px; margin-bottom: 10px; font-size: 13px; font-weight: 600; text-transform: uppercase;">Active Running Services:</h4>
        <table width="100%" cellpadding="0" cellspacing="0" style="font-size: 13px;">
          ${servicesRowsHtml}
        </table>
      ` : ''}
    </div>

    <div style="background-color: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 8px; padding: 14px 18px; margin: 20px 0;">
      <p style="color: #fca5a5; margin: 0; font-size: 13px; line-height: 1.5;">
        <strong>Important:</strong> If your balance reaches Rp 0, all active services will be automatically suspended by the hourly billing system to prevent debt accumulation.
      </p>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${appUrl}/dashboard/billing/topup" style="background-color: #06b6d4; background-image: linear-gradient(to right, #06b6d4, #0ea5e9); color: #030712; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 800; font-size: 16px; display: inline-block; box-shadow: 0 4px 14px rgba(6, 182, 212, 0.35);">
        Top Up Balance Now &rarr;
      </a>
    </div>

    <p style="color: #64748b; font-size: 13px; text-align: center; margin-top: 25px;">
      You are receiving this automated alert because your Masdika.ID account has active services with less than 24 hours of estimated runtime remaining.
    </p>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `[Warning] Low Account Balance Alert (${timeEstimateStr})`,
    html: getBaseHtml(content),
  });
};


export const sendSuspensionEmail = async (email: string, userName: string, planName: string, serviceName: string) => {
  const content = `
    <h2 style="color: #ef4444; margin-bottom: 20px;">Service Suspended</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>Your subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> has expired and your service has been automatically suspended.</p>
    <p>During suspension, your service access is disabled. To reactivate your service, you can complete your pending payment or ensure your account balance is sufficient and enable <strong>Auto-Renewal</strong>.</p>
    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 8px; padding: 16px; margin: 20px 0;">
      <p style="color: #38bdf8; margin: 0 0 8px 0; font-weight: bold; font-size: 14px;">💡 Auto-Unsuspend Tips:</p>
      <p style="color: #e2e8f0; margin: 0; font-size: 13px; line-height: 1.5;">
        If your account balance is sufficient, simply enable the <strong>Auto-Renew</strong> toggle in your dashboard to immediately and automatically reactivate (unsuspend) your service without any additional fees.
      </p>
    </div>
    <div style="text-align: center; margin: 30px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/billing" style="background-color: #ef4444; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Reactivate Service</a>
    </div>
    <p style="color: #94a3b8; font-size: 13px;">If payment or reactivation is not completed within 3 days, your service data will be permanently terminated.</p>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `Notice: Your ${serviceName.replace('_', ' ')} Service has been Suspended`,
    html: getBaseHtml(content),
  });
};

export const sendAutoRenewDisabledSuspensionEmail = async (email: string, userName: string, planName: string, serviceName: string) => {
  const content = `
    <h2 style="color: #f97316; margin-bottom: 20px;">Service Suspended: Auto-Renewal Disabled</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>Your subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> has reached the end of its billing period and has been suspended because <strong>Auto-Renewal is disabled</strong>.</p>
    
    <div style="background-color: #0c1a2e; border: 1px solid #0284c7; border-radius: 8px; padding: 18px; margin: 25px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 12px; font-size: 15px;">💡 How to Reactivate Your Service (Auto-Unsuspend):</h3>
      <ul style="color: #e2e8f0; font-size: 14px; line-height: 1.6; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;">
          <strong>If your account balance is sufficient:</strong> Simply re-enable the <strong>Auto-Renew</strong> toggle in your dashboard. Our system will immediately and automatically reactivate (unsuspend) your service without any late fees.
        </li>
        <li>
          <strong>If your account balance is insufficient:</strong> Please <strong>Top Up</strong> your account balance first via the Billing dashboard, then turn on the <strong>Auto-Renew</strong> toggle to automatically resume your service.
        </li>
      </ul>
    </div>

    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/billing" style="background-color: #0284c7; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Enable Auto-Renew in Dashboard</a>
    </div>

    <p style="color: #94a3b8; font-size: 13px;"><em>Note: Your service data will be retained for a 3-day grace period. If not reactivated within 3 days, the service and its data will be permanently terminated.</em></p>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `Notice: Your ${serviceName.replace('_', ' ')} Service has been Suspended (Auto-Renew Disabled)`,
    html: getBaseHtml(content),
  });
};

export const sendTerminationEmail = async (
  email: string,
  userName: string,
  planName: string,
  serviceName: string,
  reason?: string
) => {
  const decEmail = decryptDeterministic(email) || email;
  const decName = decryptDeterministic(userName) || userName;
  const reasonParagraph = reason
    ? `<p>Your service <strong>${planName} (${serviceName.replace('_', ' ')})</strong> has been formally terminated (${reason}).</p>`
    : `<p>As we did not receive top up or payment within the 3-day suspension grace period, your service <strong>${planName} (${serviceName.replace('_', ' ')})</strong> has been formally terminated.</p>`;
  const content = `
    <h2 style="color: #7f1d1d; margin-bottom: 20px;">Service Terminated</h2>
    <p>Hello <strong>${decName}</strong>,</p>
    ${reasonParagraph}
    <p>Any associated service data has been permanently removed from the cluster. If you wish to use our services again, you can deploy a new instance anytime from your dashboard.</p>
    <p>Thank you for having used Masdika Cloud.</p>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `Notice: Your ${serviceName.replace('_', ' ')} Service has been Terminated`,
    html: getBaseHtml(content),
  });
};


export const sendSuspensionWarningEmail = async (email: string, userName: string, planName: string, serviceName: string) => {
  const content = `
    <h2 style="color: #f59e0b; margin-bottom: 20px;">Notice: Upcoming Suspension</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>This is a reminder that your subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> will expire in <strong>1 day</strong>.</p>
    <p>Please ensure you have sufficient balance or complete your pending invoice payment to avoid service interruption and late fees.</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/billing" style="background-color: #f59e0b; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Pay Now</a>
    </div>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `Notice: Your ${serviceName.replace('_', ' ')} will be Suspended Tomorrow`,
    html: getBaseHtml(content),
  });
};

export const sendReactivatedEmail = async (email: string, userName: string, planName: string, serviceName: string) => {
  const content = `
    <h2 style="color: #10b981; margin-bottom: 20px;">Service Reactivated! 🎉</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>Great news! We have received your payment and your subscription for <strong>${planName} (${serviceName.replace('_', ' ')})</strong> has been successfully reactivated.</p>
    <p>Your server is now starting up and will be fully operational shortly.</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/vps" style="background-color: #10b981; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Go to Dashboard</a>
    </div>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `Success: Your ${serviceName.replace('_', ' ')} has been Reactivated`,
    html: getBaseHtml(content),
  });
};

export const sendVpsProvisionedEmail = async (
  email: string,
  userName: string,
  hostname: string,
  ipAddress: string,
  rootPassword: string,
  vpsUsername: string = "root",
  isKubernetes: boolean = false,
  clusterId?: number,
  appData?: { appName?: string; appUrl?: string; appPort?: number; instructions?: string }
) => {
  const content = isKubernetes ? `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">Your Kubernetes Node is Ready! 🚀</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>Your new Kubernetes node (<strong>${hostname}</strong>) has been successfully provisioned and is now online.</p>
    <div style="background-color: #030712; padding: 22px 24px; border-radius: 10px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 16px; font-size: 16px; font-weight: 700;">Node Details</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', 'Plus Jakarta Sans', monospace; font-size: 14px;">
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;" width="180">Hostname:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${hostname}</td></tr>
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">IP Address:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #38bdf8; font-weight: 700; text-align: right;">${ipAddress}</td></tr>
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Username:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 600; text-align: right;">${vpsUsername}</td></tr>
        <tr><td style="padding: 10px 0; color: #94a3b8;">Password:</td><td style="padding: 10px 0; color: #fbbf24; font-weight: 700; text-align: right;">${rootPassword}</td></tr>
      </table>
    </div>
    <p>Please visit your dashboard to download your kube config file for remote access.</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/vps" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Go to Dashboard</a>
    </div>
  ` : `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">Your VPS is Ready! 🚀</h2>
    <p>Hello <strong>${userName}</strong>,</p>
    <p>Your new VPS (<strong>${hostname}</strong>) has been successfully provisioned and is now online.</p>
    <div style="background-color: #030712; padding: 22px 24px; border-radius: 10px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 16px; font-size: 16px; font-weight: 700;">Server Credentials</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', 'Plus Jakarta Sans', monospace; font-size: 14px;">
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;" width="180">Hostname:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${hostname}</td></tr>
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">IP Address:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #38bdf8; font-weight: 700; text-align: right;">${ipAddress}</td></tr>
        <tr><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Username:</td><td style="padding: 10px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 600; text-align: right;">${vpsUsername}</td></tr>
        <tr><td style="padding: 10px 0; color: #94a3b8;">Password:</td><td style="padding: 10px 0; color: #fbbf24; font-weight: 700; text-align: right;">${rootPassword}</td></tr>
      </table>
    </div>
    ${appData?.appName ? `
    <div style="background-color: #082f49; padding: 18px 20px; border-radius: 10px; margin: 25px 0; border: 1px solid #0284c7; border-left: 4px solid #38bdf8;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 12px; font-size: 15px; font-weight: 700;">1-Click Application: ${appData.appName}</h3>
      <p style="margin: 0 0 10px 0; color: #e2e8f0; font-size: 13px;">Your application has been queued for installation via Cloud-Init. Access details:</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', monospace; font-size: 13px;">
        <tr><td style="padding: 6px 0; color: #94a3b8;" width="180">Web Access:</td><td style="padding: 6px 0; text-align: right;"><a href="${appData.appUrl}" style="color: #38bdf8; font-weight: 700; text-decoration: underline;">${appData.appUrl}</a></td></tr>
        <tr><td style="padding: 6px 0; color: #94a3b8;">Web Port:</td><td style="padding: 6px 0; color: #ffffff; text-align: right;">${appData.appPort}</td></tr>
      </table>
    </div>
    ` : ''}
    <p>Please store these credentials securely. For security reasons, this is the only time the password will be sent to you in plain text.</p>
    <div style="text-align: center; margin: 35px 0;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/vps" style="background-color: #06b6d4; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; display: inline-block;">Go to Dashboard</a>
    </div>
  `;
  
  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: isKubernetes ? `Your Kubernetes Node is Ready - ${hostname}` : `Your VPS is Ready - ${hostname}`,
    html: getBaseHtml(content),
  });
};

export const sendNatVpsProvisionedEmail = async (details: {
  toEmail: string;
  customerName: string;
  vpsId: number;
  name: string;
  hostname: string;
  osLabel: string;
  planName: string;
  publicIp: string;
  publicDomain?: string | null;
  sshPort: number;
  rootPassword: string;
  username?: string;
  isReinstall?: boolean;
}) => {
  if (!process.env.SMTP_HOST || !details.toEmail) return;

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();
  const safeName = escapeEmailHtml(details.customerName || 'Customer');
  const safeInstance = escapeEmailHtml(details.name);
  const safeHost = escapeEmailHtml(details.hostname);
  const safeOs = escapeEmailHtml(details.osLabel);
  const safePlan = escapeEmailHtml(details.planName);
  const safeIp = escapeEmailHtml(details.publicIp);
  const safeDomain = escapeEmailHtml(details.publicDomain || details.publicIp);
  const safeUser = escapeEmailHtml(details.username || 'root');
  const safePwd = escapeEmailHtml(details.rootPassword);
  const sshCmd = `ssh ${safeUser}@${safeIp} -p ${details.sshPort}`;
  const sshDomainCmd = details.publicDomain ? `ssh ${safeUser}@${safeDomain} -p ${details.sshPort}` : '';

  const content = `
    <h2 style="color: #06b6d4; margin-bottom: 20px;">${details.isReinstall ? 'Your NAT VPS Has Been Reinstalled!' : 'Your NAT VPS is Ready!'}</h2>
    <p>Hello <strong>${safeName}</strong>,</p>
    <p>${
      details.isReinstall
        ? `Your NAT VPS instance (<strong>${safeInstance}</strong>) has been reinstalled with <strong>${safeOs}</strong>. Below are your updated SSH login credentials:`
        : `Your new NAT VPS instance (<strong>${safeInstance}</strong>) has been provisioned and is booting up. Below are your SSH login credentials:`
    }</p>
    <div style="background-color: #030712; padding: 22px 24px; border-radius: 10px; margin: 25px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 16px; font-size: 16px; font-weight: 700;">NAT VPS SSH Credentials</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-family: 'JetBrains Mono', 'Plus Jakarta Sans', monospace; font-size: 13px;">
        <tr><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;" width="160">Instance / Host:</td><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 700; text-align: right;">${safeInstance} (${safeHost})</td></tr>
        <tr><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Operating System:</td><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 600; text-align: right;">${safeOs}</td></tr>
        <tr><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Plan:</td><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 600; text-align: right;">${safePlan}</td></tr>
        <tr><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">SSH IP Address:</td><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #38bdf8; font-weight: 700; text-align: right;">${safeIp}</td></tr>
        <tr><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">SSH Port:</td><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #38bdf8; font-weight: 700; text-align: right;">${details.sshPort}</td></tr>
        <tr><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #94a3b8;">Username:</td><td style="padding: 9px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-weight: 600; text-align: right;">${safeUser}</td></tr>
        <tr><td style="padding: 9px 0; color: #94a3b8;">Root Password:</td><td style="padding: 9px 0; color: #fbbf24; font-weight: 700; text-align: right;">${safePwd}</td></tr>
      </table>
    </div>
    <div style="background-color: #020617; padding: 16px 20px; border-radius: 10px; margin: 20px 0; border: 1px solid #1e293b;">
      <p style="margin: 0 0 8px 0; color: #94a3b8; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Quick SSH Command</p>
      <code style="display: block; color: #22d3ee; font-family: 'JetBrains Mono', monospace; font-size: 13px; word-break: break-all;">${sshCmd}</code>
      ${sshDomainCmd && details.publicDomain !== details.publicIp ? `<code style="display: block; color: #94a3b8; font-family: 'JetBrains Mono', monospace; font-size: 12px; margin-top: 6px; word-break: break-all;">${sshDomainCmd}</code>` : ''}
    </div>
    <p style="font-size: 13px; color: #94a3b8;">You can also access the live Web Terminal, manage port forwarding, and configure the Kubernetes host firewall from your dashboard. Please store your password securely.</p>
    ${getButtonHtml('Manage NAT VPS', `${baseUrl}/dashboard/nat-vps/${details.vpsId}`)}
  `;

  try {
    await getTransporter().sendMail({
      from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
      to: details.toEmail,
      subject: details.isReinstall
        ? `NAT VPS Reinstalled - SSH Credentials (${details.name})`
        : `Your NAT VPS SSH Credentials - ${details.name}`,
      html: getBaseHtml(content, location),
    });
  } catch (err) {
    console.error('Error sending NAT VPS provisioned email:', err);
  }
};

export const getBaseHtml = (content: string, location: string = 'Surabaya, Indonesia', showUnsubscribe: boolean = false) => `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>Email from ${FROM_NAME}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
  <style type="text/css">
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    /* Universal Sharp Typography */
    body, table, td, p, a, li, blockquote, span, strong, b, div, input, button {
      font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif !important;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
    }
    body {
      margin: 0;
      padding: 0;
      min-width: 100%;
      background-color: #030712;
      color: #f8fafc;
    }
    table {
      border-spacing: 0;
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    td {
      padding: 0;
      color: #f8fafc;
    }
    img {
      border: 0;
      outline: none;
      text-decoration: none;
    }
    a {
      color: #38bdf8;
      text-decoration: none;
      font-weight: 500;
    }
    p {
      margin: 0 0 16px 0;
      line-height: 1.65;
      color: #e2e8f0;
      font-size: 15px;
    }
    h1, h2, h3, h4, h5, h6 {
      margin: 0 0 16px 0;
      color: #ffffff;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    ul, ol {
      margin: 0 0 18px 0;
      padding-left: 22px;
      color: #f1f5f9;
    }
    li {
      margin-bottom: 8px;
      line-height: 1.7;
      color: #f1f5f9;
      font-size: 15px;
    }
    strong, b {
      color: #ffffff;
      font-weight: 700;
    }
    code, pre {
      font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace !important;
      background-color: #1e293b;
      color: #38bdf8;
      border-radius: 4px;
      padding: 2px 6px;
      font-size: 13px;
    }
    
    /* Responsive Styles */
    @media screen and (max-width: 600px) {
      .container { width: 100% !important; padding: 0 !important; }
      .content-wrapper { padding: 24px 20px !important; }
      .header img { max-width: 100% !important; }
    }
  </style>
  <!--[if mso]>
  <style type="text/css">
    body, table, td, p, a, h1, h2, h3, h4, h5, h6, ul, ol, li, span, strong, b {
      font-family: 'Segoe UI', Arial, sans-serif !important;
    }
  </style>
  <![endif]-->
</head>
<body style="margin: 0; padding: 0; background-color: #030712; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%;">
  <!-- 100% wrapper table -->
  <table width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#030712" style="background-color: #030712; width: 100%; min-width: 100%;">
    <tr>
      <td align="center" style="padding: 40px 15px; background-color: #030712;">
        <!--[if mso]>
        <table width="600" border="0" cellpadding="0" cellspacing="0" align="center">
          <tr>
            <td>
        <![endif]-->
        
        <!-- Max-width container table -->
        <table class="container" width="100%" border="0" cellpadding="0" cellspacing="0" align="center" style="max-width: 600px; width: 100%; background-color: #0f172a; border-radius: 16px; border: 1px solid #1e293b; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);">
          
          <!-- Header -->
          <tr>
            <td class="header" align="center" style="padding: 0; border-bottom: none; border-top-left-radius: 16px; border-top-right-radius: 16px; overflow: hidden; background-color: #0f172a;">
              <img src="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/images/brand/logo-email-new.webp?v=4" alt="Header Banner" width="600" style="display: block; width: 100%; max-width: 600px; height: auto; border-top-left-radius: 16px; border-top-right-radius: 16px;" loading="eager" decoding="async" />
            </td>
          </tr>
          
          <!-- Content -->
          <tr>
            <td class="content-wrapper" style="padding: 36px 36px 24px 36px; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #e2e8f0; font-size: 15px; line-height: 1.65;">
              ${content}
            </td>
          </tr>
          
          <!-- Footer -->
          <tr>
            <td align="center" style="padding: 28px 24px; border-top: 1px solid #1e293b; background-color: #030712; border-bottom-left-radius: 16px; border-bottom-right-radius: 16px;">
              <p style="margin: 0 0 8px 0; font-size: 13px; color: #94a3b8; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-weight: 500;">&copy; ${new Date().getFullYear()} ${FROM_NAME}. All Rights Reserved.</p>
              <p style="margin: 0 0 12px 0; font-size: 13px; color: #94a3b8; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">${location}</p>
              ${showUnsubscribe ? `<a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/unsubscribe" style="font-size: 13px; color: #38bdf8; text-decoration: underline; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">Unsubscribe from Newsletter</a>` : ''}
            </td>
          </tr>
          
        </table>
        
        <!--[if mso]>
            </td>
          </tr>
        </table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>
`;

// Helper for bulletproof buttons
const getButtonHtml = (text: string, url: string) => `
<table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 25px auto;">
  <tr>
    <td align="center" bgcolor="#06b6d4" style="border-radius: 50px;">
      <a href="${url}" target="_blank" style="font-size: 15px; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #ffffff; text-decoration: none; padding: 14px 32px; border: 1px solid #06b6d4; display: inline-block; border-radius: 50px; font-weight: 700; background-color: #06b6d4; letter-spacing: 0.3px;">${text}</a>
    </td>
  </tr>
</table>
`;

async function getLocationSetting() {
  try {
    const setting = await prisma.setting.findUnique({ where: { key: 'contact_location' } });
    return setting?.value || 'Surabaya, Indonesia';
  } catch (error) {
    return 'Surabaya, Indonesia';
  }
}

export async function sendNewsletterEmail(emails: string[], postTitle: string, postSlug: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Newsletter email not sent.");
      return;
  }
  
  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const postUrl = `${baseUrl}/blog/${postSlug}`;
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">New Article Published!</h2>
    <p>Hi there,</p>
    <p>I just published a new article on my blog that you might find interesting:</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b;">
          <h3 style="margin: 0; color: #ffffff; font-size: 18px;">${postTitle}</h3>
        </td>
      </tr>
    </table>
    
    <p>Click the button below to read the full article.</p>
    
    ${getButtonHtml("Read Article", postUrl)}
    
    <p style="margin-top: 30px; font-size: 14px;">Thanks for subscribing to my updates!</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    bcc: emails, // Use BCC for bulk to protect privacy
    subject: `New Post: ${postTitle}`,
    html: getBaseHtml(content, location, true),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending newsletter email:", error);
  }
}

export async function sendCommentReplyEmail(toEmail: string, userName: string, replierName: string, postTitle: string, postSlug: string, replyContent: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Reply email not sent.");
      return;
  }

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const postUrl = `${baseUrl}/blog/${postSlug}`;
  const location = await getLocationSetting();

  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">New Reply to Your Comment</h2>
    <p>Hi ${userName},</p>
    <p><strong>${replierName}</strong> just replied to your comment on the article <strong>"${postTitle}"</strong>:</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border-left: 4px solid #06b6d4;">
          <p style="margin: 0; font-style: italic; color: #a1a1aa;">"${replyContent}"</p>
        </td>
      </tr>
    </table>
    
    <p>Click the button below to view the conversation.</p>
    
    ${getButtonHtml("View Comment", postUrl)}
  `;

  const mailOptions = {
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `${replierName} Replied to Your Comment`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending reply email:", error);
  }
}

export async function sendForgotPasswordEmail(toEmail: string, resetLink: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Forgot password email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Password Reset Request</h2>
    <p>We received a request to reset your password for your ${FROM_NAME} Admin account.</p>
    <p>Click the button below to set a new password. This link will expire in 1 hour.</p>
    
    ${getButtonHtml("Reset Password", resetLink)}
    
    <p style="margin-top: 35px; font-size: 14px; color: #9ca3af;">If you didn't request this, you can safely ignore this email.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Reset Your Password`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending forgot password email:", error);
  }
}

export async function sendCommentVerificationEmail(toEmail: string, verificationLink: string, postTitle: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Verification email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Verify Your Comment</h2>
    <p>Thank you for leaving a comment on <strong>"${postTitle}"</strong>.</p>
    <p>To prevent spam, we require you to verify your email address before your comment is published.</p>
    
    ${getButtonHtml("Verify Comment", verificationLink)}
    
    <p style="margin-top: 35px; font-size: 14px; color: #9ca3af;">If you didn't leave this comment, you can safely ignore this email.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Verify Your Comment on ${FROM_NAME}`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending verification email:", error);
  }
}

export async function sendNewsletterWelcomeEmail(toEmail: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Welcome email not sent.");
      return;
  }

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Welcome to the Newsletter!</h2>
    <p>Hi there,</p>
    <p>Thank you for subscribing to my newsletter. I'm excited to share my latest thoughts, tutorials, and insights on Cloud Infrastructure, DevOps, and Linux with you!</p>
    
    ${getButtonHtml("Read Latest Articles", `${baseUrl}/blog`)}
    
    <p style="margin-top: 35px; font-size: 14px; color: #9ca3af;">Stay tuned for the next update!</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Welcome to ${FROM_NAME} Newsletter!`,
    html: getBaseHtml(content, location, true),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending welcome email:", error);
  }
}

export async function sendAdminCommunityNotificationEmail(groupName: string, groupLink: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Admin community notification email not sent.");
      return;
  }

  const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!adminUser || !adminUser.email) return;

  const adminEmail = decryptDeterministic(adminUser.email);
  const adminName = adminUser.name ? decryptDeterministic(adminUser.name) : 'Admin';

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const communityUrl = `${baseUrl}/admin/community`;
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">New Community Group Submitted</h2>
    <p>Hi ${adminName},</p>
    <p>A new WhatsApp group link has been submitted and is waiting for your review.</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border-left: 4px solid #06b6d4;">
          <h3 style="margin: 0; color: #ffffff; font-size: 16px;">${groupName}</h3>
          <p style="margin: 5px 0 0 0; color: #a1a1aa; font-size: 14px;">${groupLink}</p>
        </td>
      </tr>
    </table>
    
    <p>Please review and publish the group from your admin panel.</p>
    
    ${getButtonHtml("Review Group", communityUrl)}
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Notifications" <${FROM_EMAIL}>`,
    to: adminEmail,
    subject: `New Community Group: ${groupName}`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending admin community notification email:", error);
  }
}

type ChatTranscriptMessage = {
  role: 'user' | 'model';
  content: string;
  createdAt: Date;
  isAdmin?: boolean;
};

export async function sendChatTranscriptEmail(
  toEmail: string,
  userName: string,
  messages: ChatTranscriptMessage[],
  sessionDate: Date
) {
  if (!process.env.SMTP_HOST) {
    console.warn("SMTP_HOST is not set. Chat transcript email not sent.");
    return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';

  // Format session date
  const dateFormatted = sessionDate.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const timeFormatted = sessionDate.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' WIB';

  // Calculate duration
  const lastMessageTime = messages.length > 0 ? messages[messages.length - 1].createdAt : sessionDate;
  const durationMs = new Date(lastMessageTime).getTime() - new Date(sessionDate).getTime();
  const durationMinutes = Math.max(1, Math.round(durationMs / 60000));
  const durationStr = durationMinutes >= 60
    ? `${Math.floor(durationMinutes / 60)} hours ${durationMinutes % 60} mins`
    : `${durationMinutes} mins`;

  // Build chat messages HTML
  const messagesHtml = messages.map(msg => {
    // Escape HTML in content
    const escapedContent = msg.content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');

    const msgTime = new Date(msg.createdAt).toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
    });

    if (msg.role === 'user') {
      return `
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 12px;">
          <tr>
            <td width="20%" style="vertical-align: top;">&nbsp;</td>
            <td width="80%" style="text-align: right;">
              <table border="0" cellpadding="0" cellspacing="0" style="margin-left: auto;">
                <tr>
                  <td style="background-color: #2563eb; padding: 12px 16px; border-radius: 16px 16px 4px 16px; max-width: 350px;">
                    <p style="margin: 0; color: #ffffff; font-size: 14px; line-height: 1.5; text-align: left;">${escapedContent}</p>
                  </td>
                </tr>
                <tr>
                  <td style="text-align: right; padding-top: 4px;">
                    <p style="margin: 0; font-size: 11px; color: #6b7280;">${msgTime}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      `;
    } else {
      return `
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 12px;">
          <tr>
            <td width="80%" style="vertical-align: top;">
              <table border="0" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background-color: #0f172a; padding: 12px 16px; border-radius: 16px 16px 16px 4px; border: 1px solid #1e293b; max-width: 350px;">
                    <p style="margin: 0 0 2px 0; font-size: 11px; color: #06b6d4; font-weight: bold;">
                      ${msg.isAdmin ? 'MASDIKA SUPPORT' : 'AI Assistant'}
                    </p>
                    <p style="margin: 0; color: #d1d5db; font-size: 14px; line-height: 1.5;">${escapedContent}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top: 4px;">
                    <p style="margin: 0; font-size: 11px; color: #6b7280;">${msgTime}</p>
                  </td>
                </tr>
              </table>
            </td>
            <td width="20%">&nbsp;</td>
          </tr>
        </table>
      `;
    }
  }).join('');

  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Your Chat Transcript</h2>
    <p>Hi ${userName},</p>
    <p>Thank you for using our AI Assistant. Here is the full transcript of your conversation:</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 16px; border-radius: 8px; border: 1px solid #1e293b;">
          <table width="100%" border="0" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding-bottom: 8px;">
                <p style="margin: 0; font-size: 13px; color: #9ca3af;">📅 <strong style="color: #d1d5db;">${dateFormatted}</strong>, ${timeFormatted}</p>
              </td>
            </tr>
            <tr>
              <td style="padding-bottom: 8px;">
                <p style="margin: 0; font-size: 13px; color: #9ca3af;">💬 <strong style="color: #d1d5db;">${messages.length} messages</strong> &nbsp;|&nbsp; ⏱️ <strong style="color: #d1d5db;">${durationStr}</strong></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 12px; border: 1px solid #1e293b;">
          ${messagesHtml}
        </td>
      </tr>
    </table>

    <p style="margin-top: 30px; font-size: 14px;">If you have any further questions, please don't hesitate to contact us!</p>
    
    ${getButtonHtml("Visit Website", baseUrl)}
  `;

  const mailOptions = {
    from: `"${FROM_NAME} AI Assistant" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `AI Assistant Chat Transcript - ${dateFormatted}`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending chat transcript email:", error);
  }
}

export async function sendContactVerificationEmail(toEmail: string, userName: string, otp: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Contact verification email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Verify Your Contact Request</h2>
    <p>Hi ${userName},</p>
    <p>Thank you for reaching out. To ensure you're a real human and to finalize your message, please verify your email address by entering the 6-digit code below into the contact form:</p>
    
    <div style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b; text-align: center; margin: 30px 0;">
      <h1 style="color: #06b6d4; font-size: 40px; letter-spacing: 8px; margin: 0;">${otp}</h1>
    </div>
    
    <p style="margin-top: 20px; font-size: 14px; color: #9ca3af;">This code will expire in 10 minutes.</p>
    <p style="font-size: 14px; color: #9ca3af;">If you didn't send this message, you can safely ignore this email.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Verification Code: ${otp}`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending contact verification email:", error);
  }
}

export async function sendChatVerificationEmail(toEmail: string, userName: string, otp: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Chat verification email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Verify Your Email Address</h2>
    <p>Hi ${userName},</p>
    <p>Thank you for initiating a chat with the AI Assistant. To continue, please verify your email address by entering the 6-digit code below into the chat widget:</p>
    
    <div style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b; text-align: center; margin: 30px 0;">
      <h1 style="color: #06b6d4; font-size: 40px; letter-spacing: 8px; margin: 0;">${otp}</h1>
    </div>
    
    <p style="margin-top: 20px; font-size: 14px; color: #9ca3af;">This code will expire in 10 minutes.</p>
    <p style="font-size: 14px; color: #9ca3af;">If you didn't request this, you can safely ignore this email.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Your Chat Verification Code: ${otp}`,
    html: getBaseHtml(content, location),
    priority: 'high' as const,
    headers: { 'X-Priority': '1 (Highest)' }
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending chat verification email:", error);
  }
}

export async function sendAdminNotificationEmail(title: string, message: string, detailLink: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Admin notification email not sent.");
      return;
  }

  const adminUsers = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { email: true, name: true },
    orderBy: { id: 'asc' },
  });

  const recipients: Array<{ email: string; name: string }> = [];
  const seenEmails = new Set<string>();

  for (const adminUser of adminUsers) {
    if (!adminUser.email) continue;
    const decEmail = decryptDeterministic(adminUser.email);
    const resolvedEmail = (decEmail && decEmail.includes('@'))
      ? decEmail.trim()
      : (adminUser.email.includes('@') ? adminUser.email.trim() : '');
    if (!resolvedEmail) continue;

    const lower = resolvedEmail.toLowerCase();
    if (seenEmails.has(lower)) continue;
    seenEmails.add(lower);

    const decName = adminUser.name ? decryptDeterministic(adminUser.name) : '';
    const resolvedName = (decName && !decName.startsWith('enc:')) ? decName : 'Admin';
    recipients.push({ email: resolvedEmail, name: resolvedName });
  }

  if (recipients.length === 0) return;

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();

  await Promise.allSettled(
    recipients.map(async (recipient) => {
      const content = `
        <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">New Admin Notification</h2>
        <p>Hi ${recipient.name},</p>
        <p><strong>${title}</strong></p>
        <div style="background-color: #1e293b; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p style="white-space: pre-wrap; margin: 0; color: #e2e8f0;">${message}</p>
        </div>
        <div style="text-align: center; margin-top: 30px;">
          <a href="${baseUrl}${detailLink}" style="background-color: #06b6d4; color: #020617; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">View Details</a>
        </div>
      `;

      await transporter.sendMail({
        from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
        to: recipient.email,
        subject: `Admin Notification: ${title}`,
        html: getBaseHtml(content, location),
      });
    })
  );
}

export async function sendPasswordChangeOtpEmail(toEmail: string, userName: string, otp: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Password change OTP email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Password Change Request</h2>
    <p>Hi ${userName},</p>
    <p>We received a request to change the password for your ${FROM_NAME} account.</p>
    <p>To authorize this change, please enter the following 6-digit verification code:</p>
    
    <div style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b; text-align: center; margin: 30px 0;">
      <h1 style="color: #06b6d4; font-size: 40px; letter-spacing: 8px; margin: 0;">${otp}</h1>
    </div>
    
    <p style="margin-top: 20px; font-size: 14px; color: #9ca3af;">This code will expire in 10 minutes.</p>
    <p style="font-size: 14px; color: #9ca3af;">If you didn't request a password change, please ignore this email and consider securing your account.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Your Password Change Verification Code: ${otp}`,
    html: getBaseHtml(content, location),
    priority: 'high' as const,
    headers: { 'X-Priority': '1 (Highest)' }
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending password change OTP email:", error);
  }
}

export async function sendRegistrationOtpEmail(toEmail: string, userName: string, otp: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Registration OTP email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Welcome to ${FROM_NAME}!</h2>
    <p>Hi ${userName},</p>
    <p>Thank you for registering. To complete your account creation, please verify your email address by entering the following 6-digit verification code:</p>
    
    <div style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b; text-align: center; margin: 30px 0;">
      <h1 style="color: #06b6d4; font-size: 40px; letter-spacing: 8px; margin: 0;">${otp}</h1>
    </div>
    
    <p style="margin-top: 20px; font-size: 14px; color: #9ca3af;">This code will expire in 10 minutes.</p>
    <p style="font-size: 14px; color: #9ca3af;">If you didn't request this, please ignore this email.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Your Registration Verification Code: ${otp}`,
    html: getBaseHtml(content, location),
    priority: 'high' as const,
    headers: { 'X-Priority': '1 (Highest)' }
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending registration OTP email:", error);
  }
}

export interface CustomerWelcomeEmailParams {
  toEmail: string;
  userName: string;
  registrationMethod: 'GOOGLE' | 'EMAIL';
}

export async function sendCustomerWelcomeEmail({
  toEmail,
  userName,
  registrationMethod,
}: CustomerWelcomeEmailParams) {
  if (!process.env.SMTP_HOST) {
    console.warn("SMTP_HOST is not set. Customer welcome email not sent.");
    return;
  }

  const decEmail = decryptDeterministic(toEmail) || toEmail;
  const decName = decryptDeterministic(userName) || userName || 'Customer';
  if (!decEmail || !decEmail.includes('@')) return;

  const transporter = getTransporter();
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id').replace(/\/+$/, '');
  const location = await getLocationSetting();

  const safeName = escapeEmailHtml(decName);
  const safeEmail = escapeEmailHtml(decEmail);
  const isGoogle = registrationMethod === 'GOOGLE';
  const methodLabel = isGoogle ? 'Google Sign-In' : 'Email Registration (Verified)';
  const introCopy = isGoogle
    ? `Your Masdika Cloud account has been successfully created via <strong>Google Sign-In</strong> and is ready to use.`
    : `Your email verification succeeded and your Masdika Cloud account registration is now complete.`;

  const content = `
    <div style="margin-bottom: 20px;">
      <span style="display: inline-block; background-color: rgba(6, 182, 212, 0.15); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.35); padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
        Registration Successful
      </span>
    </div>

    <h2 style="color: #ffffff; margin-top: 0; margin-bottom: 16px; font-size: 24px;">Welcome to ${FROM_NAME}!</h2>

    <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6;">
      Hi <strong>${safeName}</strong>,
    </p>

    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
      ${introCopy} Thank you for joining Masdika Cloud.
    </p>

    <div style="background-color: #030712; padding: 20px 24px; border-radius: 12px; margin: 24px 0; border: 1px solid #1e293b; border-left: 4px solid #06b6d4;">
      <h3 style="color: #22d3ee; margin-top: 0; margin-bottom: 12px; font-size: 14px; font-weight: 700; text-transform: uppercase;">Account Summary</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="color: #e2e8f0; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;" width="165">Registered Email:</td>
          <td style="padding: 6px 0; color: #38bdf8; font-weight: 700;">${safeEmail}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Sign-Up Method:</td>
          <td style="padding: 6px 0; color: #e2e8f0; font-weight: 600;">${methodLabel}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;">Account Status:</td>
          <td style="padding: 6px 0; color: #10b981; font-weight: 700;">ACTIVE</td>
        </tr>
      </table>
    </div>

    <div style="background-color: #0c1a2e; border: 1px solid #1e3a8a; border-radius: 10px; padding: 18px 20px; margin: 24px 0;">
      <h3 style="color: #38bdf8; margin-top: 0; margin-bottom: 10px; font-size: 15px;">Getting Started on Masdika Cloud</h3>
      <ul style="color: #cbd5e1; font-size: 13.5px; line-height: 1.65; margin: 0; padding-left: 20px;">
        <li style="margin-bottom: 8px;"><strong>Deploy Services Instantly:</strong> Provision Cloud VPS (KVM), NAT VPS, App Platform (PaaS), Managed Databases, AI Gateway, Object Storage (S3), Email SMTP, and WhatsApp OTP Gateway.</li>
        <li style="margin-bottom: 8px;"><strong>Promo &amp; Top-Up Bonuses:</strong> Visit <a href="${baseUrl}/dashboard/promos" style="color: #22d3ee; text-decoration: none; font-weight: 600;">Promo &amp; Rewards</a> to claim eligible rewards or view top-up bonuses and discount vouchers.</li>
        <li><strong>Account Security:</strong> Enable Two-Factor Authentication (2FA) or Passkeys anytime under <a href="${baseUrl}/dashboard/settings" style="color: #22d3ee; text-decoration: none; font-weight: 600;">Security Settings</a>.</li>
      </ul>
    </div>

    ${getButtonHtml("Open Cloud Dashboard", `${baseUrl}/dashboard`)}

    <p style="margin-top: 28px; font-size: 13px; color: #94a3b8;">
      Need assistance? Open a ticket from your dashboard or reach us via Live Chat anytime.
    </p>
  `;

  try {
    await transporter.sendMail({
      from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
      to: decEmail,
      subject: `Welcome to ${FROM_NAME} - Your Account Registration is Complete!`,
      html: getBaseHtml(content, location),
    });
  } catch (error) {
    console.error("Error sending customer welcome email:", error);
  }
}

export async function sendEmailChangeOtpEmail(toEmail: string, userName: string, otp: string, newEmail: string) {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Email change OTP email not sent.");
      return;
  }

  const transporter = getTransporter();
  const location = await getLocationSetting();
  
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 24px;">Email Change Request</h2>
    <p>Hi ${userName},</p>
    <p>We received a request to change the email address for your ${FROM_NAME} account to <strong>${newEmail}</strong>.</p>
    <p>To authorize this change, please enter the following 6-digit verification code:</p>
    
    <div style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b; text-align: center; margin: 30px 0;">
      <h1 style="color: #06b6d4; font-size: 40px; letter-spacing: 8px; margin: 0;">${otp}</h1>
    </div>
    
    <p style="margin-top: 20px; font-size: 14px; color: #9ca3af;">This code will expire in 10 minutes.</p>
    <p style="font-size: 14px; color: #9ca3af;">If you didn't request an email change, please ignore this email and consider securing your account.</p>
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Security" <${FROM_EMAIL}>`,
    to: toEmail,
    subject: `Your Email Change Verification Code: ${otp}`,
    html: getBaseHtml(content, location),
    priority: 'high' as const,
    headers: { 'X-Priority': '1 (Highest)' }
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending email change OTP email:", error);
  }
}

// ─── ORDER / BILLING NOTIFICATION EMAILS ──────────────────────────────────────

/**
 * Notify admin when a new order (checkout or top-up) comes in.
 */
export async function sendAdminNewOrderEmail(orderDetails: {
  customerName: string;
  customerEmail: string;
  type: 'SUBSCRIPTION' | 'TOP_UP' | 'AI_TOP_UP';
  planName?: string;
  serviceName?: string;
  amount: number;
  paymentMethod: string;
  invoiceNumber: string;
  mode?: 'MANUAL' | 'AUTO_TOPUP';
  newBalance?: number;
}) {
  if (!process.env.SMTP_HOST) return;

  const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!adminUser || !adminUser.email) return;

  const adminEmail = decryptDeterministic(adminUser.email);
  const adminName = adminUser.name ? decryptDeterministic(adminUser.name) : 'Admin';
  const decCustomerName = decryptDeterministic(orderDetails.customerName) || orderDetails.customerName || 'Customer';
  const decCustomerEmail = decryptDeterministic(orderDetails.customerEmail) || orderDetails.customerEmail;

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();
  const amountStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(orderDetails.amount);
  const newBalanceStr = typeof orderDetails.newBalance === 'number'
    ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(orderDetails.newBalance)
    : null;

  const isTopUp = orderDetails.type === 'TOP_UP';
  const isAiTopUp = orderDetails.type === 'AI_TOP_UP';
  const isAutoAi = isAiTopUp && orderDetails.mode === 'AUTO_TOPUP';
  const title = isAiTopUp
    ? (isAutoAi ? '⚡ AI Balance Auto Top-Up' : '🤖 New AI Balance Top-Up')
    : isTopUp
    ? '💰 New Top Up Order'
    : '🛒 New Subscription Order';
  const desc = isAiTopUp
    ? `<strong>${decCustomerName}</strong> has topped up their <strong>AI Gateway</strong> balance by <strong>${amountStr}</strong>${isAutoAi ? ' (Auto Top-Up)' : ''}.`
    : isTopUp
    ? `<strong>${decCustomerName}</strong> has submitted a balance top-up of <strong>${amountStr}</strong>.`
    : `<strong>${decCustomerName}</strong> has ordered <strong>${orderDetails.planName} (${orderDetails.serviceName?.replace('_', ' ')})</strong> for <strong>${amountStr}</strong>.`;

  const content = `
    <h2 style="color: #06b6d4; margin-top: 0; font-size: 24px;">${title}</h2>
    <p>Hi ${adminName},</p>
    <p>${desc}</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b;">
          <table width="100%" border="0" cellpadding="0" cellspacing="0">
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Invoice</td><td style="padding: 6px 0; color: #ffffff; font-size: 14px; font-weight: bold; text-align: right;">${orderDetails.invoiceNumber}</td></tr>
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Customer</td><td style="padding: 6px 0; color: #ffffff; font-size: 14px; text-align: right;">${decCustomerName}</td></tr>
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Email</td><td style="padding: 6px 0; color: #06b6d4; font-size: 14px; text-align: right;">${decCustomerEmail}</td></tr>
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Payment Method</td><td style="padding: 6px 0; color: #ffffff; font-size: 14px; text-align: right;">${orderDetails.paymentMethod}</td></tr>
            ${newBalanceStr ? `<tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">New AI Balance</td><td style="padding: 6px 0; color: #06b6d4; font-size: 14px; font-weight: bold; text-align: right;">${newBalanceStr}</td></tr>` : ''}
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px; border-top: 1px solid #1e293b;">Amount</td><td style="padding: 6px 0; color: #10b981; font-size: 18px; font-weight: bold; text-align: right; border-top: 1px solid #1e293b;">${amountStr}</td></tr>
          </table>
        </td>
      </tr>
    </table>
    
    ${getButtonHtml("View in Admin Panel", `${baseUrl}${isAiTopUp ? '/admin/ai-gateway' : '/admin/invoices'}`)}
  `;

  try {
    await transporter.sendMail({
      from: `"${FROM_NAME} Notifications" <${FROM_EMAIL}>`,
      to: adminEmail,
      subject: `${isAiTopUp ? 'New AI Top-Up' : isTopUp ? 'New Top Up' : 'New Order'}: ${decCustomerName} - ${amountStr}`,
      html: getBaseHtml(content, location),
    });
  } catch (error) {
    console.error("Error sending admin new order email:", error);
  }
}

/**
 * Send invoice/billing email to customer when an invoice is created.
 */
export async function sendCustomerInvoiceEmail(details: {
  toEmail: string;
  customerName: string;
  type: 'SUBSCRIPTION' | 'TOP_UP';
  planName?: string;
  serviceName?: string;
  amount: number;
  paymentMethod: string;
  invoiceNumber: string;
  paymentUrl?: string | null;
}) {
  if (!process.env.SMTP_HOST) return;

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();
  const amountStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(details.amount);

  const isTopUp = details.type === 'TOP_UP';
  const title = isTopUp ? 'Balance Top Up Invoice' : 'Subscription Invoice';
  const productDesc = isTopUp ? 'Account Balance Top Up' : `${details.planName} (${details.serviceName?.replace('_', ' ')})`;

  const content = `
    <h2 style="color: #06b6d4; margin-top: 0; font-size: 24px;">📋 ${title}</h2>
    <p>Hello <strong>${details.customerName}</strong>,</p>
    <p>Thank you for your order. Here are the details of your invoice:</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border: 1px solid #1e293b;">
          <table width="100%" border="0" cellpadding="0" cellspacing="0">
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Invoice Number</td><td style="padding: 6px 0; color: #ffffff; font-size: 14px; font-weight: bold; text-align: right;">${details.invoiceNumber}</td></tr>
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Product</td><td style="padding: 6px 0; color: #ffffff; font-size: 14px; text-align: right;">${productDesc}</td></tr>
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px;">Payment Method</td><td style="padding: 6px 0; color: #ffffff; font-size: 14px; text-align: right;">${details.paymentMethod}</td></tr>
            <tr><td style="padding: 6px 0; color: #9ca3af; font-size: 14px; border-top: 1px solid #1e293b;">Total Amount</td><td style="padding: 6px 0; color: #f59e0b; font-size: 18px; font-weight: bold; text-align: right; border-top: 1px solid #1e293b;">${amountStr}</td></tr>
          </table>
        </td>
      </tr>
    </table>
    
    <p>Please complete your payment as soon as possible to activate your service.</p>
    
    ${details.paymentUrl ? getButtonHtml("Complete Payment", details.paymentUrl) : getButtonHtml("View Billing", `${baseUrl}/dashboard/billing`)}
    
    <p style="margin-top: 30px; font-size: 14px; color: #9ca3af;">If you did not make this order, please contact our support team immediately.</p>
  `;

  try {
    await transporter.sendMail({
      from: `"${FROM_NAME} Billing" <${FROM_EMAIL}>`,
      to: details.toEmail,
      subject: `Invoice ${details.invoiceNumber} - ${amountStr}`,
      html: getBaseHtml(content, location),
    });
  } catch (error) {
    console.error("Error sending customer invoice email:", error);
  }
}

/**
 * Send payment success confirmation with service usage guide.
 */
export async function sendCustomerPaymentSuccessEmail(details: {
  toEmail: string;
  customerName: string;
  type: 'SUBSCRIPTION' | 'TOP_UP';
  planName?: string;
  serviceName?: string;
  amount: number;
  invoiceNumber: string;
  expiresAt?: Date | null;
  billingMode?: string;
}) {
  if (!process.env.SMTP_HOST) return;

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();
  const amountStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(details.amount);

  const isTopUp = details.type === 'TOP_UP';

  let serviceGuide = '';
  if (!isTopUp && details.serviceName) {
    const expiryRow = details.expiresAt
      ? `<tr><td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Expires</td><td style="padding: 4px 0; color: #f59e0b; font-size: 13px; text-align: right;">${details.expiresAt.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })}</td></tr>`
      : `<tr><td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Billing Cycle</td><td style="padding: 4px 0; color: #10b981; font-size: 13px; text-align: right; font-weight: 600;">${details.billingMode === 'MONTHLY' ? 'Monthly Auto-Renew' : 'Pay-As-You-Go (Continuous)'}</td></tr>`;

    serviceGuide = `
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border-left: 4px solid #10b981;">
          <h3 style="margin: 0 0 8px 0; color: #10b981; font-size: 16px;">✅ Service Activated</h3>
          <table width="100%" border="0" cellpadding="0" cellspacing="0">
            <tr><td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Plan</td><td style="padding: 4px 0; color: #ffffff; font-size: 13px; text-align: right;">${details.planName}</td></tr>
            <tr><td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Service</td><td style="padding: 4px 0; color: #06b6d4; font-size: 13px; text-align: right;">${details.serviceName?.replace('_', ' ')}</td></tr>
            ${expiryRow}
          </table>
        </td>
      </tr>
    </table>
    ${getServiceUsageGuide(details.serviceName, baseUrl)}
    `;
  }

  const content = `
    <h2 style="color: #10b981; margin-top: 0; font-size: 24px;">✅ Payment Successful!</h2>
    <p>Hello <strong>${details.customerName}</strong>,</p>
    <p>We have successfully received your payment of <strong style="color: #10b981;">${amountStr}</strong> for invoice <strong>${details.invoiceNumber}</strong>.</p>
    ${isTopUp ? '<p>Your account balance has been credited accordingly.</p>' : ''}
    ${serviceGuide}
    ${getButtonHtml("Go to Dashboard", `${baseUrl}/dashboard/billing`)}
    <p style="margin-top: 30px; font-size: 14px; color: #9ca3af;">Thank you for using our services!</p>
  `;

  try {
    await transporter.sendMail({
      from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
      to: details.toEmail,
      subject: `Payment Confirmed - ${details.invoiceNumber}`,
      html: getBaseHtml(content, location),
    });
  } catch (error) {
    console.error("Error sending customer payment success email:", error);
  }
}

/**
 * Generate service-specific usage guide HTML.
 */
function getServiceUsageGuide(serviceName: string, baseUrl: string): string {
  const guides: Record<string, string> = {
    'CDN': `
      <h3 style="color: #f59e0b; margin: 20px 0 10px 0; font-size: 16px;">🌐 Getting Started with CDN</h3>
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 15px;">
        <tr><td style="background-color: #020617; padding: 16px; border-radius: 8px; border: 1px solid #1e293b;">
          <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 14px; font-weight: bold;">Step 1: Upload Files</p>
          <p style="margin: 0 0 12px 0; color: #9ca3af; font-size: 13px;">Go to <a href="${baseUrl}/dashboard/cdn" style="color: #06b6d4;">Dashboard → CDN Files</a> and upload your files using drag & drop or the upload button.</p>
          <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 14px; font-weight: bold;">Step 2: Copy CDN URL</p>
          <p style="margin: 0 0 12px 0; color: #9ca3af; font-size: 13px;">Each uploaded file gets a unique CDN URL. Copy it and use it in your applications, websites, or content.</p>
          <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 14px; font-weight: bold;">Step 3: API Upload</p>
          <p style="margin: 0; color: #9ca3af; font-size: 13px;">You can also upload via API: <code style="background: #1e293b; color: #06b6d4; padding: 2px 6px; border-radius: 4px; font-size: 12px;">POST /api/user/cdn/upload</code> with your API key.</p>
        </td></tr>
      </table>`,
    'EMAIL': `
      <h3 style="color: #06b6d4; margin: 20px 0 10px 0; font-size: 16px;">📧 Getting Started with Email & SMTP Relay</h3>
      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 15px;">
        <tr><td style="background-color: #020617; padding: 16px; border-radius: 8px; border: 1px solid #1e293b;">
          <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 14px; font-weight: bold;">Step 1: Open Your Email Dashboard</p>
          <p style="margin: 0 0 12px 0; color: #9ca3af; font-size: 13px;">Go to <a href="${baseUrl}/dashboard/email" style="color: #06b6d4;">Dashboard → Email & SMTP</a> to manage your mailboxes and domains.</p>
          <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 14px; font-weight: bold;">Step 2: Connect Domain or Use Free masdikacloud.my.id</p>
          <p style="margin: 0 0 12px 0; color: #9ca3af; font-size: 13px;">Your service comes with a ready-to-use domain or you can link your custom domain with 1-click SPF, DKIM (2048-bit), and DMARC verification.</p>
          <p style="margin: 0 0 8px 0; color: #ffffff; font-size: 14px; font-weight: bold;">Step 3: Connect via SMTP or Webmail</p>
          <p style="margin: 0; color: #9ca3af; font-size: 13px;">Send emails via SMTP host <code style="background: #1e293b; color: #06b6d4; padding: 2px 6px; border-radius: 4px; font-size: 12px;">mail.masdika.id</code> (Port 587 / 465) or access the built-in Webmail client.</p>
        </td></tr>
      </table>`,
  };

  const key = Object.keys(guides).find(
    (k) => serviceName.toUpperCase().includes(k) || (k === 'EMAIL' && (serviceName.toUpperCase().includes('MAIL') || serviceName.toUpperCase().includes('SMTP')))
  );

  return key ? guides[key] : (guides[serviceName] || '');
}

export const sendAdminServiceSuspendedEmail = async (customerName: string, customerEmail: string, serviceName: string, serviceType: string) => {
  const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!adminUser || !adminUser.email) return;

  const content = `
    <h2 style="color: #f59e0b; margin-top: 0; margin-bottom: 16px; font-size: 24px; font-weight: 700;">Customer Service Suspended</h2>
    <p style="margin: 0 0 8px 0; color: #f8fafc; font-size: 15px; font-weight: 600;">Admin Notification:</p>
    <p style="margin: 0 0 18px 0; color: #cbd5e1; font-size: 15px; line-height: 1.6;">The following service has been automatically suspended due to non-payment:</p>
    
    <div style="background-color: #030712; border: 1px solid #1e293b; border-left: 4px solid #f59e0b; border-radius: 8px; padding: 18px 20px; margin: 20px 0;">
      <ul style="margin: 0; padding-left: 20px; color: #f1f5f9; font-size: 15px; line-height: 1.8;">
        <li style="margin-bottom: 8px; color: #f1f5f9;"><strong style="color: #ffffff;">Customer:</strong> <span style="color: #ffffff; font-weight: 600;">${customerName}</span> (<a href="mailto:${customerEmail}" style="color: #38bdf8; text-decoration: none;">${customerEmail}</a>)</li>
        <li style="margin-bottom: 8px; color: #f1f5f9;"><strong style="color: #ffffff;">Service Type:</strong> <span style="color: #38bdf8; font-weight: 600;">${serviceType}</span></li>
        <li style="margin-bottom: 0; color: #f1f5f9;"><strong style="color: #ffffff;">Plan:</strong> <span style="color: #ffffff; font-weight: 600;">${serviceName.replace('_', ' ')}</span></li>
      </ul>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decryptDeterministic(adminUser.email),
    subject: `[Admin] Service Suspended: ${customerName}`,
    html: getBaseHtml(content),
  });
};

export const sendAdminServiceReactivatedEmail = async (customerName: string, customerEmail: string, serviceName: string, serviceType: string) => {
  const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!adminUser || !adminUser.email) return;

  const content = `
    <h2 style="color: #10b981; margin-top: 0; margin-bottom: 16px; font-size: 24px; font-weight: 700;">Customer Service Reactivated 🎉</h2>
    <p style="margin: 0 0 8px 0; color: #f8fafc; font-size: 15px; font-weight: 600;">Admin Notification:</p>
    <p style="margin: 0 0 18px 0; color: #cbd5e1; font-size: 15px; line-height: 1.6;">The following service has been reactivated after successful payment:</p>
    
    <div style="background-color: #030712; border: 1px solid #1e293b; border-left: 4px solid #10b981; border-radius: 8px; padding: 18px 20px; margin: 20px 0;">
      <ul style="margin: 0; padding-left: 20px; color: #f1f5f9; font-size: 15px; line-height: 1.8;">
        <li style="margin-bottom: 8px; color: #f1f5f9;"><strong style="color: #ffffff;">Customer:</strong> <span style="color: #ffffff; font-weight: 600;">${customerName}</span> (<a href="mailto:${customerEmail}" style="color: #38bdf8; text-decoration: none;">${customerEmail}</a>)</li>
        <li style="margin-bottom: 8px; color: #f1f5f9;"><strong style="color: #ffffff;">Service Type:</strong> <span style="color: #38bdf8; font-weight: 600;">${serviceType}</span></li>
        <li style="margin-bottom: 0; color: #f1f5f9;"><strong style="color: #ffffff;">Plan:</strong> <span style="color: #ffffff; font-weight: 600;">${serviceName.replace('_', ' ')}</span></li>
      </ul>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decryptDeterministic(adminUser.email),
    subject: `[Admin] Service Reactivated: ${customerName}`,
    html: getBaseHtml(content),
  });
};


export const sendResourceAlertEmail = async (emails: string[], hostname: string, metric: string, usage: number, threshold: number) => {
  if (!process.env.SMTP_HOST) {
      console.warn("SMTP_HOST is not set. Resource Alert email not sent.");
      return;
  }
  
  const transporter = getTransporter();
  const location = await getLocationSetting();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  
  let color = "#ef4444"; // Red for high usage
  let icon = "⚠️";
  
  const content = `
    <h2 style="color: ${color}; margin-top: 0; font-size: 24px;">${icon} Resource Alert: ${hostname}</h2>
    <p>This is an automated alert from your monitoring system.</p>
    <p>The <strong>${metric}</strong> usage on your instance <strong>${hostname}</strong> has crossed the alert threshold.</p>
    
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border-left: 4px solid ${color};">
          <p style="margin: 0; color: #ffffff; font-size: 16px;"><strong>Metric:</strong> ${metric}</p>
          <p style="margin: 5px 0 0 0; color: #ffffff; font-size: 16px;"><strong>Current Usage:</strong> ${usage.toFixed(2)}%</p>
          <p style="margin: 5px 0 0 0; color: #a1a1aa; font-size: 14px;"><strong>Threshold:</strong> ${threshold}%</p>
        </td>
      </tr>
    </table>
    
    <p>Please log in to your dashboard to review your instance performance or consider upgrading your plan if this usage is expected.</p>
    
    ${getButtonHtml("View Dashboard", baseUrl + "/dashboard/vps")}
  `;

  const mailOptions = {
    from: `"${FROM_NAME} Alerts" <${FROM_EMAIL}>`,
    bcc: emails, // Use BCC since there can be multiple subscribers
    subject: `[Alert] ${hostname} ${metric} Usage High (${usage.toFixed(0)}%)`,
    html: getBaseHtml(content, location),
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending resource alert email:", error);
  }
};

export const sendVpcDeletedEmail = async (email: string, userName: string, vpcName: string, cidr: string) => {
  const decEmail = decryptDeterministic(email);
  const decName = decryptDeterministic(userName);
  const content = `
    <h2 style="color: #ef4444; margin-bottom: 20px;">VPC Network Auto-Deleted</h2>
    <p>Hi <strong>${decName}</strong>,</p>
    <p>We noticed that your VPC Network <strong>${vpcName}</strong> (${cidr}) has not been used or assigned to any VPS for the last 3 days.</p>
    <p>To ensure optimal resource availability for all users, this unused VPC network has been automatically deleted.</p>
    <p>You can always create a new VPC Network at any time when you need to deploy new services.</p>
    
    <div style="margin-top: 30px; text-align: center;">
      <a href="https://masdika.id/dashboard/vpc" style="background-color: #06b6d4; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">Go to VPC Dashboard</a>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `Notice: Unused VPC Network Deleted - ${vpcName}`,
    html: getBaseHtml(content),
  });
};

export const sendCloudflareCleanupEmail = async (email: string, userName: string, domainName: string, reason: string) => {
  const decEmail = decryptDeterministic(email);
  const decName = decryptDeterministic(userName);
  const content = `
    <h2 style="color: #f59e0b; margin-bottom: 20px;">Automated Cloudflare Cleanup</h2>
    <p>Hi <strong>${decName}</strong>,</p>
    <p>We are writing to inform you that your domain <strong>${domainName}</strong> has been automatically removed from our system.</p>
    <p><strong>Reason:</strong> ${reason}</p>
    <p>This automated cleanup helps keep our infrastructure clean and prevents unused domains from cluttering your dashboard.</p>
    
    <div style="margin-top: 30px; text-align: center;">
      <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id'}/dashboard/cloudflared" style="background-color: #06b6d4; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">Go to Dashboard</a>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: decEmail,
    subject: `Notice: Automated Cleanup for Domain ${domainName}`,
    html: getBaseHtml(content),
  });
};

export const sendMediaCommentOtpEmail = async (email: string, otpCode: string, fileName?: string) => {
  const content = `
    <div style="text-align: center; margin-bottom: 25px;">
      <h2 style="color: #06b6d4; font-size: 24px; margin-bottom: 8px;">Media Comment Verification</h2>
      <p style="color: #94a3b8; font-size: 14px; margin: 0;">Use the following One-Time Password (OTP) to verify and publish your comment on: <strong>${fileName || 'Masdika CDN Media'}</strong>.</p>
    </div>
    
    <div style="background: rgba(6, 182, 212, 0.08); border: 1px solid rgba(6, 182, 212, 0.3); border-radius: 12px; padding: 25px; text-align: center; margin: 25px 0;">
      <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 10px;">VERIFICATION OTP CODE</p>
      <div style="font-size: 38px; font-weight: 800; letter-spacing: 8px; color: #06b6d4; font-family: monospace; text-shadow: 0 0 20px rgba(6, 182, 212, 0.4);">
        ${otpCode}
      </div>
      <p style="color: #f59e0b; font-size: 12px; margin-top: 12px; margin-bottom: 0;">⏱️ This code is valid for 5 minutes. Do not share it with anyone.</p>
    </div>

    <p style="color: #64748b; font-size: 13px; text-align: center; margin-top: 20px;">
      If you did not request this verification, you can safely ignore this email.
    </p>
  `;

  await getTransporter().sendMail({
    from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
    to: email,
    subject: `[${otpCode}] Media Comment OTP Verification - Masdika`,
    html: getBaseHtml(content),
  });
};

export const sendAdminMediaNotificationEmail = async ({
  type,
  fileName,
  mediaToken,
  authorName,
  authorEmail,
  rating,
  content: commentContent,
  ownerEmail,
  ownerName,
  isCustomerOwner,
}: {
  type: "comment" | "rating";
  fileName: string;
  mediaToken: string;
  authorName?: string;
  authorEmail?: string;
  rating?: number | null;
  content?: string;
  ownerEmail?: string | null;
  ownerName?: string | null;
  isCustomerOwner?: boolean;
}) => {
  if (!process.env.SMTP_HOST) {
    console.warn("SMTP_HOST is not set. Media review notification email skipped.");
    return;
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  let recipientEmail = ownerEmail?.trim() || null;
  let recipientName = ownerName?.trim() || null;
  let reviewsUrl = `${baseUrl}/admin/media-reviews`;
  let buttonLabel = "Open Media Reviews Admin";
  let footerNote = "You can inspect, moderate, or remove reviews anytime from your admin dashboard.";

  if (isCustomerOwner && recipientEmail) {
    reviewsUrl = `${baseUrl}/dashboard/cdn/reviews`;
    buttonLabel = "Open Media Reviews";
    recipientName = recipientName || "Valued Customer";
    footerNote = "You can inspect, moderate, or remove reviews on your files anytime from your CDN dashboard.";
  } else {
    // If no customer owner email provided, or admin-owned file, route to system Admin
    if (!recipientEmail) {
      const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
      if (!adminUser || !adminUser.email) return;
      recipientEmail = decryptDeterministic(adminUser.email);
      recipientName = adminUser.name ? decryptDeterministic(adminUser.name) : 'Admin';
    } else if (!recipientName) {
      recipientName = 'Admin';
    }
  }

  if (!recipientEmail) return;

  const mediaUrl = `${baseUrl}/media/${mediaToken}`;
  const isComment = type === "comment";
  const starsBadge = rating ? `${rating}.0 / 5.0 ★` : null;

  const content = `
    <div style="margin-bottom: 25px;">
      <h2 style="color: #06b6d4; font-size: 22px; margin-bottom: 6px;">
        ${isComment ? "💬 New Verified Media Comment" : "⭐ New Star Rating Received"}
      </h2>
      <p style="color: #94a3b8; font-size: 14px; margin: 0;">
        Hello <strong>${recipientName}</strong>, a new ${isComment ? "comment" : "rating"} was just submitted for your CDN media file.
      </p>
    </div>

    <div style="background: rgba(6, 182, 212, 0.05); border: 1px solid rgba(6, 182, 212, 0.25); border-left: 4px solid #06b6d4; border-radius: 12px; padding: 20px; margin: 20px 0;">
      <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #e2e8f0;">
        <tr>
          <td style="padding: 6px 0; color: #94a3b8; width: 120px;"><strong>Media File:</strong></td>
          <td style="padding: 6px 0; font-weight: 600; color: #ffffff;">${fileName}</td>
        </tr>
        ${authorName ? `
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;"><strong>Author:</strong></td>
          <td style="padding: 6px 0; color: #ffffff;">${authorName}</td>
        </tr>` : ''}
        ${authorEmail ? `
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;"><strong>Email:</strong></td>
          <td style="padding: 6px 0; color: #38bdf8;">${authorEmail}</td>
        </tr>` : ''}
        ${starsBadge ? `
        <tr>
          <td style="padding: 6px 0; color: #94a3b8;"><strong>Rating:</strong></td>
          <td style="padding: 6px 0; color: #fbbf24; font-weight: bold;">${starsBadge}</td>
        </tr>` : ''}
        ${commentContent ? `
        <tr>
          <td style="padding: 10px 0 4px 0; color: #94a3b8; vertical-align: top;"><strong>Comment:</strong></td>
          <td style="padding: 10px 0 4px 0; color: #f1f5f9; line-height: 1.6; white-space: pre-wrap;">"${commentContent}"</td>
        </tr>` : ''}
      </table>
    </div>

    <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 32px auto 20px auto; width: 100%; max-width: 320px;">
      <tr>
        <td align="center" style="padding-bottom: 14px;">
          <a href="${reviewsUrl}" target="_blank" style="background-color: #06b6d4; color: #020817; padding: 14px 28px; text-decoration: none; border-radius: 50px; font-weight: bold; font-size: 14px; display: block; text-align: center; box-shadow: 0 4px 14px rgba(6, 182, 212, 0.25);">
            ${buttonLabel}
          </a>
        </td>
      </tr>
      <tr>
        <td align="center">
          <a href="${mediaUrl}" target="_blank" style="background-color: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.2); color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 50px; font-weight: 500; font-size: 14px; display: block; text-align: center;">
            View Public Media
          </a>
        </td>
      </tr>
    </table>

    <p style="color: #64748b; font-size: 12px; text-align: center; margin-top: 25px;">
      ${footerNote}
    </p>
  `;

  const subject = isComment
    ? `💬 [New Comment] "${fileName}" by ${authorName || 'User'}`
    : `⭐ [New Rating ${rating || 5}★] "${fileName}"`;

  try {
    await getTransporter().sendMail({
      from: `"${FROM_NAME} Alerts" <${FROM_EMAIL}>`,
      to: recipientEmail,
      subject,
      html: getBaseHtml(content),
    });
  } catch (error) {
    console.error("Error sending media notification email:", error);
  }
};

/**
 * Send one-time notification when customer AI Gateway balance is insufficient.
 */
export async function sendAiInsufficientBalanceEmail(details: {
  userId?: number;
  toEmail: string;
  customerName: string;
  currentAiBalance: number;
  requiredRp?: number;
}) {
  if (!process.env.SMTP_HOST) return;

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();
  const decEmail = decryptDeterministic(details.toEmail) || details.toEmail;
  const decName = decryptDeterministic(details.customerName) || details.customerName || 'Customer';
  const currentStr = `Rp ${Math.max(0, details.currentAiBalance).toLocaleString('id-ID')}`;
  const reqNote =
    details.requiredRp && details.requiredRp > 0
      ? `<tr><td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Minimum Estimated Hold</td><td style="padding: 4px 0; color: #f59e0b; font-size: 13px; text-align: right; font-weight: bold;">Rp ${details.requiredRp.toLocaleString('id-ID')}</td></tr>`
      : '';

  const content = `
    <h2 style="color: #f59e0b; margin-top: 0; font-size: 22px;">⚠️ AI Gateway Balance Insufficient</h2>
    <p>Hello <strong>${decName}</strong>,</p>
    <p>An AI Gateway API request was rejected because your <strong>AI Balance</strong> is insufficient to cover the request.</p>

    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 22px 0;">
      <tr>
        <td style="background-color: #020617; padding: 18px; border-radius: 10px; border-left: 4px solid #f59e0b;">
          <table width="100%" border="0" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Current AI Balance</td>
              <td style="padding: 4px 0; color: #ef4444; font-size: 14px; text-align: right; font-weight: bold;">${currentStr}</td>
            </tr>
            ${reqNote}
          </table>
        </td>
      </tr>
    </table>

    <p style="font-size: 13px; color: #9ca3af;">Top up your AI Balance from your Masdika Wallet (or enable <strong>Auto Top-Up</strong>) to resume AI API calls immediately. You will not receive another alert for this depletion until you top up again.</p>
    ${getButtonHtml("Top Up AI Balance", `${baseUrl}/dashboard/ai-gateway`)}
  `;

  try {
    await transporter.sendMail({
      from: `"${FROM_NAME} Alerts" <${FROM_EMAIL}>`,
      to: decEmail,
      subject: `[Action Required] AI Gateway Balance Insufficient (${currentStr})`,
      html: getBaseHtml(content, location),
      userId: details.userId,
    } as any);
  } catch (error) {
    console.error("Error sending AI insufficient balance email:", error);
  }
}

/**
 * Send payment confirmation email when customer tops up AI Gateway balance.
 */
export async function sendAiBalanceTopupEmail(details: {
  userId?: number;
  toEmail: string;
  customerName: string;
  amount: number;
  topupFeeRp?: number;
  totalPaidRp: number;
  newBalance: number;
  invoiceNumber: string;
  mode?: 'MANUAL' | 'AUTO_TOPUP';
}) {
  if (!process.env.SMTP_HOST) return;

  const transporter = getTransporter();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  const location = await getLocationSetting();

  const decEmail = decryptDeterministic(details.toEmail) || details.toEmail;
  const decName = decryptDeterministic(details.customerName) || details.customerName || 'Customer';

  const amountStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(details.amount);
  const totalPaidStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(details.totalPaidRp);
  const newBalanceStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(details.newBalance);
  const feeStr = details.topupFeeRp && details.topupFeeRp > 0
    ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(details.topupFeeRp)
    : 'Rp 0';

  const isAuto = details.mode === 'AUTO_TOPUP';
  const title = isAuto ? '⚡ Auto Top-Up AI Balance Successful' : '✅ Payment Successful!';

  const content = `
    <h2 style="color: #06b6d4; margin-top: 0; font-size: 24px;">${title}</h2>
    <p>Hello <strong>${decName}</strong>,</p>
    <p>We have successfully processed your AI Gateway credit top-up. Your AI balance is ready for API inference calls across 70+ frontier AI models.</p>

    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0;">
      <tr>
        <td style="background-color: #020617; padding: 20px; border-radius: 8px; border-left: 4px solid #06b6d4;">
          <h3 style="margin: 0 0 12px 0; color: #06b6d4; font-size: 16px;">💳 Top-Up Summary</h3>
          <table width="100%" border="0" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 5px 0; color: #9ca3af; font-size: 13px;">Invoice Number</td>
              <td style="padding: 5px 0; color: #ffffff; font-size: 13px; text-align: right; font-weight: bold;">${details.invoiceNumber}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #9ca3af; font-size: 13px;">AI Credit Added</td>
              <td style="padding: 5px 0; color: #10b981; font-size: 13px; text-align: right; font-weight: bold;">+${amountStr}</td>
            </tr>
            ${details.topupFeeRp && details.topupFeeRp > 0 ? `<tr><td style="padding: 5px 0; color: #9ca3af; font-size: 13px;">Platform Fee</td><td style="padding: 5px 0; color: #f59e0b; font-size: 13px; text-align: right;">${feeStr}</td></tr>` : ''}
            <tr>
              <td style="padding: 5px 0; color: #9ca3af; font-size: 13px;">Payment Method</td>
              <td style="padding: 5px 0; color: #ffffff; font-size: 13px; text-align: right;">Masdika Wallet Balance</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #9ca3af; font-size: 13px; border-top: 1px solid #1e293b;">Total Deducted</td>
              <td style="padding: 6px 0; color: #ffffff; font-size: 13px; text-align: right; font-weight: bold; border-top: 1px solid #1e293b;">${totalPaidStr}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0 0 0; color: #06b6d4; font-size: 14px; font-weight: bold; border-top: 1px solid #1e293b;">Current AI Balance</td>
              <td style="padding: 8px 0 0 0; color: #06b6d4; font-size: 15px; font-weight: bold; text-align: right; border-top: 1px solid #1e293b;">${newBalanceStr}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <p style="font-size: 13px; color: #9ca3af; line-height: 1.6;">
      You can manage your API keys, inspect token usage logs, and test queries in the interactive Playground anytime.
    </p>

    ${getButtonHtml("Open AI Gateway Dashboard", `${baseUrl}/dashboard/ai-gateway`)}
    <p style="margin-top: 30px; font-size: 14px; color: #9ca3af;">Thank you for using Masdika Cloud!</p>
  `;

  try {
    await transporter.sendMail({
      from: `"${FROM_NAME} Billing" <${FROM_EMAIL}>`,
      to: decEmail,
      subject: `Payment Confirmed - ${details.invoiceNumber}`,
      html: getBaseHtml(content, location),
      userId: details.userId,
    } as any);
  } catch (error) {
    console.error("Error sending AI balance top-up email:", error);
  }
}

export async function sendWorkspaceInviteEmail(params: {
  toEmail: string;
  ownerName: string;
  rolePreset: string;
  inviteUrl: string;
  expiresAt: Date;
}) {
  const safeOwner = String(params.ownerName || 'Workspace Owner').replace(/[<>&"]/g, '');
  const safeRole = String(params.rolePreset || 'VIEWER').replace(/[<>&"]/g, '');
  const expText = params.expiresAt.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const content = `
    <h1 style="font-size: 22px; font-weight: 700; color: #ffffff; margin: 0 0 12px 0;">
      Workspace IAM Invitation
    </h1>
    <p style="font-size: 14px; color: #d4d4d8; line-height: 1.6; margin: 0 0 18px 0;">
      <strong>${safeOwner}</strong> has invited you to collaborate on their <strong>Masdika Cloud Workspace</strong> with the role <strong style="color: #22d3ee;">${safeRole}</strong>.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background: #141418; border: 1px solid #27272a; border-radius: 12px; padding: 16px; margin-bottom: 20px;">
      <tr>
        <td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Workspace Owner</td>
        <td style="padding: 4px 0; color: #ffffff; font-size: 13px; text-align: right; font-weight: 600;">${safeOwner}</td>
      </tr>
      <tr>
        <td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Assigned IAM Role</td>
        <td style="padding: 4px 0; color: #22d3ee; font-size: 13px; text-align: right; font-weight: 700;">${safeRole}</td>
      </tr>
      <tr>
        <td style="padding: 4px 0; color: #9ca3af; font-size: 13px;">Invitation Expires</td>
        <td style="padding: 4px 0; color: #ffffff; font-size: 13px; text-align: right;">${expText}</td>
      </tr>
    </table>
    ${getButtonHtml("Accept Workspace Invitation", params.inviteUrl)}
    <p style="margin-top: 20px; font-size: 12px; color: #9ca3af; line-height: 1.5;">
      Sign in to your Masdika account with <strong>${params.toEmail}</strong> to accept or decline this invitation. If you were not expecting this invite, you can safely ignore this email.
    </p>
  `;

  try {
    if (!process.env.SMTP_HOST) return;
    const transporter = getTransporter();
    const location = await getLocationSetting();
    await transporter.sendMail({
      from: `"${FROM_NAME} IAM" <${FROM_EMAIL}>`,
      to: params.toEmail,
      subject: `Workspace Invitation from ${safeOwner} (${safeRole})`,
      html: getBaseHtml(content, location),
    } as any);
  } catch (error) {
    console.error("Error sending workspace invite email:", error);
  }
}

export async function sendBudgetGuardAlertEmail(params: {
  userId: number;
  toEmail: string;
  userName: string;
  serviceLabel: string;
  monthlyLimitRp: number;
  usedRp: number;
  usagePct: number;
  alertThresholdPct: number;
  enforceHardStop: boolean;
}) {
  const decEmail = decryptDeterministic(params.toEmail) || params.toEmail;
  const decName = (decryptDeterministic(params.userName) || params.userName || "Customer").replace(/[<>&"]/g, "");
  const safeService = String(params.serviceLabel || "Cloud Service").replace(/[<>&"]/g, "");
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://masdika.id").replace(/\/$/, "");
  const isExceeded = params.usagePct >= 100;
  const accentColor = isExceeded ? "#fb7185" : "#f59e0b";
  const badgeText = isExceeded ? "BUDGET EXCEEDED (100%+)" : `BUDGET THRESHOLD (${params.usagePct}%)`;

  const content = `
    <div style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.06em;background:${isExceeded ? "rgba(251,113,133,0.12)" : "rgba(245,158,11,0.12)"};color:${accentColor};border:1px solid ${isExceeded ? "rgba(251,113,133,0.35)" : "rgba(245,158,11,0.35)"};margin-bottom:14px;">
      ${badgeText}
    </div>
    <h1 style="font-size:22px;margin:0 0 12px 0;color:#ffffff;">Budget Guard Alert: ${safeService}</h1>
    <p style="font-size:14px;color:#d1d5db;line-height:1.6;">
      Hi <strong>${decName}</strong>,<br/><br/>
      Your monthly spend for <strong>${safeService}</strong> has reached <strong>${params.usagePct}%</strong> of your configured Budget Guard limit (alert threshold: ${params.alertThresholdPct}%).
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1322;border:1px solid #1e293b;border-radius:10px;margin:20px 0;">
      <tr>
        <td style="padding:16px 18px;">
          <table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;">
            <tr>
              <td style="padding:5px 0;color:#9ca3af;">Service Scope</td>
              <td style="padding:5px 0;color:#ffffff;text-align:right;font-weight:600;">${safeService}</td>
            </tr>
            <tr>
              <td style="padding:5px 0;color:#9ca3af;">Month-to-Date Spend</td>
              <td style="padding:5px 0;color:${accentColor};text-align:right;font-weight:700;">Rp ${params.usedRp.toLocaleString("id-ID")}</td>
            </tr>
            <tr>
              <td style="padding:5px 0;color:#9ca3af;">Monthly Limit</td>
              <td style="padding:5px 0;color:#ffffff;text-align:right;font-weight:600;">Rp ${params.monthlyLimitRp.toLocaleString("id-ID")}</td>
            </tr>
            <tr>
              <td style="padding:5px 0;color:#9ca3af;">Hard Stop Mode</td>
              <td style="padding:5px 0;color:#22d3ee;text-align:right;font-weight:600;">${params.enforceHardStop ? "Enabled (AI Gateway paused at 100%)" : "Alert Only"}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    ${getButtonHtml("Review Cost Explorer", `${baseUrl}/dashboard/cost-explorer`)}
    <p style="margin-top:24px;font-size:12px;color:#9ca3af;">
      You can adjust or disable this Budget Guard anytime from Cost Explorer in your Masdika Cloud dashboard.
    </p>
  `;

  try {
    if (!process.env.SMTP_HOST) return;
    const transporter = getTransporter();
    const location = await getLocationSetting();
    await transporter.sendMail({
      from: `"${FROM_NAME} FinOps" <${FROM_EMAIL}>`,
      to: decEmail,
      subject: `[Masdika FinOps] ${isExceeded ? "Budget Exceeded" : "Budget Alert"}: ${params.serviceLabel} (${params.usagePct}%)`,
      html: getBaseHtml(content, location),
      userId: params.userId,
    } as any);
  } catch (error) {
    console.error("Error sending Budget Guard alert email:", error);
  }
}

export async function sendStatusSubscriptionWelcomeEmail(toEmail: string, unsubscribeUrl: string) {
  if (!process.env.SMTP_HOST) return;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://www.masdika.id";
  const content = `
    <h2 style="color: #ffffff; margin-top: 0; font-size: 22px;">Service Status Alerts Activated</h2>
    <p>Hi there,</p>
    <p>You are now subscribed to real-time <strong>Masdika Cloud Service Status</strong> alerts. You will receive an email whenever a monitored service experiences a disruption or recovers back to operational status.</p>
    ${getButtonHtml("View Live Service Status", `${baseUrl}/status`)}
    <p style="margin-top: 28px; font-size: 12px; color: #9ca3af;">
      Don't want status alerts anymore? <a href="${unsubscribeUrl}" style="color: #22d3ee; text-decoration: underline;">Unsubscribe anytime</a>.
    </p>
  `;
  try {
    const transporter = getTransporter();
    const location = await getLocationSetting();
    await transporter.sendMail({
      from: `"${FROM_NAME} Status" <${FROM_EMAIL}>`,
      to: toEmail,
      subject: `[Masdika Status] Subscribed to Real-Time Service Alerts`,
      html: getBaseHtml(content, location),
    });
  } catch (error) {
    console.error("Error sending status subscription welcome email:", error);
  }
}

export async function sendStatusAlertEmail(params: {
  toEmail: string;
  serviceName: string;
  currentStatus: "OPERATIONAL" | "DEGRADED" | "OUTAGE";
  previousStatus: "OPERATIONAL" | "DEGRADED" | "OUTAGE";
  detail: string;
  unsubscribeUrl: string;
}) {
  if (!process.env.SMTP_HOST) return;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://www.masdika.id";
  const isRecovered = params.currentStatus === "OPERATIONAL";
  const isOutage = params.currentStatus === "OUTAGE";

  const badgeColor = isRecovered ? "#10b981" : isOutage ? "#f43f5e" : "#f59e0b";
  const badgeLabel = isRecovered
    ? "RECOVERED • OPERATIONAL"
    : isOutage
    ? "MAJOR OUTAGE"
    : "DEGRADED PERFORMANCE";

  const content = `
    <div style="margin-bottom: 16px;">
      <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.05em; color: ${badgeColor}; border: 1px solid ${badgeColor};">
        ${badgeLabel}
      </span>
    </div>
    <h2 style="color: #ffffff; margin-top: 0; font-size: 22px;">
      ${isRecovered ? `${params.serviceName} is Back Online` : `${params.serviceName} Status Alert`}
    </h2>
    <p>
      ${
        isRecovered
          ? `Our automated telemetry confirms that <strong>${params.serviceName}</strong> has recovered and is now operating normally.`
          : `Our automated telemetry detected a status change on <strong>${params.serviceName}</strong>.`
      }
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0; background: #14171f; border: 1px solid #262b38; border-radius: 10px;">
      <tr>
        <td style="padding: 16px;">
          <table width="100%" cellpadding="0" cellspacing="0" style="font-size: 13px;">
            <tr>
              <td style="padding: 5px 0; color: #9ca3af;">Component</td>
              <td style="padding: 5px 0; color: #ffffff; text-align: right; font-weight: 600;">${params.serviceName}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #9ca3af;">Previous State</td>
              <td style="padding: 5px 0; color: #9ca3af; text-align: right;">${params.previousStatus}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #9ca3af;">Current State</td>
              <td style="padding: 5px 0; color: ${badgeColor}; text-align: right; font-weight: 700;">${params.currentStatus}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #9ca3af;">Telemetry Detail</td>
              <td style="padding: 5px 0; color: #22d3ee; text-align: right;">${params.detail}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
    ${getButtonHtml("Open Status Dashboard", `${baseUrl}/status`)}
    <p style="margin-top: 28px; font-size: 12px; color: #9ca3af;">
      You received this alert because you subscribed to Masdika Service Status updates.
      <a href="${params.unsubscribeUrl}" style="color: #22d3ee; text-decoration: underline;">Unsubscribe</a>
    </p>
  `;

  try {
    const transporter = getTransporter();
    const location = await getLocationSetting();
    await transporter.sendMail({
      from: `"${FROM_NAME} Status" <${FROM_EMAIL}>`,
      to: params.toEmail,
      subject: `[Masdika Status] ${isRecovered ? "Resolved" : isOutage ? "Outage" : "Degraded"}: ${params.serviceName}`,
      html: getBaseHtml(content, location),
    });
  } catch (error) {
    console.error("Error sending status alert email:", error);
  }
}


