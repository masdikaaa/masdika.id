import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { WA_GATEWAY_PLANS } from '@/lib/wa-plans';
import { getWaDailyUsedCount } from '@/lib/wa-gateway';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
import { upsertPaygRunningInvoice } from '@/lib/payg-invoice';
import { getClientIp } from '@/lib/get-ip';
import { checkRateLimit } from '@/lib/rate-limit';
import { logClientActivity } from '@/lib/activity-log';

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    const authUser = authResult.user!;

    const clientIp = getClientIp(req);
    const rateAllowed = await checkRateLimit('WA_UPGRADE', `${authUser.id}:${clientIp}`, 5, 30);
    if (!rateAllowed) {
      return NextResponse.json({ error: 'Too many upgrade requests. Please wait a moment.' }, { status: 429 });
    }

    const user = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: { id: true, role: true, isSuspended: true, suspendReason: true },
    });
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 401 });
    if (user.isSuspended) {
      return NextResponse.json({ error: user.suspendReason || 'Account is suspended.' }, { status: 403 });
    }

    const { id } = await props.params;
    const serviceId = Number(id);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const planInput = String(body?.planId || body?.planName || '').trim().toLowerCase();
    const targetPlan = WA_GATEWAY_PLANS.find(
      (p) => p.id === planInput || p.name.toLowerCase() === planInput
    );
    if (!targetPlan) {
      return NextResponse.json({ error: 'Invalid target WhatsApp plan.' }, { status: 400 });
    }

    const initialService = await prisma.whatsAppService.findFirst({
      where: user.role === 'ADMIN' ? { id: serviceId } : { id: serviceId, userId: user.id },
      select: { id: true, userId: true, status: true },
    });
    if (!initialService || initialService.status === 'TERMINATED') {
      return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
    }

    const ownerId = initialService.userId;

    const result = await prisma.$transaction(async (tx) => {
      // Lock both owner billing and service quota/sessions atomically
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ownerId})`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 7800000})`;

      const waService = await tx.whatsAppService.findUnique({
        where: { id: serviceId },
        include: { _count: { select: { sessions: true } } },
      });
      if (!waService || waService.status === 'TERMINATED') {
        throw new Error('NOT_FOUND');
      }
      if (waService.status === 'SUSPENDED') {
        throw new Error('SUSPENDED');
      }
      if (waService.planName.toLowerCase() === targetPlan.name.toLowerCase()) {
        throw new Error('SAME_PLAN');
      }
      if (targetPlan.maxDevices < waService._count.sessions) {
        throw new Error(
          `BAD_REQUEST:Cannot switch to ${targetPlan.name} (${targetPlan.maxDevices} devices) because you currently have ${waService._count.sessions} paired devices.`
        );
      }

      // Prevent daily quota bypass by upgrading, sending high volume, then downgrading same day
      const usedToday = await getWaDailyUsedCount(tx, waService.id);
      if (targetPlan.dailySendLimit < usedToday) {
        throw new Error(
          `BAD_REQUEST:Cannot downgrade to ${targetPlan.name} (${targetPlan.dailySendLimit}/day) because this gateway already sent ${usedToday} messages today.`
        );
      }

      const monthlyPrice = targetPlan.monthlyPrice;
      const hourlyRate = targetPlan.hourlyRate;
      const currentMonthly = waService.monthlyPrice || Math.round((waService.hourlyRate || 0) * 730);
      const diffMonthly = monthlyPrice - currentMonthly;
      const diffHourly = Math.max(0, hourlyRate - (waService.hourlyRate || 0));

      const owner = await tx.user.findUnique({
        where: { id: ownerId },
        select: { balance: true, isSuspended: true },
      });
      if (!owner) throw new Error('NOT_FOUND');
      if (user.role !== 'ADMIN' && owner.isSuspended) {
        throw new Error('BAD_REQUEST:Your account is currently suspended.');
      }

      if (diffMonthly > 0) {
        const commitment = await getUserServicesCommitment(ownerId, tx);
        const requiredBalance = commitment.totalMonthly - currentMonthly + monthlyPrice;
        if (owner.balance < requiredBalance) {
          throw new Error(
            `BAD_REQUEST:Insufficient balance for upgrade. Upgrading to ${targetPlan.name} requires at least Rp ${requiredBalance.toLocaleString('id-ID')} to cover your monthly commitment, but your balance is Rp ${owner.balance.toLocaleString('id-ID')}.`
          );
        }
      }

      let extraCharge = 0;
      if (waService.billingMode === 'MONTHLY' && diffMonthly > 0) {
        extraCharge = diffMonthly;
      } else if (waService.billingMode !== 'MONTHLY' && diffHourly > 0) {
        // Charge 1-hour rate delta upfront on PAYG upgrade to prevent same-hour upgrade/downgrade abuse
        extraCharge = diffHourly;
      }

      if (extraCharge > 0) {
        const dec = await tx.user.updateMany({
          where: { id: ownerId, ...(user.role !== 'ADMIN' ? { isSuspended: false } : {}), balance: { gte: extraCharge } },
          data: { balance: { decrement: extraCharge } },
        });
        if (dec.count === 0) throw new Error('INSUFFICIENT_BALANCE');
      }

      const updated = await tx.whatsAppService.update({
        where: { id: waService.id },
        data: {
          planName: targetPlan.name,
          maxDevices: targetPlan.maxDevices,
          dailySendLimit: targetPlan.dailySendLimit,
          monthlyPrice,
          hourlyRate,
          ...(extraCharge > 0 ? { accumulatedCost: { increment: extraCharge } } : {}),
        },
      });

      if (waService.billingMode === 'MONTHLY' && extraCharge > 0) {
        const upgInvNo = `INV-UPG-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        await tx.invoice.create({
          data: {
            invoiceNumber: upgInvNo,
            merchantOrderId: upgInvNo,
            userId: ownerId,
            whatsappServiceId: waService.id,
            amount: extraCharge,
            status: 'PAID',
            type: 'WHATSAPP_OTP',
            paymentMethod: 'Account Balance',
            reference: 'MONTHLY_UPGRADE',
            paidAt: new Date(),
            details: JSON.stringify({
              whatsappServiceId: waService.id,
              name: waService.name,
              previousPlan: waService.planName,
              planName: targetPlan.name,
              maxDevices: targetPlan.maxDevices,
              dailySendLimit: targetPlan.dailySendLimit,
              billingMode: 'MONTHLY',
            }),
          },
        });
      } else if (waService.billingMode !== 'MONTHLY' && extraCharge > 0) {
        await upsertPaygRunningInvoice(tx, {
          userId: ownerId,
          type: 'WHATSAPP_OTP',
          serviceIdField: 'whatsappServiceId',
          serviceId: waService.id,
          amountToAdd: extraCharge,
          serviceName: waService.name,
          fallbackAmount: updated.accumulatedCost,
          extraDetails: {
            name: waService.name,
            planName: targetPlan.name,
            maxDevices: targetPlan.maxDevices,
            dailySendLimit: targetPlan.dailySendLimit,
          },
        });
      }

      return { previousPlan: waService.planName, updated };
    });

    await logClientActivity({
      userId: ownerId,
      description: `Upgraded WhatsApp OTP Gateway '${result.updated.name}' from ${result.previousPlan} to ${targetPlan.name} (${targetPlan.maxDevices} devices, ${targetPlan.dailySendLimit}/day) with zero data loss`,
      ipAddress: clientIp,
      category: 'service',
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Upgraded to ${targetPlan.name} (${targetPlan.maxDevices} Devices, ${targetPlan.dailySendLimit} msgs/day) with zero data loss!`,
      data: result.updated,
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'NOT_FOUND') {
      return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
    }
    if (msg === 'SUSPENDED') {
      return NextResponse.json({ error: 'Suspended services cannot be upgraded. Top up first.' }, { status: 400 });
    }
    if (msg === 'SAME_PLAN') {
      return NextResponse.json({ error: 'Your service is already on this plan.' }, { status: 400 });
    }
    if (msg.startsWith('BAD_REQUEST:')) {
      return NextResponse.json({ error: msg.replace('BAD_REQUEST:', '') }, { status: 400 });
    }
    if (msg === 'INSUFFICIENT_BALANCE') {
      return NextResponse.json({ error: 'Insufficient balance for upgrade.' }, { status: 402 });
    }
    console.error('Error upgrading WhatsApp service:', err);
    return NextResponse.json({ error: msg || 'Internal Server Error' }, { status: 500 });
  }
}
