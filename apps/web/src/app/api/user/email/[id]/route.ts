import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, deleteMailDomainOnNode, getMailboxUsageFromNode, getSmtpRuntimeConfig, provisionMailboxOnNode } from '@/lib/kumo-mail';
import { OFFICIAL_EMAIL_SERVICE_PLANS, resolveEmailPlanStorageMb } from '@/lib/email-service-plans';
import { decryptDeterministic } from '@/lib/encryption';
import { attachSharedDomainToService, ensureSharedDefaultMailDomain } from '@/lib/email-shared-domain';
import { settleServicePaygInvoices } from '@/lib/payg-invoice';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const [service, cfg] = await Promise.all([
    prisma.emailService.findFirst({
      where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
      include: {
        domains: { orderBy: { createdAt: 'desc' } },
        mailboxes: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            domainId: true,
            localPart: true,
            email: true,
            quotaMb: true,
            isActive: true,
            isSuspended: true,
            disableStrictFromCheck: true,
            discardIncoming: true,
            lastLoginAt: true,
            displayName: true,
            organization: true,
            replyTo: true,
            signature: true,
            createdAt: true,
          },
        },
      },
    }),
    getSmtpRuntimeConfig(),
  ]);

  if (!service) {
    return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  }

  const isUnlimited = service.planName === 'MAIL-UNLIMITED' || (user.role === 'ADMIN' && service.hourlyRate === 0);
  const planStorageMb = resolveEmailPlanStorageMb(service.planName, null, service.storageGb);

  // Auto-heal all mailboxes under the service to share the full plan storage pool (fixes legacy split quotas like 250 MB on 500 MB plan)
  if (service.status === 'RUNNING' && !isUnlimited && service.mailboxes.length > 0) {
    for (const mb of service.mailboxes) {
      if (mb.quotaMb !== planStorageMb) {
        try {
          const mbFull = await prisma.emailMailbox.findUnique({
            where: { id: mb.id },
            select: { passwordEnc: true },
          });
          if (mbFull) {
            const password = decryptDeterministic(mbFull.passwordEnc) || mbFull.passwordEnc;
            await provisionMailboxOnNode({
              email: mb.email,
              password,
              quotaMb: planStorageMb,
              disableStrictFromCheck: mb.disableStrictFromCheck,
              discardIncoming: mb.discardIncoming,
            });
            await prisma.emailMailbox.update({
              where: { id: mb.id },
              data: { quotaMb: planStorageMb },
            });
            mb.quotaMb = planStorageMb;
          }
        } catch (healErr) {
          console.warn('[EmailService] Auto-heal mailbox quota failed:', healErr);
        }
      }
    }
  }

  const sharedDomain = await ensureSharedDefaultMailDomain(service.id, user.id).catch(() => null);
  const enrichedService = attachSharedDomainToService(service, sharedDomain);

  // Fetch disk usage from node
  const mailboxEmails = (enrichedService.mailboxes || []).map((m: any) => m.email);
  const usageStats = await getMailboxUsageFromNode(mailboxEmails).catch(() => []);
  const usageMap = new Map(usageStats.map((u) => [u.email, u]));

  let totalUsedBytes = 0;
  if (Array.isArray(enrichedService.mailboxes)) {
    enrichedService.mailboxes = enrichedService.mailboxes.map((m: any) => {
      const u = usageMap.get(m.email);
      const usedBytes = u?.usedBytes || 0;
      totalUsedBytes += usedBytes;
      return {
        ...m,
        usedBytes,
        messageCount: u?.messageCount || 0,
        foldersUsage: u?.folders || {},
      };
    });
  }
  (enrichedService as any).totalUsedBytes = totalUsedBytes;
  (enrichedService as any).planStorageMb = planStorageMb;

  return NextResponse.json({
    success: true,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    imapHost: cfg.imapHost,
    imapPort: cfg.imapPort,
    publicIp: cfg.publicIp,
    data: enrichedService,
  });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
    include: {
      mailboxes: { select: { email: true } },
      domains: { select: { domain: true } },
    },
  });

  if (!service) {
    return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  }

  for (const mb of service.mailboxes) {
    await deleteMailboxOnNode(mb.email).catch(() => {});
  }
  for (const dom of service.domains) {
    await deleteMailDomainOnNode(dom.domain).catch(() => {});
  }

  await prisma.emailMailbox.deleteMany({ where: { serviceId } });
  await prisma.emailDomain.deleteMany({
    where: { serviceId, domain: { not: DEFAULT_SHARED_MAIL_DOMAIN } },
  });
  await prisma.emailService.update({
    where: { id: serviceId },
    data: { status: 'TERMINATED', terminationDate: new Date() },
  });

  await settleServicePaygInvoices(prisma, {
    userId: user.id,
    serviceIdField: 'emailServiceId',
    serviceId,
    serviceName: service.name,
    type: 'EMAIL_SMTP',
  });

  if (user.email) {
    const { sendTerminationEmail } = await import('@/lib/email');
    sendTerminationEmail(
      user.email,
      user.name || 'Customer',
      service.planName || 'Email & SMTP',
      service.name,
      'Terminated by user from dashboard'
    ).catch((err) => console.error('[EMAIL_TERMINATION_EMAIL_ERROR]', err));
  }

  return NextResponse.json({ success: true });
}
