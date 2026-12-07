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

import {
  generateNatVpsSshKeyPair,
  parseAndValidateSshPublicKey,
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
