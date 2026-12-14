import { prisma } from '@/lib/prisma';
import { formatEmailStorageLabel } from '@/lib/email-service-plans';
import {
  generateInvoiceNumber,
  matchesServiceInvoice,
  type PaygServiceInvoiceType,
  type ServiceIdField,
} from '@/lib/payg-invoice';
import {
  loadActivePlanCatalogSnapshot,
  resolveNextCycleRates,
} from '@/lib/plan-rate-sync';

export const PAYG_CRON_CYCLE_MS = 30 * 24 * 60 * 60 * 1000;
const CYCLE_STALE_MS = 31 * 24 * 60 * 60 * 1000;

interface PaygServiceRotationSpec {
  modelKey:
    | 'databaseService'
    | 'appService'
    | 'appPlatformService'
    | 'objectStorageService'
    | 'emailService'
    | 'whatsAppService'
    | 'natVpsService';
  type: PaygServiceInvoiceType;
  serviceIdField: ServiceIdField;
  getExtraDetails: (svc: any) => Record<string, any>;
}

const PAYG_SERVICE_ROTATION_SPECS: PaygServiceRotationSpec[] = [
  {
    modelKey: 'databaseService',
    type: 'MANAGED_DATABASE',
    serviceIdField: 'databaseServiceId',
    getExtraDetails: (db) => ({
      dbType: db.type,
      version: db.version,
      planName: db.planName,
      cpuShares: db.cpuShares,
      memoryMb: db.memoryMb,
      storageGb: db.storageGb,
      billingMode: db.billingMode,
    }),
  },
  {
    modelKey: 'appService',
    type: 'MANAGED_APP',
    serviceIdField: 'appServiceId',
    getExtraDetails: (app) => ({
      appType: app.appType,
      planName: app.planName,
      cpuShares: app.cpuShares,
      memoryMb: app.memoryMb,
      storageGb: app.storageGb,
      billingMode: app.billingMode,
    }),
  },
  {
    modelKey: 'appPlatformService',
    type: 'APP_PLATFORM',
    serviceIdField: 'appPlatformServiceId',
    getExtraDetails: (app) => ({
      gitUrl: app.gitUrl,
      branch: app.branch,
      buildType: app.buildType,
      planName: app.planName,
      cpuShares: app.cpuShares,
      memoryMb: app.memoryMb,
      storageGb: app.storageGb,
      billingMode: app.billingMode,
    }),
  },
  {
    modelKey: 'objectStorageService',
    type: 'OBJECT_STORAGE',
    serviceIdField: 'objectStorageServiceId',
    getExtraDetails: (s3) => ({
      planName: s3.planName,
      storageGb: s3.storageGb,
      billingMode: s3.billingMode,
    }),
  },
  {
    modelKey: 'emailService',
    type: 'EMAIL_SMTP',
    serviceIdField: 'emailServiceId',
    getExtraDetails: (mailSvc) => ({
      planName: mailSvc.planName,
      storageGb: mailSvc.storageGb,
      storage: formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb),
      maxDomains: mailSvc.maxDomains,
      maxMailboxes: mailSvc.maxMailboxes,
      billingMode: mailSvc.billingMode,
    }),
  },
  {
    modelKey: 'whatsAppService',
    type: 'WHATSAPP_OTP',
    serviceIdField: 'whatsappServiceId',
    getExtraDetails: (waSvc) => ({
      planName: waSvc.planName,
      maxDevices: waSvc.maxDevices,
      dailySendLimit: waSvc.dailySendLimit,
      billingMode: waSvc.billingMode,
    }),
  },
  {
    modelKey: 'natVpsService',
    type: 'NAT_VPS',
    serviceIdField: 'natVpsServiceId',
    getExtraDetails: (nv) => ({
      planName: nv.planName,
      os: nv.osTemplate,
      cpuShares: nv.cpuShares,
      memoryMb: nv.memoryMb,
      storageGb: nv.storageGb,
      billingMode: nv.billingMode,
    }),
  },
];

/**
 * Rotates monthly PAYG_RUNNING invoices for all non-VPS PAYG services
 * (Managed Database, Managed App, App Platform, Object Storage, Email & SMTP,
 * WhatsApp OTP, NAT VPS) once their active PAYG_RUNNING invoice reaches `cycleMs`.
 *
 * Uses an atomic conditional `updateMany` on `PAYG_RUNNING` inside `$transaction`
 * so concurrent cron runs or user page loads cannot double-rotate or reset cost twice.
 */
export async function rotateServicePaygCycleInvoices(options?: {
  userId?: number;
  cycleMs?: number;
  now?: Date;
}): Promise<{ rotated: number }> {
  const now = options?.now ?? new Date();
  const cycleMs = options?.cycleMs ?? PAYG_CRON_CYCLE_MS;
  const userId = options?.userId;
  let rotated = 0;

  const runningInvoices = await prisma.invoice.findMany({
    where: {
      ...(userId !== undefined ? { userId } : {}),
      type: { in: PAYG_SERVICE_ROTATION_SPECS.map((s) => s.type) },
      OR: [{ reference: 'PAYG_RUNNING' }, { status: 'PAYG_RUNNING' }],
    },
    orderBy: { createdAt: 'desc' },
  });

  if (runningInvoices.length === 0) {
    return { rotated: 0 };
  }

  const cycleLabel = now.toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });

  const planCatalog = await loadActivePlanCatalogSnapshot();

  for (const spec of PAYG_SERVICE_ROTATION_SPECS) {
    const delegate = (prisma as any)[spec.modelKey];
    if (!delegate?.findMany) continue;

    const services = await delegate.findMany({
      where: {
        ...(userId !== undefined ? { userId } : {}),
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED'] },
        hourlyRate: { gt: 0 },
      },
    });

    for (const svc of services) {
      const matchingInvoices = runningInvoices.filter(
        (inv) =>
          inv.userId === svc.userId &&
          inv.type === spec.type &&
          matchesServiceInvoice(inv, spec.serviceIdField, svc.id, svc.name)
      );
      const latestRunning = matchingInvoices[0];
      if (!latestRunning) continue;

      if (now.getTime() - new Date(latestRunning.createdAt).getTime() < cycleMs) {
        continue;
      }

      const matchingIds = matchingInvoices.map((inv) => inv.id);
      const syncedRates = resolveNextCycleRates(planCatalog, spec.modelKey, svc);

      try {
        await prisma.$transaction(async (tx) => {
          const finalized = await tx.invoice.updateMany({
            where: {
              id: { in: matchingIds },
              userId: svc.userId,
              OR: [{ reference: 'PAYG_RUNNING' }, { status: 'PAYG_RUNNING' }],
            },
            data: {
              status: 'PAID',
              reference: 'PAYG_COMPLETED',
              paymentMethod: 'Account Balance',
            },
          });
          if (finalized.count === 0) return;

          await (tx as any)[spec.modelKey].update({
            where: { id: svc.id },
            data: {
              accumulatedCost: 0,
              ...(syncedRates
                ? {
                    monthlyPrice: syncedRates.monthlyPrice,
                    hourlyRate: syncedRates.hourlyRate,
                  }
                : {}),
            },
          });

          const invoiceNumber = generateInvoiceNumber('INV-PAYG');
          await tx.invoice.create({
            data: {
              invoiceNumber,
              merchantOrderId: invoiceNumber,
              userId: svc.userId,
              amount: 0,
              status: 'PAID',
              paymentMethod: 'Account Balance',
              type: spec.type,
              paidAt: now,
              reference: 'PAYG_RUNNING',
              details: JSON.stringify({
                [spec.serviceIdField]: svc.id,
                name: svc.name,
                ...spec.getExtraDetails(svc),
                ...(syncedRates
                  ? {
                      syncedMonthlyPrice: syncedRates.monthlyPrice,
                      syncedHourlyRate: syncedRates.hourlyRate,
                    }
                  : {}),
                type: 'PAYG_MONTHLY_CYCLE',
                cycle: cycleLabel,
              }),
            },
          });
          rotated++;
        });
      } catch (err) {
        console.warn(`[PAYG Cycle] Failed to rotate ${spec.type} #${svc.id}:`, err);
      }
    }
  }

  return { rotated };
}

/**
 * Self-heal for PAYG VPS whose monthly running invoice was never
 * rotated (e.g. a missed billing cron). Safe to call repeatedly / concurrently:
 *
 * - Rotation only happens when the running invoice is older than 31 days, so it never
 *   double-rotates a cycle the billing cron already handles via `expiresAt`.
 * - The old invoice is finalized with a conditional `updateMany`; if another request already
 *   rotated it (count === 0) nothing new is created, preventing duplicate invoices.
 * - The new running invoice starts at 0 (the previous month's usage stays on the completed
 *   invoice; hourly billing increments the new one).
 */
export async function healPaygCycleInvoicesForUser(userId: number) {
  const now = new Date();
  let healed = 0;

  // 1. Standardize any legacy invoice numbers for this user (e.g. INV-1792973371884-103-VPS-PAYG -> INV-PAYG-1792973371884-103)
  try {
    const { standardizeInvoiceNumber } = await import('@/lib/invoice-standardizer');
    const legacyInvoices = await prisma.invoice.findMany({
      where: {
        userId,
        OR: [
          { invoiceNumber: { endsWith: '-VPS-PAYG' } },
          { invoiceNumber: { endsWith: '-PAYG' } },
          { merchantOrderId: { endsWith: '-VPS-PAYG' } },
          { merchantOrderId: { endsWith: '-PAYG' } }
        ]
      },
      select: { id: true, invoiceNumber: true, merchantOrderId: true }
    });

    for (const inv of legacyInvoices) {
      if (inv.invoiceNumber.startsWith('INV-PAYG-') && (!inv.merchantOrderId || inv.merchantOrderId.startsWith('INV-PAYG-'))) {
        continue;
      }
      const newInvoiceNumber = standardizeInvoiceNumber(inv.invoiceNumber);
      const newMerchantOrderId = inv.merchantOrderId ? standardizeInvoiceNumber(inv.merchantOrderId) : newInvoiceNumber;
      if (newInvoiceNumber !== inv.invoiceNumber || newMerchantOrderId !== inv.merchantOrderId) {
        await prisma.invoice.update({
          where: { id: inv.id },
          data: { invoiceNumber: newInvoiceNumber, merchantOrderId: newMerchantOrderId }
        });
      }
    }
  } catch (err) {
    console.warn('[PAYG Heal] Failed to normalize user legacy invoices:', err);
  }

  const vpsList = await prisma.vpsService.findMany({
    where: {
      userId,
      status: { in: ['RUNNING', 'STOPPED'] },
      hourlyRate: { gt: 0 }
    },
    include: {
      invoices: {
        where: { reference: 'PAYG_RUNNING', type: 'VPS' },
        orderBy: { createdAt: 'desc' },
        take: 1
      }
    }
  });

  for (const vps of vpsList) {
    const runningInvoice = vps.invoices[0];
    if (!runningInvoice) continue; // hourly billing creates one on the next charge
    if (now.getTime() - new Date(runningInvoice.createdAt).getTime() < CYCLE_STALE_MS) continue;

    try {
      await prisma.$transaction(async (tx) => {
        const finalized = await tx.invoice.updateMany({
          where: { id: runningInvoice.id, reference: 'PAYG_RUNNING' },
          data: { reference: 'PAYG_COMPLETED' }
        });
        if (finalized.count === 0) return; // already rotated by a concurrent request / cron

        const newExpires = new Date(vps.expiresAt || now);
        if (newExpires < now) {
          newExpires.setTime(now.getTime());
          newExpires.setMonth(newExpires.getMonth() + 1);
        }

        await tx.vpsService.update({
          where: { id: vps.id },
          data: { expiresAt: newExpires, accumulatedCost: 0 }
        });

        const timestamp = Date.now().toString();
        const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
        const invoiceNumber = `INV-PAYG-${timestamp}-${random}`;
        const cycleLabel = now.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });

        const attachedIps = await tx.reservedIp.findMany({
          where: { vpsId: vps.id, isAttached: true }
        });
        const syncedIpCosts: Record<number, number> = {};
        for (const ip of attachedIps) {
          syncedIpCosts[ip.id] = ip.accumulatedCost;
        }

        await tx.invoice.create({
          data: {
            invoiceNumber,
            userId,
            vpsServiceId: vps.id,
            amount: 0,
            status: 'PAID',
            paymentMethod: 'Account Balance',
            merchantOrderId: invoiceNumber,
            type: 'VPS',
            paidAt: now,
            reference: 'PAYG_RUNNING',
            details: JSON.stringify({
              type: 'PAYG_MONTHLY_CYCLE',
              cycle: cycleLabel,
              hostname: vps.hostname,
              _syncedReservedIpCosts: syncedIpCosts
            })
          }
        });
        healed++;
      });
    } catch (err) {
      console.warn(`[PAYG Heal] Failed to rotate cycle invoice for VPS ${vps.id}:`, err);
    }
  }

  try {
    const serviceResult = await rotateServicePaygCycleInvoices({
      userId,
      cycleMs: CYCLE_STALE_MS,
      now,
    });
    healed += serviceResult.rotated;
  } catch (err) {
    console.warn(`[PAYG Heal] Failed to rotate non-VPS PAYG service invoices for user ${userId}:`, err);
  }

  return { healed };
}
