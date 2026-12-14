import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import {
  applyNatVpsResources,
  checkNatVpsCapacity,
  deleteNatVpsResources,
  getAllNatVpsLiveUsage,
  getNatVpsClusterConfig,
  inspectNatVpsPod,
  scaleNatVpsDeployment,
} from '@/lib/k8s-nat-vps';
import {
  evaluateNatVpsAbuseStreaks,
  setNatVpsAutoSuspendEnabled,
} from '@/lib/nat-vps-abuse';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const [services, capacity, cfg, liveUsageMap, latestMetrics] = await Promise.all([
      prisma.natVpsService.findMany({
        where: { status: { not: 'TERMINATED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true, email: true } },
          portForwards: { select: { id: true, publicPort: true, internalPort: true, protocol: true } },
          domains: { select: { id: true, domain: true, targetPort: true, isDefault: true } },
        },
      }),
      checkNatVpsCapacity(0, 0, 0).catch(() => null),
      getNatVpsClusterConfig().catch(() => null),
      getAllNatVpsLiveUsage().catch(() => ({} as Record<string, any>)),
      prisma.natVpsMetric.findMany({
        where: { createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) } },
        orderBy: { createdAt: 'desc' },
        distinct: ['natVpsId'],
        select: {
          natVpsId: true,
          rxKbps: true,
          txKbps: true,
          rxBytes: true,
          txBytes: true,
        },
      }).catch(() => []),
    ]);

    const metricByVpsId = new Map<number, (typeof latestMetrics)[number]>();
    for (const m of latestMetrics) {
      metricByVpsId.set(m.natVpsId, m);
    }

    const abuseResult = await evaluateNatVpsAbuseStreaks(services, liveUsageMap).catch(() => ({
      streaks: {} as Record<string, any>,
      autoSuspendEnabled: true,
      autoSuspendedIds: [] as number[],
    }));
    const suspendedSet = new Set(abuseResult.autoSuspendedIds);
    const nowTs = Date.now();

    let runningCount = 0;
    let buildingCount = 0;
    let stoppedCount = 0;
    let suspendedCount = 0;
    let highUsageCount = 0;
    let totalCpu = 0;
    let totalMemoryMb = 0;
    let totalStorageGb = 0;
    let totalMonthlyRunRate = 0;
    let liveCpuMillicores = 0;
    let liveMemoryUsedMb = 0;

    const safe = services.map(({ rootPassword: _p, user, ...rest }) => {
      const effectiveStatus = suspendedSet.has(rest.id) ? 'SUSPENDED' : rest.status;
      const usage = liveUsageMap[rest.subdomain];
      const cpuLimitMillicores = Math.max(250, Math.round((rest.cpuShares || 1) * 1000));
      const memoryLimitMb = Math.max(256, rest.memoryMb || 512);
      const cpuMillicores = effectiveStatus === 'RUNNING' ? Number(usage?.cpuMillicores || 0) : 0;
      const memoryUsedMb = effectiveStatus === 'RUNNING' ? Number(usage?.memoryUsedMb || 0) : 0;
      const cpuPercent = Math.min(100, Number(((cpuMillicores / cpuLimitMillicores) * 100).toFixed(1)));
      const memoryPercent = Math.min(100, Number(((memoryUsedMb / memoryLimitMb) * 100).toFixed(1)));
      const netSample = metricByVpsId.get(rest.id);
      const rxKbps = effectiveStatus === 'RUNNING' ? Number(netSample?.rxKbps || 0) : 0;
      const txKbps = effectiveStatus === 'RUNNING' ? Number(netSample?.txKbps || 0) : 0;
      const rxBytes = Number(netSample?.rxBytes || 0);
      const txBytes = Number(netSample?.txBytes || 0);
      const bwLimitKbps = Math.max(1000, Number(rest.bandwidthMbps || 100) * 1000);
      const bandwidthPercent = effectiveStatus === 'RUNNING'
        ? Math.min(100, Number(((Math.max(rxKbps, txKbps) / bwLimitKbps) * 100).toFixed(1)))
        : 0;
      const isHighUsage = effectiveStatus === 'RUNNING' && (cpuPercent >= 80 || memoryPercent >= 80 || bandwidthPercent >= 80);
      const streak = abuseResult.streaks[String(rest.id)];
      const cpuStreakStart = streak?.firstHighCpuAt ?? (streak && !streak.firstHighRamAt ? streak.firstHighAt : undefined);
      const cpuStreakMinutes =
        cpuPercent >= 99 && cpuStreakStart ? Math.max(0, Math.floor((nowTs - cpuStreakStart) / 60000)) : 0;
      const ramStreakMinutes =
        memoryPercent >= 99 && streak?.firstHighRamAt
          ? Math.max(0, Math.floor((nowTs - streak.firstHighRamAt) / 60000))
          : 0;
      const abuseStreakMinutes = Math.max(cpuStreakMinutes, ramStreakMinutes);

      if (effectiveStatus === 'RUNNING') runningCount++;
      else if (effectiveStatus === 'BUILDING' || effectiveStatus === 'PROVISIONING') buildingCount++;
      else if (effectiveStatus === 'STOPPED') stoppedCount++;
      else if (effectiveStatus === 'SUSPENDED') suspendedCount++;

      if (isHighUsage) highUsageCount++;

      totalCpu += Number(rest.cpuShares || 0);
      totalMemoryMb += Number(rest.memoryMb || 0);
      totalStorageGb += Number(rest.storageGb || 0);
      liveCpuMillicores += cpuMillicores;
      liveMemoryUsedMb += memoryUsedMb;
      if (effectiveStatus !== 'SUSPENDED' && effectiveStatus !== 'TERMINATED') {
        totalMonthlyRunRate += Number(rest.monthlyPrice || 0);
      }

      return {
        ...rest,
        status: effectiveStatus,
        publicIp: cfg?.publicIp || rest.host,
        customerName: user?.name ? decryptDeterministic(user.name) || user.name : 'Customer',
        customerEmail: user?.email ? decryptDeterministic(user.email) || user.email : '-',
        podPhase: usage?.podPhase || (effectiveStatus === 'RUNNING' ? 'Unknown' : 'Stopped'),
        podReady: Boolean(usage?.podReady),
        cpuMillicores,
        cpuLimitMillicores,
        cpuPercent,
        memoryUsedMb,
        memoryLimitMb,
        memoryPercent,
        rxKbps,
        txKbps,
        rxBytes,
        txBytes,
        bandwidthPercent,
        isHighUsage,
        cpuStreakMinutes,
        ramStreakMinutes,
        abuseStreakMinutes,
      };
    });

    const stats = {
      totalInstances: safe.length,
      runningCount,
      buildingCount,
      stoppedCount,
      suspendedCount,
      highUsageCount,
      totalCpu: Number(totalCpu.toFixed(1)),
      totalMemoryGb: Number((totalMemoryMb / 1024).toFixed(1)),
      totalStorageGb,
      totalMonthlyRunRate,
      liveCpuCores: Number((liveCpuMillicores / 1000).toFixed(2)),
      liveMemoryGb: Number((liveMemoryUsedMb / 1024).toFixed(2)),
      maxInstances: cfg?.maxInstances || capacity?.maxInstances || 100,
      maxCpu: cfg?.maxCpu || capacity?.maxCpu || 32,
      maxRamGb: cfg?.maxRamGb || (capacity?.maxRamMb ? Math.round(capacity.maxRamMb / 1024) : 31),
      maxDiskGb: cfg?.maxDiskGb || capacity?.maxDiskGb || 145,
      maxBandwidthMbps: cfg?.maxBandwidthMbps || 300,
      publicIp: cfg?.publicIp || '',
      autoSuspendEnabled: abuseResult.autoSuspendEnabled,
    };

    return NextResponse.json({ success: true, services: safe, data: safe, stats, capacity });
  } catch (error: any) {
    console.error('[Admin NAT VPS GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 });
    }

    const action = String(body.action || '');
    if (action === 'toggle-auto-suspend') {
      const enabled = Boolean(body.enabled);
      await setNatVpsAutoSuspendEnabled(enabled);
      return NextResponse.json({
        success: true,
        autoSuspendEnabled: enabled,
        message: enabled
          ? 'Auto-suspend (CPU >=99% for 10m or RAM >=99% for 5m) enabled.'
          : 'Auto-suspend (CPU >=99% for 10m or RAM >=99% for 5m) paused.',
      });
    }

    const id = parseInt(String(body.id || ''), 10);
    if (isNaN(id)) return NextResponse.json({ error: 'Invalid NAT VPS ID.' }, { status: 400 });

    const vps = await prisma.natVpsService.findUnique({
      where: { id },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found.' }, { status: 404 });

    const customerEmail = vps.user?.email ? decryptDeterministic(vps.user.email) || vps.user.email : '';
    const customerName = vps.user?.name ? decryptDeterministic(vps.user.name) || vps.user.name : 'Customer';

    if (action === 'start') {
      await scaleNatVpsDeployment(vps, 1);
      await prisma.natVpsService.update({ where: { id }, data: { status: 'RUNNING' } });
      return NextResponse.json({ success: true, message: 'NAT VPS started.' });
    }
    if (action === 'stop') {
      await scaleNatVpsDeployment(vps, 0);
      await prisma.natVpsService.update({ where: { id }, data: { status: 'STOPPED' } });
      return NextResponse.json({ success: true, message: 'NAT VPS stopped.' });
    }
    if (action === 'restart') {
      await applyNatVpsResources({ ...vps, status: 'RUNNING' });
      await prisma.natVpsService.update({ where: { id }, data: { status: 'RUNNING' } });
      return NextResponse.json({ success: true, message: 'NAT VPS restarted.' });
    }
    if (action === 'suspend') {
      await scaleNatVpsDeployment(vps, 0).catch(() => {});
      const termDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
      await prisma.natVpsService.update({
        where: { id },
        data: {
          status: 'SUSPENDED',
          suspendReason: String(body.reason || 'Suspended by Administrator'),
          terminationDate: termDate,
        },
      });
      if (customerEmail) {
        const { sendVpsSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('@/lib/email');
        await sendVpsSuspendedGracePeriodEmail({
          email: customerEmail,
          userName: customerName,
          vpsHostname: vps.name,
          terminationDate: termDate,
          hourlyRate: vps.hourlyRate,
          reason: String(body.reason || 'Suspended by Administrator'),
        }).catch(() => {});
        await sendAdminServiceSuspendedEmail(customerName, customerEmail, vps.name, 'NAT VPS').catch(() => {});
      }
      return NextResponse.json({ success: true, message: 'NAT VPS suspended with 3-day grace period.' });
    }
    if (action === 'unsuspend') {
      await scaleNatVpsDeployment(vps, 1);
      await prisma.natVpsService.update({
        where: { id },
        data: { status: 'RUNNING', suspendReason: null, terminationDate: null },
      });
      if (customerEmail) {
        const { sendReactivatedEmail, sendAdminServiceReactivatedEmail } = await import('@/lib/email');
        await sendReactivatedEmail(customerEmail, customerName, vps.name, vps.planName).catch(() => {});
        await sendAdminServiceReactivatedEmail(customerName, customerEmail, vps.name, 'NAT VPS').catch(() => {});
      }
      return NextResponse.json({ success: true, message: 'NAT VPS reactivated.' });
    }
    if (action === 'inspect') {
      if (vps.status !== 'RUNNING') {
        return NextResponse.json({ error: 'Container is not running.' }, { status: 400 });
      }
      const inspection = await inspectNatVpsPod(vps);
      return NextResponse.json({ success: true, data: inspection });
    }
    if (action === 'delete') {
      await deleteNatVpsResources(vps).catch(() => {});
      await prisma.natVpsService.delete({ where: { id } });
      return NextResponse.json({ success: true, message: 'NAT VPS deleted permanently.' });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error: any) {
    console.error('[Admin NAT VPS POST] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
