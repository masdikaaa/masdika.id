export interface NatVpsPlan {
  code: string;
  name: string;
  description: string;
  cpuShares: number;
  memoryMb: number;
  storageGb: number;
  storageType: 'HDD';
  bandwidthMbps: number;
  monthlyPrice: number;
  hourlyRate: number;
  maxPortForwards: number;
  maxDomains: number;
  popular?: boolean;
}

export interface NatVpsOsTemplate {
  id: string;
  label: string;
  family: 'ubuntu' | 'debian' | 'almalinux' | 'rockylinux' | 'centos' | 'fedora' | 'linuxmint' | 'alpine' | 'archlinux' | 'manjaro' | 'opensuse' | 'rhel';
  version: string;
  image: string;
  packageManager: 'apt' | 'dnf' | 'apk' | 'pacman' | 'zypper';
  badge?: string;
  /** Set true for EOL OS images so existing instances keep working while hiding from new orders/reinstalls */
  deprecated?: boolean;
}

export const NAT_VPS_DISK_PRICE_PER_GB_MO = 4000; // Rp 4.000 / GB / mo (HDD)
export const NAT_VPS_BASE_BANDWIDTH_MBPS = 100;
export const NAT_VPS_BANDWIDTH_STEP_MBPS = 50;
export const NAT_VPS_DEFAULT_MAX_BANDWIDTH_MBPS = 300;
export const NAT_VPS_BW_PRICE_PER_50MBPS_MO = 50000; // Rp 50.000 / 50 Mbps / mo
export const NAT_VPS_NODEPORT_MIN = 30000;
export const NAT_VPS_NODEPORT_MAX = 32767;

export function getNatVpsBandwidthOptions(maxMbps = NAT_VPS_DEFAULT_MAX_BANDWIDTH_MBPS): number[] {
  const safeMax = Math.max(NAT_VPS_BASE_BANDWIDTH_MBPS, Math.floor(maxMbps / NAT_VPS_BANDWIDTH_STEP_MBPS) * NAT_VPS_BANDWIDTH_STEP_MBPS);
  const tiers: number[] = [];
  for (let bw = NAT_VPS_BASE_BANDWIDTH_MBPS; bw <= safeMax; bw += NAT_VPS_BANDWIDTH_STEP_MBPS) {
    tiers.push(bw);
  }
  return tiers;
}

export const NAT_VPS_PLANS: NatVpsPlan[] = [
  {
    code: 'NAT-1C512M',
    name: 'Starter NAT',
    description: 'Lightweight container VPS for bots, tunnels, and microservices.',
    cpuShares: 1.0,
    memoryMb: 512,
    storageGb: 10,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 10000,
    hourlyRate: 14,
    maxPortForwards: 20,
    maxDomains: 5,
  },
  {
    code: 'NAT-1C1G',
    name: 'Basic NAT',
    description: 'Ideal for Node.js, Python, Go APIs, and small web apps.',
    cpuShares: 1.0,
    memoryMb: 1024,
    storageGb: 20,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 20000,
    hourlyRate: 28,
    maxPortForwards: 20,
    maxDomains: 8,
    popular: true,
  },
  {
    code: 'NAT-2C2G',
    name: 'Standard NAT',
    description: 'Balanced compute for production sites, databases, and workers.',
    cpuShares: 2.0,
    memoryMb: 2048,
    storageGb: 30,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 40000,
    hourlyRate: 56,
    maxPortForwards: 20,
    maxDomains: 10,
  },
  {
    code: 'NAT-2C4G',
    name: 'Pro NAT',
    description: 'High-memory container VPS for multi-service stacks and builds.',
    cpuShares: 2.0,
    memoryMb: 4096,
    storageGb: 50,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 75000,
    hourlyRate: 105,
    maxPortForwards: 20,
    maxDomains: 15,
  },
  {
    code: 'NAT-4C8G',
    name: 'Enterprise NAT',
    description: 'Maximum container compute with generous port and domain quotas.',
    cpuShares: 4.0,
    memoryMb: 8192,
    storageGb: 80,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 140000,
    hourlyRate: 195,
    maxPortForwards: 20,
    maxDomains: 20,
  },
  {
    code: 'NAT-6C12G',
    name: 'Dedicated NAT',
    description: 'High-concurrency container node for heavy APIs, queues, and staging.',
    cpuShares: 6.0,
    memoryMb: 12288,
    storageGb: 100,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 210000,
    hourlyRate: 292,
    maxPortForwards: 25,
    maxDomains: 25,
  },
  {
    code: 'NAT-8C16G',
    name: 'Performance NAT',
    description: 'Multi-core container server backed by 16 GB RAM and 8 host vCPUs.',
    cpuShares: 8.0,
    memoryMb: 16384,
    storageGb: 120,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 280000,
    hourlyRate: 389,
    maxPortForwards: 30,
    maxDomains: 30,
  },
  {
    code: 'NAT-16C24G',
    name: 'Ultra NAT',
    description: 'Flagship half-node container allocation with 16 vCPU and 24 GB RAM.',
    cpuShares: 16.0,
    memoryMb: 24576,
    storageGb: 140,
    storageType: 'HDD',
    bandwidthMbps: 100,
    monthlyPrice: 420000,
    hourlyRate: 584,
    maxPortForwards: 40,
    maxDomains: 40,
  },
];

export const NAT_VPS_OS_TEMPLATES: NatVpsOsTemplate[] = [
  {
    id: 'ubuntu-22.04',
    label: 'Ubuntu 22.04.5 LTS',
    family: 'ubuntu',
    version: '22.04.5',
    image: 'andikaferdialvianto/nat-vps:ubuntu-22.04',
    packageManager: 'apt',
    badge: 'LTS',
  },
  {
    id: 'ubuntu-24.04',
    label: 'Ubuntu 24.04.5 LTS',
    family: 'ubuntu',
    version: '24.04.5',
    image: 'andikaferdialvianto/nat-vps:ubuntu-24.04',
    packageManager: 'apt',
    badge: 'LTS',
  },
  {
    id: 'ubuntu-25.10',
    label: 'Ubuntu 25.10',
    family: 'ubuntu',
    version: '25.10',
    image: 'andikaferdialvianto/nat-vps:ubuntu-25.10',
    packageManager: 'apt',
  },
  {
    id: 'ubuntu-26.04',
    label: 'Ubuntu 26.04.1 LTS',
    family: 'ubuntu',
    version: '26.04.1',
    image: 'andikaferdialvianto/nat-vps:ubuntu-26.04',
    packageManager: 'apt',
    badge: 'LTS',
  },
  {
    id: 'debian-12',
    label: 'Debian 12.15 (Bookworm)',
    family: 'debian',
    version: '12.15',
    image: 'andikaferdialvianto/nat-vps:debian-12',
    packageManager: 'apt',
    badge: 'Stable',
  },
  {
    id: 'debian-13',
    label: 'Debian 13.8 (Trixie)',
    family: 'debian',
    version: '13.8',
    image: 'andikaferdialvianto/nat-vps:debian-13',
    packageManager: 'apt',
    badge: 'New',
  },
  {
    id: 'debian-14',
    label: 'Debian 14 (Forky / Testing)',
    family: 'debian',
    version: '14-testing',
    image: 'andikaferdialvianto/nat-vps:debian-14',
    packageManager: 'apt',
    badge: 'Testing',
  },
  {
    id: 'almalinux-9',
    label: 'AlmaLinux 9.9',
    family: 'almalinux',
    version: '9.9',
    image: 'andikaferdialvianto/nat-vps:almalinux-9',
    packageManager: 'dnf',
  },
  {
    id: 'almalinux-10',
    label: 'AlmaLinux 10.3',
    family: 'almalinux',
    version: '10.3',
    image: 'andikaferdialvianto/nat-vps:almalinux-10',
    packageManager: 'dnf',
    badge: 'New',
  },
  {
    id: 'rockylinux-9',
    label: 'Rocky Linux 9.9',
    family: 'rockylinux',
    version: '9.9',
    image: 'andikaferdialvianto/nat-vps:rockylinux-9',
    packageManager: 'dnf',
  },
  {
    id: 'rockylinux-10',
    label: 'Rocky Linux 10.3',
    family: 'rockylinux',
    version: '10.3',
    image: 'andikaferdialvianto/nat-vps:rockylinux-10',
    packageManager: 'dnf',
    badge: 'New',
  },
  {
    id: 'centos-9',
    label: 'CentOS Stream 9',
    family: 'centos',
    version: '9',
    image: 'andikaferdialvianto/nat-vps:centos-9',
    packageManager: 'dnf',
    badge: 'Stream',
  },
  {
    id: 'centos-10',
    label: 'CentOS Stream 10',
    family: 'centos',
    version: '10',
    image: 'andikaferdialvianto/nat-vps:centos-10',
    packageManager: 'dnf',
    badge: 'New',
  },
  {
    id: 'fedora-44',
    label: 'Fedora 44',
    family: 'fedora',
    version: '44',
    image: 'andikaferdialvianto/nat-vps:fedora-44',
    packageManager: 'dnf',
  },
  {
    id: 'fedora-45',
    label: 'Fedora 45',
    family: 'fedora',
    version: '45',
    image: 'andikaferdialvianto/nat-vps:fedora-45',
    packageManager: 'dnf',
    badge: 'New',
  },
  {
    id: 'linuxmint-21.3',
    label: 'Linux Mint 21.3 (Virginia)',
    family: 'linuxmint',
    version: '21.3',
    image: 'andikaferdialvianto/nat-vps:linuxmint-21.3',
    packageManager: 'apt',
    badge: 'LTS',
  },
  {
    id: 'linuxmint-22.3',
    label: 'Linux Mint 22.3 (Zena)',
    family: 'linuxmint',
    version: '22.3',
    image: 'andikaferdialvianto/nat-vps:linuxmint-22.3',
    packageManager: 'apt',
    badge: 'LTS',
  },
  {
    id: 'alpine-3.20',
    label: 'Alpine Linux 3.20.10',
    family: 'alpine',
    version: '3.20.10',
    image: 'andikaferdialvianto/nat-vps:alpine-3.20',
    packageManager: 'apk',
  },
  {
    id: 'alpine-3.21',
    label: 'Alpine Linux 3.21.10',
    family: 'alpine',
    version: '3.21.10',
    image: 'andikaferdialvianto/nat-vps:alpine-3.21',
    packageManager: 'apk',
    badge: 'Ultra Light',
  },
  {
    id: 'archlinux-rolling',
    label: 'Arch Linux (Rolling Base)',
    family: 'archlinux',
    version: 'rolling',
    image: 'andikaferdialvianto/nat-vps:archlinux-rolling',
    packageManager: 'pacman',
    badge: 'Rolling',
  },
  {
    id: 'archlinux-devel',
    label: 'Arch Linux (Base-Devel)',
    family: 'archlinux',
    version: 'base-devel',
    image: 'andikaferdialvianto/nat-vps:archlinux-devel',
    packageManager: 'pacman',
    badge: 'Dev',
  },
  {
    id: 'manjaro-27.0',
    label: 'Manjaro Linux 27.0 (Rolling)',
    family: 'manjaro',
    version: '27.0',
    image: 'andikaferdialvianto/nat-vps:manjaro-27.0',
    packageManager: 'pacman',
    badge: 'Rolling',
  },
  {
    id: 'manjaro-27.0-devel',
    label: 'Manjaro Linux 27.0 (Base-Devel)',
    family: 'manjaro',
    version: '27.0-devel',
    image: 'andikaferdialvianto/nat-vps:manjaro-27.0-devel',
    packageManager: 'pacman',
    badge: 'Dev',
  },
  {
    id: 'opensuse-16.0',
    label: 'openSUSE Leap 16.0',
    family: 'opensuse',
    version: '16.0',
    image: 'andikaferdialvianto/nat-vps:opensuse-16.0',
    packageManager: 'zypper',
    badge: 'LTS',
  },
  {
    id: 'opensuse-tumbleweed',
    label: 'openSUSE Tumbleweed (20261212)',
    family: 'opensuse',
    version: '20261212',
    image: 'andikaferdialvianto/nat-vps:opensuse-tumbleweed',
    packageManager: 'zypper',
    badge: 'Rolling',
  },
  {
    id: 'rhel-9',
    label: 'Red Hat Enterprise Linux 9.9 (Plow)',
    family: 'rhel',
    version: '9.9',
    image: 'andikaferdialvianto/nat-vps:rhel-9',
    packageManager: 'dnf',
    badge: 'Official',
  },
  {
    id: 'rhel-10',
    label: 'Red Hat Enterprise Linux 10.3 (Coughlan)',
    family: 'rhel',
    version: '10.3',
    image: 'andikaferdialvianto/nat-vps:rhel-10',
    packageManager: 'dnf',
    badge: 'New',
  },
];

export function getNatVpsPlan(planCode: string, catalogPlans: NatVpsPlan[] = NAT_VPS_PLANS): NatVpsPlan {
  const pool = catalogPlans.length > 0 ? catalogPlans : NAT_VPS_PLANS;
  return (
    pool.find((p) => p.code.toUpperCase() === (planCode || '').toUpperCase()) ||
    pool[0]
  );
}

/**
 * Returns the next strictly higher compute tier (higher vCPU or RAM) above the current NAT VPS specs.
 */
export function getNextNatVpsUpgradePlan(
  currentPlanCode: string,
  currentCpuShares?: number,
  currentMemoryMb?: number,
  catalogPlans: NatVpsPlan[] = NAT_VPS_PLANS
): NatVpsPlan | null {
  const pool = catalogPlans.length > 0 ? catalogPlans : NAT_VPS_PLANS;
  const currentPlan = pool.find(
    (p) => p.code.toUpperCase() === (currentPlanCode || '').toUpperCase()
  );
  const baseCpu = Number(currentCpuShares ?? currentPlan?.cpuShares ?? 1);
  const baseRam = Number(currentMemoryMb ?? currentPlan?.memoryMb ?? 512);

  const candidates = [...pool]
    .filter(
      (p) =>
        p.cpuShares >= baseCpu &&
        p.memoryMb >= baseRam &&
        (p.cpuShares > baseCpu || p.memoryMb > baseRam)
    )
    .sort((a, b) => a.memoryMb - b.memoryMb || a.cpuShares - b.cpuShares);

  return candidates[0] || null;
}

export function getActiveNatVpsOsTemplates(): NatVpsOsTemplate[] {
  return NAT_VPS_OS_TEMPLATES.filter((t) => !t.deprecated);
}

const LEGACY_NAT_VPS_OS_ALIASES: Record<string, string> = {
  'archlinux-latest': 'archlinux-rolling',
  'manjaro-latest': 'manjaro-27.0',
  'manjaro-devel': 'manjaro-27.0-devel',
};

export function getNatVpsOsTemplate(osId: string): NatVpsOsTemplate {
  const normalized = (osId || '').toLowerCase();
  const resolved = LEGACY_NAT_VPS_OS_ALIASES[normalized] || normalized;
  return (
    NAT_VPS_OS_TEMPLATES.find((t) => t.id.toLowerCase() === resolved) ||
    NAT_VPS_OS_TEMPLATES[0]
  );
}

export function calculateNatVpsPrice(
  planCode: string,
  storageGb: number,
  bandwidthMbps?: number,
  catalogPlans: NatVpsPlan[] = NAT_VPS_PLANS
) {
  const plan = getNatVpsPlan(planCode, catalogPlans);
  const extraGb = Math.max(0, storageGb - plan.storageGb);
  const requestedBw = Number(bandwidthMbps || plan.bandwidthMbps);
  const snappedBw = Math.max(
    plan.bandwidthMbps,
    Math.ceil(requestedBw / NAT_VPS_BANDWIDTH_STEP_MBPS) * NAT_VPS_BANDWIDTH_STEP_MBPS
  );
  const extraBwSteps = Math.max(0, Math.round((snappedBw - plan.bandwidthMbps) / NAT_VPS_BANDWIDTH_STEP_MBPS));
  const extraBandwidthCost = extraBwSteps * NAT_VPS_BW_PRICE_PER_50MBPS_MO;
  const monthlyPrice = plan.monthlyPrice + extraGb * NAT_VPS_DISK_PRICE_PER_GB_MO + extraBandwidthCost;
  const hourlyRate = Math.max(1, Math.ceil(monthlyPrice / 720));
  return {
    plan,
    monthlyPrice,
    hourlyRate,
    extraGb,
    bandwidthMbps: snappedBw,
    extraBandwidthCost,
  };
}

export type NatVpsTransitionStage =
  | 'BUILDING'
  | 'REINSTALLING'
  | 'STARTING'
  | 'RESTARTING'
  | 'UPGRADING';

export function resolveNatVpsTransitionStage(
  status: string,
  podReady: boolean,
  latestLogAction?: string | null
): NatVpsTransitionStage | null {
  const isTransitional = status === 'PROVISIONING' || (status === 'RUNNING' && !podReady);
  if (!isTransitional) return null;
  const act = String(latestLogAction || '').toUpperCase();
  if (act === 'REINSTALL') return 'REINSTALLING';
  if (act === 'START') return 'STARTING';
  if (act === 'RESTART') return 'RESTARTING';
  if (act === 'SCALE' || act === 'UPGRADE') return 'UPGRADING';
  if (status === 'RUNNING' && !podReady) return 'STARTING';
  return 'BUILDING';
}
