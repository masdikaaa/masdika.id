import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { getEmailClusterCapacity, getSmtpRuntimeConfig } from '@/lib/kumo-mail';
import { attachSharedDomainToService, ensureSharedDefaultMailDomain } from '@/lib/email-shared-domain';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [cfg, capacity, services, logStats, recentIssueLogs] = await Promise.all([
      getSmtpRuntimeConfig(),
      getEmailClusterCapacity().catch(() => null),
      prisma.emailService.findMany({
        where: { status: { not: 'TERMINATED' } },
        include: {
          user: { select: { id: true, name: true, email: true, balance: true } },
          domains: {
            select: {
              id: true,
              domain: true,
              dnsVerified: true,
              dkimSelector: true,
              spfRecord: true,
              dmarcRecord: true,
              mxRecord: true,
            },
          },
          mailboxes: {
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
              createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.emailDeliveryLog.groupBy({
        by: ['serviceId', 'type'],
        where: { eventTime: { gte: since24h } },
        _count: { _all: true },
      }),
      prisma.emailDeliveryLog.findMany({
        where: {
          eventTime: { gte: since24h },
          type: { in: ['BOUNCE', 'TRANSIENTFAILURE'] },
        },
        orderBy: { eventTime: 'desc' },
        take: 25,
        include: {
          service: { select: { id: true, name: true, status: true } },
        },
      }),
    ]);

    const statsByService = new Map<number, { delivered: number; bounced: number; deferred: number }>();
    for (const row of logStats) {
      const cur = statsByService.get(row.serviceId) || { delivered: 0, bounced: 0, deferred: 0 };
      if (row.type === 'DELIVERY' || row.type === 'RECEPTION') {
        cur.delivered += row._count._all;
      } else if (row.type === 'BOUNCE') {
        cur.bounced += row._count._all;
      } else if (row.type === 'TRANSIENTFAILURE') {
        cur.deferred += row._count._all;
      }
      statsByService.set(row.serviceId, cur);
    }

    const enriched = await Promise.all(
      services.map(async (svc) => {
        const sharedDom = await ensureSharedDefaultMailDomain(svc.id, svc.userId).catch(() => null);
        const withShared = attachSharedDomainToService(svc, sharedDom);
        const s = statsByService.get(svc.id) || { delivered: 0, bounced: 0, deferred: 0 };
        const totalAttempts = s.delivered + s.bounced;
        const bounceRate24h = totalAttempts > 0 ? Math.round((s.bounced / totalAttempts) * 1000) / 10 : 0;
        const dailyLimit = Math.max(1, Number(svc.dailySendLimit) || 300);
        const usagePct = Math.round((s.delivered / dailyLimit) * 100);
        const abuseRisk: 'HIGH' | 'MEDIUM' | 'LOW' =
          (s.bounced >= 5 && bounceRate24h >= 15) || usagePct >= 90
            ? 'HIGH'
            : (s.bounced >= 2 && bounceRate24h >= 5) || usagePct >= 70 || s.deferred >= 10
            ? 'MEDIUM'
            : 'LOW';

        return {
          ...withShared,
          user: {
            id: svc.user.id,
            name: decryptDeterministic(svc.user.name) || 'Customer',
            email: decryptDeterministic(svc.user.email) || '',
            balance: svc.user.balance,
          },
          telemetry24h: {
            delivered: s.delivered,
            bounced: s.bounced,
            deferred: s.deferred,
            bounceRate: bounceRate24h,
            usagePct,
            abuseRisk,
          },
        };
      })
    );

    const totalMailboxes = enriched.reduce((acc, s) => acc + s.mailboxes.length, 0);
    const totalDomains = enriched.reduce((acc, s) => acc + s.domains.length, 0);
    const totalHourlyRevenue = enriched
      .filter((s) => s.status === 'RUNNING')
      .reduce((acc, s) => acc + s.hourlyRate, 0);

    const totalDelivered24h = enriched.reduce((acc, s) => acc + s.telemetry24h.delivered, 0);
    const totalBounced24h = enriched.reduce((acc, s) => acc + s.telemetry24h.bounced, 0);
    const totalDeferred24h = enriched.reduce((acc, s) => acc + s.telemetry24h.deferred, 0);
    const highRiskCount = enriched.filter((s) => s.telemetry24h.abuseRisk === 'HIGH').length;

    return NextResponse.json({
      success: true,
      smtpHost: cfg.smtpHost,
      smtpPort: cfg.smtpPort,
      publicIp: cfg.publicIp,
      capacity,
      stats: {
        totalServices: enriched.length,
        runningCount: enriched.filter((s) => s.status === 'RUNNING').length,
        suspendedCount: enriched.filter((s) => s.status === 'SUSPENDED').length,
        totalMailboxes,
        totalDomains,
        totalHourlyRevenue,
        totalDelivered24h,
        totalBounced24h,
        totalDeferred24h,
        highRiskCount,
      },
      services: enriched,
      recentIssueLogs,
    });
  } catch (error: any) {
    console.error('Admin Email & SMTP monitor error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const body = await req.json().catch(() => null);
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'Masdika Admin Mail';
    const targetUserId = Number(body?.userId) > 0 ? Number(body.userId) : auth.user!.id;

    const service = await prisma.emailService.create({
      data: {
        userId: targetUserId,
        name,
        planName: 'MAIL-UNLIMITED',
        cpuShares: 0,
        memoryMb: 0,
        storageGb: 100,
        maxDomains: 999,
        maxMailboxes: 999,
        dailySendLimit: 999999,
        billingMode: 'PAYG',
        monthlyPrice: 0,
        hourlyRate: 0,
        status: 'RUNNING',
        node: 'kumomta-dovecot',
      },
    });

    await ensureSharedDefaultMailDomain(service.id, targetUserId).catch(() => null);

    return NextResponse.json({ success: true, service }, { status: 201 });
  } catch (error: any) {
    console.error('Admin create unlimited email service error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to create email service' }, { status: 500 });
  }
}
