import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyCronSecret } from '@/lib/cron-auth';
import { getAllNatVpsLiveUsage, getNatVpsQuickProbe } from '@/lib/k8s-nat-vps';
import { evaluateNatVpsAbuseStreaks, suspendNatVpsForMining } from '@/lib/nat-vps-abuse';
import { redis } from '@/lib/redis';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let lockAcquired = false;
  const lockKey = 'cron:exec:nat-vps-monitor';
  if (redis) {
    try {
      const ok = await redis.set(lockKey, process.env.HOSTNAME || '1', 'EX', 50, 'NX');
      if (ok !== 'OK') {
        return NextResponse.json({ success: true, skipped: true, reason: 'Already running on another replica' });
      }
      lockAcquired = true;
    } catch {
      // ignore redis lock failure
    }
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

    // Record 1-minute telemetry snapshots for historical 1h / 12h / 24h charts
    let recordedMetricsCount = 0;
    const miningSuspendedIds: number[] = [];
    try {
      const suspendedSet = new Set(result.autoSuspendedIds || []);
      const readyServices = services.filter((svc) => {
        if (suspendedSet.has(svc.id)) return false;
        const usage = liveUsageMap[svc.subdomain];
        return Boolean(usage && usage.podReady);
      });

      if (readyServices.length > 0) {
        const readyIds = readyServices.map((s) => s.id);
        const prevMetrics = await prisma.natVpsMetric.findMany({
          where: { natVpsId: { in: readyIds } },
          orderBy: { createdAt: 'desc' },
          distinct: ['natVpsId'],
        });
        const prevByVpsId = new Map(prevMetrics.map((m) => [m.natVpsId, m]));

        const probeMap = new Map<number, Awaited<ReturnType<typeof getNatVpsQuickProbe>> | null>();
        const BATCH_SIZE = 5;
        for (let i = 0; i < readyServices.length; i += BATCH_SIZE) {
          const batch = readyServices.slice(i, i + BATCH_SIZE);
          const settled = await Promise.allSettled(
            batch.map((svc) => getNatVpsQuickProbe(svc))
          );
          batch.forEach((svc, idx) => {
            const res = settled[idx];
            probeMap.set(svc.id, res.status === 'fulfilled' ? res.value : null);
          });
        }

        // Auto-suspend any NAT VPS container exhibiting crypto-mining indicators
        for (const svc of readyServices) {
          const probe = probeMap.get(svc.id);
          if (probe?.miningEvidence) {
            await suspendNatVpsForMining(svc, probe.miningEvidence).catch((err) => {
              console.error(`[NAT VPS Monitor Cron] Failed to auto-suspend mining on #${svc.id}:`, err);
            });
            miningSuspendedIds.push(svc.id);
          }
        }

        const miningSuspendedSet = new Set(miningSuspendedIds);
        const activeReadyServices = readyServices.filter((svc) => !miningSuspendedSet.has(svc.id));

        const now = new Date();
        const nowMs = now.getTime();
        const rows = activeReadyServices.map((svc) => {
          const usage = liveUsageMap[svc.subdomain];
          const probe = probeMap.get(svc.id);
          const cpuLimitM = Math.max(250, Math.round((svc.cpuShares || 1) * 1000));
          const cpuPercent = Math.min(100, Number((((usage?.cpuMillicores || 0) / cpuLimitM) * 100).toFixed(1)));
          const memLimitMb = Math.max(1, svc.memoryMb || 512);
          const rawMemMb = usage?.memoryUsedMb && usage.memoryUsedMb > 0
            ? usage.memoryUsedMb
            : (probe?.cgroupMemMb || 0);
          const memoryUsedMb = Math.min(memLimitMb, Math.max(0, Math.round(rawMemMb)));
          const memoryPercent = Math.min(100, Number(((memoryUsedMb / memLimitMb) * 100).toFixed(1)));
          const diskPercent = probe
            ? Math.min(100, Number(((probe.diskUsedGb / Math.max(1, svc.storageGb || 10)) * 100).toFixed(1)))
            : 0;

          const curRx = probe ? BigInt(Math.max(0, Math.floor(probe.rxBytes))) : BigInt(0);
          const curTx = probe ? BigInt(Math.max(0, Math.floor(probe.txBytes))) : BigInt(0);
          const prev = prevByVpsId.get(svc.id);
          let rxKbps = 0;
          let txKbps = 0;
          if (probe && prev) {
            const deltaSec = (nowMs - prev.createdAt.getTime()) / 1000;
            if (deltaSec > 0 && deltaSec <= 600 && curRx >= prev.rxBytes && curTx >= prev.txBytes) {
              rxKbps = Number((((Number(curRx - prev.rxBytes)) * 8) / 1000 / deltaSec).toFixed(1));
              txKbps = Number((((Number(curTx - prev.txBytes)) * 8) / 1000 / deltaSec).toFixed(1));
            }
          }

          return {
            natVpsId: svc.id,
            cpuPercent,
            memoryPercent,
            memoryUsedMb,
            diskPercent,
            rxKbps,
            txKbps,
            rxBytes: curRx,
            txBytes: curTx,
            createdAt: now,
          };
        });

        if (rows.length > 0) {
          const inserted = await prisma.natVpsMetric.createMany({ data: rows });
          recordedMetricsCount = inserted.count;
        }
      }
    } catch (metricErr) {
      console.error('[NAT VPS Monitor Cron] Metric recording warning:', metricErr);
    }

    return NextResponse.json({
      success: true,
      monitoredCount: services.length,
      recordedMetricsCount,
      autoSuspendEnabled: result.autoSuspendEnabled,
      activeStreaks: Object.keys(result.streaks).length,
      autoSuspendedIds: result.autoSuspendedIds,
      miningSuspendedIds,
    });
  } catch (error: any) {
    console.error('[NAT VPS Monitor Cron] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  } finally {
    if (lockAcquired && redis) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}
