import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { WA_GATEWAY_PLANS } from '@/lib/wa-plans';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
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
      select: { id: true, role: true, balance: true, isSuspended: true, suspendReason: true },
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

    const waService = await prisma.whatsAppService.findFirst({
      where: user.role === 'ADMIN' ? { id: serviceId } : { id: serviceId, userId: user.id },
      include: { _count: { select: { sessions: true } } },
    });
    if (!waService || waService.status === 'TERMINATED') {
      return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
    }
    if (waService.status === 'SUSPENDED') {
      return NextResponse.json({ error: 'Suspended services cannot be upgraded. Top up first.' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const planInput = String(body?.planId || body?.planName || '').trim().toLowerCase();
    const targetPlan = WA_GATEWAY_PLANS.find(
      (p) => p.id === planInput || p.name.toLowerCase() === planInput
    );
    if (!targetPlan) {
      return NextResponse.json({ error: 'Invalid target WhatsApp plan.' }, { status: 400 });
    }

    if (waService.planName.toLowerCase() === targetPlan.name.toLowerCase()) {
      return NextResponse.json({ error: 'Your service is already on this plan.' }, { status: 400 });
    }

    if (targetPlan.maxDevices < waService._count.sessions) {
      return NextResponse.json(
        {
          error: `Cannot switch to ${targetPlan.name} (${targetPlan.maxDevices} devices) because you currently have ${waService._count.sessions} paired devices.`,
        },
        { status: 400 }
      );
    }

    const monthlyPrice = targetPlan.monthlyPrice;
    const hourlyRate = targetPlan.hourlyRate;
    const currentMonthly = waService.monthlyPrice || Math.round((waService.hourlyRate || 0) * 730);
    const diffMonthly = monthlyPrice - currentMonthly;

    if (diffMonthly > 0) {
      const commitment = await getUserServicesCommitment(user.id);
      const requiredBalance = commitment.totalMonthly - currentMonthly + monthlyPrice;
      if (user.balance < requiredBalance) {
        return NextResponse.json(
          {
            error: `Insufficient balance for upgrade. Upgrading to ${targetPlan.name} requires at least Rp ${requiredBalance.toLocaleString('id-ID')} to cover your monthly commitment, but your balance is Rp ${user.balance.toLocaleString('id-ID')}.`,
          },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;
      if (waService.billingMode === 'MONTHLY' && diffMonthly > 0) {
        const dec = await tx.user.updateMany({
          where: { id: user.id, balance: { gte: diffMonthly } },
          data: { balance: { decrement: diffMonthly } },
        });
        if (dec.count === 0) throw new Error('INSUFFICIENT_BALANCE');
      }
      return tx.whatsAppService.update({
        where: { id: waService.id },
        data: {
          planName: targetPlan.name,
          maxDevices: targetPlan.maxDevices,
          dailySendLimit: targetPlan.dailySendLimit,
          monthlyPrice,
          hourlyRate,
        },
      });
    });

    await logClientActivity({
      userId: user.id,
      description: `Upgraded WhatsApp OTP Gateway '${waService.name}' from ${waService.planName} to ${targetPlan.name} (${targetPlan.maxDevices} devices, ${targetPlan.dailySendLimit}/day) with zero data loss`,
      ipAddress: clientIp,
      category: 'service',
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Upgraded to ${targetPlan.name} (${targetPlan.maxDevices} Devices, ${targetPlan.dailySendLimit} msgs/day) with zero data loss!`,
      data: updated,
    });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_BALANCE') {
      return NextResponse.json({ error: 'Insufficient balance for monthly upgrade.' }, { status: 402 });
    }
    console.error('Error upgrading WhatsApp service:', err);
    return NextResponse.json({ error: err?.message || 'Internal Server Error' }, { status: 500 });
  }
}
