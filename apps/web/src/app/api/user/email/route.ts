import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/get-ip';
import { assertSufficientCommitmentBalance } from '@/lib/billing-commitment';
import { ensureEmailServicePlansExist } from '@/lib/email-service-plans-server';
import { getEmailClusterCapacity, getSmtpRuntimeConfig } from '@/lib/kumo-mail';
import { attachSharedDomainToService, ensureSharedDefaultMailDomain } from '@/lib/email-shared-domain';
import { createServiceOrderInvoice } from '@/lib/payg-invoice';
import { sendAdminNewOrderEmail, sendCustomerPaymentSuccessEmail } from '@/lib/email';
import { decryptDeterministic } from '@/lib/encryption';
import { isServiceEnabled } from '@/lib/service-availability';
import {
  normalizeVoucherCode,
  redeemVoucherAtomicallyTx,
  resolveStoredServicePricing,
  scheduleFirstMonthPaygVoucherRevertTx,
  VoucherValidationError,
  type RedeemedVoucherResult,
} from '@/lib/vouchers';

export async function GET() {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;

  try {
    await ensureEmailServicePlansExist();
    const [isEmailEnabled, cfg, dbPlans, services] = await Promise.all([
      isServiceEnabled('email_smtp_enabled'),
      getSmtpRuntimeConfig(),
      prisma.plan.findMany({
        where: { service: 'EMAIL_SMTP', isActive: true },
        orderBy: { price: 'asc' },
      }),
      prisma.emailService.findMany({
        where: { userId: user.id, status: { not: 'TERMINATED' } },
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
              lastLoginAt: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const plans = dbPlans.map((p) => {
      let parsed: any = {};
      try {
        parsed = JSON.parse(p.limits || '{}');
      } catch {}
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        storage: parsed.storage || `${Number(parsed.storageGb) || 1} GB`,
        storageGb: Number(parsed.storageGb) || 1,
        storageMb: Number(parsed.storageMb) || (Number(parsed.storageGb) || 1) * 1024,
        maxDomains: Number(parsed.maxDomains) || 1,
        maxMailboxes: Number(parsed.maxMailboxes) || 5,
        dailySendLimit: Number(parsed.dailySendLimit) || 500,
        monthlyPrice: p.price,
        hourlyRate: p.hourlyPrice || Math.max(1, Math.ceil(p.price / 720)),
        isPopular: p.isPopular,
      };
    });

    const sharedDomain = services.length > 0
      ? await ensureSharedDefaultMailDomain(services[0].id, user.id).catch(() => null)
      : null;
    const enrichedServices = services.map((s) => attachSharedDomainToService(s, sharedDomain));

    return NextResponse.json({
      success: true,
      enabled: isEmailEnabled && cfg.enabled && cfg.configured,
      smtpHost: cfg.smtpHost,
      smtpPort: cfg.smtpPort,
      imapHost: cfg.imapHost,
      imapPort: cfg.imapPort,
      publicIp: cfg.publicIp,
      plans,
      data: enrichedServices,
    });
  } catch (err: any) {
    console.error('GET /api/user/email error:', err);
    return NextResponse.json({ error: err?.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;

  const clientIp = getClientIp(req);
  const allowed = await checkRateLimit('EMAIL_DEPLOY', `${user.id}:${clientIp}`, 5, 30);
  if (!allowed) {
    return NextResponse.json({ error: 'Too many requests. Please wait a moment.' }, { status: 429 });
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
    }

    const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
    if (!cleanName || !/^[a-zA-Z0-9_\-\.\s]{2,50}$/.test(cleanName)) {
      return NextResponse.json(
        { error: 'Service name must be 2-50 characters (letters, numbers, spaces, dots, hyphens, underscores).' },
        { status: 400 }
      );
    }

    if (body.billingMode !== undefined && body.billingMode !== null && typeof body.billingMode !== 'string') {
      return NextResponse.json({ error: 'Invalid billing mode. Only PAYG is supported.' }, { status: 400 });
    }
    const billingModeRaw = typeof body.billingMode === 'string' ? body.billingMode.trim().toUpperCase() : 'PAYG';
    if (billingModeRaw !== 'PAYG') {
      return NextResponse.json({ error: 'Monthly billing is discontinued. Only Pay-As-You-Go (PAYG) hourly billing is supported.' }, { status: 400 });
    }
    const billingMode = billingModeRaw;
    const cleanVoucherCode = normalizeVoucherCode(body.voucherCode);
    const planId = Number(body.planId);
    if (!Number.isSafeInteger(planId) || planId <= 0) {
      return NextResponse.json({ error: 'Valid positive integer planId is required.' }, { status: 400 });
    }

    await ensureEmailServicePlansExist();
    const plan = await prisma.plan.findFirst({
      where: { id: planId, service: 'EMAIL_SMTP', isActive: true },
    });
    if (!plan) {
      return NextResponse.json({ error: 'Selected Email & SMTP plan not found.' }, { status: 404 });
    }

    let limits: any = {};
    try {
      limits = JSON.parse(plan.limits || '{}');
    } catch {}
    const storageGb = Number(limits.storageGb) || 5;
    const maxDomains = Number(limits.maxDomains) || 1;
    const maxMailboxes = Number(limits.maxMailboxes) || 5;
    const dailySendLimit = Number(limits.dailySendLimit) || 500;
    const monthlyPrice = plan.price;
    const hourlyRate = plan.hourlyPrice || Math.max(1, Math.ceil(monthlyPrice / 720));

    // Pre-flight check: verify KumoMTA Mail Control API is enabled, reachable & has sufficient capacity
    const [isEmailEnabled, cfg] = await Promise.all([
      isServiceEnabled('email_smtp_enabled'),
      getSmtpRuntimeConfig(),
    ]);
    if (!isEmailEnabled || !cfg.enabled || !cfg.configured) {
      return NextResponse.json({ error: 'Email & SMTP Relay service is currently disabled by administrator.' }, { status: 503 });
    }
    const requiredGb = Number(limits.storageMb) ? Number(limits.storageMb) / 1024 : storageGb;
    const capacity = await getEmailClusterCapacity();
    if (!capacity.available || capacity.freeGb < requiredGb) {
      return NextResponse.json(
        {
          error:
            capacity.reason ||
            `Mail server capacity is full (${capacity.freeGb.toFixed(1)} GB free, requires ${requiredGb.toFixed(1)} GB).`,
        },
        { status: 503 }
      );
    }

    const upfrontCost = billingMode === 'MONTHLY' ? monthlyPrice : hourlyRate;
    const terminationDate =
      billingMode === 'MONTHLY' ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null;

    const createdOutcome = await prisma.$transaction(async (tx) => {
      // Lock in deterministic order: global email pool lock first, then per-user balance lock
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(99887766)`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;

      let redeemedVoucher: RedeemedVoucherResult | null = null;
      let effectiveMonthly = monthlyPrice;
      let effectiveHourly = hourlyRate;
      let effectiveUpfront = upfrontCost;

      if (cleanVoucherCode) {
        redeemedVoucher = await redeemVoucherAtomicallyTx(tx, {
          code: cleanVoucherCode,
          userId: user.id,
          serviceType: 'EMAIL_SMTP',
          planName: plan.name,
          baseMonthlyPrice: monthlyPrice,
          baseHourlyRate: hourlyRate,
        });
      }

      const voucherPricing = resolveStoredServicePricing({
        billingMode,
        baseMonthlyPrice: monthlyPrice,
        baseHourlyRate: hourlyRate,
        redeemedVoucher,
      });
      effectiveMonthly = voucherPricing.storedMonthlyPrice;
      effectiveHourly = voucherPricing.storedHourlyRate;
      effectiveUpfront = cleanVoucherCode
        ? (billingMode === 'MONTHLY' ? voucherPricing.upfrontMonthlyPrice : voucherPricing.upfrontHourlyRate)
        : upfrontCost;

      // Re-verify global cluster storage pool atomically inside transaction to prevent oversell races
      const [poolSetting, allocAgg] = await Promise.all([
        tx.setting.findUnique({ where: { key: 'smtp_max_pool_gb' } }),
        tx.emailService.aggregate({
          _sum: { storageGb: true },
          where: { status: { not: 'TERMINATED' } },
        }),
      ]);
      const totalPoolGb = Math.max(10, Number(poolSetting?.value || 500) || 500);
      const allocatedGb = Number(allocAgg._sum.storageGb || 0);
      if (allocatedGb + storageGb > totalPoolGb) {
        throw new Error('CLUSTER_CAPACITY_FULL');
      }

      const dbUserBal = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true, isSuspended: true } });
      if (!dbUserBal || (user.role !== 'ADMIN' && dbUserBal.isSuspended)) {
        throw new Error('USER_SUSPENDED');
      }
      await assertSufficientCommitmentBalance({
        userId: user.id,
        userBalance: dbUserBal.balance || 0,
        newServiceMonthly: voucherPricing.upfrontMonthlyPrice,
        serviceName: `Email & SMTP (${plan.name})`,
        tx,
      });

      const dec = await tx.user.updateMany({
        where: {
          id: user.id,
          ...(user.role !== 'ADMIN' ? { isSuspended: false } : {}),
          balance: { gte: effectiveUpfront },
        },
        data: {
          ...(effectiveUpfront > 0 ? { balance: { decrement: effectiveUpfront } } : {}),
        },
      });
      if (dec.count === 0) {
        throw new Error('INSUFFICIENT_BALANCE');
      }

      const svc = await tx.emailService.create({
        data: {
          userId: user.id,
          name: cleanName,
          planName: plan.name,
          storageGb,
          maxDomains,
          maxMailboxes,
          dailySendLimit,
          billingMode,
          monthlyPrice: effectiveMonthly,
          hourlyRate: effectiveHourly,
          accumulatedCost: billingMode === 'PAYG' ? effectiveHourly : 0,
          lastBilledAt: new Date(),
          status: 'RUNNING',
          terminationDate,
          node: 'kumomta-dovecot',
        },
      });

      if (voucherPricing.shouldSchedulePaygRevert) {
        await scheduleFirstMonthPaygVoucherRevertTx(tx, {
          serviceModel: 'emailService',
          serviceId: svc.id,
          normalMonthlyPrice: monthlyPrice,
          normalHourlyRate: hourlyRate,
        });
      }

      await createServiceOrderInvoice(tx, {
        userId: user.id,
        serviceIdField: 'emailServiceId',
        serviceId: svc.id,
        type: 'EMAIL_SMTP',
        amount: effectiveUpfront,
        billingMode,
        serviceName: svc.name,
        extraDetails: {
          planName: svc.planName,
          storageGb: svc.storageGb,
          storageMb: Number(limits.storageMb) || svc.storageGb * 1024,
          maxDomains: svc.maxDomains,
          maxMailboxes: svc.maxMailboxes,
          billingMode,
          ...(redeemedVoucher ? { voucherCode: redeemedVoucher.voucherCode, discountLabel: redeemedVoucher.discountLabel } : {}),
        },
      });

      return { svc, effectiveUpfront };
    });

    const created = createdOutcome.svc;
    const finalUpfrontCost = createdOutcome.effectiveUpfront;

    // Ensure default shared domain (masdikacloud.my.id) is provisioned and ready
    await ensureSharedDefaultMailDomain(created.id, user.id).catch(console.error);

    try {
      const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true } });
      if (dbUser) {
        const email = decryptDeterministic(dbUser.email) || dbUser.email;
        const name = decryptDeterministic(dbUser.name) || dbUser.name || 'Customer';
        sendCustomerPaymentSuccessEmail({
          toEmail: email,
          customerName: name,
          type: 'SUBSCRIPTION',
          planName: created.planName,
          serviceName: `Email & SMTP Relay - ${created.name}`,
          amount: finalUpfrontCost,
          invoiceNumber: `EMAIL-${created.id}`,
          billingMode: created.billingMode,
        }).catch(console.error);
        sendAdminNewOrderEmail({
          customerName: name,
          customerEmail: email,
          type: 'SUBSCRIPTION',
          planName: created.planName,
          serviceName: `Email & SMTP Relay - ${created.name}`,
          amount: finalUpfrontCost,
          paymentMethod: 'Account Balance',
          invoiceNumber: `EMAIL-${created.id}`,
        }).catch(console.error);
      }
    } catch {}

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err: any) {
    if (err instanceof VoucherValidationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err?.message === 'CLUSTER_CAPACITY_FULL') {
      return NextResponse.json({ error: 'Mail server capacity is full. Please try a smaller plan or contact support.' }, { status: 503 });
    }
    if (err?.message === 'INSUFFICIENT_BALANCE' || err?.status === 402) {
      return NextResponse.json({ error: err?.message || 'Insufficient balance for this order.' }, { status: 402 });
    }
    console.error('POST /api/user/email error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to create Email & SMTP service' }, { status: 500 });
  }
}
