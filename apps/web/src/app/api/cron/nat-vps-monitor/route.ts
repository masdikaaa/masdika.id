import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyCronSecret } from '@/lib/cron-auth';
import { getAllNatVpsLiveUsage } from '@/lib/k8s-nat-vps';
import { evaluateNatVpsAbuseStreaks } from '@/lib/nat-vps-abuse';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [services, liveUsageMap] = await Promise.all([
      prisma.natVpsService.findMany({
        where: { status: 'RUNNING' },
        include: { user: { select: { name: true, email: true } } },
      }),
      getAllNatVpsLiveUsage(),
    ]);

    const result = await evaluateNatVpsAbuseStreaks(services, liveUsageMap);
    return NextResponse.json({
      success: true,
      monitoredCount: services.length,
      autoSuspendEnabled: result.autoSuspendEnabled,
      activeStreaks: Object.keys(result.streaks).length,
      autoSuspendedIds: result.autoSuspendedIds,
    });
  } catch (error: any) {
    console.error('[NAT VPS Monitor Cron] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
