import { prisma } from './prisma';
import { decryptDeterministic } from './encryption';
import {
  inspectNatVpsPod,
  scaleNatVpsDeployment,
  type NatVpsPodUsageSnapshot,
} from './k8s-nat-vps';
import { getNatVpsPlan, getNextNatVpsUpgradePlan } from './nat-vps-plans';
import { recordNatVpsLog } from './nat-vps-log';

export const NAT_VPS_CPU_ABUSE_THRESHOLD = 95;
export const NAT_VPS_RAM_ABUSE_THRESHOLD = 90;
export const NAT_VPS_SUSTAINED_ABUSE_MS = 10 * 60 * 1000; // 10 consecutive minutes at >=95% CPU
export const NAT_VPS_RAM_SUSTAINED_MS = 2 * 60 * 1000; // 2 consecutive minutes at >=90% RAM (prevents OOMKill)
const STREAK_GAP_RESET_MS = 3 * 60 * 1000; // Reset if not high within 3m window
const STREAKS_SETTING_KEY = 'nat_vps_abuse_streaks';
const AUTO_SUSPEND_SETTING_KEY = 'nat_vps_auto_suspend_enabled';

export interface NatVpsAbuseStreak {
  firstHighAt: number;
  lastSeenAt: number;
  lastCpu: number;
  lastRam?: number;
  firstHighCpuAt?: number;
  lastHighCpuAt?: number;
  firstHighRamAt?: number;
  lastHighRamAt?: number;
}

export function isResourceExhaustionSuspension(reason: string | null | undefined): boolean {
  if (!reason) return false;
  const r = reason.toLowerCase();
  if (r.includes('[abuse_locked]') || r.includes('administrator')) return false;
  return (
    r.includes('resource limit') ||
    r.includes('cpu usage >=') ||
    r.includes('ram usage >=') ||
    r.includes('memory usage >=') ||
    r.includes('upgrade to a higher plan') ||
    r.includes('upgrade your plan')
  );
}

export async function getNatVpsAutoSuspendEnabled(): Promise<boolean> {
  const row = await prisma.setting.findUnique({ where: { key: AUTO_SUSPEND_SETTING_KEY } }).catch(() => null);
  return row?.value !== 'false';
}

export async function setNatVpsAutoSuspendEnabled(enabled: boolean): Promise<void> {
  await prisma.setting.upsert({
    where: { key: AUTO_SUSPEND_SETTING_KEY },
    update: { value: enabled ? 'true' : 'false' },
    create: { key: AUTO_SUSPEND_SETTING_KEY, value: enabled ? 'true' : 'false' },
  });
}

export async function evaluateNatVpsAbuseStreaks(
  services: Array<{
    id: number;
    userId: number;
    name: string;
    subdomain: string;
    planName?: string;
    status: string;
    cpuShares: number;
    memoryMb?: number;
    storageGb?: number;
    hourlyRate: number;
    k8sNamespace?: string | null;
    user?: { name?: string | null; email?: string | null } | null;
  }>,
  liveUsageMap: Record<string, NatVpsPodUsageSnapshot>,
  options?: { nowMs?: number }
): Promise<{
  streaks: Record<string, NatVpsAbuseStreak>;
  autoSuspendEnabled: boolean;
  autoSuspendedIds: number[];
}> {
  const [streakSetting, autoSuspendEnabled] = await Promise.all([
    prisma.setting.findUnique({ where: { key: STREAKS_SETTING_KEY } }).catch(() => null),
    getNatVpsAutoSuspendEnabled(),
  ]);

  let streaks: Record<string, NatVpsAbuseStreak> = {};
  if (streakSetting?.value) {
    try {
      const parsed = JSON.parse(streakSetting.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        streaks = parsed;
      }
    } catch {
      streaks = {};
    }
  }

  const now = options?.nowMs ?? Date.now();
  const autoSuspendedIds: number[] = [];
  const activeIds = new Set<string>();
  let dirty = false;

  for (const svc of services) {
    const key = String(svc.id);
    activeIds.add(key);

    if (svc.status !== 'RUNNING') {
      if (streaks[key]) {
        delete streaks[key];
        dirty = true;
      }
      continue;
    }

    const usage = liveUsageMap[svc.subdomain];
    if (!usage) continue;

    const cpuLimitM = Math.max(250, Math.round((svc.cpuShares || 1) * 1000));
    const cpuPercent = Math.min(100, Number(((usage.cpuMillicores / cpuLimitM) * 100).toFixed(1)));
    const ramLimitMb = Math.max(256, Number(svc.memoryMb || 512));
    const ramPercent = Math.min(100, Number(((usage.memoryUsedMb / ramLimitMb) * 100).toFixed(1)));

    const highCpu = cpuPercent >= NAT_VPS_CPU_ABUSE_THRESHOLD;
    const highRam = ramPercent >= NAT_VPS_RAM_ABUSE_THRESHOLD;

    if (!highCpu && !highRam) {
      if (streaks[key]) {
        delete streaks[key];
        dirty = true;
      }
      continue;
    }

    const prev = streaks[key];
    let firstHighCpuAt: number | undefined;
    let lastHighCpuAt: number | undefined;
    if (highCpu) {
      const prevCpuTs = prev?.lastHighCpuAt ?? (prev && !prev.firstHighRamAt ? prev.lastSeenAt : undefined);
      const prevCpuStart = prev?.firstHighCpuAt ?? prev?.firstHighAt;
      const continuousCpu = Boolean(prevCpuTs && prevCpuStart && now - prevCpuTs <= STREAK_GAP_RESET_MS);
      firstHighCpuAt = continuousCpu ? prevCpuStart! : now;
      lastHighCpuAt = now;
    }

    let firstHighRamAt: number | undefined;
    let lastHighRamAt: number | undefined;
    if (highRam) {
      const prevRamTs = prev?.lastHighRamAt;
      const prevRamStart = prev?.firstHighRamAt;
      const continuousRam = Boolean(prevRamTs && prevRamStart && now - prevRamTs <= STREAK_GAP_RESET_MS);
      firstHighRamAt = continuousRam ? prevRamStart! : now;
      lastHighRamAt = now;
    }

    const firstHighAt = Math.min(
      firstHighCpuAt ?? Number.POSITIVE_INFINITY,
      firstHighRamAt ?? Number.POSITIVE_INFINITY
    );

    streaks[key] = {
      firstHighAt,
      lastSeenAt: now,
      lastCpu: cpuPercent,
      lastRam: ramPercent,
      ...(firstHighCpuAt !== undefined ? { firstHighCpuAt, lastHighCpuAt } : {}),
      ...(firstHighRamAt !== undefined ? { firstHighRamAt, lastHighRamAt } : {}),
    };
    dirty = true;

    const cpuSustainedMs = firstHighCpuAt !== undefined ? now - firstHighCpuAt : 0;
    const ramSustainedMs = firstHighRamAt !== undefined ? now - firstHighRamAt : 0;
    const cpuTriggered = highCpu && cpuSustainedMs >= NAT_VPS_SUSTAINED_ABUSE_MS;
    const ramTriggered = highRam && ramSustainedMs >= NAT_VPS_RAM_SUSTAINED_MS;

    if (autoSuspendEnabled && (cpuTriggered || ramTriggered)) {
      let offender: string | null = null;
      try {
        const inspection = await inspectNatVpsPod(svc);
        offender = inspection.topOffender;
      } catch {
        // Fallback if pod exec fails
      }

      const nextPlan = getNextNatVpsUpgradePlan(svc.planName || '', svc.cpuShares, ramLimitMb);
      const triggerDetails: string[] = [];
      if (cpuTriggered) {
        triggerDetails.push(`CPU usage ${cpuPercent}% (limit ${NAT_VPS_CPU_ABUSE_THRESHOLD}% for 10+ min)`);
      }
      if (ramTriggered) {
        triggerDetails.push(
          `RAM usage ${ramPercent}% (${usage.memoryUsedMb} MB / ${ramLimitMb} MB, limit ${NAT_VPS_RAM_ABUSE_THRESHOLD}% for 2+ min)`
        );
      }

      const upgradeAdvice = nextPlan
        ? `Your container resources are full. Please upgrade to a higher plan (recommended: ${nextPlan.name} — ${nextPlan.cpuShares} vCPU / ${
            nextPlan.memoryMb >= 1024 ? `${nextPlan.memoryMb / 1024} GB` : `${nextPlan.memoryMb} MB`
          } RAM) to reactivate automatically with zero data loss.`
        : 'Your container resources are full on the highest tier. Please optimize heavy processes or contact support to migrate to Cloud VPS (KVM).';

      const reason = `Auto-suspended (Resource Limit): ${triggerDetails.join(' & ')}${
        offender ? ` — Top process: ${offender}` : ''
      }. ${upgradeAdvice}`;

      await suspendNatVpsForResourceLimit(
        svc,
        reason,
        {
          cpuPercent,
          ramPercent,
          memoryUsedMb: usage.memoryUsedMb,
          memoryLimitMb: ramLimitMb,
          offender,
          nextPlan,
        },
        now
      );

      delete streaks[key];
      autoSuspendedIds.push(svc.id);
      dirty = true;
    }
  }

  for (const existingKey of Object.keys(streaks)) {
    if (!activeIds.has(existingKey)) {
      delete streaks[existingKey];
      dirty = true;
    }
  }

  if (dirty) {
    await prisma.setting
      .upsert({
        where: { key: STREAKS_SETTING_KEY },
        update: { value: JSON.stringify(streaks) },
        create: { key: STREAKS_SETTING_KEY, value: JSON.stringify(streaks) },
      })
      .catch(() => {});
  }

  return { streaks, autoSuspendEnabled, autoSuspendedIds };
}

async function suspendNatVpsForResourceLimit(
  svc: {
    id: number;
    name: string;
    subdomain: string;
    planName?: string;
    cpuShares: number;
    memoryMb?: number;
    storageGb?: number;
    hourlyRate: number;
    k8sNamespace?: string | null;
    user?: { name?: string | null; email?: string | null } | null;
  },
  reason: string,
  details: {
    cpuPercent: number;
    ramPercent: number;
    memoryUsedMb: number;
    memoryLimitMb: number;
    offender: string | null;
    nextPlan: ReturnType<typeof getNextNatVpsUpgradePlan>;
  },
  now: number
) {
  await scaleNatVpsDeployment(svc, 0).catch(() => {});
  const termDate = new Date(now + 3 * 24 * 60 * 60 * 1000);
  await prisma.natVpsService.update({
    where: { id: svc.id },
    data: {
      status: 'SUSPENDED',
      suspendReason: reason,
      terminationDate: termDate,
    },
  });

  await recordNatVpsLog({
    natVpsId: svc.id,
    action: 'SUSPEND',
    actor: 'SYSTEM',
    detail: reason,
  }).catch(() => {});

  const customerEmail = svc.user?.email ? decryptDeterministic(svc.user.email) || svc.user.email : '';
  const customerName = svc.user?.name ? decryptDeterministic(svc.user.name) || svc.user.name : 'Customer';
  if (customerEmail) {
    const currentPlan = getNatVpsPlan(svc.planName || '');
    const { sendNatVpsResourceSuspendedEmail, sendAdminServiceSuspendedEmail } = await import('./email');
    await sendNatVpsResourceSuspendedEmail({
      email: customerEmail,
      userName: customerName,
      vpsId: svc.id,
      vpsName: svc.name,
      currentPlanLabel: `${currentPlan.name} (${svc.cpuShares} vCPU / ${details.memoryLimitMb} MB RAM)`,
      recommendedPlanLabel: details.nextPlan
        ? `${details.nextPlan.name} (${details.nextPlan.cpuShares} vCPU / ${
            details.nextPlan.memoryMb >= 1024
              ? `${details.nextPlan.memoryMb / 1024} GB`
              : `${details.nextPlan.memoryMb} MB`
          } RAM / ${details.nextPlan.storageGb} GB HDD)`
        : null,
      recommendedMonthlyPrice: details.nextPlan?.monthlyPrice ?? null,
      cpuPercent: details.cpuPercent,
      ramPercent: details.ramPercent,
      memoryUsedMb: details.memoryUsedMb,
      memoryLimitMb: details.memoryLimitMb,
      offender: details.offender,
      terminationDate: termDate,
    }).catch(() => {});
    await sendAdminServiceSuspendedEmail(customerName, customerEmail, svc.name, 'NAT VPS').catch(() => {});
  }
}
