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
export const NAT_VPS_MIN_WARN_THRESHOLD = 50;
export const NAT_VPS_MAX_WARN_THRESHOLD = 98;
export const NAT_VPS_DEFAULT_WARN_COOLDOWN_HOURS = 24;
export const NAT_VPS_MIN_WARN_COOLDOWN_HOURS = 1;
export const NAT_VPS_MAX_WARN_COOLDOWN_HOURS = 168;
export const NAT_VPS_CPU_ABUSE_THRESHOLD = 99;
export const NAT_VPS_RAM_ABUSE_THRESHOLD = 99;
export const NAT_VPS_SUSTAINED_ABUSE_MS = 10 * 60 * 1000; // 10 consecutive minutes at >=99% CPU
export const NAT_VPS_RAM_SUSTAINED_MS = 5 * 60 * 1000; // 5 consecutive minutes at >=99% RAM (prevents OOMKill)
export const NAT_VPS_WARN_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24-hour (once per day) cooldown between high-resource warning emails
const STREAK_GAP_RESET_MS = 3 * 60 * 1000; // Reset if not high within 3m window
const STREAKS_SETTING_KEY = 'nat_vps_abuse_streaks';
const WARNINGS_SETTING_KEY = 'nat_vps_high_resource_warnings';
const ALERT_PREFS_SETTING_KEY = 'nat_vps_resource_alert_prefs';
const AUTO_SUSPEND_SETTING_KEY = 'nat_vps_auto_suspend_enabled';

export interface NatVpsResourceAlertPref {
  enabled: boolean;
  thresholdPercent: number;
  cooldownHours: number;
}

export function normalizeNatVpsResourceAlertPref(
  input?: Partial<NatVpsResourceAlertPref> | null
): NatVpsResourceAlertPref {
  const enabled = typeof input?.enabled === 'boolean' ? input.enabled : false;
  const rawThreshold = Number(input?.thresholdPercent);
  const thresholdPercent = Number.isFinite(rawThreshold)
    ? Math.min(NAT_VPS_MAX_WARN_THRESHOLD, Math.max(NAT_VPS_MIN_WARN_THRESHOLD, Math.round(rawThreshold)))
    : NAT_VPS_RESOURCE_WARN_THRESHOLD;
  const rawCooldown = Number(input?.cooldownHours);
  const cooldownHours = Number.isFinite(rawCooldown)
    ? Math.min(NAT_VPS_MAX_WARN_COOLDOWN_HOURS, Math.max(NAT_VPS_MIN_WARN_COOLDOWN_HOURS, Math.round(rawCooldown)))
    : NAT_VPS_DEFAULT_WARN_COOLDOWN_HOURS;
  return { enabled, thresholdPercent, cooldownHours };
}

export async function getNatVpsResourceAlertPrefsMap(): Promise<Record<string, NatVpsResourceAlertPref>> {
  const row = await prisma.setting.findUnique({ where: { key: ALERT_PREFS_SETTING_KEY } }).catch(() => null);
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, NatVpsResourceAlertPref> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object') {
        result[k] = normalizeNatVpsResourceAlertPref(v as Partial<NatVpsResourceAlertPref>);
      }
    }
    return result;
  } catch {
    return {};
  }
}

export async function getNatVpsResourceAlertPref(vpsId: number): Promise<NatVpsResourceAlertPref> {
  const map = await getNatVpsResourceAlertPrefsMap();
  return normalizeNatVpsResourceAlertPref(map[String(vpsId)]);
}

export async function setNatVpsResourceAlertPref(
  vpsId: number,
  pref: Partial<NatVpsResourceAlertPref>
): Promise<NatVpsResourceAlertPref> {
  const map = await getNatVpsResourceAlertPrefsMap();
  const normalized = normalizeNatVpsResourceAlertPref({
    ...map[String(vpsId)],
    ...pref,
  });
  map[String(vpsId)] = normalized;
  await prisma.setting.upsert({
    where: { key: ALERT_PREFS_SETTING_KEY },
    update: { value: JSON.stringify(map) },
    create: { key: ALERT_PREFS_SETTING_KEY, value: JSON.stringify(map) },
  });
  return normalized;
}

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
  const [streakSetting, warningSetting, alertPrefsSetting, autoSuspendEnabled] = await Promise.all([
    prisma.setting.findUnique({ where: { key: STREAKS_SETTING_KEY } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: WARNINGS_SETTING_KEY } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: ALERT_PREFS_SETTING_KEY } }).catch(() => null),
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

  let alertPrefs: Record<string, Partial<NatVpsResourceAlertPref>> = {};
  if (alertPrefsSetting?.value) {
    try {
      const parsed = JSON.parse(alertPrefsSetting.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        alertPrefs = parsed;
      }
    } catch {
      alertPrefs = {};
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

    const alertPref = normalizeNatVpsResourceAlertPref(alertPrefs[key]);
    const warnThreshold = alertPref.thresholdPercent;

    const highCpu = cpuPercent >= NAT_VPS_CPU_ABUSE_THRESHOLD;
    const highRam = ramPercent >= NAT_VPS_RAM_ABUSE_THRESHOLD;
    const warnCpu = cpuPercent >= warnThreshold;
    const warnRam = ramPercent >= warnThreshold;

    // Early warning email when enabled & CPU or RAM >= custom threshold (respecting custom cooldown, skipped if about to suspend)
    if (alertPref.enabled && (warnCpu || warnRam) && !(highCpu || highRam) && svc.user?.email) {
      const lastWarnedAt = Number(warnings[key] || 0);
      const cooldownMs = alertPref.cooldownHours * 60 * 60 * 1000;
      if (!lastWarnedAt || now - lastWarnedAt >= cooldownMs) {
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
            thresholdPercent: warnThreshold,
            offender,
          });
          warnings[key] = now;
          warningsDirty = true;
          await recordNatVpsLog({
            natVpsId: svc.id,
            action: 'RESOURCE_WARNING',
            actor: 'SYSTEM',
            detail: `Sent high resource warning email (CPU ${cpuPercent}%, RAM ${ramPercent}% >= ${warnThreshold}%).${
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

/**
 * Immediately suspends a NAT VPS container when cryptocurrency mining activity
 * is detected, locks it with [ABUSE_LOCKED] to prevent auto-unsuspend, and
 * notifies both the customer and administrator.
 */
export async function suspendNatVpsForMining(
  svc: {
    id: number;
    name: string;
    subdomain: string;
    hourlyRate: number;
    k8sNamespace?: string | null;
    user?: { name?: string | null; email?: string | null } | null;
  },
  evidence: string
): Promise<string> {
  const { buildMiningSuspendReason } = await import('./nat-vps-mining');
  const reason = buildMiningSuspendReason(evidence);
  const terminationDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  await scaleNatVpsDeployment(svc, 0).catch(() => {});
  await prisma.natVpsService.update({
    where: { id: svc.id },
    data: {
      status: 'SUSPENDED',
      suspendReason: reason,
      terminationDate,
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
    const { sendVpsSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('./email');
    await sendVpsSuspendedGracePeriodEmail({
      email: customerEmail,
      userName: customerName,
      vpsHostname: svc.name,
      terminationDate,
      hourlyRate: svc.hourlyRate,
      reason,
    }).catch(() => {});
    await sendAdminServiceSuspendedEmail(customerName, customerEmail, svc.name, 'NAT VPS').catch(() => {});
  }

  return reason;
}
