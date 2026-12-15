import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { assertSufficientCommitmentBalance, getUserServicesCommitment } from '@/lib/billing-commitment';
import { createServiceOrderInvoice } from '@/lib/payg-invoice';
import { decryptDeterministic } from '@/lib/encryption';
import { sendAdminNewOrderEmail, sendCustomerPaymentSuccessEmail } from '@/lib/email';
import { getWaDailyUsedCount, getWaGatewayRuntimeConfig } from '@/lib/wa-gateway';
import { findStrictDynamicWaPlan, getDynamicWaPlans } from '@/lib/wa-plans-server';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/get-ip';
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
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;

  const [services, cfg, dbUser, commitment, dynamicPlans] = await Promise.all([
    prisma.whatsAppService.findMany({
      where: { userId: user.id, status: { not: 'TERMINATED' } },
      include: {
        _count: { select: { sessions: true } },
        sessions: {
          select: { id: true, label: true, phone: true, status: true },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    getWaGatewayRuntimeConfig(),
    prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }),
    getUserServicesCommitment(user.id),
    getDynamicWaPlans(),
  ]);

  const servicesWithUsage = await Promise.all(
    services.map(async (s) => ({
      ...s,
      dailyUsedToday: await getWaDailyUsedCount(prisma, s.id).catch(() => 0),
    }))
  );

  return NextResponse.json({
    success: true,
    gatewayReady: cfg.configured,
    balance: dbUser?.balance || 0,
    activeCommitment: commitment.totalMonthly || 0,
    plans: dynamicPlans,
    services: servicesWithUsage,
  });
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;

  const clientIp = getClientIp(req);
  if (!(await checkRateLimit('WA_DEPLOY', `${user.id}:${clientIp}`, 5, 30))) {
    return NextResponse.json({ error: 'Too many deployment requests. Please wait a moment.' }, { status: 429 });
  }

  try {
    const cfg = await getWaGatewayRuntimeConfig();
    if (!cfg.configured) {
      return NextResponse.json(
        { error: 'WhatsApp OTP Gateway is currently disabled or not configured by administrator.' },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const cleanName = String(body.name || '')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .slice(0, 60);
    if (!cleanName || cleanName.length < 2) {
      return NextResponse.json({ error: 'Service name must be at least 2 characters.' }, { status: 400 });
    }

    const rawPlanKey = body.planId ?? body.planName;
    if (typeof rawPlanKey !== 'string' || !rawPlanKey.trim()) {
      return NextResponse.json({ error: 'planId or planName is required.' }, { status: 400 });
    }
    const plan = await findStrictDynamicWaPlan(rawPlanKey);
    if (!plan) {
      return NextResponse.json({ error: `Invalid WhatsApp Gateway plan '${rawPlanKey}'.` }, { status: 400 });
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
    const monthlyPrice = plan.monthlyPrice;
    const hourlyRate = plan.hourlyRate;
    const upfrontCost = billingMode === 'MONTHLY' ? monthlyPrice : hourlyRate;
    const terminationDate =
      billingMode === 'MONTHLY' ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null;

    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;

      let redeemedVoucher: RedeemedVoucherResult | null = null;

      if (cleanVoucherCode) {
        redeemedVoucher = await redeemVoucherAtomicallyTx(tx, {
          code: cleanVoucherCode,
          userId: user.id,
          serviceType: 'WHATSAPP_OTP',
          planName: plan.id,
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
      const effectiveMonthly = voucherPricing.storedMonthlyPrice;
      const effectiveHourly = voucherPricing.storedHourlyRate;
      const effectiveUpfront = cleanVoucherCode
        ? (billingMode === 'MONTHLY' ? voucherPricing.upfrontMonthlyPrice : voucherPricing.upfrontHourlyRate)
        : upfrontCost;

      const dbUserBal = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true, isSuspended: true } });
      if (!dbUserBal || (user.role !== 'ADMIN' && dbUserBal.isSuspended)) {
        throw new Error('USER_SUSPENDED');
      }
      await assertSufficientCommitmentBalance({
        userId: user.id,
        userBalance: dbUserBal.balance || 0,
        newServiceMonthly: voucherPricing.upfrontMonthlyPrice,
        serviceName: `WhatsApp OTP Gateway (${plan.name})`,
        tx,
      });

      const dec = await tx.user.updateMany({
        where: { id: user.id, ...(user.role !== 'ADMIN' ? { isSuspended: false } : {}), balance: { gte: effectiveUpfront } },
        data: {
          ...(effectiveUpfront > 0 ? { balance: { decrement: effectiveUpfront } } : {}),
        },
      });
      if (dec.count === 0) {
        throw new Error('INSUFFICIENT_BALANCE');
      }

      const svc = await tx.whatsAppService.create({
        data: {
          userId: user.id,
          name: cleanName,
          planName: plan.name,
          maxDevices: plan.maxDevices,
          dailySendLimit: plan.dailySendLimit,
          billingMode,
          monthlyPrice: effectiveMonthly,
          hourlyRate: effectiveHourly,
          accumulatedCost: billingMode === 'PAYG' ? effectiveHourly : 0,
          lastBilledAt: new Date(),
          status: 'RUNNING',
          terminationDate,
          node: 'whatsmeow-k3s',
        },
      });

      if (voucherPricing.shouldSchedulePaygRevert) {
        await scheduleFirstMonthPaygVoucherRevertTx(tx, {
          serviceModel: 'whatsappService',
          serviceId: svc.id,
          normalMonthlyPrice: monthlyPrice,
          normalHourlyRate: hourlyRate,
        });
      }

      await createServiceOrderInvoice(tx, {
        userId: user.id,
        serviceIdField: 'whatsappServiceId',
        serviceId: svc.id,
        type: 'WHATSAPP_OTP',
        amount: effectiveUpfront,
        billingMode,
        serviceName: svc.name,
        extraDetails: {
          planName: svc.planName,
          maxDevices: svc.maxDevices,
          dailySendLimit: svc.dailySendLimit,
          billingMode,
          ...(redeemedVoucher ? { voucherCode: redeemedVoucher.voucherCode, discountLabel: redeemedVoucher.discountLabel } : {}),
        },
      });

      const latestInvoice = await tx.invoice.findFirst({
        where: { userId: user.id, type: 'WHATSAPP_OTP' },
        orderBy: { id: 'desc' },
        select: { invoiceNumber: true },
      });

      return { svc, effectiveUpfront, invoiceNumber: latestInvoice?.invoiceNumber || `INV-PAYG-${svc.id}` };
    });

    const createdService = created.svc;
    const finalUpfrontCost = created.effectiveUpfront;

    try {
      const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true } });
      if (dbUser) {
        const email = decryptDeterministic(dbUser.email) || dbUser.email;
        const name = decryptDeterministic(dbUser.name) || dbUser.name || 'Customer';
        await Promise.allSettled([
          sendCustomerPaymentSuccessEmail({
            toEmail: email,
            customerName: name,
            type: 'SUBSCRIPTION',
            planName: createdService.planName,
            serviceName: `WhatsApp OTP Gateway - ${createdService.name}`,
            amount: finalUpfrontCost,
            invoiceNumber: created.invoiceNumber,
            billingMode: createdService.billingMode,
          }),
          sendAdminNewOrderEmail({
            customerName: name,
            customerEmail: email,
            type: 'SUBSCRIPTION',
            planName: createdService.planName,
            serviceName: `WhatsApp OTP Gateway - ${createdService.name}`,
            amount: finalUpfrontCost,
            paymentMethod: 'Account Balance',
            invoiceNumber: created.invoiceNumber,
          }),
        ]);
      }
    } catch (emailErr) {
      console.error('WhatsApp order email error:', emailErr);
    }

    return NextResponse.json({ success: true, data: createdService }, { status: 201 });
  } catch (err: any) {
    if (err instanceof VoucherValidationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err?.message === 'INSUFFICIENT_BALANCE' || err?.status === 402) {
      return NextResponse.json({ error: err?.message || 'Insufficient balance for this order.' }, { status: 402 });
    }
    console.error('POST /api/user/whatsapp error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to provision WhatsApp OTP Gateway' }, { status: 500 });
  }
}
