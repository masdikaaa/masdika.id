import { prisma } from './prisma';
import { decryptDeterministic } from './encryption';
import {
  execNatVpsCommand,
  inspectNatVpsPod,
  scaleNatVpsDeployment,
  type NatVpsPodUsageSnapshot,
} from './k8s-nat-vps';

export const NAT_VPS_CPU_ABUSE_THRESHOLD = 95;
export const NAT_VPS_SUSTAINED_ABUSE_MS = 10 * 60 * 1000; // 10 consecutive minutes
const STREAK_GAP_RESET_MS = 3 * 60 * 1000; // Reset if not high within 3m window
const STREAKS_SETTING_KEY = 'nat_vps_abuse_streaks';
const AUTO_SUSPEND_SETTING_KEY = 'nat_vps_auto_suspend_enabled';

export interface NatVpsAbuseStreak {
  firstHighAt: number;
  lastSeenAt: number;
  lastCpu: number;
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
    status: string;
    cpuShares: number;
    storageGb?: number;
    hourlyRate: number;
    k8sNamespace?: string | null;
    user?: { name?: string | null; email?: string | null } | null;
  }>,
  liveUsageMap: Record<string, NatVpsPodUsageSnapshot>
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

  const now = Date.now();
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

    // 1. Hard Disk Quota Enforcement (protects ext4 local-path nodes from over-quota writes)
    if (autoSuspendEnabled && usage.podReady && (svc.storageGb ?? 0) > 0) {
      try {
        const { stdout } = await execNatVpsCommand(
          svc,
          `u=$(du -sk /usr /etc /var /root /home /opt /srv 2>/dev/null | awk '{s+=$1} END{printf "%.0f", s+0}'); d=$(cat /var/run/docker-sock/dind-disk.kb 2>/dev/null || echo 0); echo $(( \${u:-0} + \${d:-0} ))`
        );
        const usedKb = parseInt(stdout.trim(), 10);
        const quotaGb = Number(svc.storageGb);
        if (!isNaN(usedKb) && usedKb > 0) {
          const usedGb = Number((usedKb / 1048576).toFixed(2));
          if (usedGb > quotaGb * 1.02) {
            const reason = `Auto-suspended: Disk usage (${usedGb} GB) exceeded allocated storage quota (${quotaGb} GB). Upgrade storage or contact support.`;
            await suspendNatVpsForAbuse(svc, reason, now);
            delete streaks[key];
            autoSuspendedIds.push(svc.id);
            dirty = true;
            continue;
          }
        }
      } catch {
        // Skip disk check if pod exec transiently fails
      }
    }

    const cpuLimitM = Math.max(250, Math.round((svc.cpuShares || 1) * 1000));
    const cpuPercent = Math.min(100, Number(((usage.cpuMillicores / cpuLimitM) * 100).toFixed(1)));

    if (cpuPercent < NAT_VPS_CPU_ABUSE_THRESHOLD) {
      if (streaks[key]) {
        delete streaks[key];
        dirty = true;
      }
      continue;
    }

    const prev = streaks[key];
    const continuous = prev && now - prev.lastSeenAt <= STREAK_GAP_RESET_MS;
    const firstHighAt = continuous ? prev.firstHighAt : now;
    streaks[key] = {
      firstHighAt,
      lastSeenAt: now,
      lastCpu: cpuPercent,
    };
    dirty = true;

    const sustainedMs = now - firstHighAt;
    if (autoSuspendEnabled && sustainedMs >= NAT_VPS_SUSTAINED_ABUSE_MS) {
      let offender: string | null = null;
      try {
        const inspection = await inspectNatVpsPod(svc);
        offender = inspection.topOffender;
      } catch {
        // Fallback if pod exec fails
      }

      const reason = `Auto-suspended: Sustained CPU usage >= ${NAT_VPS_CPU_ABUSE_THRESHOLD}% (${cpuPercent}%) for 10+ consecutive minutes${
        offender ? ` — Offending application: ${offender}` : ''
      }`;

      await suspendNatVpsForAbuse(svc, reason, now);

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

async function suspendNatVpsForAbuse(
  svc: {
    id: number;
    name: string;
    subdomain: string;
    hourlyRate: number;
    k8sNamespace?: string | null;
    user?: { name?: string | null; email?: string | null } | null;
  },
  reason: string,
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

  const customerEmail = svc.user?.email ? decryptDeterministic(svc.user.email) || svc.user.email : '';
  const customerName = svc.user?.name ? decryptDeterministic(svc.user.name) || svc.user.name : 'Customer';
  if (customerEmail) {
    const { sendVpsSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('./email');
    await sendVpsSuspendedGracePeriodEmail({
      email: customerEmail,
      userName: customerName,
      vpsHostname: svc.name,
      terminationDate: termDate,
      hourlyRate: svc.hourlyRate,
      reason,
    }).catch(() => {});
    await sendAdminServiceSuspendedEmail(customerName, customerEmail, svc.name, 'NAT VPS').catch(() => {});
  }
}
