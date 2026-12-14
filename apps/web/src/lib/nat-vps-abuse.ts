import { prisma } from './prisma';
import { decryptDeterministic } from './encryption';
import {
  inspectNatVpsPod,
  scaleNatVpsDeployment,
  type NatVpsPodUsageSnapshot,
} from './k8s-nat-vps';
import { getNatVpsPlan, getNextNatVpsUpgradePlan } from './nat-vps-plans';
import { recordNatVpsLog } from './nat-vps-log';

export const NAT_VPS_RESOURCE_WARN_THRESHOLD = 85;
export const NAT_VPS_CPU_ABUSE_THRESHOLD = 99;
export const NAT_VPS_RAM_ABUSE_THRESHOLD = 99;
export const NAT_VPS_SUSTAINED_ABUSE_MS = 10 * 60 * 1000; // 10 consecutive minutes at >=99% CPU
export const NAT_VPS_RAM_SUSTAINED_MS = 5 * 60 * 1000; // 5 consecutive minutes at >=99% RAM (prevents OOMKill)
export const NAT_VPS_WARN_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6-hour cooldown between high-resource warning emails
const STREAK_GAP_RESET_MS = 3 * 60 * 1000; // Reset if not high within 3m window
const STREAKS_SETTING_KEY = 'nat_vps_abuse_streaks';
const WARNINGS_SETTING_KEY = 'nat_vps_high_resource_warnings';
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
  const [streakSetting, warningSetting, autoSuspendEnabled] = await Promise.all([
    prisma.setting.findUnique({ where: { key: STREAKS_SETTING_KEY } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: WARNINGS_SETTING_KEY } }).catch(() => null),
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

  let warnings: Record<string, number> = {};
  if (warningSetting?.value) {
    try {
      const parsed = JSON.parse(warningSetting.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        warnings = parsed;
      }
    } catch {
      warnings = {};
    }
  }

  const now = options?.nowMs ?? Date.now();
  const autoSuspendedIds: number[] = [];
  const activeIds = new Set<string>();
  let dirty = false;
  let warningsDirty = false;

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
    const warnCpu = cpuPercent >= NAT_VPS_RESOURCE_WARN_THRESHOLD;
    const warnRam = ramPercent >= NAT_VPS_RESOURCE_WARN_THRESHOLD;

    // Early warning email when CPU or RAM >= 85% (with 6h cooldown, skipped if about to suspend)
    if ((warnCpu || warnRam) && !(highCpu || highRam) && svc.user?.email) {
      const lastWarnedAt = Number(warnings[key] || 0);
      if (!lastWarnedAt || now - lastWarnedAt >= NAT_VPS_WARN_COOLDOWN_MS) {
        let offender: string | null = null;
        try {
          const inspection = await inspectNatVpsPod(svc);
          offender = inspection.topOffender;
        } catch {
          // Non-fatal if pod exec fails
        }
        const nextPlan = getNextNatVpsUpgradePlan(svc.planName || '', svc.cpuShares, ramLimitMb);
        const currentPlan = getNatVpsPlan(svc.planName || '');
        const currentPlanLabel = currentPlan
          ? `${currentPlan.name} (${svc.cpuShares} vCPU / ${ramLimitMb >= 1024 ? `${ramLimitMb / 1024} GB` : `${ramLimitMb} MB`} RAM)`
          : `${svc.planName || 'NAT VPS'} (${svc.cpuShares} vCPU / ${ramLimitMb} MB RAM)`;
        const recommendedPlanLabel = nextPlan
          ? `${nextPlan.name} (${nextPlan.cpuShares} vCPU / ${nextPlan.memoryMb >= 1024 ? `${nextPlan.memoryMb / 1024} GB` : `${nextPlan.memoryMb} MB`} RAM)`
          : null;

        try {
          const { sendNatVpsHighResourceWarningEmail } = await import('./email');
          await sendNatVpsHighResourceWarningEmail({
            email: svc.user.email,
            userName: svc.user.name || 'Customer',
            vpsId: svc.id,
            vpsName: svc.name,
            currentPlanLabel,
            recommendedPlanLabel,
            recommendedMonthlyPrice: nextPlan?.monthlyPrice ?? null,
            cpuPercent,
            ramPercent,
            memoryUsedMb: usage.memoryUsedMb,
            memoryLimitMb: ramLimitMb,
            offender,
          });
          warnings[key] = now;
          warningsDirty = true;
          await recordNatVpsLog({
            natVpsId: svc.id,
            action: 'RESOURCE_WARNING',
            actor: 'SYSTEM',
            detail: `Sent high resource warning email (CPU ${cpuPercent}%, RAM ${ramPercent}% >= ${NAT_VPS_RESOURCE_WARN_THRESHOLD}%).${
              offender ? ` Top process: ${offender}.` : ''
            }`,
          });
        } catch (err) {
          console.error(`[NAT VPS] Failed sending high-resource warning email for #${svc.id}:`, err);
        }
      }
    }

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
          `RAM usage ${ramPercent}% (${usage.memoryUsedMb} MB / ${ramLimitMb} MB, limit ${NAT_VPS_RAM_ABUSE_THRESHOLD}% for 5+ min)`
        );
      }

      const upgradeAdvice = nextPlan
        ? `Your container resources are full. Please upgrade to a higher plan (recommended: ${nextPlan.name} - ${nextPlan.cpuShares} vCPU / ${
            nextPlan.memoryMb >= 1024 ? `${nextPlan.memoryMb / 1024} GB` : `${nextPlan.memoryMb} MB`
          } RAM) to reactivate automatically with zero data loss.`
        : 'Your container resources are full on the highest tier. Please optimize heavy processes or contact support to migrate to Cloud VPS (KVM).';

      const reason = `Auto-suspended (Resource Limit): ${triggerDetails.join(' & ')}${
        offender ? ` - Top process: ${offender}` : ''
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

  for (const existingKey of Object.keys(warnings)) {
    if (!activeIds.has(existingKey) || now - Number(warnings[existingKey] || 0) > 24 * 60 * 60 * 1000) {
      delete warnings[existingKey];
      warningsDirty = true;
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

  if (warningsDirty) {
    await prisma.setting
      .upsert({
        where: { key: WARNINGS_SETTING_KEY },
        update: { value: JSON.stringify(warnings) },
        create: { key: WARNINGS_SETTING_KEY, value: JSON.stringify(warnings) },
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
  await prisma.natVpsService.update({
    where: { id: svc.id },
    data: {
      status: 'SUSPENDED',
      suspendReason: reason,
      terminationDate: null,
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
    }).catch(() => {});
    await sendAdminServiceSuspendedEmail(customerName, customerEmail, svc.name, 'NAT VPS').catch(() => {});
  }
}
