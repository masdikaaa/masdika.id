import { prisma } from '@/lib/prisma';
import { decryptDeterministic } from '@/lib/encryption';
import { sendReactivatedEmail, sendAdminServiceReactivatedEmail } from '@/lib/email';
import { formatEmailStorageLabel } from '@/lib/email-service-plans';
import {
  generateInvoiceNumber,
  upsertPaygRunningInvoice,
  type PaygServiceInvoiceType,
  type ServiceIdField,
} from '@/lib/payg-invoice';

const MONTHLY_CYCLE_MS = 30 * 24 * 60 * 60 * 1000;

function resolveReactivationTerms(
  svc: { billingMode?: string | null; monthlyPrice?: number | null; hourlyRate?: number | null },
  fallbackHourly: number
) {
  const isMonthly = String(svc.billingMode || '').toUpperCase() === 'MONTHLY';
  const hourly = svc.hourlyRate && svc.hourlyRate > 0 ? svc.hourlyRate : fallbackHourly;
  const charge = isMonthly
    ? (svc.monthlyPrice && svc.monthlyPrice > 0 ? svc.monthlyPrice : hourly * 720)
    : hourly;
  const nextTerminationDate = isMonthly ? new Date(Date.now() + MONTHLY_CYCLE_MS) : null;
  return { isMonthly, charge, nextTerminationDate };
}

async function createMonthlyReactivationInvoice(
  tx: any,
  params: {
    userId: number;
    type: PaygServiceInvoiceType;
    serviceIdField: ServiceIdField;
    serviceId: number;
    amount: number;
    serviceName: string;
    extraDetails?: Record<string, any>;
  }
) {
  if (!tx?.invoice?.create) return;
  const invoiceNumber = generateInvoiceNumber('INV-REN');
  await tx.invoice.create({
    data: {
      invoiceNumber,
      merchantOrderId: invoiceNumber,
      userId: params.userId,
      amount: params.amount,
      status: 'PAID',
      paymentMethod: 'Account Balance',
      type: params.type,
      reference: 'MONTHLY_PAID',
      paidAt: new Date(),
      details: JSON.stringify({
        [params.serviceIdField]: params.serviceId,
        name: params.serviceName,
        renewal: true,
        billingMode: 'MONTHLY',
        ...(params.extraDetails || {}),
      }),
    },
  });
}

function generateOrderId(prefix: string = 'INV') {
  const timestamp = Date.now().toString();
  const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
  return `${prefix}-${timestamp}-${random}`;
}

async function startProxmoxVmSafely(node: string, vmid: number | null | undefined) {
  if (!vmid) return;
  try {
    const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
    if (server) {
      const { ProxmoxClient } = await import('@/lib/proxmox');
      const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
      await proxmox.startVm(node, vmid);
    }
  } catch (err) {
    console.error(`[Auto-Unsuspend] Failed to start Proxmox VM ${vmid} on node ${node}:`, err);
  }
}

/**
 * Only services suspended by the billing system (insufficient balance / expired cycle)
 * may be auto-reactivated. Suspensions made by an administrator (abuse, manual, resource
 * finding, [ABUSE_LOCKED], etc.) must NEVER be reversed automatically.
 */
export function isBillingSuspension(reason: string | null | undefined): boolean {
  if (!reason) return false;
  const r = reason.toLowerCase();
  if (
    r.includes('[abuse_locked]') ||
    r.includes('administrator') ||
    r.includes('abuse') ||
    r.includes('resource limit') ||
    r.includes('cpu usage >=') ||
    r.includes('ram usage >=') ||
    r.includes('memory usage >=') ||
    r.includes('upgrade to a higher plan') ||
    r.includes('upgrade your plan')
  ) {
    return false;
  }
  return (
    r.includes('insufficient balance') ||
    r.includes('auto-renew disabled') ||
    r.includes('billing failed') ||
    r.includes('expired due to insufficient balance')
  );
}

/**
 * Attempts to unsuspend a VPS service if its autoRenew is enabled and user has sufficient balance.
 */
export async function attemptAutoUnsuspendVps(vpsId: number) {
  try {
    const vps = await prisma.vpsService.findUnique({
      where: { id: vpsId },
      include: {
        user: true,
        invoices: {
          where: { reference: 'PAYG_RUNNING', type: 'VPS' },
          orderBy: { createdAt: 'desc' },
          take: 1
        }
      }
    });

    if (!vps) {
      return { success: false, message: 'VPS not found' };
    }

    if (vps.status !== 'SUSPENDED') {
      return { success: true, unsuspended: false, message: 'VPS is already active' };
    }

    if (!isBillingSuspension(vps.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION', message: 'VPS was suspended for a non-billing reason' };
    }

    const hourlyRate = vps.hourlyRate || 0;
    const user = vps.user;
    const hasSufficientBalance = vps.isReseller
      ? user.balance >= (hourlyRate * 730)
      : (user.balance >= hourlyRate && user.balance > 0);

    if (!vps.autoRenew && !hasSufficientBalance) {
      return { success: false, unsuspended: false, reason: 'AUTORENEW_DISABLED', message: 'Auto-renew is disabled and balance is insufficient' };
    }

    const now = new Date();

    if (vps.isReseller) {
      const monthlyCost = (vps.hourlyRate || 0) * 730;
      if (monthlyCost > 0 && user.balance < monthlyCost) {
        return {
          success: false,
          unsuspended: false,
          reason: 'INSUFFICIENT_BALANCE',
          requiredBalance: monthlyCost,
          currentBalance: user.balance,
          message: 'Insufficient balance for Reseller VPS renewal'
        };
      }

      await prisma.$transaction(async (tx) => {
        const newExpires = new Date(now);
        newExpires.setMonth(newExpires.getMonth() + 1);

        // Atomically claim SUSPENDED -> RUNNING transition first to prevent concurrent double-deduction
        const lockedVps = await tx.vpsService.updateMany({
          where: { id: vps.id, status: 'SUSPENDED' },
          data: {
            status: 'RUNNING',
            suspendReason: null,
            terminationDate: null,
            expiresAt: newExpires,
            accumulatedCost: 0
          }
        });
        if (lockedVps.count === 0) {
          throw new Error('ALREADY_UNSUSPENDED');
        }

        if (monthlyCost > 0) {
          const updateResult = await tx.user.updateMany({
            where: { id: user.id, balance: { gte: monthlyCost } },
            data: { balance: { decrement: monthlyCost } }
          });
          if (updateResult.count === 0) {
            throw new Error('INSUFFICIENT_BALANCE');
          }
        }

        const runningInvoice = vps.invoices[0];
        if (runningInvoice) {
          await tx.invoice.update({
            where: { id: runningInvoice.id },
            data: { reference: 'PAYG_COMPLETED' }
          });
        }

        const merchantOrderId = generateOrderId('INV-PAYG');
        await tx.invoice.create({
          data: {
            invoiceNumber: merchantOrderId,
            userId: user.id,
            vpsServiceId: vps.id,
            amount: monthlyCost,
            status: 'PAID',
            paymentMethod: 'Account Balance',
            merchantOrderId,
            type: 'VPS',
            paidAt: new Date(),
            reference: 'PAYG_RUNNING',
            details: JSON.stringify({ type: 'PAYG_MONTHLY_CYCLE_UNSUSPEND', isReseller: true })
          }
        });
      });
    } else {
      // Regular PAYG VPS — charge 1st hour upfront on unsuspend to prevent free inter-cron bounce
      const hourlyRate = Math.max(0, vps.hourlyRate || 0);
      const minRequired = Math.max(hourlyRate, 1);
      if (user.balance < minRequired) {
        return {
          success: false,
          unsuspended: false,
          reason: 'INSUFFICIENT_BALANCE',
          requiredBalance: minRequired,
          currentBalance: user.balance,
          message: 'Insufficient balance for Pay as You Go billing'
        };
      }

      await prisma.$transaction(async (tx) => {
        const isCycleExpired = !vps.expiresAt || new Date(vps.expiresAt) <= now;

        if (isCycleExpired) {
          const newExpires = new Date(now);
          newExpires.setMonth(newExpires.getMonth() + 1);

          const lockedVps = await tx.vpsService.updateMany({
            where: { id: vps.id, status: 'SUSPENDED' },
            data: {
              status: 'RUNNING',
              suspendReason: null,
              terminationDate: null,
              expiresAt: newExpires,
              accumulatedCost: hourlyRate,
              autoRenew: true
            }
          });
          if (lockedVps.count === 0) {
            throw new Error('ALREADY_UNSUSPENDED');
          }

          if (hourlyRate > 0) {
            const deduct = await tx.user.updateMany({
              where: { id: user.id, balance: { gte: hourlyRate } },
              data: { balance: { decrement: hourlyRate } }
            });
            if (deduct.count === 0) {
              throw new Error('INSUFFICIENT_BALANCE');
            }
          }

          const runningInvoice = vps.invoices[0];
          if (runningInvoice) {
            await tx.invoice.update({
              where: { id: runningInvoice.id },
              data: { reference: 'PAYG_COMPLETED' }
            });
          }

          const merchantOrderId = generateOrderId('INV-PAYG');
          await tx.invoice.create({
            data: {
              invoiceNumber: merchantOrderId,
              userId: user.id,
              vpsServiceId: vps.id,
              amount: hourlyRate,
              status: 'PAID',
              paymentMethod: 'Account Balance',
              merchantOrderId,
              type: 'VPS',
              paidAt: new Date(),
              reference: 'PAYG_RUNNING',
              details: JSON.stringify({ type: 'PAYG_MONTHLY_CYCLE_UNSUSPEND', isReseller: false })
            }
          });
        } else {
          // Mid-cycle reactivated: lock SUSPENDED -> RUNNING and deduct 1 hour upfront
          const lockedVps = await tx.vpsService.updateMany({
            where: { id: vps.id, status: 'SUSPENDED' },
            data: {
              status: 'RUNNING',
              suspendReason: null,
              terminationDate: null,
              autoRenew: true,
              ...(hourlyRate > 0 ? { accumulatedCost: { increment: hourlyRate } } : {})
            }
          });
          if (lockedVps.count === 0) {
            throw new Error('ALREADY_UNSUSPENDED');
          }

          if (hourlyRate > 0) {
            const deduct = await tx.user.updateMany({
              where: { id: user.id, balance: { gte: hourlyRate } },
              data: { balance: { decrement: hourlyRate } }
            });
            if (deduct.count === 0) {
              throw new Error('INSUFFICIENT_BALANCE');
            }

            const runningInvoice = vps.invoices[0];
            if (runningInvoice) {
              await tx.invoice.update({
                where: { id: runningInvoice.id },
                data: { amount: { increment: hourlyRate } }
              });
            }
          }
        }
      });
    }

    // Start VM in Proxmox
    await startProxmoxVmSafely(vps.node, vps.vmid);

    // Send notifications
    const email = decryptDeterministic(user.email) || user.email;
    const name = decryptDeterministic(user.name) || user.name;
    if (email) {
      sendReactivatedEmail(email, name, vps.hostname || 'VPS Server', 'VPS').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, vps.hostname || 'VPS Server', 'VPS').catch(console.error);
    }

    return {
      success: true,
      unsuspended: true,
      message: 'VPS unsuspend successfully'
    };
  } catch (err: any) {
    console.error(`[Auto-Unsuspend] Error unsuspending VPS ${vpsId}:`, err);
    if (err.message === 'ALREADY_UNSUSPENDED') {
      return { success: true, unsuspended: false, message: 'VPS was already unsuspended concurrently' };
    }
    if (err.message === 'INSUFFICIENT_BALANCE') {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE', message: 'Insufficient balance' };
    }
    return { success: false, unsuspended: false, message: err.message || 'Error unsuspending VPS' };
  }
}

/**
 * Attempts to unsuspend a Subscription (File CDN, API Hub, etc.)
 */
export async function attemptAutoUnsuspendSubscription(subscriptionId: number) {
  try {
    const sub = await prisma.subscription.findUnique({
      where: { id: subscriptionId },
      include: {
        user: true,
        plan: true,
        invoices: {
          where: { status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
          take: 1
        }
      }
    });

    if (!sub) {
      return { success: false, message: 'Subscription not found' };
    }

    if (sub.status !== 'SUSPENDED') {
      return { success: true, unsuspended: false, message: 'Subscription is already active' };
    }

    if (!isBillingSuspension(sub.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION', message: 'Subscription was suspended for a non-billing reason' };
    }

    if (!sub.autoRenew) {
      return { success: false, unsuspended: false, reason: 'AUTORENEW_DISABLED', message: 'Auto-renew is disabled for this subscription' };
    }

    const now = new Date();
    const user = sub.user;
    const isHourly = sub.cycle === 'HOURLY';
    const requiredAmount = isHourly
      ? (sub.lockedHourlyPrice || sub.plan.hourlyPrice || 0)
      : (sub.lockedPrice || sub.plan.price || 0);

    if (user.balance < requiredAmount) {
      return {
        success: false,
        unsuspended: false,
        reason: 'INSUFFICIENT_BALANCE',
        requiredBalance: requiredAmount,
        currentBalance: user.balance,
        message: 'Insufficient balance for subscription renewal'
      };
    }

    await prisma.$transaction(async (tx) => {
      const newExpires = new Date(sub.expiresAt || now);
      if (newExpires < now) newExpires.setTime(now.getTime());
      if (isHourly) {
        newExpires.setTime(newExpires.getTime() + 60 * 60 * 1000);
      } else {
        newExpires.setMonth(newExpires.getMonth() + 1);
      }

      const lockedSub = await tx.subscription.updateMany({
        where: { id: sub.id, status: 'SUSPENDED' },
        data: {
          status: 'ACTIVE',
          suspendReason: null,
          terminationDate: null,
          expiresAt: newExpires
        }
      });
      if (lockedSub.count === 0) {
        throw new Error('ALREADY_UNSUSPENDED');
      }

      if (sub.plan?.service === 'CDN') {
        await tx.cdnApiKey.updateMany({
          where: { subscriptionId: sub.id },
          data: { isActive: true },
        });
      }

      if (requiredAmount > 0) {
        const updateResult = await tx.user.updateMany({
          where: { id: user.id, balance: { gte: requiredAmount } },
          data: { balance: { decrement: requiredAmount } }
        });
        if (updateResult.count === 0) {
          throw new Error('INSUFFICIENT_BALANCE');
        }
      }

      // Finalize pending invoice if one exists, otherwise create a new paid invoice
      const pendingInvoice = sub.invoices[0];
      if (pendingInvoice) {
        await tx.invoice.update({
          where: { id: pendingInvoice.id },
          data: {
            status: 'PAID',
            paymentMethod: 'Account Balance',
            paidAt: new Date(),
            amount: requiredAmount
          }
        });
      } else {
        const merchantOrderId = generateOrderId(isHourly ? 'INV-PAYG' : 'INV');
        await tx.invoice.create({
          data: {
            invoiceNumber: merchantOrderId,
            userId: user.id,
            subscriptionId: sub.id,
            amount: requiredAmount,
            status: 'PAID',
            paymentMethod: 'Account Balance',
            merchantOrderId,
            type: 'SUBSCRIPTION',
            paidAt: new Date(),
            reference: isHourly ? 'PAYG_RUNNING' : undefined
          }
        });
      }
    });

    // Send notifications
    const email = decryptDeterministic(user.email) || user.email;
    const name = decryptDeterministic(user.name) || user.name;
    if (email) {
      sendReactivatedEmail(email, name, sub.plan.name, sub.plan.service).catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, sub.plan.name, sub.plan.service).catch(console.error);
    }

    return {
      success: true,
      unsuspended: true,
      message: 'Subscription unsuspend successfully'
    };
  } catch (err: any) {
    if (err.message === 'ALREADY_UNSUSPENDED') {
      return { success: true, unsuspended: false, message: 'Subscription was already unsuspended concurrently' };
    }
    console.error(`[Auto-Unsuspend] Error unsuspending Subscription ${subscriptionId}:`, err);
    if (err.message === 'INSUFFICIENT_BALANCE') {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE', message: 'Insufficient balance' };
    }
    return { success: false, unsuspended: false, message: err.message || 'Error unsuspending subscription' };
  }
}

/**
 * Attempts to unsuspend all suspended services (VPS + Subscriptions) for a given user.
 * Typically triggered right after balance top-up payment confirmation.
 */
/**
 * Attempts to unsuspend a Managed Database service if user has sufficient balance.
 */
export async function attemptAutoUnsuspendDatabase(dbId: number) {
  try {
    const db = await prisma.databaseService.findUnique({
      where: { id: dbId },
      include: { user: true }
    });

    if (!db) return { success: false, message: 'Database not found' };
    if (db.status !== 'SUSPENDED') return { success: false, message: 'Database is not suspended' };

    // Security: Admin/abuse suspensions must NEVER be auto-unsuspended by top-up or cron
    if (!isBillingSuspension(db.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(db, 28);
    if (db.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockDb = await tx.databaseService.updateMany({
        where: { id: db.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date()
        }
      });
      if (lockDb.count === 0) throw new Error("ALREADY_UNSUSPENDED");

      const updateResult = await tx.user.updateMany({
        where: { id: db.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } }
      });
      if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: db.userId,
          type: 'MANAGED_DATABASE',
          serviceIdField: 'databaseServiceId',
          serviceId: db.id,
          amount: cost,
          serviceName: db.name,
          extraDetails: { planName: db.planName, storageGb: db.storageGb },
        });
      }
    });

    // Scale up K8s pod
    try {
      const { startDatabase } = await import('@/lib/k8s-database');
      await startDatabase(db.id, db.k8sNamespace || 'managed-db');
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to start K8s pod for DB ${db.id}:`, startErr);
    }

    // Send notifications
    const email = decryptDeterministic(db.user.email) || db.user.email;
    const name = decryptDeterministic(db.user.name) || db.user.name;
    if (email) {
      sendReactivatedEmail(email, name, db.name, 'Managed Database').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, db.name, 'Managed Database').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

/**
 * Attempts to unsuspend a Managed Application service if user has sufficient balance.
 */
export async function attemptAutoUnsuspendApp(appId: number) {
  try {
    const app = await prisma.appService.findUnique({
      where: { id: appId },
      include: { user: true }
    });

    if (!app) return { success: false, message: 'App not found' };
    if (app.status !== 'SUSPENDED') return { success: false, message: 'App is not suspended' };

    // Check if suspension was due to billing
    if (!isBillingSuspension(app.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(app, 30);
    if (app.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockApp = await tx.appService.updateMany({
        where: { id: app.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date()
        }
      });
      if (lockApp.count === 0) throw new Error("ALREADY_UNSUSPENDED");

      const updateResult = await tx.user.updateMany({
        where: { id: app.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } }
      });
      if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: app.userId,
          type: 'MANAGED_APP',
          serviceIdField: 'appServiceId',
          serviceId: app.id,
          amount: cost,
          serviceName: app.name,
          extraDetails: { appType: app.appType, planName: app.planName },
        });
      }
    });

    // Scale up K8s pod to 1 replica
    try {
      const { startAppService } = await import('@/lib/k8s-app');
      await startAppService(app as any);
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to start K8s pod for App ${app.id}:`, startErr);
    }

    // Send notifications
    const email = decryptDeterministic(app.user.email) || app.user.email;
    const name = decryptDeterministic(app.user.name) || app.user.name;
    if (email) {
      sendReactivatedEmail(email, name, app.name, 'Managed Application').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, app.name, 'Managed Application').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

export async function attemptAutoUnsuspendObjectStorage(serviceId: number) {
  try {
    const obj = await prisma.objectStorageService.findUnique({
      where: { id: serviceId },
      include: { user: true },
    });
    if (!obj || !obj.user) return { success: false, message: 'Object Storage not found' };
    if (obj.status !== 'SUSPENDED') return { success: false, message: 'Object Storage is not suspended' };

    if (!isBillingSuspension(obj.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(obj, 1);
    if (obj.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockObj = await tx.objectStorageService.updateMany({
        where: { id: obj.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date(),
        },
      });
      if (lockObj.count === 0) throw new Error('ALREADY_UNSUSPENDED');

      const updateResult = await tx.user.updateMany({
        where: { id: obj.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } },
      });
      if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: obj.userId,
          type: 'OBJECT_STORAGE',
          serviceIdField: 'objectStorageServiceId',
          serviceId: obj.id,
          amount: cost,
          serviceName: obj.name,
          extraDetails: { planName: obj.planName, storageGb: obj.storageGb },
        });
      }
    });

    try {
      const { unsuspendObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
      await unsuspendObjectStorageInfrastructure(obj.id);
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to re-enable RustFS keys for ObjectStorage ${obj.id}:`, startErr);
    }

    const email = decryptDeterministic(obj.user.email) || obj.user.email;
    const name = decryptDeterministic(obj.user.name) || obj.user.name;
    if (email) {
      sendReactivatedEmail(email, name, obj.name, 'Object Storage').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, obj.name, 'Object Storage').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

export async function attemptAutoUnsuspendEmailService(serviceId: number) {
  try {
    const mailSvc = await prisma.emailService.findUnique({
      where: { id: serviceId },
      include: { user: true },
    });
    if (!mailSvc || !mailSvc.user) return { success: false, message: 'Email service not found' };
    if (mailSvc.status !== 'SUSPENDED') return { success: false, message: 'Email service is not suspended' };

    if (!isBillingSuspension(mailSvc.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(mailSvc, 1);
    if (mailSvc.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockSvc = await tx.emailService.updateMany({
        where: { id: mailSvc.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date(),
        },
      });
      if (lockSvc.count === 0) throw new Error('ALREADY_UNSUSPENDED');

      const updateResult = await tx.user.updateMany({
        where: { id: mailSvc.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } },
      });
      if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: mailSvc.userId,
          type: 'EMAIL_SMTP',
          serviceIdField: 'emailServiceId',
          serviceId: mailSvc.id,
          amount: cost,
          serviceName: mailSvc.name,
          extraDetails: {
            planName: mailSvc.planName,
            storageGb: mailSvc.storageGb,
            storage: formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb),
          },
        });
      } else {
        await upsertPaygRunningInvoice(tx, {
          userId: mailSvc.userId,
          serviceIdField: 'emailServiceId',
          serviceId: mailSvc.id,
          type: 'EMAIL_SMTP',
          amountToAdd: cost,
          serviceName: mailSvc.name,
          fallbackAmount: (mailSvc.accumulatedCost || 0) + cost,
          extraDetails: {
            planName: mailSvc.planName,
            storageGb: mailSvc.storageGb,
            storage: formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb),
            billingMode: mailSvc.billingMode,
          },
        });
      }
    });

    try {
      const mailboxes = await prisma.emailMailbox.findMany({
        where: { serviceId: mailSvc.id },
        select: { email: true },
      });
      const { setMailboxSuspendedOnNode } = await import('@/lib/kumo-mail');
      for (const mb of mailboxes) {
        await setMailboxSuspendedOnNode(mb.email, false).catch(() => {});
      }
      await prisma.emailMailbox.updateMany({
        where: { serviceId: mailSvc.id },
        data: { isSuspended: false },
      });
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to re-enable mailboxes for EmailService ${mailSvc.id}:`, startErr);
    }

    const email = decryptDeterministic(mailSvc.user.email) || mailSvc.user.email;
    const name = decryptDeterministic(mailSvc.user.name) || mailSvc.user.name;
    if (email) {
      sendReactivatedEmail(email, name, mailSvc.name, 'Email & SMTP Relay').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, mailSvc.name, 'Email & SMTP Relay').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

export async function attemptAutoUnsuspendWhatsAppService(serviceId: number) {
  try {
    const waSvc = await prisma.whatsAppService.findUnique({
      where: { id: serviceId },
      include: { user: true },
    });
    if (!waSvc || !waSvc.user) return { success: false, message: 'WhatsApp service not found' };
    if (waSvc.status !== 'SUSPENDED') return { success: false, message: 'WhatsApp service is not suspended' };

    if (!isBillingSuspension(waSvc.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(waSvc, 1);
    if (waSvc.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockSvc = await tx.whatsAppService.updateMany({
        where: { id: waSvc.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date(),
        },
      });
      if (lockSvc.count === 0) throw new Error('ALREADY_UNSUSPENDED');

      const updateResult = await tx.user.updateMany({
        where: { id: waSvc.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } },
      });
      if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: waSvc.userId,
          type: 'WHATSAPP_OTP',
          serviceIdField: 'whatsappServiceId',
          serviceId: waSvc.id,
          amount: cost,
          serviceName: waSvc.name,
          extraDetails: {
            planName: waSvc.planName,
            maxDevices: waSvc.maxDevices,
            dailySendLimit: waSvc.dailySendLimit,
          },
        });
      } else {
        await upsertPaygRunningInvoice(tx, {
          userId: waSvc.userId,
          serviceIdField: 'whatsappServiceId',
          serviceId: waSvc.id,
          type: 'WHATSAPP_OTP',
          amountToAdd: cost,
          serviceName: waSvc.name,
          fallbackAmount: (waSvc.accumulatedCost || 0) + cost,
          extraDetails: {
            planName: waSvc.planName,
            maxDevices: waSvc.maxDevices,
            dailySendLimit: waSvc.dailySendLimit,
            billingMode: waSvc.billingMode,
          },
        });
      }
    });

    try {
      const sessions = await prisma.whatsAppSession.findMany({
        where: { serviceId: waSvc.id },
        select: { id: true, sessionKey: true },
      });
      const { resumeWaSessionOnNode } = await import('@/lib/wa-gateway');
      for (const sess of sessions) {
        await resumeWaSessionOnNode(sess.sessionKey).catch(() => {});
      }
      await prisma.whatsAppSession.updateMany({
        where: { serviceId: waSvc.id, status: 'PAUSED' },
        data: { status: 'CONNECTED' },
      });
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to resume WA sessions for WhatsAppService ${waSvc.id}:`, startErr);
    }

    const email = decryptDeterministic(waSvc.user.email) || waSvc.user.email;
    const name = decryptDeterministic(waSvc.user.name) || waSvc.user.name;
    if (email) {
      sendReactivatedEmail(email, name, waSvc.name, 'WhatsApp OTP Gateway').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, waSvc.name, 'WhatsApp OTP Gateway').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

/**
 * Attempts to unsuspend an App Platform service if user has sufficient balance.
 */
export async function attemptAutoUnsuspendAppPlatform(appId: number) {
  try {
    const app = await prisma.appPlatformService.findUnique({
      where: { id: appId },
      include: { user: true }
    });

    if (!app) return { success: false, message: 'App Platform service not found' };
    if (app.status !== 'SUSPENDED') return { success: false, message: 'App Platform is not suspended' };

    if (!isBillingSuspension(app.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(app, 35);
    if (app.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockApp = await tx.appPlatformService.updateMany({
        where: { id: app.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date()
        }
      });
      if (lockApp.count === 0) throw new Error("ALREADY_UNSUSPENDED");

      const updateResult = await tx.user.updateMany({
        where: { id: app.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } }
      });
      if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: app.userId,
          type: 'APP_PLATFORM',
          serviceIdField: 'appPlatformServiceId',
          serviceId: app.id,
          amount: cost,
          serviceName: app.name,
          extraDetails: { planName: app.planName, buildType: app.buildType },
        });
      }
    });

    // Scale up K8s pod to 1 replica
    try {
      const { scaleAppPlatform } = await import('@/lib/k8s-app-platform');
      await scaleAppPlatform(app as any, 1);
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to start pod for App Platform ${app.id}:`, startErr);
    }

    // Send notifications
    const email = decryptDeterministic(app.user.email) || app.user.email;
    const name = decryptDeterministic(app.user.name) || app.user.name;
    if (email) {
      sendReactivatedEmail(email, name, app.name, 'App Platform').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, app.name, 'App Platform').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

/**
 * Attempts to unsuspend a NAT VPS service if user has sufficient balance.
 */
export async function attemptAutoUnsuspendNatVps(natVpsId: number) {
  try {
    const vps = await prisma.natVpsService.findUnique({
      where: { id: natVpsId },
      include: { user: true }
    });

    if (!vps) return { success: false, message: 'NAT VPS service not found' };
    if (vps.status !== 'SUSPENDED') return { success: false, message: 'NAT VPS is not suspended' };

    if (!isBillingSuspension(vps.suspendReason)) {
      return { success: false, unsuspended: false, reason: 'NON_BILLING_SUSPENSION' };
    }

    const { isMonthly, charge: cost, nextTerminationDate } = resolveReactivationTerms(vps, 14);
    if (vps.user.balance < cost) {
      return { success: false, unsuspended: false, reason: 'INSUFFICIENT_BALANCE' };
    }

    await prisma.$transaction(async (tx) => {
      const lockVps = await tx.natVpsService.updateMany({
        where: { id: vps.id, status: 'SUSPENDED' },
        data: {
          status: 'RUNNING',
          suspendReason: null,
          terminationDate: nextTerminationDate,
          accumulatedCost: { increment: cost },
          lastBilledAt: new Date()
        }
      });
      if (lockVps.count === 0) throw new Error('ALREADY_UNSUSPENDED');

      const updateResult = await tx.user.updateMany({
        where: { id: vps.userId, balance: { gte: cost } },
        data: { balance: { decrement: cost } }
      });
      if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

      if (isMonthly) {
        await createMonthlyReactivationInvoice(tx, {
          userId: vps.userId,
          type: 'NAT_VPS',
          serviceIdField: 'natVpsServiceId',
          serviceId: vps.id,
          amount: cost,
          serviceName: vps.name,
          extraDetails: { planName: vps.planName, os: vps.osTemplate, storageGb: vps.storageGb },
        });
      }
    });

    try {
      const { scaleNatVpsDeployment } = await import('@/lib/k8s-nat-vps');
      await scaleNatVpsDeployment(vps as any, 1);
      const { recordNatVpsLog } = await import('@/lib/nat-vps-log');
      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'UNSUSPEND',
        actor: 'SYSTEM',
        detail: 'Auto-unsuspended after balance top-up.',
      });
    } catch (startErr) {
      console.error(`[Auto-Unsuspend] Failed to start pod for NAT VPS ${vps.id}:`, startErr);
    }

    const email = decryptDeterministic(vps.user.email) || vps.user.email;
    const name = decryptDeterministic(vps.user.name) || vps.user.name;
    if (email) {
      sendReactivatedEmail(email, name, vps.name, 'NAT VPS').catch(console.error);
      sendAdminServiceReactivatedEmail(name, email, vps.name, 'NAT VPS').catch(console.error);
    }

    return { success: true, unsuspended: true };
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

export async function attemptAutoUnsuspendAllForUser(userId: number) {
  let vpsCount = 0;
  let subCount = 0;
  let dbCount = 0;
  let appCount = 0;
  let objCount = 0;
  let appPlatformCount = 0;
  let natVpsCount = 0;
  const errors: any[] = [];

  try {
    const suspendedVps = await prisma.vpsService.findMany({
      where: {
        userId,
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const vps of suspendedVps) {
      const res = await attemptAutoUnsuspendVps(vps.id);
      if (res.unsuspended) {
        vpsCount++;
      } else if (res.reason !== 'INSUFFICIENT_BALANCE' && res.reason !== 'NON_BILLING_SUSPENSION') {
        errors.push({ type: 'VPS', id: vps.id, message: res.message });
      }
    }

    const suspendedSubs = await prisma.subscription.findMany({
      where: {
        userId,
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const sub of suspendedSubs) {
      const res = await attemptAutoUnsuspendSubscription(sub.id);
      if (res.unsuspended) {
        subCount++;
      } else if (res.reason !== 'INSUFFICIENT_BALANCE' && res.reason !== 'NON_BILLING_SUSPENSION' && res.reason !== 'AUTORENEW_DISABLED') {
        errors.push({ type: 'SUBSCRIPTION', id: sub.id, message: res.message });
      }
    }

    const suspendedDbs = await prisma.databaseService.findMany({
      where: {
        userId,
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const db of suspendedDbs) {
      const res = await attemptAutoUnsuspendDatabase(db.id);
      if (res.unsuspended) dbCount++;
    }

    const suspendedApps = await prisma.appService.findMany({
      where: {
        userId,
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const app of suspendedApps) {
      const res = await attemptAutoUnsuspendApp(app.id);
      if (res.unsuspended) appCount++;
    }

    const suspendedObjStorages = await prisma.objectStorageService.findMany({
      where: {
        userId,
        status: 'SUSPENDED',
      },
      select: { id: true },
    });

    for (const obj of suspendedObjStorages) {
      const res = await attemptAutoUnsuspendObjectStorage(obj.id);
      if (res.unsuspended) objCount++;
    }

    const suspendedAppPlatforms = await prisma.appPlatformService.findMany({
      where: {
        userId,
        status: 'SUSPENDED',
      },
      select: { id: true },
    });

    for (const app of suspendedAppPlatforms) {
      const res = await attemptAutoUnsuspendAppPlatform(app.id);
      if (res.unsuspended) appPlatformCount++;
    }

    const suspendedEmails = await prisma.emailService.findMany({
      where: { userId, status: 'SUSPENDED' },
      select: { id: true },
    });
    for (const mailSvc of suspendedEmails) {
      await attemptAutoUnsuspendEmailService(mailSvc.id);
    }

    const suspendedWa = prisma.whatsAppService?.findMany
      ? await prisma.whatsAppService.findMany({
          where: { userId, status: 'SUSPENDED' },
          select: { id: true },
        })
      : [];
    for (const waSvc of suspendedWa) {
      await attemptAutoUnsuspendWhatsAppService(waSvc.id);
    }

    const suspendedNatVps = prisma.natVpsService?.findMany
      ? await prisma.natVpsService.findMany({
          where: { userId, status: 'SUSPENDED' },
          select: { id: true },
        })
      : [];
    for (const nv of suspendedNatVps) {
      const res = await attemptAutoUnsuspendNatVps(nv.id);
      if (res.unsuspended) natVpsCount++;
    }
  } catch (err) {
    console.error(`[Auto-Unsuspend] Failed to auto-unsuspend all for user ${userId}:`, err);
    errors.push(err);
  }

  return { vpsCount, subCount, dbCount, appCount, objCount, appPlatformCount, natVpsCount, errors };
}

/**
 * Global batch check for all suspended services with autoRenew=true across the entire platform.
 * Called by cron billing routines to ensure no eligible service stays suspended.
 */
export async function attemptAutoUnsuspendAll() {
  let vpsCount = 0;
  let subCount = 0;
  let dbCount = 0;
  let appCount = 0;
  let objCount = 0;
  let appPlatformCount = 0;
  let natVpsCount = 0;
  const errors: any[] = [];

  try {
    const suspendedVps = await prisma.vpsService.findMany({
      where: {
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const vps of suspendedVps) {
      const res = await attemptAutoUnsuspendVps(vps.id);
      if (res.unsuspended) vpsCount++;
    }

    const suspendedSubs = await prisma.subscription.findMany({
      where: {
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const sub of suspendedSubs) {
      const res = await attemptAutoUnsuspendSubscription(sub.id);
      if (res.unsuspended) subCount++;
    }

    const suspendedDbs = await prisma.databaseService.findMany({
      where: {
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const db of suspendedDbs) {
      const res = await attemptAutoUnsuspendDatabase(db.id);
      if (res.unsuspended) dbCount++;
    }

    const suspendedApps = await prisma.appService.findMany({
      where: {
        status: 'SUSPENDED'
      },
      select: { id: true }
    });

    for (const app of suspendedApps) {
      const res = await attemptAutoUnsuspendApp(app.id);
      if (res.unsuspended) appCount++;
    }

    let objCount = 0;
    const suspendedObjStorages = await prisma.objectStorageService.findMany({
      where: { status: 'SUSPENDED' },
      select: { id: true },
    });
    for (const obj of suspendedObjStorages) {
      const res = await attemptAutoUnsuspendObjectStorage(obj.id);
      if (res.unsuspended) objCount++;
    }

    const suspendedAppPlatforms = await prisma.appPlatformService.findMany({
      where: { status: 'SUSPENDED' },
      select: { id: true },
    });
    for (const app of suspendedAppPlatforms) {
      const res = await attemptAutoUnsuspendAppPlatform(app.id);
      if (res.unsuspended) appPlatformCount++;
    }

    const suspendedEmails = await prisma.emailService.findMany({
      where: { status: 'SUSPENDED' },
      select: { id: true },
    });
    for (const mailSvc of suspendedEmails) {
      await attemptAutoUnsuspendEmailService(mailSvc.id);
    }

    const suspendedWa = prisma.whatsAppService?.findMany
      ? await prisma.whatsAppService.findMany({
          where: { status: 'SUSPENDED' },
          select: { id: true },
        })
      : [];
    for (const waSvc of suspendedWa) {
      await attemptAutoUnsuspendWhatsAppService(waSvc.id);
    }

    const suspendedNatVps = prisma.natVpsService?.findMany
      ? await prisma.natVpsService.findMany({
          where: { status: 'SUSPENDED' },
          select: { id: true },
        })
      : [];
    for (const nv of suspendedNatVps) {
      const res = await attemptAutoUnsuspendNatVps(nv.id);
      if (res.unsuspended) natVpsCount++;
    }
  } catch (err) {
    console.error('[Auto-Unsuspend] Global auto-unsuspend batch failed:', err);
    errors.push(err);
  }

  return { vpsCount, subCount, dbCount, appCount, objCount, appPlatformCount, natVpsCount, errors };
}
