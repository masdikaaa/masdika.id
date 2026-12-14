import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  setting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  natVpsService: {
    update: vi.fn().mockResolvedValue({}),
  },
}));

const mockScaleDeployment = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockInspectPod = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ topOffender: 'stress-ng (89.4% CPU / 470 MB RAM)' })
);
const mockRecordLog = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockSendResourceSuspendedEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockSendAdminSuspendedEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/k8s-nat-vps', () => ({
  inspectNatVpsPod: mockInspectPod,
  scaleNatVpsDeployment: mockScaleDeployment,
}));
vi.mock('@/lib/nat-vps-log', () => ({ recordNatVpsLog: mockRecordLog }));
vi.mock('@/lib/email', () => ({
  sendNatVpsResourceSuspendedEmail: mockSendResourceSuspendedEmail,
  sendAdminServiceSuspendedEmail: mockSendAdminSuspendedEmail,
}));
vi.mock('@/lib/encryption', () => ({
  decryptDeterministic: vi.fn((v: string) => v),
}));

import {
  evaluateNatVpsAbuseStreaks,
  isResourceExhaustionSuspension,
  NAT_VPS_CPU_ABUSE_THRESHOLD,
  NAT_VPS_RAM_ABUSE_THRESHOLD,
  NAT_VPS_SUSTAINED_ABUSE_MS,
  NAT_VPS_RAM_SUSTAINED_MS,
} from '../nat-vps-abuse';
import { getNextNatVpsUpgradePlan } from '../nat-vps-plans';
import { isBillingSuspension } from '../auto-unsuspend';

const baseService = {
  id: 101,
  userId: 5,
  name: 'kebuta',
  subdomain: 'masdika-6b98',
  planName: 'NAT-1C512M',
  status: 'RUNNING',
  cpuShares: 1.0,
  memoryMb: 512,
  storageGb: 10,
  hourlyRate: 14,
  k8sNamespace: 'nat-vps',
  user: { name: 'Andika', email: 'andika@masdika.id' },
};

describe('NAT VPS CPU (>=95%) & RAM (>=90%) Auto-Suspend & Upgrade Guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('recommends strictly next higher compute tier via getNextNatVpsUpgradePlan', () => {
    const fromStarter = getNextNatVpsUpgradePlan('NAT-1C512M', 1.0, 512);
    expect(fromStarter?.code).toBe('NAT-1C1G');
    expect(fromStarter?.memoryMb).toBe(1024);

    const fromBasic = getNextNatVpsUpgradePlan('NAT-1C1G', 1.0, 1024);
    expect(fromBasic?.code).toBe('NAT-2C2G');

    const fromUltra = getNextNatVpsUpgradePlan('NAT-16C24G', 16.0, 24576);
    expect(fromUltra).toBeNull();
  });

  it('does not trigger RAM streak below 95% and auto-suspends when RAM >= 95% persists for 5+ minutes', async () => {
    const t0 = 1_700_000_000_000;
    let persistedStreaks = '';

    mockPrisma.setting.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.key === 'nat_vps_auto_suspend_enabled') return { value: 'true' };
      if (where.key === 'nat_vps_abuse_streaks' && persistedStreaks) return { value: persistedStreaks };
      return null;
    });
    mockPrisma.setting.upsert.mockImplementation(async ({ create }: any) => {
      persistedStreaks = create.value;
      return {};
    });

    // 91.8% RAM (< 95%) must NOT start a streak or suspend
    const belowThreshold = await evaluateNatVpsAbuseStreaks(
      [baseService],
      {
        'masdika-6b98': {
          podName: 'nat-masdika-6b98-pod',
          podPhase: 'Running',
          podReady: true,
          cpuMillicores: 200,
          memoryUsedMb: 470, // 91.8% RAM (< 95%)
        },
      },
      { nowMs: t0 - 60_000 }
    );
    expect(belowThreshold.autoSuspendedIds).toEqual([]);
    expect(belowThreshold.streaks['101']).toBeUndefined();

    // 1st check: RAM = 490 / 512 MB = 95.7% (>= 95%), starts RAM streak without suspending immediately
    const first = await evaluateNatVpsAbuseStreaks(
      [baseService],
      {
        'masdika-6b98': {
          podName: 'nat-masdika-6b98-pod',
          podPhase: 'Running',
          podReady: true,
          cpuMillicores: 200, // 20% CPU (normal)
          memoryUsedMb: 490, // 95.7% RAM (>= 95%)
        },
      },
      { nowMs: t0 }
    );
    expect(first.autoSuspendedIds).toEqual([]);
    expect(first.streaks['101'].lastRam).toBeGreaterThanOrEqual(NAT_VPS_RAM_ABUSE_THRESHOLD);
    expect(mockScaleDeployment).not.toHaveBeenCalled();

    // Intermediate check at t0 + 2.5m (keeps streak alive across 1m cron ticks)
    const mid = await evaluateNatVpsAbuseStreaks(
      [baseService],
      {
        'masdika-6b98': {
          podName: 'nat-masdika-6b98-pod',
          podPhase: 'Running',
          podReady: true,
          cpuMillicores: 220,
          memoryUsedMb: 492,
        },
      },
      { nowMs: t0 + 150_000 }
    );
    expect(mid.autoSuspendedIds).toEqual([]);

    // Final check at t0 + 5m: still >= 95% RAM -> SUSPEND & tell user to upgrade!
    const second = await evaluateNatVpsAbuseStreaks(
      [baseService],
      {
        'masdika-6b98': {
          podName: 'nat-masdika-6b98-pod',
          podPhase: 'Running',
          podReady: true,
          cpuMillicores: 250,
          memoryUsedMb: 495, // 96.7% RAM
        },
      },
      { nowMs: t0 + NAT_VPS_RAM_SUSTAINED_MS }
    );

    expect(second.autoSuspendedIds).toEqual([101]);
    expect(mockScaleDeployment).toHaveBeenCalledWith(baseService, 0);
    expect(mockPrisma.natVpsService.update).toHaveBeenCalledTimes(1);
    const updateArg = mockPrisma.natVpsService.update.mock.calls[0][0];
    expect(updateArg.data.status).toBe('SUSPENDED');
    expect(updateArg.data.terminationDate).toBeNull();
    expect(updateArg.data.suspendReason).toContain('Resource Limit');
    expect(updateArg.data.suspendReason).toContain('RAM usage');
    expect(updateArg.data.suspendReason).toContain('Basic NAT');

    expect(isResourceExhaustionSuspension(updateArg.data.suspendReason)).toBe(true);
    expect(isBillingSuspension(updateArg.data.suspendReason)).toBe(false);

    expect(mockSendResourceSuspendedEmail).toHaveBeenCalledTimes(1);
    expect(mockSendResourceSuspendedEmail.mock.calls[0][0]).toMatchObject({
      vpsId: 101,
      vpsName: 'kebuta',
      ramPercent: 96.7,
      offender: 'stress-ng (89.4% CPU / 470 MB RAM)',
    });
    expect(mockSendResourceSuspendedEmail.mock.calls[0][0].recommendedPlanLabel).toContain('Basic NAT');
    expect(mockSendAdminSuspendedEmail).toHaveBeenCalledTimes(1);
  });

  it('auto-suspends when CPU >= 95% persists for 10+ consecutive minutes and resets streak if workload drops', async () => {
    const t0 = 1_700_000_000_000;
    let persistedStreaks = '';

    mockPrisma.setting.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.key === 'nat_vps_auto_suspend_enabled') return { value: 'true' };
      if (where.key === 'nat_vps_abuse_streaks' && persistedStreaks) return { value: persistedStreaks };
      return null;
    });
    mockPrisma.setting.upsert.mockImplementation(async ({ create }: any) => {
      persistedStreaks = create.value;
      return {};
    });

    // t0: CPU 97%
    const r1 = await evaluateNatVpsAbuseStreaks(
      [baseService],
      {
        'masdika-6b98': {
          podName: 'nat-masdika-6b98-pod',
          podPhase: 'Running',
          podReady: true,
          cpuMillicores: 970,
          memoryUsedMb: 120,
        },
      },
      { nowMs: t0 }
    );
    expect(r1.autoSuspendedIds).toEqual([]);
    expect(r1.streaks['101'].lastCpu).toBeGreaterThanOrEqual(NAT_VPS_CPU_ABUSE_THRESHOLD);

    // t0 + 1m: CPU drops back to 40% -> streak cleared
    const rDrop = await evaluateNatVpsAbuseStreaks(
      [baseService],
      {
        'masdika-6b98': {
          podName: 'nat-masdika-6b98-pod',
          podPhase: 'Running',
          podReady: true,
          cpuMillicores: 400,
          memoryUsedMb: 120,
        },
      },
      { nowMs: t0 + 60_000 }
    );
    expect(rDrop.streaks['101']).toBeUndefined();

    // Fresh high CPU streak sampled every 2 minutes (< 3m gap reset) up to 10m -> SUSPEND
    for (let elapsed = 0; elapsed <= NAT_VPS_SUSTAINED_ABUSE_MS; elapsed += 2 * 60 * 1000) {
      const res = await evaluateNatVpsAbuseStreaks(
        [baseService],
        {
          'masdika-6b98': {
            podName: 'nat-masdika-6b98-pod',
            podPhase: 'Running',
            podReady: true,
            cpuMillicores: 980,
            memoryUsedMb: 100,
          },
        },
        { nowMs: t0 + 120_000 + elapsed }
      );
      if (elapsed < NAT_VPS_SUSTAINED_ABUSE_MS) {
        expect(res.autoSuspendedIds).toEqual([]);
      } else {
        expect(res.autoSuspendedIds).toEqual([101]);
      }
    }
    expect(mockScaleDeployment).toHaveBeenCalledWith(baseService, 0);
  });
});
