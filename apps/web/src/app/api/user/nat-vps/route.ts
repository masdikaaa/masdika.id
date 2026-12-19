import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { encryptDeterministic } from '@/lib/encryption';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
import { createServiceOrderInvoice } from '@/lib/payg-invoice';
import { getClientIp } from '@/lib/get-ip';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  sendAdminNewOrderEmail,
  sendCustomerPaymentSuccessEmail,
  sendNatVpsProvisionedEmail,
} from '@/lib/email';
import { isServiceEnabled } from '@/lib/service-availability';
import {
  getVoucherDurationMode,
  normalizeVoucherCode,
  redeemVoucherAtomicallyTx,
  releaseRedeemedVoucherTx,
  resolveStoredServicePricing,
  scheduleFirstMonthPaygVoucherRevertTx,
  validateVoucherEligibility,
  VoucherValidationError,
  type RedeemedVoucherResult,
} from '@/lib/vouchers';
import {
  calculateNatVpsPrice,
  getNatVpsBandwidthOptions,
  getActiveNatVpsOsTemplates,
  getNatVpsOsTemplate,
  resolveNatVpsTransitionStage,
} from '@/lib/nat-vps-plans';
import { getDynamicNatVpsPlans } from '@/lib/nat-vps-plans-server';
import {
  allocateNatVpsNodePortTx,
  applyNatVpsResources,
  checkNatVpsCapacity,
  deleteNatVpsResources,
  generateNatVpsPassword,
  getNatVpsClusterConfig,
  getNatVpsLiveClusterCapacity,
  getNatVpsMetrics,
  getNatVpsPodStatus,
  getNatVpsUsedK8sNodePorts,
  NAT_VPS_GLOBAL_LOCK_KEY,
  releaseNatVpsNodePortReservation,
} from '@/lib/k8s-nat-vps';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const rangeParam = (req.nextUrl.searchParams.get('range') || '14d').toLowerCase();
    const overviewRange: 'live' | '12h' | '24h' | '14d' | '30d' =
      rangeParam === 'live' || rangeParam === '12h' || rangeParam === '24h' || rangeParam === '14d' || rangeParam === '30d'
        ? rangeParam
        : '14d';
    const requestedVpsId = Number(req.nextUrl.searchParams.get('vpsId') || 0);

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [services, clusterConfig, capacity, dbUser, commitment, dynamicPlans, recentLogs, metricSamples] = await Promise.all([
      prisma.natVpsService.findMany({
        where: { userId: user.id, status: { not: 'TERMINATED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          portForwards: { orderBy: { createdAt: 'asc' } },
          domains: { orderBy: { createdAt: 'asc' } },
          logs: { orderBy: { createdAt: 'desc' }, take: 1, select: { action: true } },
        },
      }),
      getNatVpsClusterConfig().catch(() => null),
      checkNatVpsCapacity(0, 0, 0).catch(() => null),
      prisma.user.findUnique({ where: { id: user.id }, select: { balance: true, isSuspended: true } }),
      getUserServicesCommitment(user.id).catch(() => ({ totalMonthly: 0 })),
      getDynamicNatVpsPlans(),
      prisma.natVpsLog.findMany({
        where: { natVps: { userId: user.id } },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { natVps: { select: { id: true, name: true } } },
      }).catch(() => []),
      prisma.natVpsMetric.findMany({
        where: { natVps: { userId: user.id, status: { not: 'TERMINATED' } }, createdAt: { gte: thirtyDaysAgo } },
        orderBy: { createdAt: 'asc' },
        select: {
          natVpsId: true,
          cpuPercent: true,
          memoryPercent: true,
          memoryUsedMb: true,
          diskPercent: true,
          rxBytes: true,
          txBytes: true,
          rxKbps: true,
          txKbps: true,
          createdAt: true,
        },
      }).catch(() => []),
    ]);

    const syncedServices = await Promise.all(
      services.map(async (svc) => {
        let nextStatus = svc.status;
        let podReady = svc.status === 'RUNNING';
        let buildMessage = svc.status === 'RUNNING' ? 'Container is online and SSH port 22 is ready.' : '';
        const msSinceUpdate = Date.now() - new Date(svc.updatedAt).getTime();
        if (svc.status === 'PROVISIONING' || svc.status === 'RUNNING') {
          const live = await getNatVpsPodStatus(svc).catch(() => null);
          if (live) {
            podReady = svc.status === 'PROVISIONING' && msSinceUpdate <= 8000 ? false : live.podReady;
            buildMessage = live.buildMessage;
            if (svc.status === 'PROVISIONING' && live.podReady && msSinceUpdate > 8000) {
              nextStatus = 'RUNNING';
              await prisma.natVpsService.update({ where: { id: svc.id }, data: { status: 'RUNNING' } }).catch(() => {});
            }
          } else if (svc.status === 'PROVISIONING') {
            podReady = false;
          }
        }
        const effectivePodReady = nextStatus === 'PROVISIONING' ? false : podReady;
        const transitionStage = resolveNatVpsTransitionStage(
          nextStatus,
          effectivePodReady,
          svc.logs?.[0]?.action
        );
        const { rootPassword: _pwd, logs: _logs, ...rest } = svc;
        return {
          ...rest,
          status: nextStatus,
          podReady: effectivePodReady,
          transitionStage,
          buildMessage,
          sshCommand: `ssh root@${rest.publicIp || rest.host || clusterConfig?.publicIp || ''} -p ${rest.sshPort}`,
          defaultWebUrl: null,
        };
      })
    );

    const safeServices = syncedServices;

    // Aggregate latest resource metrics per instance and daily bandwidth series (last 14d)
    const latestByVps = new Map<number, (typeof metricSamples)[number]>();
    const peakBytesByVps = new Map<number, number>();
    const maxBytesByVpsDay = new Map<string, number>();
    for (const sample of metricSamples) {
      latestByVps.set(sample.natVpsId, sample);
      const dayKey = new Date(sample.createdAt).toISOString().slice(0, 10);
      const key = `${sample.natVpsId}:${dayKey}`;
      const totalBytes = Number(sample.rxBytes || 0) + Number(sample.txBytes || 0);
      if (totalBytes > (peakBytesByVps.get(sample.natVpsId) || 0)) {
        peakBytesByVps.set(sample.natVpsId, totalBytes);
      }
      const prev = maxBytesByVpsDay.get(key) || 0;
      if (totalBytes > prev) maxBytesByVpsDay.set(key, totalBytes);
    }

    const buildSeriesForSamples = (filterVpsId: number | null) => {
      const now = Date.now();
      const series: Array<{ label: string; gb: number; mb: number }> = [];

      if (overviewRange === 'live') {
        // Last 60 minutes in 5-minute buckets (12 points)
        const bucketMs = 5 * 60 * 1000;
        const bucketMax = new Map<number, number>();
        const cutoff = now - 60 * 60 * 1000;
        for (const sample of metricSamples) {
          if (filterVpsId !== null && sample.natVpsId !== filterVpsId) continue;
          const t = new Date(sample.createdAt).getTime();
          if (t < cutoff) continue;
          const bKey = Math.floor(t / bucketMs) * bucketMs;
          const bytes = Number(sample.rxBytes || 0) + Number(sample.txBytes || 0);
          if (bytes > (bucketMax.get(bKey) || 0)) bucketMax.set(bKey, bytes);
        }
        const currentBucket = Math.floor(now / bucketMs) * bucketMs;
        for (let i = 11; i >= 0; i--) {
          const bTs = currentBucket - i * bucketMs;
          const d = new Date(bTs);
          const label = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
          const bytes = bucketMax.get(bTs) || 0;
          series.push({
            label,
            gb: Number((bytes / (1024 * 1024 * 1024)).toFixed(4)),
            mb: Number((bytes / (1024 * 1024)).toFixed(2)),
          });
        }
        return series;
      }

      if (overviewRange === '12h' || overviewRange === '24h') {
        const hours = overviewRange === '12h' ? 12 : 24;
        const hourMs = 60 * 60 * 1000;
        const cutoff = now - hours * hourMs;
        const vpsHourMax = new Map<string, number>();
        for (const sample of metricSamples) {
          if (filterVpsId !== null && sample.natVpsId !== filterVpsId) continue;
          const t = new Date(sample.createdAt).getTime();
          if (t < cutoff) continue;
          const hTs = Math.floor(t / hourMs) * hourMs;
          const key = `${sample.natVpsId}:${hTs}`;
          const bytes = Number(sample.rxBytes || 0) + Number(sample.txBytes || 0);
          if (bytes > (vpsHourMax.get(key) || 0)) vpsHourMax.set(key, bytes);
        }
        const hourTotals = new Map<number, number>();
        for (const [k, b] of vpsHourMax.entries()) {
          const hTs = Number(k.split(':')[1]);
          hourTotals.set(hTs, (hourTotals.get(hTs) || 0) + b);
        }
        const currentHour = Math.floor(now / hourMs) * hourMs;
        for (let i = hours - 1; i >= 0; i--) {
          const hTs = currentHour - i * hourMs;
          const label = new Date(hTs).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
          const bytes = hourTotals.get(hTs) || 0;
          series.push({
            label,
            gb: Number((bytes / (1024 * 1024 * 1024)).toFixed(4)),
            mb: Number((bytes / (1024 * 1024)).toFixed(2)),
          });
        }
        return series;
      }

      const days = overviewRange === '30d' ? 30 : 14;
      const vpsDayMax = new Map<string, number>();
      for (const sample of metricSamples) {
        if (filterVpsId !== null && sample.natVpsId !== filterVpsId) continue;
        const dayKey = new Date(sample.createdAt).toISOString().slice(0, 10);
        const key = `${sample.natVpsId}:${dayKey}`;
        const bytes = Number(sample.rxBytes || 0) + Number(sample.txBytes || 0);
        if (bytes > (vpsDayMax.get(key) || 0)) vpsDayMax.set(key, bytes);
      }
      const dayTotals = new Map<string, number>();
      for (const [k, b] of vpsDayMax.entries()) {
        const dayKey = k.split(':')[1];
        dayTotals.set(dayKey, (dayTotals.get(dayKey) || 0) + b);
      }
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now - i * 24 * 60 * 60 * 1000);
        const dayKey = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const bytes = dayTotals.get(dayKey) || 0;
        series.push({
          label,
          gb: Number((bytes / (1024 * 1024 * 1024)).toFixed(4)),
          mb: Number((bytes / (1024 * 1024)).toFixed(2)),
        });
      }
      return series;
    };

    const bandwidthSeries = buildSeriesForSamples(null);

    const totalBandwidthBytes = Array.from(peakBytesByVps.values()).reduce(
      (sum, bytes) => sum + bytes,
      0
    );
    const totalBandwidthGb = Number((totalBandwidthBytes / (1024 * 1024 * 1024)).toFixed(2));

    const totalCpuShares = safeServices.reduce((sum, s) => sum + Number(s.cpuShares || 0), 0);
    const totalMemoryMb = safeServices.reduce((sum, s) => sum + Number(s.memoryMb || 0), 0);
    const totalStorageGb = safeServices.reduce((sum, s) => sum + Number(s.storageGb || 0), 0);
    const runningServices = safeServices.filter((s) => s.status === 'RUNNING');
    const avgCpuPercent =
      runningServices.length > 0
        ? Number(
            (
              runningServices.reduce((sum, s) => sum + Number(latestByVps.get(s.id)?.cpuPercent || 0), 0) /
              runningServices.length
            ).toFixed(1)
          )
        : 0;
    const usedMemoryMb = runningServices.reduce(
      (sum, s) => sum + Number(latestByVps.get(s.id)?.memoryUsedMb || 0),
      0
    );
    const usedStorageGb = Number(
      safeServices
        .reduce((sum, s) => {
          const pct = Number(latestByVps.get(s.id)?.diskPercent || 0);
          return sum + (Number(s.storageGb || 0) * pct) / 100;
        }, 0)
        .toFixed(1)
    );

    // When in 'live' mode, sample live pod metrics for the selected running VM
    let liveSample: Awaited<ReturnType<typeof getNatVpsMetrics>> | null = null;
    let liveSampleVpsId: number | null = null;
    if (overviewRange === 'live') {
      const targetVm =
        (requestedVpsId > 0 && safeServices.find((s) => s.id === requestedVpsId && s.status === 'RUNNING')) ||
        safeServices.find((s) => s.status === 'RUNNING') ||
        null;
      if (targetVm) {
        liveSampleVpsId = targetVm.id;
        liveSample = await getNatVpsMetrics(targetVm, { sampleWindowMs: 400 }).catch(() => null);
      }
    }

    const overviewById: Record<
      number,
      {
        totalBandwidthBytes: number;
        totalBandwidthGb: number;
        bandwidthSeries: Array<{ label: string; gb: number; mb: number }>;
        totalCpuShares: number;
        avgCpuPercent: number;
        totalMemoryMb: number;
        usedMemoryMb: number;
        totalStorageGb: number;
        usedStorageGb: number;
        liveUplinkKbps: number;
        uplinkPercent: number;
      }
    > = {};

    for (const s of safeServices) {
      const vmSeries = buildSeriesForSamples(s.id);
      const vmBwBytes = peakBytesByVps.get(s.id) || 0;
      const latest = latestByVps.get(s.id);
      const isRunning = s.status === 'RUNNING';
      const vmStorageGb = Number(s.storageGb || 0);
      const useLive = liveSample && liveSampleVpsId === s.id;
      const cpuPct = isRunning
        ? Number(Number(useLive ? liveSample!.cpuPercent : latest?.cpuPercent || 0).toFixed(1))
        : 0;
      const memUsed = isRunning
        ? Number(useLive ? liveSample!.memoryUsedMb : latest?.memoryUsedMb || 0)
        : 0;
      const diskUsed = useLive
        ? Number(Number(liveSample!.diskUsedGb || 0).toFixed(1))
        : Number(((vmStorageGb * Number(latest?.diskPercent || 0)) / 100).toFixed(1));
      const bwCapMbps = Math.max(1, Number(s.bandwidthMbps || 100));
      const totalKbps = isRunning
        ? Math.max(
            0,
            Math.round(
              useLive
                ? Number((liveSample as any)?.rxKbps || 0) + Number((liveSample as any)?.txKbps || 0)
                : Number(latest?.rxKbps || 0) + Number(latest?.txKbps || 0)
            )
          )
        : 0;
      const uplinkPct = isRunning
        ? Math.min(100, Number(((totalKbps / (bwCapMbps * 1000)) * 100).toFixed(1)))
        : 0;

      overviewById[s.id] = {
        totalBandwidthBytes: useLive
          ? Math.max(vmBwBytes, Number(liveSample!.rxBytes || 0) + Number(liveSample!.txBytes || 0))
          : vmBwBytes,
        totalBandwidthGb: Number((vmBwBytes / (1024 * 1024 * 1024)).toFixed(2)),
        bandwidthSeries: vmSeries,
        totalCpuShares: Number(s.cpuShares || 0),
        avgCpuPercent: cpuPct,
        totalMemoryMb: Number(s.memoryMb || 0),
        usedMemoryMb: memUsed,
        totalStorageGb: vmStorageGb,
        usedStorageGb: diskUsed,
        liveUplinkKbps: totalKbps,
        uplinkPercent: uplinkPct,
      };
    }

    return NextResponse.json({
      success: true,
      data: {
        services: safeServices,
        plans: dynamicPlans,
        osTemplates: getActiveNatVpsOsTemplates(),
        maxBandwidthMbps: clusterConfig?.maxBandwidthMbps || 300,
        bandwidthOptions: getNatVpsBandwidthOptions(clusterConfig?.maxBandwidthMbps || 300),
        userBalance: dbUser?.balance ?? 0,
        accountStatus: dbUser?.isSuspended ? 'Suspended' : 'Active',
        servicesCommitment: commitment?.totalMonthly ?? 0,
        overview: {
          totalBandwidthBytes,
          totalBandwidthGb,
          bandwidthSeries,
          totalCpuShares,
          avgCpuPercent,
          totalMemoryMb,
          usedMemoryMb,
          totalStorageGb,
          usedStorageGb,
        },
        overviewById,
        recentActivity: recentLogs.map((log) => ({
          id: log.id,
          natVpsId: log.natVpsId,
          serverName: log.natVps?.name || `NAT VPS #${log.natVpsId}`,
          action: log.action,
          status: log.status,
          detail: log.detail,
          createdAt: log.createdAt,
        })),
        cluster: {
          publicDomain: clusterConfig?.publicDomain || 'nat.masdika.id',
        },
        capacity,
        serviceEnabled: await isServiceEnabled('nat_vps_enabled'),
      },
    });
  } catch (error: any) {
    console.error('[NAT VPS GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const clientIp = getClientIp(req);
    if (!(await checkRateLimit('NAT_VPS_CREATE', `${user.id}:${clientIp}`, 10, 60))) {
      return NextResponse.json(
        { error: 'Too many NAT VPS deployment requests. Please wait a moment.' },
        { status: 429 }
      );
    }

    const featureSettings = await prisma.setting.findMany({
      where: { key: { in: ['nat_vps_enabled', 'enable_nat_vps'] } },
    });
    if (featureSettings.some((s) => s.value === 'false')) {
      return NextResponse.json({ error: 'NAT VPS service is currently disabled by administrator.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const rawName = String(body.name || body.hostname || '').trim();
    const safeName = rawName.replace(/[^a-zA-Z0-9-_\s]/g, '').trim() || `nat-vps-${Date.now().toString().slice(-4)}`;
    const hostnameSlug =
      safeName
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24) || 'natvps';

    const dynamicPlans = await getDynamicNatVpsPlans();
    const planCode = String(body.planCode || body.planId || 'NAT-1C512M').trim().toUpperCase();
    if (!dynamicPlans.some((p) => p.code === planCode)) {
      return NextResponse.json({ error: 'Invalid NAT VPS plan selected.' }, { status: 400 });
    }
    const osTemplate = getNatVpsOsTemplate(String(body.osTemplate || body.osId || 'ubuntu-24.04'));
    if (osTemplate.deprecated) {
      return NextResponse.json({ error: 'Selected OS template is deprecated and unavailable for new orders.' }, { status: 400 });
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
    const requestedStorageGb = body.storageGb !== undefined ? Number(body.storageGb) : 0;
    if (!Number.isFinite(requestedStorageGb) || requestedStorageGb < 0 || requestedStorageGb > 100_000) {
      return NextResponse.json({ error: 'Invalid storage allocation requested.' }, { status: 400 });
    }

    const cfg = await getNatVpsClusterConfig();
    const { plan } = calculateNatVpsPrice(planCode, 0, undefined, dynamicPlans);
    const finalStorageGb = Math.ceil(Math.max(plan.storageGb, requestedStorageGb || plan.storageGb));
    if (!Number.isSafeInteger(finalStorageGb) || finalStorageGb > 100_000) {
      return NextResponse.json({ error: 'Invalid storage allocation requested.' }, { status: 400 });
    }
    const requestedBandwidthMbps =
      body.bandwidthMbps !== undefined ? Number(body.bandwidthMbps) : plan.bandwidthMbps;
    if (
      !Number.isFinite(requestedBandwidthMbps) ||
      requestedBandwidthMbps < plan.bandwidthMbps ||
      requestedBandwidthMbps > cfg.maxBandwidthMbps
    ) {
      return NextResponse.json(
        { error: `Bandwidth must be between ${plan.bandwidthMbps} Mbps and ${cfg.maxBandwidthMbps} Mbps.` },
        { status: 400 }
      );
    }
    const pricing = calculateNatVpsPrice(plan.code, finalStorageGb, requestedBandwidthMbps, dynamicPlans);

    const liveCap = cfg.autoCapacity ? await getNatVpsLiveClusterCapacity().catch(() => null) : null;

    // 1. Pre-flight capacity check BEFORE entering the lock / creating any DB record
    const capacity = await checkNatVpsCapacity(plan.cpuShares, plan.memoryMb, finalStorageGb, {
      clusterConfig: cfg,
      liveCapacity: liveCap,
    });
    if (!capacity.available) {
      return NextResponse.json(
        { error: capacity.reason || 'NAT VPS cluster capacity is currently full.' },
        { status: 503 }
      );
    }

    // 2. Balance, Suspension & Commitment Check (Consistent with Managed DB & Managed App)
    const upfrontAmount = billingMode === 'MONTHLY' ? pricing.monthlyPrice : pricing.hourlyRate;
    const [dbUser, commitment] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: { balance: true, isSuspended: true, suspendReason: true } }),
      getUserServicesCommitment(user.id),
    ]);
    if (!dbUser || dbUser.isSuspended) {
      return NextResponse.json(
        { error: dbUser?.suspendReason || 'Your account is currently suspended. Order creation is disabled.' },
        { status: 403 }
      );
    }

    let preCheckUpfrontMonthly = pricing.monthlyPrice;
    if (cleanVoucherCode) {
      const preVoucher = await prisma.voucher.findUnique({ where: { code: cleanVoucherCode } });
      const preAlreadyUsed = preVoucher
        ? Boolean(
            await prisma.voucherUsage.findUnique({
              where: { userId_voucherId: { userId: user.id, voucherId: preVoucher.id } },
              select: { id: true },
            })
          )
        : false;
      const preDiscount = await validateVoucherEligibility({
        voucher: preVoucher,
        userId: user.id,
        alreadyUsed: preAlreadyUsed,
        serviceType: 'NAT_VPS',
        planName: plan.code,
        baseMonthlyPrice: pricing.monthlyPrice,
        baseHourlyRate: pricing.hourlyRate,
      });
      const durationMode = await getVoucherDurationMode(preVoucher!.id);
      const preVoucherPricing = resolveStoredServicePricing({
        billingMode,
        baseMonthlyPrice: pricing.monthlyPrice,
        baseHourlyRate: pricing.hourlyRate,
        redeemedVoucher: {
          ...preDiscount,
          voucherId: preVoucher!.id,
          voucherCode: preVoucher!.code,
          durationMode,
        },
      });
      preCheckUpfrontMonthly = preVoucherPricing.upfrontMonthlyPrice;
    }

    const currentBalance = dbUser?.balance ?? 0;
    const totalRequiredBalance = commitment.totalMonthly + preCheckUpfrontMonthly;

    if (currentBalance < totalRequiredBalance) {
      return NextResponse.json(
        {
          error: `Insufficient balance for monthly commitment. Required balance: Rp ${totalRequiredBalance.toLocaleString('id-ID')}. Please top up your balance first.`,
        },
        { status: 402 }
      );
    }

    // Pre-fetch K8s NodePorts before acquiring PostgreSQL advisory locks (fast + non-blocking)
    const k8sUsedPorts = await getNatVpsUsedK8sNodePorts();
    const plainPassword = generateNatVpsPassword(16);
    const encryptedPassword = encryptDeterministic(plainPassword);

    // 3. Atomic DB transaction serialized across all replicas via PostgreSQL advisory lock:
    // enforces cluster capacity, balance/commitment, voucher atomicity, unique NodePort & subdomain, and invoice creation.
    let allocatedSshPort: number | null = null;
    let created: { vps: any; upfrontAmount: number; voucherId: number | null };
    try {
      created = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${NAT_VPS_GLOBAL_LOCK_KEY})`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;

          let redeemedVoucher: RedeemedVoucherResult | null = null;
          if (cleanVoucherCode) {
            redeemedVoucher = await redeemVoucherAtomicallyTx(tx, {
              code: cleanVoucherCode,
              userId: user.id,
              serviceType: 'NAT_VPS',
              planName: plan.code,
              baseMonthlyPrice: pricing.monthlyPrice,
              baseHourlyRate: pricing.hourlyRate,
            });
          }

          const voucherPricing = resolveStoredServicePricing({
            billingMode,
            baseMonthlyPrice: pricing.monthlyPrice,
            baseHourlyRate: pricing.hourlyRate,
            redeemedVoucher,
          });
          const effectiveMonthly = voucherPricing.storedMonthlyPrice;
          const effectiveHourly = voucherPricing.storedHourlyRate;
          const txUpfrontAmount =
            billingMode === 'MONTHLY' ? voucherPricing.upfrontMonthlyPrice : voucherPricing.upfrontHourlyRate;

          const txCapacity = await checkNatVpsCapacity(plan.cpuShares, plan.memoryMb, finalStorageGb, {
            tx,
            clusterConfig: cfg,
            liveCapacity: liveCap,
          });
          if (!txCapacity.available) {
            throw new Error(
              `CLUSTER_CAPACITY_FULL:${txCapacity.reason || 'NAT VPS cluster capacity is currently full.'}`
            );
          }

          const txCommitment = await getUserServicesCommitment(user.id, tx);
          const txRequiredBalance = txCommitment.totalMonthly + voucherPricing.upfrontMonthlyPrice;
          const updated = await tx.user.updateMany({
            where: { id: user.id, isSuspended: false, balance: { gte: txRequiredBalance } },
            data: {
              ...(txUpfrontAmount > 0 ? { balance: { decrement: txUpfrontAmount } } : {}),
            },
          });
          if (updated.count !== 1) {
            throw new Error('INSUFFICIENT_BALANCE');
          }

          const sshPort = await allocateNatVpsNodePortTx(tx, { k8sUsedPorts });
          allocatedSshPort = sshPort;

          let subdomain = `${hostnameSlug}-${crypto.randomBytes(2).toString('hex')}`.slice(0, 32);
          for (let attempt = 0; attempt < 5; attempt++) {
            const existingSub = await tx.natVpsService.findUnique({
              where: { subdomain },
              select: { id: true },
            });
            if (!existingSub) break;
            subdomain = `${hostnameSlug}-${crypto.randomBytes(3).toString('hex')}`.slice(0, 32);
          }

          const terminationDate =
            billingMode === 'MONTHLY' ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null;

          const vps = await tx.natVpsService.create({
            data: {
              userId: user.id,
              name: safeName,
              hostname: subdomain,
              subdomain,
              osTemplate: osTemplate.id,
              planName: plan.code,
              region: 'Sidoarjo',
              host: cfg.publicIp,
              publicIp: cfg.publicIp,
              localIp: cfg.localIp,
              sshPort,
              rootPassword: encryptedPassword,
              cpuShares: plan.cpuShares,
              memoryMb: plan.memoryMb,
              storageGb: finalStorageGb,
              storageType: 'HDD',
              bandwidthMbps: pricing.bandwidthMbps,
              maxPortForwards: plan.maxPortForwards,
              maxDomains: plan.maxDomains,
              billingMode,
              monthlyPrice: effectiveMonthly,
              hourlyRate: effectiveHourly,
              accumulatedCost: billingMode === 'PAYG' ? txUpfrontAmount : 0,
              lastBilledAt: new Date(),
              status: 'PROVISIONING',
              terminationDate,
              k8sNamespace: cfg.namespace,
              k8sDeployment: `nat-${subdomain}`,
              k8sService: `nat-ssh-${subdomain}`,
              k8sPvc: `nat-pvc-${subdomain}`,
            },
          });

          if (voucherPricing.shouldSchedulePaygRevert) {
            await scheduleFirstMonthPaygVoucherRevertTx(tx, {
              serviceModel: 'natVpsService',
              serviceId: vps.id,
              normalMonthlyPrice: pricing.monthlyPrice,
              normalHourlyRate: pricing.hourlyRate,
            });
          }

          await createServiceOrderInvoice(tx, {
            userId: user.id,
            serviceIdField: 'natVpsServiceId',
            serviceId: vps.id,
            type: 'NAT_VPS',
            amount: txUpfrontAmount,
            billingMode,
            serviceName: safeName,
            extraDetails: {
              planName: plan.code,
              osTemplate: osTemplate.label,
              cpuShares: plan.cpuShares,
              memoryMb: plan.memoryMb,
              storageGb: finalStorageGb,
              storageType: 'HDD',
              bandwidthMbps: pricing.bandwidthMbps,
              sshPort,
              billingMode,
              ...(redeemedVoucher ? { voucherCode: redeemedVoucher.voucherCode, discountLabel: redeemedVoucher.discountLabel } : {}),
            },
          });

          return { vps, upfrontAmount: txUpfrontAmount, voucherId: redeemedVoucher?.voucherId || null };
        },
        { maxWait: 20000, timeout: 20000 }
      );
    } catch (txErr) {
      if (allocatedSshPort !== null) releaseNatVpsNodePortReservation(allocatedSshPort);
      throw txErr;
    }

    // 4. Provision on Kubernetes with full rollback on failure
    try {
      await applyNatVpsResources(created.vps);
      const { recordNatVpsLog } = await import('@/lib/nat-vps-log');
      await recordNatVpsLog({
        natVpsId: created.vps.id,
        action: 'CREATE',
        actor: 'USER',
        detail: `Provisioned ${plan.name} (${osTemplate.label}, ${billingMode}).`,
      });
    } catch (k8sErr: any) {
      console.error('[NAT VPS Provisioning Rollback] K8s error:', k8sErr);
      releaseNatVpsNodePortReservation(created.vps.sshPort);
      await deleteNatVpsResources(created.vps).catch(() => {});
      await prisma.$transaction(async (tx) => {
        if (created.voucherId) {
          await releaseRedeemedVoucherTx(tx, user.id, created.voucherId);
        }
        await tx.invoice
          .deleteMany({
            where: {
              userId: user.id,
              type: 'NAT_VPS',
              details: { contains: `"natVpsServiceId":${created.vps.id}` },
            },
          })
          .catch(() => {});
        await tx.natVpsService.delete({ where: { id: created.vps.id } }).catch(() => {});
        if (created.upfrontAmount > 0) {
          await tx.user.update({
            where: { id: user.id },
            data: { balance: { increment: created.upfrontAmount } },
          });
        }
      });
      return NextResponse.json(
        { error: `Failed to provision NAT VPS container on cluster: ${k8sErr?.message || 'Cluster error'}` },
        { status: 500 }
      );
    }

    // 5. Symmetrical customer & admin order emails (+ SSH credentials email)
    sendCustomerPaymentSuccessEmail({
      toEmail: user.email,
      customerName: user.name,
      type: 'SUBSCRIPTION',
      invoiceNumber: `NAT-VPS-${created.vps.id}`,
      planName: `${plan.name} (${plan.cpuShares} vCPU / ${plan.memoryMb} MB / ${finalStorageGb} GB HDD)`,
      serviceName: `NAT VPS - ${safeName}`,
      amount: created.upfrontAmount,
      billingMode,
    }).catch(() => {});

    sendNatVpsProvisionedEmail({
      toEmail: user.email,
      customerName: user.name,
      vpsId: created.vps.id,
      name: safeName,
      hostname: created.vps.hostname,
      osLabel: osTemplate.label,
      planName: `${plan.name} (${plan.cpuShares} vCPU / ${plan.memoryMb} MB / ${finalStorageGb} GB HDD)`,
      publicIp: cfg.publicIp,
      publicDomain: cfg.publicDomain,
      sshPort: created.vps.sshPort,
      rootPassword: plainPassword,
      username: 'root',
    }).catch(() => {});

    sendAdminNewOrderEmail({
      customerName: user.name,
      customerEmail: user.email,
      type: 'SUBSCRIPTION',
      planName: plan.code,
      serviceName: 'NAT_VPS',
      amount: created.upfrontAmount,
      paymentMethod: 'Account Balance',
      invoiceNumber: `NAT-VPS-${created.vps.id}`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: {
        id: created.vps.id,
        subdomain: created.vps.subdomain,
        sshPort: created.vps.sshPort,
        sshCommand: `ssh root@${cfg.publicDomain} -p ${created.vps.sshPort}`,
      },
    });
  } catch (error: any) {
    if (error instanceof VoucherValidationError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error?.message === 'INSUFFICIENT_BALANCE') {
      return NextResponse.json({ error: 'Insufficient account balance.' }, { status: 402 });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('CLUSTER_CAPACITY_FULL:')) {
      return NextResponse.json(
        { error: error.message.slice('CLUSTER_CAPACITY_FULL:'.length) || 'NAT VPS cluster capacity is currently full.' },
        { status: 503 }
      );
    }
    if (typeof error?.message === 'string' && error.message.startsWith('NO_AVAILABLE_PORT:')) {
      return NextResponse.json(
        { error: error.message.slice('NO_AVAILABLE_PORT:'.length) || 'No available NodePorts remaining.' },
        { status: 503 }
      );
    }
    console.error('[NAT VPS POST] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
