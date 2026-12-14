import { prisma } from '@/lib/prisma';
import { decryptDeterministic } from '@/lib/encryption';
import { generateInvoiceNumber, type PaygServiceInvoiceType, type ServiceIdField } from '@/lib/payg-invoice';
import { formatEmailStorageLabel } from '@/lib/email-service-plans';
import {
  sendAdminServiceSuspendedEmail,
  sendAppSuspendedGracePeriodEmail,
  sendCustomerPaymentSuccessEmail,
  sendDatabaseSuspendedGracePeriodEmail,
  sendPaygSuspendedEmail,
} from '@/lib/email';

export const MONTHLY_CYCLE_MS = 30 * 24 * 60 * 60 * 1000;
const GRACE_PERIOD_MS = 3 * 24 * 60 * 60 * 1000;

interface MonthlyServiceAdapter {
  label: string;
  modelKey:
    | 'databaseService'
    | 'appService'
    | 'appPlatformService'
    | 'objectStorageService'
    | 'emailService'
    | 'whatsAppService'
    | 'natVpsService';
  invoiceType: PaygServiceInvoiceType;
  serviceIdField: ServiceIdField;
  buildDetails: (svc: any) => Record<string, any>;
  stopInfrastructure: (svc: any) => Promise<void>;
  notifySuspended: (svc: any, graceDeadline: Date) => Promise<void>;
}

const ADAPTERS: MonthlyServiceAdapter[] = [
  {
    label: 'Managed Database',
    modelKey: 'databaseService',
    invoiceType: 'MANAGED_DATABASE',
    serviceIdField: 'databaseServiceId',
    buildDetails: (db) => ({
      dbType: db.type,
      version: db.version,
      planName: db.planName,
      cpuShares: db.cpuShares,
      memoryMb: db.memoryMb,
      storageGb: db.storageGb,
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (db) => {
      const { stopDatabase } = await import('@/lib/k8s-database');
      await stopDatabase(db.id, db.k8sNamespace || 'managed-db');
    },
    notifySuspended: async (db, graceDeadline) => {
      const email = decryptDeterministic(db.user.email) || db.user.email;
      const name = decryptDeterministic(db.user.name) || db.user.name;
      await sendDatabaseSuspendedGracePeriodEmail({
        email,
        userName: name,
        dbName: db.name,
        dbType: `${db.type} ${db.version}`,
        terminationDate: graceDeadline,
        hourlyRate: db.hourlyRate || 0,
        reason: 'Insufficient balance for monthly database renewal',
      });
      await sendAdminServiceSuspendedEmail(name, email, db.name, 'Managed Database').catch(() => {});
    },
  },
  {
    label: 'Managed Application',
    modelKey: 'appService',
    invoiceType: 'MANAGED_APP',
    serviceIdField: 'appServiceId',
    buildDetails: (app) => ({
      appType: app.appType,
      planName: app.planName,
      cpuShares: app.cpuShares,
      memoryMb: app.memoryMb,
      storageGb: app.storageGb,
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (app) => {
      const { stopAppService } = await import('@/lib/k8s-app');
      await stopAppService(app);
    },
    notifySuspended: async (app, graceDeadline) => {
      const email = decryptDeterministic(app.user.email) || app.user.email;
      const name = decryptDeterministic(app.user.name) || app.user.name;
      await sendAppSuspendedGracePeriodEmail({
        email,
        userName: name,
        appName: app.name,
        appType: app.appType,
        terminationDate: graceDeadline,
        hourlyRate: app.hourlyRate || 0,
        reason: 'Insufficient balance for monthly application renewal',
      });
      await sendAdminServiceSuspendedEmail(name, email, app.name, 'Managed Application').catch(() => {});
    },
  },
  {
    label: 'App Platform',
    modelKey: 'appPlatformService',
    invoiceType: 'APP_PLATFORM',
    serviceIdField: 'appPlatformServiceId',
    buildDetails: (app) => ({
      gitUrl: app.gitUrl,
      branch: app.branch,
      buildType: app.buildType,
      planName: app.planName,
      cpuShares: app.cpuShares,
      memoryMb: app.memoryMb,
      storageGb: app.storageGb,
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (app) => {
      const { scaleAppPlatform } = await import('@/lib/k8s-app-platform');
      await scaleAppPlatform(app, 0);
    },
    notifySuspended: async (app, graceDeadline) => {
      const email = decryptDeterministic(app.user.email) || app.user.email;
      const name = decryptDeterministic(app.user.name) || app.user.name;
      await sendAppSuspendedGracePeriodEmail({
        email,
        userName: name,
        appName: app.name,
        appType: 'App Platform',
        terminationDate: graceDeadline,
        hourlyRate: app.hourlyRate || 0,
        reason: 'Insufficient balance for monthly App Platform renewal',
      });
      await sendAdminServiceSuspendedEmail(name, email, app.name, 'App Platform').catch(() => {});
    },
  },
  {
    label: 'Object Storage',
    modelKey: 'objectStorageService',
    invoiceType: 'OBJECT_STORAGE',
    serviceIdField: 'objectStorageServiceId',
    buildDetails: (obj) => ({
      planName: obj.planName,
      storageGb: obj.storageGb,
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (obj) => {
      const { suspendObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
      await suspendObjectStorageInfrastructure(obj.id);
    },
    notifySuspended: async (obj, graceDeadline) => {
      const email = decryptDeterministic(obj.user.email) || obj.user.email;
      const name = decryptDeterministic(obj.user.name) || obj.user.name;
      await sendAppSuspendedGracePeriodEmail({
        email,
        userName: name,
        appName: obj.name,
        appType: `Object Storage (${obj.storageGb} GB)`,
        terminationDate: graceDeadline,
        hourlyRate: obj.hourlyRate || 0,
        reason: 'Insufficient balance for monthly Object Storage renewal',
      });
      await sendAdminServiceSuspendedEmail(name, email, obj.name, 'Object Storage').catch(() => {});
    },
  },
  {
    label: 'Email & SMTP Relay',
    modelKey: 'emailService',
    invoiceType: 'EMAIL_SMTP',
    serviceIdField: 'emailServiceId',
    buildDetails: (mailSvc) => ({
      planName: mailSvc.planName,
      storageGb: mailSvc.storageGb,
      storage: formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb),
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (mailSvc) => {
      const mailboxes = await prisma.emailMailbox.findMany({
        where: { serviceId: mailSvc.id },
        select: { email: true },
      });
      const { setMailboxSuspendedOnNode } = await import('@/lib/kumo-mail');
      for (const mb of mailboxes) {
        await setMailboxSuspendedOnNode(mb.email, true).catch(() => {});
      }
      await prisma.emailMailbox.updateMany({
        where: { serviceId: mailSvc.id },
        data: { isSuspended: true },
      });
    },
    notifySuspended: async (mailSvc) => {
      const email = decryptDeterministic(mailSvc.user.email) || mailSvc.user.email;
      const name = decryptDeterministic(mailSvc.user.name) || mailSvc.user.name;
      await sendPaygSuspendedEmail(
        email,
        name,
        `${mailSvc.name} (${mailSvc.planName})`,
        'Insufficient balance for monthly renewal billing'
      );
      await sendAdminServiceSuspendedEmail(name, email, mailSvc.name, 'Email & SMTP Relay').catch(() => {});
    },
  },
  {
    label: 'WhatsApp OTP Gateway',
    modelKey: 'whatsAppService',
    invoiceType: 'WHATSAPP_OTP',
    serviceIdField: 'whatsappServiceId',
    buildDetails: (waSvc) => ({
      planName: waSvc.planName,
      maxDevices: waSvc.maxDevices,
      dailySendLimit: waSvc.dailySendLimit,
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (waSvc) => {
      const sessions = await prisma.whatsAppSession.findMany({
        where: { serviceId: waSvc.id },
        select: { sessionKey: true },
      });
      const { pauseWaSessionOnNode } = await import('@/lib/wa-gateway');
      for (const sess of sessions) {
        await pauseWaSessionOnNode(sess.sessionKey).catch(() => {});
      }
      await prisma.whatsAppSession.updateMany({
        where: { serviceId: waSvc.id, status: 'CONNECTED' },
        data: { status: 'PAUSED' },
      });
    },
    notifySuspended: async (waSvc) => {
      const email = decryptDeterministic(waSvc.user.email) || waSvc.user.email;
      const name = decryptDeterministic(waSvc.user.name) || waSvc.user.name;
      await sendPaygSuspendedEmail(
        email,
        name,
        `${waSvc.name} (${waSvc.planName})`,
        'Insufficient balance for monthly WhatsApp Gateway renewal'
      );
      await sendAdminServiceSuspendedEmail(name, email, waSvc.name, 'WhatsApp OTP Gateway').catch(() => {});
    },
  },
  {
    label: 'NAT VPS',
    modelKey: 'natVpsService',
    invoiceType: 'NAT_VPS',
    serviceIdField: 'natVpsServiceId',
    buildDetails: (nv) => ({
      planName: nv.planName,
      os: nv.osTemplate,
      cpuShares: nv.cpuShares,
      memoryMb: nv.memoryMb,
      storageGb: nv.storageGb,
      bandwidthMbps: nv.bandwidthMbps,
      billingMode: 'MONTHLY',
    }),
    stopInfrastructure: async (nv) => {
      const { scaleNatVpsDeployment } = await import('@/lib/k8s-nat-vps');
      await scaleNatVpsDeployment(nv, 0);
      const { recordNatVpsLog } = await import('@/lib/nat-vps-log');
      await recordNatVpsLog({
        natVpsId: nv.id,
        action: 'SUSPEND',
        actor: 'SYSTEM',
        detail: 'Suspended due to insufficient balance for monthly renewal (3-day grace period).',
      }).catch(() => {});
    },
    notifySuspended: async (nv, graceDeadline) => {
      const email = decryptDeterministic(nv.user.email) || nv.user.email;
      const name = decryptDeterministic(nv.user.name) || nv.user.name;
      await sendAppSuspendedGracePeriodEmail({
        email,
        userName: name,
        appName: nv.name,
        appType: `NAT VPS (${nv.osTemplate})`,
        terminationDate: graceDeadline,
        hourlyRate: nv.hourlyRate || 0,
        reason: 'Insufficient balance for monthly NAT VPS renewal billing',
      });
      await sendAdminServiceSuspendedEmail(name, email, nv.name, 'NAT VPS').catch(() => {});
    },
  },
];

export function resolveMonthlyRenewalDueDate(svc: {
  lastBilledAt?: Date | string | null;
  createdAt: Date | string;
  terminationDate?: Date | string | null;
}): Date {
  const anchor = new Date(svc.lastBilledAt ?? svc.createdAt);
  if (svc.terminationDate) {
    const term = new Date(svc.terminationDate);
    if (!Number.isNaN(term.getTime()) && term.getTime() > anchor.getTime()) {
      return term;
    }
  }
  return new Date(anchor.getTime() + MONTHLY_CYCLE_MS);
}

/**
 * Processes 30-day MONTHLY renewals for all K8s/SaaS services (Managed DB, Managed Apps,
 * App Platform, Object Storage, Email/SMTP, WhatsApp Gateway, NAT VPS).
 * - Preserves already-paid active cycles (`now < dueAt`).
 * - Charges `monthlyPrice` atomically when due and extends `terminationDate` + 30 days.
 * - Suspends with 3-day grace period and stops physical workload when balance is insufficient.
 */
export async function processMonthlyServiceRenewals(now: Date = new Date()): Promise<{
  renewed: number;
  suspended: number;
  invoicesGenerated: number;
}> {
  let renewed = 0;
  let suspended = 0;
  let invoicesGenerated = 0;

  for (const adapter of ADAPTERS) {
    const delegate = (prisma as any)[adapter.modelKey];
    if (!delegate?.findMany) continue;

    const candidates: any[] = await delegate.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        billingMode: 'MONTHLY',
        monthlyPrice: { gt: 0 },
      },
      include: { user: true },
    });

    for (const svc of candidates) {
      const dueAt = resolveMonthlyRenewalDueDate(svc);
      if (now.getTime() < dueAt.getTime()) {
        continue;
      }

      const nextExpiry = new Date(now.getTime() + MONTHLY_CYCLE_MS);
      const graceDeadline = new Date(now.getTime() + GRACE_PERIOD_MS);
      let invoiceNumber = '';
      let outcome: 'RENEWED' | 'INSUFFICIENT' | 'SKIP' = 'SKIP';

      try {
        outcome = await prisma.$transaction(async (tx): Promise<'RENEWED' | 'INSUFFICIENT' | 'SKIP'> => {
          await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${svc.userId} FOR UPDATE`;

          const txDelegate = (tx as any)[adapter.modelKey];
          const fresh = await txDelegate.findUnique({ where: { id: svc.id } });
          if (
            !fresh ||
            fresh.billingMode !== 'MONTHLY' ||
            !['RUNNING', 'STOPPED'].includes(fresh.status) ||
            fresh.monthlyPrice <= 0
          ) {
            return 'SKIP';
          }

          const freshDueAt = resolveMonthlyRenewalDueDate(fresh);
          if (now.getTime() < freshDueAt.getTime()) {
            return 'SKIP';
          }

          const cost = fresh.monthlyPrice;
          const debited = await tx.user.updateMany({
            where: { id: fresh.userId, balance: { gte: cost } },
            data: { balance: { decrement: cost } },
          });

          if (debited.count === 0) {
            await txDelegate.update({
              where: { id: fresh.id },
              data: {
                status: 'SUSPENDED',
                suspendReason: 'Insufficient balance for monthly renewal billing.',
                terminationDate: graceDeadline,
              },
            });
            return 'INSUFFICIENT';
          }

          const updatedCount = await txDelegate.updateMany({
            where: {
              id: fresh.id,
              status: fresh.status,
              lastBilledAt: fresh.lastBilledAt,
            },
            data: {
              lastBilledAt: now,
              terminationDate: nextExpiry,
              accumulatedCost: { increment: cost },
            },
          });
          if (updatedCount.count === 0) {
            throw new Error('CONCURRENT_RENEWAL');
          }

          invoiceNumber = generateInvoiceNumber('INV-REN');
          await tx.invoice.create({
            data: {
              invoiceNumber,
              merchantOrderId: invoiceNumber,
              userId: fresh.userId,
              amount: cost,
              status: 'PAID',
              paymentMethod: 'Account Balance',
              type: adapter.invoiceType,
              reference: 'MONTHLY_PAID',
              paidAt: now,
              details: JSON.stringify({
                [adapter.serviceIdField]: fresh.id,
                name: fresh.name,
                renewal: true,
                ...adapter.buildDetails(fresh),
              }),
            },
          });

          return 'RENEWED';
        });
      } catch (err: any) {
        if (err?.message === 'CONCURRENT_RENEWAL') continue;
        console.error(`[MonthlyRenewal] Failed processing ${adapter.modelKey}#${svc.id}:`, err);
        continue;
      }

      if (outcome === 'RENEWED') {
        renewed++;
        invoicesGenerated++;
        const email = decryptDeterministic(svc.user?.email) || svc.user?.email;
        const name = decryptDeterministic(svc.user?.name) || svc.user?.name || 'Customer';
        if (email) {
          sendCustomerPaymentSuccessEmail({
            toEmail: email,
            customerName: name,
            type: 'SUBSCRIPTION',
            planName: svc.planName || svc.name,
            serviceName: `${adapter.label} (${svc.name})`,
            amount: svc.monthlyPrice,
            invoiceNumber,
            expiresAt: nextExpiry,
          }).catch(() => {});
        }
      } else if (outcome === 'INSUFFICIENT') {
        suspended++;
        await adapter.stopInfrastructure(svc).catch((stopErr) => {
          console.error(`[MonthlyRenewal] Failed stopping ${adapter.modelKey}#${svc.id}:`, stopErr);
        });
        await adapter.notifySuspended(svc, graceDeadline).catch((mailErr) => {
          console.error(`[MonthlyRenewal] Failed notifying ${adapter.modelKey}#${svc.id}:`, mailErr);
        });
      }
    }
  }

  return { renewed, suspended, invoicesGenerated };
}
