import { describe, it, expect, vi, beforeEach } from 'vitest';

const execCalls: string[] = [];

vi.mock('@kubernetes/client-node', () => {
  class MockKubeConfig {
    loadFromString() {}
    loadFromClusterAndUser() {}
    makeApiClient() {
      return {
        listNamespacedPod: vi.fn(async () => ({
          items: [{ metadata: { name: 'nat-demo-pod-1' }, status: { phase: 'Running' } }],
        })),
      };
    }
  }
  class MockExec {
    async exec(
      _ns: string,
      _pod: string,
      _container: string,
      cmd: string[],
      _stdout: any,
      _stderr: any,
      _stdin: any,
      _tty: boolean,
      cb: (status: any) => void
    ) {
      execCalls.push(cmd.join(' '));
      cb({ status: 'Success' });
    }
  }
  return {
    KubeConfig: MockKubeConfig,
    CoreV1Api: class {},
    AppsV1Api: class {},
    NetworkingV1Api: class {},
    CustomObjectsApi: class {},
    Exec: MockExec,
  };
});

vi.mock('../prisma', () => ({
  prisma: {
    setting: {
      findMany: vi.fn(async () => [
        { key: 'nat_vps_api_server', value: 'https://127.0.0.1:6443' },
        { key: 'nat_vps_service_token', value: 'test-token' },
        { key: 'nat_vps_namespace', value: 'nat-vps' },
      ]),
    },
  },
}));

import { resolveNatVpsTransitionStage } from '../nat-vps-plans';
import {
  allocateNatVpsNodePortTx,
  checkNatVpsCapacity,
  computeNatVpsNetRateKbps,
  generateNatVpsSshKeyPair,
  parseAndValidateSshPublicKey,
  releaseNatVpsNodePortReservation,
  syncNatVpsPasswordAuth,
  syncNatVpsSshKeys,
} from '../k8s-nat-vps';

const SAMPLE_ED25519 =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl test@masdika';

describe('NAT VPS SSH Key & Password Auth Sync', () => {
  beforeEach(() => {
    execCalls.length = 0;
  });

  it('validates OpenSSH public keys and rejects multiline/injection payloads', () => {
    const parsed = parseAndValidateSshPublicKey(`  ${SAMPLE_ED25519}  `);
    expect(parsed.normalizedKey).toBe(SAMPLE_ED25519);
    expect(parsed.fingerprint).toMatch(/^SHA256:[A-Za-z0-9+/]+$/);
    expect(parsed.comment).toBe('test@masdika');

    expect(() => parseAndValidateSshPublicKey(`${SAMPLE_ED25519}\nrm -rf /`)).toThrow();
    expect(() => parseAndValidateSshPublicKey('not-a-valid-key AAAA')).toThrow();
    expect(() => parseAndValidateSshPublicKey('ssh-ed25519 !!!invalid_base64!!!')).toThrow();
  });

  it('syncs authorized_keys via base64 with strict permissions (700/600)', async () => {
    await syncNatVpsSshKeys({ id: 1, subdomain: 'demo' }, [SAMPLE_ED25519]);
    expect(execCalls).toHaveLength(1);
    const cmd = execCalls[0];
    expect(cmd).toContain('mkdir -p /root/.ssh && chmod 700 /root/.ssh');
    expect(cmd).toContain('base64 -d > /root/.ssh/authorized_keys');
    expect(cmd).toContain('chmod 600 /root/.ssh/authorized_keys');
    expect(cmd).not.toContain('test@masdika'); // base64-encoded, no raw shell interpolation

    execCalls.length = 0;
    await syncNatVpsSshKeys({ id: 1, subdomain: 'demo' }, []);
    expect(execCalls[0]).toContain(': > /root/.ssh/authorized_keys');
  });

  it('toggles sshd PasswordAuthentication and validates with sshd -t before SIGHUP', async () => {
    await syncNatVpsPasswordAuth({ id: 1, subdomain: 'demo' }, true);
    expect(execCalls).toHaveLength(1);
    expect(execCalls[0]).toContain('PermitRootLogin prohibit-password');
    expect(execCalls[0]).toContain('PasswordAuthentication no');
    expect(execCalls[0]).toContain('PubkeyAuthentication yes');
    expect(execCalls[0]).toContain('"$SSHD_BIN" -t');
    expect(execCalls[0]).toContain('kill -HUP 1');

    execCalls.length = 0;
    await syncNatVpsPasswordAuth({ id: 1, subdomain: 'demo' }, false);
    expect(execCalls[0]).toContain('PermitRootLogin yes');
    expect(execCalls[0]).toContain('PasswordAuthentication yes');
  });

  it('auto-generates valid OpenSSH key pairs for ed25519, rsa, and ecdsa', () => {
    for (const alg of ['ed25519', 'rsa', 'ecdsa'] as const) {
      const kp = generateNatVpsSshKeyPair(alg, `test-${alg}`);
      expect(kp.privateKey).toContain('-----BEGIN OPENSSH PRIVATE KEY-----'); // test-secret
      expect(kp.fingerprint).toMatch(/^SHA256:[A-Za-z0-9+/]+$/);
      if (alg === 'ed25519') expect(kp.publicKey.startsWith('ssh-ed25519 ')).toBe(true);
      if (alg === 'rsa') expect(kp.publicKey.startsWith('ssh-rsa ')).toBe(true);
      if (alg === 'ecdsa') expect(kp.publicKey.startsWith('ecdsa-sha2-nistp256 ')).toBe(true);
    }
  });
});

describe('NAT VPS Concurrency-Safe NodePort & Capacity Allocation', () => {
  it('allocates distinct NodePorts across sequential locked tx calls and respects all DB + K8s used ports', async () => {
    const natVpsFindMany = vi.fn(async () => [{ sshPort: 31000 }]);
    const mockTx = {
      natVpsService: { findMany: natVpsFindMany },
      natVpsPortForward: { findMany: vi.fn(async () => [{ publicPort: 31001 }]) },
      appPlatformService: { findMany: vi.fn(async () => [{ port: 31002 }]) },
      appService: { findMany: vi.fn(async () => []) },
      databaseService: { findMany: vi.fn(async () => []) },
    };

    const chosen = await allocateNatVpsNodePortTx(mockTx, {
      min: 31000,
      max: 31004,
      k8sUsedPorts: new Set([31003]),
    });
    expect(chosen).toBe(31004);
    // Verifies natVpsService query checks ALL rows (incl. TERMINATED) to avoid P2002 on unique sshPort
    expect(natVpsFindMany).toHaveBeenCalledWith({ select: { sshPort: true } });

    // Exhausted now because 31004 is reserved
    await expect(
      allocateNatVpsNodePortTx(mockTx, {
        min: 31000,
        max: 31004,
        k8sUsedPorts: new Set([31003]),
      })
    ).rejects.toThrow('NO_AVAILABLE_PORT:');

    // Releasing frees 31004 for re-allocation cleanly
    releaseNatVpsNodePortReservation(31004);
    const reused = await allocateNatVpsNodePortTx(mockTx, {
      min: 31000,
      max: 31004,
      k8sUsedPorts: new Set([31003]),
    });
    expect(reused).toBe(31004);
    releaseNatVpsNodePortReservation(31004);
  });

  it('checks cluster capacity using tx client and supports zero instance slot delta for upgrades', async () => {
    const mockTx = {
      natVpsService: {
        findMany: vi.fn(async () => [
          { cpuShares: 2, memoryMb: 2048, storageGb: 20, sshPort: 30001 },
          { cpuShares: 2, memoryMb: 2048, storageGb: 20, sshPort: 30002 },
        ]),
      },
      natVpsPortForward: { count: vi.fn(async () => 0) },
    };
    const cfg = {
      authMode: 'TOKEN' as const,
      apiServer: 'https://127.0.0.1:6443',
      skipTlsVerify: true,
      publicDomain: 'nat.masdika.id',
      publicIp: '202.10.40.24',
      localIp: '192.168.79.24',
      namespace: 'nat-vps',
      storageClass: 'nat-vps-xfs',
      autoCapacity: false,
      maxInstances: 2,
      maxCpu: 8,
      maxRamGb: 8,
      maxDiskGb: 100,
      maxBandwidthMbps: 300,
    };

    const fullNewOrder = await checkNatVpsCapacity(1, 512, 10, {
      tx: mockTx,
      clusterConfig: cfg,
      liveCapacity: null,
    });
    expect(fullNewOrder.available).toBe(false);
    expect(fullNewOrder.reason).toContain('Maximum NAT VPS container limit reached');

    const upgradeAllowed = await checkNatVpsCapacity(1, 1024, 10, {
      tx: mockTx,
      clusterConfig: cfg,
      liveCapacity: null,
      instanceSlotsRequested: 0,
    });
    expect(upgradeAllowed.available).toBe(true);
  });

  it('resolves accurate transitional stage labels for start, restart, reinstall, scale, and build', () => {
    expect(resolveNatVpsTransitionStage('RUNNING', false, 'START')).toBe('STARTING');
    expect(resolveNatVpsTransitionStage('RUNNING', false, null)).toBe('STARTING');
    expect(resolveNatVpsTransitionStage('RUNNING', false, 'RESTART')).toBe('RESTARTING');
    expect(resolveNatVpsTransitionStage('PROVISIONING', false, 'REINSTALL')).toBe('REINSTALLING');
    expect(resolveNatVpsTransitionStage('PROVISIONING', false, 'SCALE')).toBe('UPGRADING');
    expect(resolveNatVpsTransitionStage('PROVISIONING', false, 'CREATE')).toBe('BUILDING');
    expect(resolveNatVpsTransitionStage('RUNNING', true, 'START')).toBeNull();
    expect(resolveNatVpsTransitionStage('STOPPED', false, 'STOP')).toBeNull();
  });

  it('computes accurate Kbps network throughput from kernel uptime & eth0 byte counters', () => {
    // 6,022,002 bytes over 0.51 seconds (510 ms) -> ~94,462.8 Kbps (~94.46 Mbps)
    expect(computeNatVpsNetRateKbps(99_273_938, 105_295_940, 127_131_950, 127_132_460)).toBe(94462.8);
    // 100 Mbps symmetric over 4 seconds = 50,000,000 bytes
    expect(computeNatVpsNetRateKbps(1000, 50_001_000, 10_000, 14_000)).toBe(100000);
    // Guard against pod counter reset (cur < prev) and invalid/zero intervals
    expect(computeNatVpsNetRateKbps(5_000_000, 12_000, 10_000, 14_000)).toBe(0);
    expect(computeNatVpsNetRateKbps(1000, 5000, 10_000, 10_000)).toBe(0);
  });
});
