import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildIpBlockWithExceptions,
  buildNatVpsFirewallNetworkPolicy,
  isCidrSubset,
  NAT_VPS_RFC1918_EXCEPTIONS,
  parseFirewallPortRange,
  parseIpv4Cidr,
  validateNatVpsFirewallInput,
  type NatVpsFirewallRuleRecord,
} from '../nat-vps-firewall';

const {
  mockRequireAuth,
  mockPrisma,
  mockSyncNatFw,
  mockProxmoxMethods,
} = vi.hoisted(() => ({
  mockRequireAuth: vi.fn(),
  mockPrisma: {
    natVpsService: { findUnique: vi.fn(), update: vi.fn() },
    natVpsFirewallRule: { findMany: vi.fn(), create: vi.fn(), createMany: vi.fn() },
    vpsService: { findUnique: vi.fn() },
    proxmoxServer: { findFirst: vi.fn() },
  },
  mockSyncNatFw: vi.fn(),
  mockProxmoxMethods: {
    getFirewallOptions: vi.fn(),
    updateFirewallOptions: vi.fn(),
    getFirewallRules: vi.fn(),
    createFirewallRule: vi.fn(),
    updateFirewallRule: vi.fn(),
  },
}));

vi.mock('@/lib/auth-middleware', () => ({ requireAuth: mockRequireAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/k8s-nat-vps', () => ({
  syncNatVpsFirewallNetworkPolicy: (...args: any[]) => mockSyncNatFw(...args),
}));
vi.mock('@/lib/nat-vps-log', () => ({
  recordNatVpsLog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/proxmox', () => ({
  ProxmoxClient: vi.fn().mockImplementation(function () {
    return mockProxmoxMethods;
  }),
}));

import { POST as natFwPost } from '@/app/api/user/nat-vps/[id]/firewall/route';
import { PUT as natFwPut } from '@/app/api/user/nat-vps/[id]/firewall/[ruleId]/route';
import { POST as cloudFwPost } from '@/app/api/user/vps/[id]/firewall/route';
import { PUT as cloudFwPut } from '@/app/api/user/vps/[id]/firewall/[pos]/route';

describe('NAT VPS Kubernetes Firewall Engine', () => {
  it('canonicalizes IPv4 addresses and checks strict CIDR subsets accurately', () => {
    expect(parseIpv4Cidr('203.0.113.5')?.normalized).toBe('203.0.113.5/32');
    expect(parseIpv4Cidr('10.0.5.99/24')?.normalized).toBe('10.0.5.0/24');
    expect(parseIpv4Cidr('999.0.0.1')).toBeNull();
    expect(parseIpv4Cidr('1.2.3.4/33')).toBeNull();

    expect(isCidrSubset('10.42.0.5/32', '10.0.0.0/8')).toBe(true);
    expect(isCidrSubset('203.0.113.5/32', '0.0.0.0/0')).toBe(true);
    expect(isCidrSubset('8.8.8.8/32', '10.0.0.0/8')).toBe(false);
    expect(isCidrSubset('0.0.0.0/0', '10.0.0.0/8')).toBe(false);
  });

  it('builds Kubernetes ipBlock.except safely without invalid non-subset CIDRs', () => {
    // Broad 0.0.0.0/0 includes RFC1918 and drop IP exceptions
    const broad = buildIpBlockWithExceptions('0.0.0.0/0', [
      ...NAT_VPS_RFC1918_EXCEPTIONS,
      '45.155.205.10/32',
    ]);
    expect(broad).toEqual({
      cidr: '0.0.0.0/0',
      except: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '45.155.205.10/32'],
    });

    // Narrow public IP 8.8.8.8/32 must NOT include 10.0.0.0/8 in except (K8s API rejects non-subsets)
    const specific = buildIpBlockWithExceptions('8.8.8.8/32', [
      ...NAT_VPS_RFC1918_EXCEPTIONS,
      '45.155.205.10/32',
    ]);
    expect(specific).toEqual({ cidr: '8.8.8.8/32' });

    // Allowed CIDR equal to or inside a blocked CIDR must return null (omitted)
    expect(buildIpBlockWithExceptions('192.168.1.0/24', NAT_VPS_RFC1918_EXCEPTIONS)).toBeNull();
    expect(buildIpBlockWithExceptions('45.155.205.10/32', ['45.155.205.0/24'])).toBeNull();
  });

  it('parses ports and ranges and rejects unsafe or invalid inputs', () => {
    expect(parseFirewallPortRange('80,443,8000:8010')).toEqual({
      canonical: '80,443,8000-8010',
      entries: [{ port: 80 }, { port: 443 }, { port: 8000, endPort: 8010 }],
    });
    expect(() => parseFirewallPortRange('9000-8000')).toThrow();
    expect(() => parseFirewallPortRange('70000')).toThrow();

    // Prevent outbound RFC1918 cluster internal whitelisting
    expect(() =>
      validateNatVpsFirewallInput({
        direction: 'out',
        action: 'ACCEPT',
        protocol: 'tcp',
        portRange: '5432',
        cidr: '10.42.0.5',
      })
    ).toThrow(/Private cluster networks/);

    // Prevent meaningless DROP 0.0.0.0/0 or DROP with portRange (K8s NetPol limitation)
    expect(() =>
      validateNatVpsFirewallInput({
        direction: 'in',
        action: 'DROP',
        protocol: 'any',
        cidr: '',
      })
    ).toThrow(/specific IP address/);

    expect(() =>
      validateNatVpsFirewallInput({
        direction: 'in',
        action: 'DROP',
        protocol: 'tcp',
        portRange: '80',
        cidr: '203.0.113.5',
      })
    ).toThrow(/across all ports/);
  });

  it('builds Kubernetes NetworkPolicy cleanly for disabled, inbound-only, IP-blacklist, and custom-egress states', () => {
    const baseRule: Omit<NatVpsFirewallRuleRecord, 'id' | 'direction' | 'action' | 'protocol' | 'portRange' | 'cidr' | 'comment'> = {
      natVpsId: 17,
      enabled: true,
    };

    // 1. Disabled firewall -> null policy (existing VPS behavior stays 100% open & untouched)
    const disabled = buildNatVpsFirewallNetworkPolicy(
      { id: 17, subdomain: 'masdika-6b98', firewallEnabled: false },
      [
        {
          ...baseRule,
          id: 1,
          direction: 'in',
          action: 'ACCEPT',
          protocol: 'tcp',
          portRange: '22',
          cidr: null,
          comment: 'SSH',
        },
      ],
      'nat-vps'
    );
    expect(disabled).toEqual({ policy: null, customEgress: false });

    // 2. Inbound ALLOW + DROP IP (customEgress stays false -> nat-vps-isolation continues handling Egress)
    const inboundWithDrop = buildNatVpsFirewallNetworkPolicy(
      { id: 17, subdomain: 'masdika-6b98', firewallEnabled: true },
      [
        {
          ...baseRule,
          id: 1,
          direction: 'in',
          action: 'ACCEPT',
          protocol: 'tcp',
          portRange: '22,8000-8010',
          cidr: null,
          comment: 'SSH & app',
        },
        {
          ...baseRule,
          id: 2,
          direction: 'in',
          action: 'DROP',
          protocol: 'any',
          portRange: null,
          cidr: '45.155.205.5/32',
          comment: 'Block scanner',
        },
      ],
      'nat-vps'
    );
    expect(inboundWithDrop.customEgress).toBe(false);
    expect(inboundWithDrop.policy?.spec?.policyTypes).toEqual(['Ingress']);
    expect(inboundWithDrop.policy?.spec?.ingress).toEqual([
      {
        _from: [{ ipBlock: { cidr: '0.0.0.0/0', except: ['45.155.205.5/32'] } }],
        ports: [
          { protocol: 'TCP', port: 22 },
          { protocol: 'TCP', port: 8000, endPort: 8010 },
        ],
      },
    ]);

    // 3. Outbound custom rule -> enables customEgress, preserves DNS 53 & RFC1918 isolation
    const withEgress = buildNatVpsFirewallNetworkPolicy(
      { id: 17, subdomain: 'masdika-6b98', firewallEnabled: true },
      [
        {
          ...baseRule,
          id: 1,
          direction: 'in',
          action: 'ACCEPT',
          protocol: 'tcp',
          portRange: '22',
          cidr: null,
          comment: null,
        },
        {
          ...baseRule,
          id: 3,
          direction: 'out',
          action: 'ACCEPT',
          protocol: 'tcp',
          portRange: '443',
          cidr: null,
          comment: 'HTTPS egress only',
        },
      ],
      'nat-vps'
    );
    expect(withEgress.customEgress).toBe(true);
    expect(withEgress.policy?.spec?.policyTypes).toEqual(['Ingress', 'Egress']);
    expect(withEgress.policy?.spec?.egress).toHaveLength(2);
    expect(withEgress.policy?.spec?.egress?.[0]?.ports).toEqual([
      { protocol: 'UDP', port: 53 },
      { protocol: 'TCP', port: 53 },
    ]);
    expect(withEgress.policy?.spec?.egress?.[1]?.to).toEqual([
      { ipBlock: { cidr: '0.0.0.0/0', except: [...NAT_VPS_RFC1918_EXCEPTIONS] } },
    ]);

    // 4. Enabled firewall with 0 active rules -> null policy (never emit ingress: [] lockout)
    const zeroActiveRules = buildNatVpsFirewallNetworkPolicy(
      { id: 17, subdomain: 'masdika-6b98', firewallEnabled: true },
      [
        {
          natVpsId: 17,
          id: 10,
          direction: 'in',
          action: 'DROP',
          protocol: 'any',
          portRange: null,
          cidr: '203.0.113.5/32',
          comment: 'Paused rule',
          enabled: false,
        },
      ],
      'nat-vps'
    );
    expect(zeroActiveRules).toEqual({ policy: null, customEgress: false });

    // 5. Outbound-only rules -> Egress policyType only (must not include empty Ingress lockout)
    const outboundOnly = buildNatVpsFirewallNetworkPolicy(
      { id: 17, subdomain: 'masdika-6b98', firewallEnabled: true },
      [
        {
          ...baseRule,
          id: 11,
          direction: 'out',
          action: 'DROP',
          protocol: 'any',
          portRange: null,
          cidr: '198.51.100.10/32',
          comment: 'Block outbound IP',
        },
      ],
      'nat-vps'
    );
    expect(outboundOnly.customEgress).toBe(true);
    expect(outboundOnly.policy?.spec?.policyTypes).toEqual(['Egress']);
    expect(outboundOnly.policy?.spec?.ingress).toBeUndefined();
  });

  describe('Firewall Enabled Gate Enforcement (NAT VPS & Cloud VPS KVM)', () => {
    beforeEach(() => {
      vi.clearAllMocks();
      mockRequireAuth.mockResolvedValue({
        userId: 10,
        user: { id: 10, role: 'USER' },
      });
    });

    it('blocks adding, syncing, or editing NAT VPS rules while firewall is disabled', async () => {
      mockPrisma.natVpsService.findUnique.mockResolvedValue({
        id: 17,
        userId: 10,
        subdomain: 'masdika-6b98',
        status: 'RUNNING',
        firewallEnabled: false,
        firewallRules: [
          {
            id: 1,
            natVpsId: 17,
            direction: 'in',
            action: 'ACCEPT',
            protocol: 'tcp',
            portRange: '22',
            cidr: null,
            comment: 'SSH',
            enabled: true,
          },
        ],
        portForwards: [],
        domains: [],
      });

      const addRes = await natFwPost(
        new NextRequest('http://localhost/api/user/nat-vps/17/firewall', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            direction: 'in',
            action: 'DROP',
            protocol: 'any',
            cidr: '203.0.113.5',
          }),
        }),
        { params: Promise.resolve({ id: '17' }) }
      );
      expect(addRes.status).toBe(400);
      expect(mockPrisma.natVpsFirewallRule.create).not.toHaveBeenCalled();

      const syncRes = await natFwPost(
        new NextRequest('http://localhost/api/user/nat-vps/17/firewall', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'seed-defaults' }),
        }),
        { params: Promise.resolve({ id: '17' }) }
      );
      expect(syncRes.status).toBe(400);

      const editRes = await natFwPut(
        new NextRequest('http://localhost/api/user/nat-vps/17/firewall/1', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ enabled: false }),
        }),
        { params: Promise.resolve({ id: '17', ruleId: '1' }) }
      );
      expect(editRes.status).toBe(400);
    });

    it('blocks adding or editing Cloud VPS KVM rules while Proxmox firewall is disabled, and allows toggle-firewall', async () => {
      mockPrisma.vpsService.findUnique.mockResolvedValue({
        id: 5,
        userId: 10,
        vmid: 105,
        node: 'pve1',
        status: 'RUNNING',
      });
      mockPrisma.proxmoxServer.findFirst.mockResolvedValue({
        id: 1,
        host: 'https://pve.local:8006',
        tokenId: 't',
        tokenSecret: 's',
        isActive: true,
      });
      mockProxmoxMethods.getFirewallOptions.mockResolvedValue({ enable: 0 });

      const cloudAddRes = await cloudFwPost(
        new NextRequest('http://localhost/api/user/vps/5/firewall', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'in', action: 'ACCEPT', proto: 'tcp', dport: '80' }),
        }),
        { params: Promise.resolve({ id: '5' }) }
      );
      expect(cloudAddRes.status).toBe(400);
      expect(mockProxmoxMethods.createFirewallRule).not.toHaveBeenCalled();

      const cloudEditRes = await cloudFwPut(
        new NextRequest('http://localhost/api/user/vps/5/firewall/0', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'in', action: 'ACCEPT', proto: 'tcp', dport: '443' }),
        }),
        { params: Promise.resolve({ id: '5', pos: '0' }) }
      );
      expect(cloudEditRes.status).toBe(400);
      expect(mockProxmoxMethods.updateFirewallRule).not.toHaveBeenCalled();

      // Toggling firewall ON calls updateFirewallOptions({ enable: 1 }) and seeds Default SSH when empty
      mockProxmoxMethods.updateFirewallOptions.mockResolvedValueOnce({});
      mockProxmoxMethods.getFirewallRules
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ pos: 0, type: 'in', action: 'ACCEPT', proto: 'tcp', dport: '22' }]);
      mockProxmoxMethods.createFirewallRule.mockResolvedValueOnce({});

      const toggleRes = await cloudFwPost(
        new NextRequest('http://localhost/api/user/vps/5/firewall', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'toggle-firewall', enabled: true }),
        }),
        { params: Promise.resolve({ id: '5' }) }
      );
      expect(toggleRes.status).toBe(200);
      expect(mockProxmoxMethods.updateFirewallOptions).toHaveBeenCalledWith('pve1', 105, { enable: 1 });
      expect(mockProxmoxMethods.createFirewallRule).toHaveBeenCalledWith(
        'pve1',
        105,
        expect.objectContaining({ dport: '22', action: 'ACCEPT', type: 'in' })
      );
    });
  });
});
