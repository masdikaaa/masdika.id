import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { getEmailClusterCapacity, getSmtpRuntimeConfig } from '@/lib/kumo-mail';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const [cfg, capacity, services] = await Promise.all([
      getSmtpRuntimeConfig(),
      getEmailClusterCapacity().catch(() => null),
      prisma.emailService.findMany({
        where: { status: { not: 'TERMINATED' } },
        include: {
          user: { select: { id: true, name: true, email: true, balance: true } },
          domains: { select: { id: true, domain: true, dnsVerified: true } },
          mailboxes: { select: { id: true, email: true, isActive: true, isSuspended: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const enriched = services.map((svc) => ({
      ...svc,
      user: {
        id: svc.user.id,
        name: decryptDeterministic(svc.user.name) || 'Customer',
        email: decryptDeterministic(svc.user.email) || '',
        balance: svc.user.balance,
      },
    }));

    const totalMailboxes = enriched.reduce((acc, s) => acc + s.mailboxes.length, 0);
    const totalDomains = enriched.reduce((acc, s) => acc + s.domains.length, 0);
    const totalHourlyRevenue = enriched
      .filter((s) => s.status === 'RUNNING')
      .reduce((acc, s) => acc + s.hourlyRate, 0);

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
      },
      services: enriched,
    });
  } catch (error: any) {
    console.error('Admin Email & SMTP monitor error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
