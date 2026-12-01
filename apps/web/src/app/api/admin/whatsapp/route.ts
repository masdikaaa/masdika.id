import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { getWaDailyUsedCount, getWaGatewayRuntimeConfig } from '@/lib/wa-gateway';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [cfg, services, recentLogs24h, recentIssueLogs] = await Promise.all([
      getWaGatewayRuntimeConfig(),
      prisma.whatsAppService.findMany({
        where: { status: { not: 'TERMINATED' } },
        include: {
          user: { select: { id: true, name: true, email: true, balance: true } },
          sessions: {
            select: { id: true, label: true, phone: true, status: true, sessionKey: true },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.whatsAppDeliveryLog.findMany({
        where: { createdAt: { gte: since24h } },
        select: { serviceId: true, status: true, messageType: true, recipient: true },
      }),
      prisma.whatsAppDeliveryLog.findMany({
        where: {
          createdAt: { gte: since24h },
          OR: [{ status: 'FAILED' }, { messageType: 'BULK' }],
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          service: { select: { id: true, name: true, status: true } },
        },
      }),
    ]);

    const statsByService = new Map<number, { sent: number; failed: number; bulkBatches: number }>();
    for (const row of recentLogs24h) {
      const cur = statsByService.get(row.serviceId) || { sent: 0, failed: 0, bulkBatches: 0 };
      if (row.status === 'FAILED') {
        cur.failed += 1;
      } else if (row.status === 'SENT' || row.status === 'QUEUED') {
        if (row.messageType === 'BULK') {
          cur.bulkBatches += 1;
          const m = row.recipient.match(/^(\d+)\s+recipients/i);
          cur.sent += m ? Math.max(1, Number(m[1])) : 1;
        } else {
          cur.sent += 1;
        }
      }
      statsByService.set(row.serviceId, cur);
    }

    const enriched = await Promise.all(
      services.map(async (svc) => {
        const s = statsByService.get(svc.id) || { sent: 0, failed: 0, bulkBatches: 0 };
        const usedToday = await getWaDailyUsedCount(prisma, svc.id).catch(() => 0);
        const dailyLimit = Math.max(1, Number(svc.dailySendLimit) || 300);
        const usagePct = Math.round((usedToday / dailyLimit) * 100);
        const totalAttempts = s.sent + s.failed;
        const failureRate = totalAttempts > 0 ? Math.round((s.failed / totalAttempts) * 1000) / 10 : 0;

        const abuseRisk: 'HIGH' | 'MEDIUM' | 'LOW' =
          (s.failed >= 10 && failureRate >= 25) || usagePct >= 90 || s.bulkBatches >= 5
            ? 'HIGH'
            : (s.failed >= 3 && failureRate >= 10) || usagePct >= 70 || s.bulkBatches >= 2
              ? 'MEDIUM'
              : 'LOW';

        return {
          ...svc,
          user: {
            id: svc.user.id,
            name: decryptDeterministic(svc.user.name) || 'Customer',
            email: decryptDeterministic(svc.user.email) || '',
            balance: svc.user.balance,
          },
          telemetry24h: {
            sent: s.sent,
            failed: s.failed,
            bulkBatches: s.bulkBatches,
            failureRate,
            usedToday,
            usagePct,
            abuseRisk,
          },
        };
      })
    );

    const totalSessions = enriched.reduce((acc, s) => acc + s.sessions.length, 0);
    const connectedSessions = enriched.reduce(
      (acc, s) => acc + s.sessions.filter((d) => d.status === 'CONNECTED').length,
      0
    );
    const totalMonthlyRevenue = enriched
      .filter((s) => s.status === 'RUNNING')
      .reduce((acc, s) => acc + (s.monthlyPrice || 0), 0);

    return NextResponse.json({
      success: true,
      gatewayReady: cfg.configured,
      stats: {
        totalServices: enriched.length,
        runningServices: enriched.filter((s) => s.status === 'RUNNING').length,
        suspendedServices: enriched.filter((s) => s.status === 'SUSPENDED').length,
        highRiskCount: enriched.filter((s) => s.telemetry24h.abuseRisk === 'HIGH').length,
        totalSessions,
        connectedSessions,
        totalMonthlyRevenue,
      },
      services: enriched,
      recentIssueLogs,
    });
  } catch (err: any) {
    console.error('GET /api/admin/whatsapp error:', err);
    return NextResponse.json({ error: err?.message || 'Internal Server Error' }, { status: 500 });
  }
}
