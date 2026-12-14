import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import {
  aggregateNatVpsMetrics,
  NAT_VPS_RANGE_CONFIG,
  normalizeNatVpsMetricRange,
} from '@/lib/nat-vps-metrics-history';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id } = await context.params;
    const vpsId = parseInt(id, 10);
    if (isNaN(vpsId)) {
      return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });
    }

    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      select: { id: true, userId: true, status: true },
    });

    if (!vps) {
      return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    }
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const range = normalizeNatVpsMetricRange(req.nextUrl.searchParams.get('range'));
    const { windowMs } = NAT_VPS_RANGE_CONFIG[range];
    const since = new Date(Date.now() - windowMs);

    const rows = await prisma.natVpsMetric.findMany({
      where: {
        natVpsId: vpsId,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        cpuPercent: true,
        memoryPercent: true,
        memoryUsedMb: true,
        diskPercent: true,
        rxKbps: true,
        txKbps: true,
        createdAt: true,
      },
    });

    const points = aggregateNatVpsMetrics(rows, range);

    return NextResponse.json({
      success: true,
      range,
      sampleCount: rows.length,
      points,
    });
  } catch (error: any) {
    console.error('[NAT VPS Metrics History API] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
