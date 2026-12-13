import type * as k8s from '@kubernetes/client-node';

export type NatVpsFirewallDirection = 'in' | 'out';
export type NatVpsFirewallAction = 'ACCEPT' | 'DROP';
export type NatVpsFirewallProtocol = 'tcp' | 'udp' | 'any';

export interface NatVpsFirewallRuleRecord {
  id: number;
  natVpsId: number;
  direction: string;
  action: string;
  protocol: string;
  portRange: string | null;
  cidr: string | null;
  comment: string | null;
  enabled: boolean;
}

export interface NormalizedFirewallRuleInput {
  direction: NatVpsFirewallDirection;
  action: NatVpsFirewallAction;
  protocol: NatVpsFirewallProtocol;
  portRange: string | null;
  cidr: string | null;
  comment: string | null;
  enabled: boolean;
}

export const NAT_VPS_RFC1918_EXCEPTIONS = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
] as const;

export const MAX_NAT_VPS_FIREWALL_RULES = 50;

interface ParsedCidr {
  ipInt: number;
  prefix: number;
  normalized: string;
}

function ipv4OctetsToUint32(octets: number[]): number {
  return (
    ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0
  );
}

function uint32ToIpv4(value: number): string {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ].join('.');
}

function prefixToMask(prefix: number): number {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff >>> 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

/**
 * Parses and canonicalizes an IPv4 address or CIDR block (e.g. "1.2.3.4" -> "1.2.3.4/32").
 */
export function parseIpv4Cidr(raw: string): ParsedCidr | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split('/');
  if (parts.length > 2) return null;

  const ipParts = parts[0].split('.');
  if (ipParts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of ipParts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = parseInt(part, 10);
    if (num < 0 || num > 255) return null;
    octets.push(num);
  }

  let prefix = 32;
  if (parts.length === 2) {
    if (!/^\d{1,2}$/.test(parts[1])) return null;
    prefix = parseInt(parts[1], 10);
    if (prefix < 0 || prefix > 32) return null;
  }

  const mask = prefixToMask(prefix);
  const netInt = (ipv4OctetsToUint32(octets) & mask) >>> 0;
  return {
    ipInt: netInt,
    prefix,
    normalized: `${uint32ToIpv4(netInt)}/${prefix}`,
  };
}

/**
 * Returns true if `childCidr` is completely contained inside (or equal to) `parentCidr`.
 */
export function isCidrSubset(childCidr: string, parentCidr: string): boolean {
  const child = parseIpv4Cidr(childCidr);
  const parent = parseIpv4Cidr(parentCidr);
  if (!child || !parent) return false;
  if (child.prefix < parent.prefix) return false;
  const mask = prefixToMask(parent.prefix);
  return ((child.ipInt & mask) >>> 0) === parent.ipInt;
}

/**
 * Computes an ipBlock with only valid strict-subset exceptions for Kubernetes NetworkPolicy API.
 * Returns null if `acceptCidr` itself is completely blocked by any entry in `blockedCidrs`.
 */
export function buildIpBlockWithExceptions(
  acceptCidr: string,
  blockedCidrs: readonly string[]
): { cidr: string; except?: string[] } | null {
  const parsedAccept = parseIpv4Cidr(acceptCidr);
  if (!parsedAccept) return null;

  const validExceptions: string[] = [];
  for (const rawBlocked of blockedCidrs) {
    const parsedBlocked = parseIpv4Cidr(rawBlocked);
    if (!parsedBlocked) continue;

    // If the allowed range sits wholly inside or equals a blocked range, drop this ipBlock peer.
    if (isCidrSubset(parsedAccept.normalized, parsedBlocked.normalized)) {
      return null;
    }

    // Only strict subsets of acceptCidr are valid inside ipBlock.except in Kubernetes API.
    if (
      parsedBlocked.prefix > parsedAccept.prefix &&
      isCidrSubset(parsedBlocked.normalized, parsedAccept.normalized)
    ) {
      if (!validExceptions.includes(parsedBlocked.normalized)) {
        validExceptions.push(parsedBlocked.normalized);
      }
    }
  }

  return validExceptions.length > 0
    ? { cidr: parsedAccept.normalized, except: validExceptions }
    : { cidr: parsedAccept.normalized };
}

export interface ParsedPortEntry {
  port: number;
  endPort?: number;
}

/**
 * Parses port specification ("22", "80,443", "8000-8010", "8000:8010") into NetworkPolicy ports.
 */
export function parseFirewallPortRange(raw: string): { canonical: string; entries: ParsedPortEntry[] } {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) throw new Error('Port range cannot be empty.');
  const segments = cleaned.split(',').filter(Boolean);
  if (segments.length === 0 || segments.length > 10) {
    throw new Error('Specify between 1 and 10 comma-separated ports or ranges.');
  }

  const entries: ParsedPortEntry[] = [];
  const canonicalParts: string[] = [];

  for (const seg of segments) {
    const rangeMatch = seg.match(/^(\d{1,5})[-:](\d{1,5})$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (start < 1 || start > 65535 || end < 1 || end > 65535 || start >= end) {
        throw new Error(`Invalid port range "${seg}". Ports must be 1-65535 with start < end.`);
      }
      entries.push({ port: start, endPort: end });
      canonicalParts.push(`${start}-${end}`);
      continue;
    }

    if (!/^\d{1,5}$/.test(seg)) {
      throw new Error(`Invalid port "${seg}". Use a port (e.g. 80), list (80,443), or range (8000-8010).`);
    }
    const port = parseInt(seg, 10);
    if (port < 1 || port > 65535) {
      throw new Error(`Port ${port} out of range (1-65535).`);
    }
    entries.push({ port });
    canonicalParts.push(String(port));
  }

  return { canonical: canonicalParts.join(','), entries };
}

/**
 * Validates and normalizes user firewall rule input before persisting or syncing to Kubernetes.
 */
export function validateNatVpsFirewallInput(raw: Record<string, any>): NormalizedFirewallRuleInput {
  const rawDir = String(raw.direction ?? raw.type ?? 'in').trim().toLowerCase();
  if (rawDir !== 'in' && rawDir !== 'out') {
    throw new Error('Invalid direction. Must be "in" (Inbound) or "out" (Outbound).');
  }
  const direction: NatVpsFirewallDirection = rawDir;

  const rawAction = String(raw.action ?? 'ACCEPT').trim().toUpperCase();
  if (rawAction !== 'ACCEPT' && rawAction !== 'DROP') {
    throw new Error('Invalid action. Must be "ACCEPT" or "DROP".');
  }
  const action: NatVpsFirewallAction = rawAction;

  let rawProto = String(raw.protocol ?? raw.proto ?? 'tcp').trim().toLowerCase();
  if (rawProto === '' || rawProto === 'all') rawProto = 'any';
  if (rawProto !== 'tcp' && rawProto !== 'udp' && rawProto !== 'any') {
    throw new Error('Invalid protocol. Must be TCP, UDP, or ALL.');
  }
  const protocol: NatVpsFirewallProtocol = rawProto;

  const rawPort = String(raw.portRange ?? raw.dport ?? '').trim();
  let portRange: string | null = null;
  if (rawPort && rawPort.toUpperCase() !== 'ALL') {
    if (protocol === 'any') {
      throw new Error('Port range requires TCP or UDP protocol (select TCP/UDP or leave Port blank for ALL).');
    }
    if (action === 'DROP') {
      throw new Error(
        'Block (DROP) rules filter specific IP/CIDR addresses across all ports. To close a port, remove or disable its Allow (ACCEPT) rule.'
      );
    }
    portRange = parseFirewallPortRange(rawPort).canonical;
  }

  const rawCidr = String(raw.cidr ?? raw.source ?? '').trim();
  let cidr: string | null = null;
  if (rawCidr && rawCidr.toLowerCase() !== 'any') {
    const parsed = parseIpv4Cidr(rawCidr);
    if (!parsed) {
      throw new Error('Invalid IPv4 / CIDR address (e.g. 203.0.113.5 or 10.0.0.0/24).');
    }
    cidr = parsed.normalized === '0.0.0.0/0' ? null : parsed.normalized;
  }

  if (action === 'DROP' && !cidr) {
    throw new Error('Block (DROP) rules require a specific IP address or CIDR (cannot be 0.0.0.0/0).');
  }

  if (direction === 'out' && action === 'ACCEPT' && cidr) {
    for (const priv of NAT_VPS_RFC1918_EXCEPTIONS) {
      if (isCidrSubset(cidr, priv)) {
        throw new Error(
          `Private cluster networks (${priv}) remain isolated and cannot be whitelisted in outbound rules.`
        );
      }
    }
  }

  const rawComment = String(raw.comment ?? '').replace(/[\r\n\t\0]/g, ' ').trim();
  if (rawComment.length > 120) {
    throw new Error('Description must be 120 characters or fewer.');
  }

  const enabled = raw.enabled === undefined ? true : Boolean(raw.enabled);

  return {
    direction,
    action,
    protocol,
    portRange,
    cidr,
    comment: rawComment || null,
    enabled,
  };
}

function buildNetworkPolicyPorts(
  protocol: string,
  portRange: string | null
): k8s.V1NetworkPolicyPort[] | undefined {
  if (protocol === 'any') return undefined;
  const k8sProto = protocol.toUpperCase() === 'UDP' ? 'UDP' : 'TCP';
  if (!portRange) return [{ protocol: k8sProto }];
  const { entries } = parseFirewallPortRange(portRange);
  return entries.map((e) => ({
    protocol: k8sProto,
    port: e.port,
    ...(e.endPort ? { endPort: e.endPort } : {}),
  }));
}

/**
 * Builds a Kubernetes NetworkPolicy body for a NAT VPS pod from persisted firewall rules.
 * Returns `{ policy: null, customEgress: false }` when the firewall is disabled.
 */
export function buildNatVpsFirewallNetworkPolicy(
  vps: { id: number; subdomain: string; firewallEnabled: boolean },
  rules: NatVpsFirewallRuleRecord[],
  namespace: string
): { policy: k8s.V1NetworkPolicy | null; customEgress: boolean } {
  if (!vps.firewallEnabled) {
    return { policy: null, customEgress: false };
  }

  const activeRules = rules.filter((r) => r.enabled);
  const inAccepts = activeRules.filter((r) => r.direction === 'in' && r.action === 'ACCEPT');
  const inDrops = activeRules
    .filter((r) => r.direction === 'in' && r.action === 'DROP' && r.cidr)
    .map((r) => r.cidr as string);

  const outAccepts = activeRules.filter((r) => r.direction === 'out' && r.action === 'ACCEPT');
  const outDrops = activeRules
    .filter((r) => r.direction === 'out' && r.action === 'DROP' && r.cidr)
    .map((r) => r.cidr as string);

  const ingress: k8s.V1NetworkPolicyIngressRule[] = [];
  // If user only created inbound DROP (IP blacklist) rules without explicit ACCEPT rules,
  // assume they want all ports open EXCEPT the blocked IPs so existing ports stay reachable.
  const effectiveInAccepts: Array<Pick<NatVpsFirewallRuleRecord, 'protocol' | 'portRange' | 'cidr'>> =
    inAccepts.length > 0
      ? inAccepts
      : inDrops.length > 0
      ? [{ protocol: 'any', portRange: null, cidr: null }]
      : [];

  for (const rule of effectiveInAccepts) {
    const ipBlock = buildIpBlockWithExceptions(rule.cidr || '0.0.0.0/0', inDrops);
    if (!ipBlock) continue;
    const ports = buildNetworkPolicyPorts(rule.protocol, rule.portRange);
    ingress.push({
      _from: [{ ipBlock }],
      ...(ports ? { ports } : {}),
    });
  }

  const customEgress = outAccepts.length > 0 || outDrops.length > 0;
  const hasIngress = ingress.length > 0;
  if (!hasIngress && !customEgress) {
    return { policy: null, customEgress: false };
  }

  const policyTypes: Array<'Ingress' | 'Egress'> = [];
  if (hasIngress) policyTypes.push('Ingress');
  if (customEgress) policyTypes.push('Egress');

  let egress: k8s.V1NetworkPolicyEgressRule[] | undefined;
  if (customEgress) {
    egress = [
      // Always allow cluster DNS resolution (UDP/TCP 53 -> kube-system)
      {
        to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } } }],
        ports: [
          { protocol: 'UDP', port: 53 },
          { protocol: 'TCP', port: 53 },
        ],
      },
    ];

    const blockedOutbound = [...NAT_VPS_RFC1918_EXCEPTIONS, ...outDrops];
    const effectiveOutAccepts: Array<Pick<NatVpsFirewallRuleRecord, 'protocol' | 'portRange' | 'cidr'>> =
      outAccepts.length > 0
        ? outAccepts
        : [{ protocol: 'any', portRange: null, cidr: null }];

    for (const rule of effectiveOutAccepts) {
      const ipBlock = buildIpBlockWithExceptions(rule.cidr || '0.0.0.0/0', blockedOutbound);
      if (!ipBlock) continue;
      const ports = buildNetworkPolicyPorts(rule.protocol, rule.portRange);
      egress.push({
        to: [{ ipBlock }],
        ...(ports ? { ports } : {}),
      });
    }
  }

  const policy: k8s.V1NetworkPolicy = {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'NetworkPolicy',
    metadata: {
      name: `nat-fw-${vps.subdomain}`,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
    },
    spec: {
      podSelector: {
        matchLabels: { 'nat-vps/subdomain': vps.subdomain },
      },
      policyTypes,
      ...(hasIngress ? { ingress } : {}),
      ...(egress ? { egress } : {}),
    },
  };

  return { policy, customEgress };
}
