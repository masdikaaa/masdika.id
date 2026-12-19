import * as k8s from '@kubernetes/client-node';
import crypto from 'crypto';
import dns from 'dns';
import sshpk from 'sshpk';
import { prisma } from './prisma';
import { decryptDeterministic } from './encryption';
import {
  getNatVpsOsTemplate,
  NAT_VPS_NODEPORT_MAX,
  NAT_VPS_NODEPORT_MIN,
} from './nat-vps-plans';
import { SYSTEMCTL_SHIM_B64 } from './nat-vps-systemctl';
import {
  buildNatVpsFirewallNetworkPolicy,
  type NatVpsFirewallRuleRecord,
} from './nat-vps-firewall';
import {
  DF_SHIM_B64,
  FREE_SHIM_B64,
  LSCPU_SHIM_B64,
  NPROC_SHIM_B64,
} from './nat-vps-resource-shims';
import {
  detectNatVpsMiningIndicators,
  NAT_VPS_MINING_PORT_CMD,
  NAT_VPS_MINING_PROC_CMD,
} from './nat-vps-mining';

export interface NatVpsClusterConfig {
  authMode: 'KUBECONFIG' | 'TOKEN';
  apiServer: string;
  kubeconfig?: string;
  serviceToken?: string;
  skipTlsVerify: boolean;
  publicDomain: string;
  publicIp: string;
  localIp: string;
  namespace: string;
  storageClass?: string;
  autoCapacity: boolean;
  maxInstances: number;
  maxCpu: number;
  maxRamGb: number;
  maxDiskGb: number;
  maxBandwidthMbps: number;
}

export function generateNatVpsPassword(length = 16): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export async function getNatVpsClusterConfig(): Promise<NatVpsClusterConfig> {
  const keys = [
    'nat_vps_auth_mode',
    'nat_vps_api_server',
    'nat_vps_kubeconfig',
    'nat_vps_service_token',
    'nat_vps_skip_tls',
    'nat_vps_public_domain',
    'nat_vps_public_ip',
    'nat_vps_local_ip',
    'nat_vps_namespace',
    'nat_vps_storage_class',
    'nat_vps_auto_capacity',
    'nat_vps_max_instances',
    'nat_vps_max_cpu',
    'nat_vps_max_ram_gb',
    'nat_vps_max_disk_gb',
    'nat_vps_max_bandwidth_mbps',
    // Fallback to App Platform cluster settings if NAT VPS kubeconfig isn't set separately
    'app_platform_kubeconfig',
    'app_platform_service_token',
    'app_platform_auth_mode',
  ];

  const rows = await prisma.setting.findMany({ where: { key: { in: keys } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  let kubeconfig = map.get('nat_vps_kubeconfig');
  if (kubeconfig) {
    try {
      kubeconfig = decryptDeterministic(kubeconfig);
    } catch {
      // leave raw
    }
  }

  let serviceToken = map.get('nat_vps_service_token');
  if (serviceToken) {
    try {
      serviceToken = decryptDeterministic(serviceToken);
    } catch {
      // leave raw
    }
  }

  return {
    authMode: (map.get('nat_vps_auth_mode') as 'KUBECONFIG' | 'TOKEN') || 'KUBECONFIG',
    apiServer: (map.get('nat_vps_api_server') || process.env.NAT_VPS_API_SERVER || '').trim(),
    kubeconfig,
    serviceToken,
    skipTlsVerify: map.get('nat_vps_skip_tls') !== 'false',
    publicDomain: map.get('nat_vps_public_domain') || process.env.NAT_VPS_PUBLIC_DOMAIN || 'nat.masdika.id',
    publicIp: (map.get('nat_vps_public_ip') || process.env.NAT_VPS_PUBLIC_IP || '').trim(),
    localIp: (map.get('nat_vps_local_ip') || process.env.NAT_VPS_LOCAL_IP || '').trim(),
    namespace: map.get('nat_vps_namespace') || 'nat-vps',
    storageClass: map.get('nat_vps_storage_class') || 'nat-vps-xfs',
    autoCapacity: map.get('nat_vps_auto_capacity') !== 'false',
    maxInstances: parseInt(map.get('nat_vps_max_instances') || '80', 10),
    maxCpu: parseFloat(map.get('nat_vps_max_cpu') || '32.0'),
    maxRamGb: parseFloat(map.get('nat_vps_max_ram_gb') || '31.0'),
    maxDiskGb: parseFloat(map.get('nat_vps_max_disk_gb') || '145.0'),
    maxBandwidthMbps: Math.max(100, parseInt(map.get('nat_vps_max_bandwidth_mbps') || '300', 10) || 300),
  };
}

export async function getNatVpsKubeConfig(): Promise<k8s.KubeConfig> {
  const config = await getNatVpsClusterConfig();
  const kc = new k8s.KubeConfig();

  if (config.authMode === 'KUBECONFIG' && config.kubeconfig && config.kubeconfig.trim().length > 0) {
    kc.loadFromString(config.kubeconfig.trim());
    const cluster = kc.getCurrentCluster();
    if (cluster && config.apiServer) {
      (cluster as any).server = config.apiServer.trim();
      if (config.skipTlsVerify) (cluster as any).skipTLSVerify = true;
    }
  } else if (config.serviceToken && config.apiServer) {
    kc.loadFromClusterAndUser(
      {
        name: 'nat-vps-cluster',
        server: config.apiServer.trim(),
        skipTLSVerify: config.skipTlsVerify,
      },
      {
        name: 'nat-vps-user',
        token: config.serviceToken.trim(),
      }
    );
  } else {
    throw new Error('Kubernetes API configuration is missing for NAT VPS cluster.');
  }

  return kc;
}

export async function getNatVpsK8sClients() {
  const kc = await getNatVpsKubeConfig();
  return {
    kc,
    coreApi: kc.makeApiClient(k8s.CoreV1Api),
    appsApi: kc.makeApiClient(k8s.AppsV1Api),
    netApi: kc.makeApiClient(k8s.NetworkingV1Api),
    customApi: kc.makeApiClient(k8s.CustomObjectsApi),
  };
}

export async function testNatVpsClusterConnection(overrideConfig?: Partial<NatVpsClusterConfig>) {
  const startTime = Date.now();
  try {
    const saved = await getNatVpsClusterConfig();
    const cfg = { ...saved, ...overrideConfig };
    const kc = new k8s.KubeConfig();

    if (cfg.authMode === 'KUBECONFIG' && cfg.kubeconfig && cfg.kubeconfig !== '••••••••') {
      kc.loadFromString(cfg.kubeconfig.trim());
      const cluster = kc.getCurrentCluster();
      if (cluster && cfg.apiServer) {
        (cluster as any).server = cfg.apiServer.trim();
        if (cfg.skipTlsVerify) (cluster as any).skipTLSVerify = true;
      }
    } else if (cfg.authMode === 'TOKEN' && cfg.serviceToken && cfg.serviceToken !== '••••••••' && cfg.apiServer) {
      kc.loadFromClusterAndUser(
        { name: 'nat-vps-test', server: cfg.apiServer.trim(), skipTLSVerify: cfg.skipTlsVerify },
        { name: 'nat-vps-test-user', token: cfg.serviceToken.trim() }
      );
    } else {
      const fallback = await getNatVpsKubeConfig();
      const core = fallback.makeApiClient(k8s.CoreV1Api);
      const nodeRes = await core.listNode();
      const items = (nodeRes as any).items || (nodeRes as any).body?.items || [];
      const detectedCapacity = computeAllocatableCapacityFromNodes(items);
      return {
        success: true,
        latencyMs: Date.now() - startTime,
        nodes: items.map((n: any) => n.metadata?.name || 'unknown'),
        detectedCapacity,
        message: `Connected to NAT VPS Kubernetes cluster (${Date.now() - startTime}ms). Found ${items.length} node(s).`,
      };
    }

    const core = kc.makeApiClient(k8s.CoreV1Api);
    const nodeRes = await core.listNode();
    const items = (nodeRes as any).items || (nodeRes as any).body?.items || [];
    const latencyMs = Date.now() - startTime;
    const detectedCapacity = computeAllocatableCapacityFromNodes(items);
    return {
      success: true,
      latencyMs,
      nodes: items.map((n: any) => n.metadata?.name || 'unknown'),
      detectedCapacity,
      message: `Connected to NAT VPS Kubernetes cluster (${latencyMs}ms). Found ${items.length} node(s).`,
    };
  } catch (error: any) {
    return {
      success: false,
      latencyMs: Date.now() - startTime,
      message: error?.message || 'Failed to connect to NAT VPS Kubernetes API',
    };
  }
}

export const NAT_VPS_GLOBAL_LOCK_KEY = 79002401;

// Atomic queue + 120s reservation map so concurrent orders/port-forwards never collide on 30000..32767
let natPortQueue: Promise<any> = Promise.resolve();
const reservedNatPorts = new Map<number, number>();
let k8sUsedPortsCache: { ports: Set<number>; expiresAt: number } | null = null;
let k8sUsedPortsInFlight: Promise<Set<number>> | null = null;

export function releaseNatVpsNodePortReservation(port: number) {
  reservedNatPorts.delete(port);
}

/**
 * Fetches all live NodePorts used on the NAT VPS K8s cluster with a short 5s TTL +
 * in-flight deduplication so burst orders never overload the K8s API server.
 * Call BEFORE entering a PostgreSQL pg_advisory_xact_lock transaction.
 */
export async function getNatVpsUsedK8sNodePorts(forceRefresh = false): Promise<Set<number>> {
  const now = Date.now();
  if (!forceRefresh && k8sUsedPortsCache && now < k8sUsedPortsCache.expiresAt) {
    return new Set(k8sUsedPortsCache.ports);
  }
  if (!forceRefresh && k8sUsedPortsInFlight) {
    return new Set(await k8sUsedPortsInFlight);
  }

  const fetchPromise = (async () => {
    const ports = new Set<number>();
    try {
      const { coreApi } = await getNatVpsK8sClients();
      const svcList: any = await (coreApi as any).listServiceForAllNamespaces();
      const items = svcList?.items || svcList?.body?.items || [];
      for (const svc of items) {
        for (const p of svc?.spec?.ports || []) {
          if (typeof p?.nodePort === 'number') {
            ports.add(p.nodePort);
          }
        }
      }
      k8sUsedPortsCache = { ports, expiresAt: Date.now() + 5_000 };
    } catch {
      // Cluster might not be reachable in local dev; DB checks still protect
    } finally {
      k8sUsedPortsInFlight = null;
    }
    return ports;
  })();

  if (!forceRefresh) {
    k8sUsedPortsInFlight = fetchPromise;
  }
  return new Set(await fetchPromise);
}

/**
 * Allocates a free NodePort inside an already-locked Prisma transaction (`tx`).
 * Zero external K8s HTTP calls happen inside the lock — pass `k8sUsedPorts` from
 * `getNatVpsUsedK8sNodePorts()` fetched before starting the transaction.
 */
export async function allocateNatVpsNodePortTx(
  tx: any = prisma,
  options: {
    min?: number;
    max?: number;
    k8sUsedPorts?: Iterable<number>;
  } = {}
): Promise<number> {
  const min = options.min ?? NAT_VPS_NODEPORT_MIN;
  const max = options.max ?? NAT_VPS_NODEPORT_MAX;
  const now = Date.now();

  for (const [p, exp] of reservedNatPorts.entries()) {
    if (exp < now) reservedNatPorts.delete(p);
  }

  const usedPorts = new Set<number>(reservedNatPorts.keys());
  if (options.k8sUsedPorts) {
    for (const p of options.k8sUsedPorts) usedPorts.add(p);
  }

  // Note: NatVpsService.sshPort has a DB @unique constraint across ALL rows (even TERMINATED),
  // so we must check all rows (no status filter) to guarantee P2002 never happens.
  const [natSsh, natPf, appPlats, apps, dbs] = await Promise.all([
    tx.natVpsService.findMany({
      select: { sshPort: true },
    }),
    tx.natVpsPortForward.findMany({
      select: { publicPort: true },
    }),
    tx.appPlatformService.findMany({
      where: { status: { not: 'TERMINATED' } },
      select: { port: true },
    }),
    tx.appService.findMany({
      where: { status: { not: 'TERMINATED' } },
      select: { port: true },
    }),
    tx.databaseService.findMany({
      where: { status: { not: 'TERMINATED' } },
      select: { port: true },
    }),
  ]);

  for (const row of natSsh) if (row.sshPort) usedPorts.add(row.sshPort);
  for (const row of natPf) if (row.publicPort) usedPorts.add(row.publicPort);
  for (const row of appPlats) if (row.port) usedPorts.add(row.port);
  for (const row of apps) if (row.port) usedPorts.add(row.port);
  for (const row of dbs) if (row.port) usedPorts.add(row.port);

  const available: number[] = [];
  for (let port = min; port <= max; port++) {
    if (!usedPorts.has(port)) available.push(port);
  }

  if (available.length === 0) {
    throw new Error(`NO_AVAILABLE_PORT:No available NodePort remaining in range ${min}-${max}`);
  }

  const chosen = available[crypto.randomInt(0, available.length)];
  reservedNatPorts.set(chosen, now + 120_000);
  if (k8sUsedPortsCache) {
    k8sUsedPortsCache.ports.add(chosen);
  }
  return chosen;
}

export async function allocateNatVpsNodePort(
  min = NAT_VPS_NODEPORT_MIN,
  max = NAT_VPS_NODEPORT_MAX
): Promise<number> {
  const k8sUsedPorts = await getNatVpsUsedK8sNodePorts();
  return new Promise<number>((resolve, reject) => {
    natPortQueue = natPortQueue
      .then(() => allocateNatVpsNodePortTx(prisma, { min, max, k8sUsedPorts }))
      .then(resolve)
      .catch(reject);
  });
}

export async function checkNatVpsCapacity(
  requestedCpu = 0,
  requestedRamMb = 0,
  requestedDiskGb = 0,
  options: {
    tx?: any;
    clusterConfig?: NatVpsClusterConfig;
    liveCapacity?: NatVpsLiveCapacity | null;
    instanceSlotsRequested?: number;
  } = {}
) {
  const db = options.tx ?? prisma;
  const cfg = options.clusterConfig ?? (await getNatVpsClusterConfig());
  const liveCap =
    options.liveCapacity !== undefined
      ? options.liveCapacity
      : cfg.autoCapacity
      ? await getNatVpsLiveClusterCapacity().catch(() => null)
      : null;
  const effectiveMaxInstances = liveCap?.maxInstances ?? cfg.maxInstances;
  const effectiveMaxCpu = liveCap?.maxCpu ?? cfg.maxCpu;
  const effectiveMaxRamGb = liveCap?.maxRamGb ?? cfg.maxRamGb;
  const effectiveMaxDiskGb = liveCap?.maxDiskGb ?? cfg.maxDiskGb;
  const instanceSlotsRequested = options.instanceSlotsRequested ?? 1;

  const activeServices = await db.natVpsService.findMany({
    where: { status: { notIn: ['TERMINATED'] } },
    select: { cpuShares: true, memoryMb: true, storageGb: true, sshPort: true },
  });

  const activeInstances = activeServices.length;
  const allocatedCpu = activeServices.reduce((s: number, r: any) => s + Number(r.cpuShares || 0), 0);
  const allocatedRamMb = activeServices.reduce((s: number, r: any) => s + Number(r.memoryMb || 0), 0);
  const allocatedDiskGb = activeServices.reduce((s: number, r: any) => s + Number(r.storageGb || 0), 0);

  const pfCount = await db.natVpsPortForward.count();
  const totalNodePorts = NAT_VPS_NODEPORT_MAX - NAT_VPS_NODEPORT_MIN + 1;
  const usedPorts = activeInstances + pfCount;

  const maxRamMb = effectiveMaxRamGb * 1024;
  const hasInstanceSlot = activeInstances + instanceSlotsRequested <= effectiveMaxInstances;
  const hasCpu = allocatedCpu + requestedCpu <= effectiveMaxCpu;
  const hasRam = allocatedRamMb + requestedRamMb <= maxRamMb;
  const hasDisk = allocatedDiskGb + requestedDiskGb <= effectiveMaxDiskGb;
  const hasPorts = instanceSlotsRequested === 0 ? true : usedPorts + instanceSlotsRequested <= totalNodePorts;

  const available = hasInstanceSlot && hasCpu && hasRam && hasDisk && hasPorts;
  let reason = '';
  if (!hasInstanceSlot) reason = 'Maximum NAT VPS container limit reached on cluster.';
  else if (!hasCpu) reason = 'Cluster CPU capacity full.';
  else if (!hasRam) reason = 'Cluster memory (RAM) capacity full.';
  else if (!hasDisk) reason = 'Cluster HDD storage capacity full.';
  else if (!hasPorts) reason = 'All NodePorts (30000-32767) are allocated.';

  return {
    available,
    reason,
    autoCapacity: cfg.autoCapacity,
    activeInstances,
    maxInstances: effectiveMaxInstances,
    allocatedCpu,
    maxCpu: effectiveMaxCpu,
    allocatedRamMb,
    maxRamMb,
    allocatedDiskGb,
    maxDiskGb: effectiveMaxDiskGb,
    availablePorts: Math.max(0, totalNodePorts - usedPorts),
  };
}

function buildNatVpsBootstrapScript(osTemplateId: string): string {
  const tpl = getNatVpsOsTemplate(osTemplateId);
  const installCmd =
    tpl.packageManager === 'apk'
      ? 'apk add --no-cache -q openssh bash curl sudo shadow procps iproute2 nano'
      : tpl.packageManager === 'dnf'
      ? 'dnf install -y -q --allowerasing --setopt=install_weak_deps=False --setopt=tsflags=nodocs --setopt=fastestmirror=True openssh-server passwd shadow-utils sudo curl iproute procps-ng nano && dnf clean all -q'
      : tpl.packageManager === 'zypper'
      ? 'zypper --non-interactive --gpg-auto-import-keys install --no-recommends openssh-server sudo curl iproute2 procps shadow nano gawk coreutils && zypper clean --all'
      : tpl.packageManager === 'pacman'
      ? 'pacman -Syu --noconfirm --needed openssh sudo curl iproute2 procps-ng shadow nano && rm -rf /var/cache/pacman/pkg/*'
      : 'export DEBIAN_FRONTEND=noninteractive && apt-get update -qq -o Acquire::Languages=none && apt-get install -y -qq --no-install-recommends -o Acquire::Languages=none -o Dpkg::Options::="--force-unsafe-io" openssh-server sudo curl ca-certificates iproute2 procps nano && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb';

  return `#!/bin/sh
set -e
mkdir -p /var/run/sshd /run/sshd /root /home /var/www /opt /srv /opt/.masdika-ssh-keys /etc/ssh
if ! command -v sshd >/dev/null 2>&1; then
  ${installCmd}
fi
if ls /opt/.masdika-ssh-keys/ssh_host_* >/dev/null 2>&1; then
  cp -f /opt/.masdika-ssh-keys/ssh_host_* /etc/ssh/ || true
else
  ssh-keygen -A >/dev/null 2>&1 || true
  cp -f /etc/ssh/ssh_host_* /opt/.masdika-ssh-keys/ 2>/dev/null || true
fi
chmod 600 /etc/ssh/ssh_host_*_key 2>/dev/null || true
if [ -n "$NAT_ROOT_PASSWORD" ]; then
  passwd -u root >/dev/null 2>&1 || true
  printf 'root:%s\n' "$NAT_ROOT_PASSWORD" | chpasswd
fi
PASS_AUTH="yes"
ROOT_LOGIN="yes"
if [ "$NAT_DISABLE_PASSWORD_AUTH" = "1" ]; then
  PASS_AUTH="no"
  ROOT_LOGIN="prohibit-password"
fi
mkdir -p /etc/ssh/sshd_config.d
printf 'PermitRootLogin %s\nPubkeyAuthentication yes\nPasswordAuthentication %s\nKbdInteractiveAuthentication no\nUsePAM no\n' "$ROOT_LOGIN" "$PASS_AUTH" > /etc/ssh/sshd_config.d/00-masdika.conf
grep -q '^PermitRootLogin ' /etc/ssh/sshd_config 2>/dev/null && sed -i "s/^PermitRootLogin.*/PermitRootLogin $ROOT_LOGIN/" /etc/ssh/sshd_config || echo "PermitRootLogin $ROOT_LOGIN" >> /etc/ssh/sshd_config
grep -q '^PubkeyAuthentication ' /etc/ssh/sshd_config 2>/dev/null && sed -i 's/^PubkeyAuthentication.*/PubkeyAuthentication yes/' /etc/ssh/sshd_config || echo "PubkeyAuthentication yes" >> /etc/ssh/sshd_config
grep -q '^PasswordAuthentication ' /etc/ssh/sshd_config 2>/dev/null && sed -i "s/^PasswordAuthentication.*/PasswordAuthentication $PASS_AUTH/" /etc/ssh/sshd_config || echo "PasswordAuthentication $PASS_AUTH" >> /etc/ssh/sshd_config
grep -q '^UsePAM ' /etc/ssh/sshd_config 2>/dev/null && sed -i 's/^UsePAM.*/UsePAM no/' /etc/ssh/sshd_config || echo "UsePAM no" >> /etc/ssh/sshd_config
sed -i 's/^#*Port .*/Port 22/' /etc/ssh/sshd_config || true
if [ -n "$NAT_SSH_KEYS_B64" ]; then
  mkdir -p /root/.ssh && chmod 700 /root/.ssh
  printf '%s' "$NAT_SSH_KEYS_B64" | base64 -d > /root/.ssh/authorized_keys 2>/dev/null || true
  chmod 600 /root/.ssh/authorized_keys 2>/dev/null || true
fi
mkdir -p /var/run/docker-sock /etc/profile.d
ln -sf /var/run/docker-sock/docker.sock /var/run/docker.sock 2>/dev/null || true
(i=0; while [ $i -lt 30 ]; do if [ -S /var/run/docker-sock/docker.sock ]; then chmod 666 /var/run/docker-sock/docker.sock 2>/dev/null || true; break; fi; sleep 1; i=$((i+1)); done) &
if [ ! -f /etc/profile.d/masdika-history.sh ]; then
  cat << 'HISTEOF' > /etc/profile.d/masdika-history.sh
export HISTSIZE=5000
export HISTFILESIZE=10000
export HISTCONTROL=ignoredups
if [ -n "$BASH_VERSION" ]; then
  shopt -s histappend 2>/dev/null || true
  case ";\${PROMPT_COMMAND:-};" in
    *"history -a"*) ;;
    *) export PROMPT_COMMAND="history -a\${PROMPT_COMMAND:+; \$PROMPT_COMMAND}" ;;
  esac
fi
HISTEOF
  chmod 644 /etc/profile.d/masdika-history.sh 2>/dev/null || true
fi
for rc in /etc/bash.bashrc /etc/bashrc; do
  if [ -f "$rc" ] && ! grep -q "masdika-history.sh" "$rc" 2>/dev/null; then
    printf '\n[ -r /etc/profile.d/masdika-history.sh ] && . /etc/profile.d/masdika-history.sh\n' >> "$rc"
  fi
done
mkdir -p /usr/local/bin /etc/systemd/system/multi-user.target.wants /run/masdika-systemd
printf '%s' '${SYSTEMCTL_SHIM_B64}' | base64 -d > /usr/local/bin/systemctl 2>/dev/null || true
chmod 755 /usr/local/bin/systemctl 2>/dev/null || true
install_rshim() {
  cmd="$1"
  b64="$2"
  printf '%s' "$b64" | base64 -d > "/usr/local/bin/$cmd" 2>/dev/null || return 0
  chmod 755 "/usr/local/bin/$cmd" 2>/dev/null || true
  if [ -e "/usr/bin/$cmd" ] && ! grep -q "MASDIKA_RESOURCE_SHIM" "/usr/bin/$cmd" 2>/dev/null; then
    mv -f "/usr/bin/$cmd" "/usr/bin/$cmd.real" 2>/dev/null || true
  fi
  ln -sf "/usr/local/bin/$cmd" "/usr/bin/$cmd" 2>/dev/null || cp -f "/usr/local/bin/$cmd" "/usr/bin/$cmd" 2>/dev/null || true
}
cat > /etc/masdika-resources <<RESEOF
NAT_CPU_SHARES=\${NAT_CPU_SHARES:-1}
NAT_MEMORY_MB=\${NAT_MEMORY_MB:-512}
NAT_STORAGE_GB=\${NAT_STORAGE_GB:-10}
RESEOF
chmod 644 /etc/masdika-resources 2>/dev/null || true
install_rshim nproc '${NPROC_SHIM_B64}'
install_rshim lscpu '${LSCPU_SHIM_B64}'
install_rshim free '${FREE_SHIM_B64}'
install_rshim df '${DF_SHIM_B64}'
if [ "$(cat /proc/1/comm 2>/dev/null)" != "systemd" ] && [ -x /usr/local/bin/systemctl ]; then
  if [ -e /usr/bin/systemctl ] && ! grep -q "MASDIKA_SYSTEMCTL_SHIM" /usr/bin/systemctl 2>/dev/null; then
    mv -f /usr/bin/systemctl /usr/bin/systemctl.real 2>/dev/null || true
  fi
  ln -sf /usr/local/bin/systemctl /usr/bin/systemctl 2>/dev/null || cp -f /usr/local/bin/systemctl /usr/bin/systemctl 2>/dev/null || true
  for unit in /etc/systemd/system/multi-user.target.wants/*.service; do
    [ -e "$unit" ] || continue
    uname=$(basename "$unit")
    case "$uname" in ssh*|systemd-*|getty*|console-getty*|remote-fs*) continue ;; esac
    /usr/local/bin/systemctl start "$uname" >/dev/null 2>&1 || true
  done
fi
for svc in nginx apache2 caddy mariadb mysql postgresql redis-server; do
  if command -v "$svc" >/dev/null 2>&1 && [ -x "/etc/init.d/$svc" ]; then
    service "$svc" start >/dev/null 2>&1 || true
  fi
done
[ -x /opt/.masdika-startup.sh ] && (/opt/.masdika-startup.sh >/var/log/masdika-startup.log 2>&1 &) || true
[ -x /root/startup.sh ] && (/root/startup.sh >/var/log/masdika-startup.log 2>&1 &) || true
SSHD_BIN=$(command -v sshd || echo "/usr/sbin/sshd")
exec "$SSHD_BIN" -D -e
`;
}

async function ensureNamespaceAndNetworkPolicy(coreApi: k8s.CoreV1Api, netApi: k8s.NetworkingV1Api, namespace: string) {
  try {
    await (coreApi as any).readNamespace({ name: namespace });
  } catch {
    await (coreApi as any).createNamespace({
      body: {
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: {
          name: namespace,
          labels: { 'app.kubernetes.io/managed-by': 'masdika-nat-vps' },
        },
      },
    }).catch(() => {});
  }

  // Zero-trust egress policy: allow DNS + public internet, block cluster internal/metadata networks.
  // Pods with custom outbound firewall rules carry label nat-vps/custom-egress=true and enforce
  // both RFC1918 blocking and their custom egress rules in their dedicated NetworkPolicy.
  const policyName = 'nat-vps-isolation';
  const policyBody: k8s.V1NetworkPolicy = {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'NetworkPolicy',
    metadata: { name: policyName, namespace },
    spec: {
      podSelector: {
        matchLabels: { 'app.kubernetes.io/part-of': 'masdika-nat-vps' },
        matchExpressions: [
          {
            key: 'nat-vps/custom-egress',
            operator: 'NotIn',
            values: ['true'],
          },
        ],
      },
      policyTypes: ['Egress'],
      egress: [
        {
          to: [
            {
              ipBlock: {
                cidr: '0.0.0.0/0',
                except: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16'],
              },
            },
          ],
        },
        {
          to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } } }],
          ports: [
            { protocol: 'UDP', port: 53 },
            { protocol: 'TCP', port: 53 },
          ],
        },
      ],
    },
  };

  let existingPolicy: any = null;
  try {
    existingPolicy = await (netApi as any).readNamespacedNetworkPolicy({ name: policyName, namespace });
  } catch {
    existingPolicy = null;
  }

  if (!existingPolicy) {
    await (netApi as any).createNamespacedNetworkPolicy({ namespace, body: policyBody }).catch(() => {});
  } else {
    const existingEgress = existingPolicy?.spec?.egress || existingPolicy?.body?.spec?.egress;
    const existingSelector = existingPolicy?.spec?.podSelector || existingPolicy?.body?.spec?.podSelector;
    if (
      JSON.stringify(existingEgress) !== JSON.stringify(policyBody.spec?.egress) ||
      JSON.stringify(existingSelector) !== JSON.stringify(policyBody.spec?.podSelector)
    ) {
      await (netApi as any)
        .replaceNamespacedNetworkPolicy({ name: policyName, namespace, body: policyBody })
        .catch(() => {});
    }
  }
}

export async function applyNatVpsResources(
  vps: {
    id: number;
    subdomain: string;
    hostname: string;
    osTemplate: string;
    sshPort: number;
    rootPassword: string;
    cpuShares: number;
    memoryMb: number;
    storageGb: number;
    bandwidthMbps?: number | null;
    status: string;
    disablePasswordAuth?: boolean;
    firewallEnabled?: boolean;
    k8sNamespace?: string | null;
  },
  options?: {
    cleanReinstall?: boolean;
    resetRootfs?: boolean;
    sshKeys?: string[];
    firewallRules?: NatVpsFirewallRuleRecord[];
  }
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi, appsApi, netApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';

  await ensureNamespaceAndNetworkPolicy(coreApi, netApi, namespace);

  let fwRules: NatVpsFirewallRuleRecord[] = options?.firewallRules || [];
  let effectiveFwEnabled = Boolean(vps.firewallEnabled);
  if (!options?.firewallRules && typeof (prisma as any)?.natVpsFirewallRule?.findMany === 'function') {
    const [svcRow, ruleRows] = await Promise.all([
      vps.firewallEnabled === undefined
        ? prisma.natVpsService
            .findUnique({ where: { id: vps.id }, select: { firewallEnabled: true } })
            .catch(() => null)
        : Promise.resolve(null),
      prisma.natVpsFirewallRule
        .findMany({ where: { natVpsId: vps.id }, orderBy: [{ id: 'asc' }] })
        .catch(() => []),
    ]);
    if (svcRow) effectiveFwEnabled = Boolean(svcRow.firewallEnabled);
    fwRules = ruleRows;
  }
  const hasCustomEgress =
    effectiveFwEnabled && fwRules.some((r) => r.enabled && r.direction === 'out');

  const depName = `nat-${vps.subdomain}`;
  const pvcName = `nat-pvc-${vps.subdomain}`;
  const sshSvcName = `nat-ssh-${vps.subdomain}`;
  const tpl = getNatVpsOsTemplate(vps.osTemplate);
  let plainPassword = vps.rootPassword;
  try {
    plainPassword = decryptDeterministic(vps.rootPassword) || vps.rootPassword;
  } catch {
    // already plain
  }

  // 1. Ensure PersistentVolumeClaim (HDD)
  const pvcBody: k8s.V1PersistentVolumeClaim = {
    apiVersion: 'v1',
    kind: 'PersistentVolumeClaim',
    metadata: {
      name: pvcName,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
    },
    spec: {
      accessModes: ['ReadWriteOnce'],
      ...(cfg.storageClass ? { storageClassName: cfg.storageClass } : {}),
      resources: {
        requests: { storage: `${vps.storageGb}Gi` },
      },
    },
  };

  try {
    const existingPvc: any = await (coreApi as any).readNamespacedPersistentVolumeClaim({ name: pvcName, namespace });
    const currentSize = existingPvc?.spec?.resources?.requests?.storage || existingPvc?.body?.spec?.resources?.requests?.storage;
    if (currentSize && parseInt(String(currentSize), 10) < vps.storageGb) {
      await (coreApi as any).patchNamespacedPersistentVolumeClaim({
        name: pvcName,
        namespace,
        body: [
          {
            op: 'replace',
            path: '/spec/resources/requests/storage',
            value: `${vps.storageGb}Gi`,
          },
        ],
      }).catch(() => {});
    }
  } catch {
    await (coreApi as any).createNamespacedPersistentVolumeClaim({ namespace, body: pvcBody });
  }

  // 2. Create/Update Deployment (Zero Data Loss persistent subPaths)
  const replicas = vps.status === 'STOPPED' || vps.status === 'SUSPENDED' || vps.status === 'TERMINATED' ? 0 : 1;
  const cpuReqM = Math.max(100, Math.round(vps.cpuShares * 250));
  const cpuLimM = Math.max(250, Math.round(vps.cpuShares * 1000));
  const memReqMi = Math.max(128, Math.round(vps.memoryMb * 0.5));
  const memLimMi = Math.max(256, vps.memoryMb);

  // Pod-level resources (K8s 1.34+ PodLevelResources) lets vps & dind share 100% of the purchased CPU & RAM pool
  // while strictly capping combined pod usage at cpuLimM / memLimMi at the pod cgroup slice.
  const vpsCpuReqM = Math.max(80, Math.round(cpuReqM * 0.6));
  const dindCpuReqM = Math.max(20, cpuReqM - vpsCpuReqM);
  const vpsMemReqMi = Math.max(96, Math.round(memReqMi * 0.6));
  const dindMemReqMi = Math.max(32, memReqMi - vpsMemReqMi);

  const dindEntrypoint = [
    '(',
    '  i=0',
    '  while true; do',
    '    CG_PATH=$(awk -F: \'NR==1{print $3}\' /proc/1/cgroup 2>/dev/null || true)',
    '    STAT_FILE="/sys/fs/cgroup${CG_PATH}/memory.stat"',
    '    [ -r "$STAT_FILE" ] || STAT_FILE="/sys/fs/cgroup/memory.stat"',
    '    if [ -r "$STAT_FILE" ]; then',
    '      MEM=$(awk \'/^(anon|kernel|kernel_stack|pagetables) /{s+=$2} END{printf "%.0f", s+0}\' "$STAT_FILE" 2>/dev/null || echo 0)',
    '      CACHE=$(awk \'/^file /{printf "%.0f", $2+0}\' "$STAT_FILE" 2>/dev/null || echo 0)',
    '    else',
    '      CUR_FILE="/sys/fs/cgroup${CG_PATH}/memory.current"',
    '      [ -r "$CUR_FILE" ] || CUR_FILE="/sys/fs/cgroup/memory.current"',
    '      CUR=$(cat "$CUR_FILE" 2>/dev/null || cat /sys/fs/cgroup/memory/memory.usage_in_bytes 2>/dev/null || echo 0)',
    '      INACT=$(awk \'/^(inactive_file|total_inactive_file) /{print $2; exit}\' "$STAT_FILE" /sys/fs/cgroup/memory/memory.stat 2>/dev/null || echo 0)',
    '      MEM=$((CUR - ${INACT:-0}))',
    '      CACHE="${INACT:-0}"',
    '    fi',
    '    [ "${MEM:-0}" -lt 0 ] 2>/dev/null && MEM=0',
    '    printf "%s\\n" "${MEM:-0}" > /var/run/docker-sock/dind-mem.bytes 2>/dev/null || true',
    '    printf "%s\\n" "${CACHE:-0}" > /var/run/docker-sock/dind-cache.bytes 2>/dev/null || true',
    '    if [ $((i % 4)) -eq 0 ]; then',
    '      DK=$(du -sk /var/lib/docker 2>/dev/null | awk \'{print $1+0}\')',
    '      printf "%s\\n" "${DK:-0}" > /var/run/docker-sock/dind-disk.kb 2>/dev/null || true',
    '    fi',
    '    i=$((i + 1))',
    '    sleep 3',
    '  done',
    ') &',
    'exec dockerd-entrypoint.sh dockerd --host=unix:///var/run/docker-sock/docker.sock --host=tcp://127.0.0.1:2375',
  ].join('\n');
  const bootScript = buildNatVpsBootstrapScript(vps.osTemplate);
  const bwMbps = Math.max(100, Number(vps.bandwidthMbps || 100));
  const burstKb = Math.max(512, bwMbps * 8);
  const tcScript = [
    'apk add --no-cache -q iproute2 >/dev/null 2>&1 || true',
    `tc qdisc replace dev eth0 root tbf rate ${bwMbps}mbit burst ${burstKb}k latency 50ms mtu 64kb || true`,
    'tc qdisc del dev eth0 ingress 2>/dev/null || true',
    'if tc qdisc add dev eth0 handle ffff: ingress 2>/dev/null; then',
    `  tc filter add dev eth0 parent ffff: matchall police rate ${bwMbps}mbit burst ${burstKb}k drop 2>/dev/null || tc filter add dev eth0 parent ffff: protocol ip prio 1 u32 match u32 0 0 police rate ${bwMbps}mbit burst ${burstKb}k drop flowid :1 || true`,
    'fi',
  ].join('\n');

  const initContainers: k8s.V1Container[] = [
    {
      name: 'bandwidth-shaper',
      image: 'alpine:3.21',
      imagePullPolicy: 'IfNotPresent',
      command: ['sh', '-c', tcScript],
      securityContext: {
        capabilities: {
          add: ['NET_ADMIN'],
        },
      },
    },
    ...(options?.cleanReinstall || options?.resetRootfs
      ? [
          {
            name: 'clean-pvc',
            image: 'alpine:3.21',
            imagePullPolicy: 'IfNotPresent',
            command: [
              'sh',
              '-c',
              options?.cleanReinstall
                ? 'rm -rf /mnt/pvc/usr /mnt/pvc/etc /mnt/pvc/var /mnt/pvc/var-lib-docker /mnt/pvc/root/* /mnt/pvc/home/* /mnt/pvc/var-www/* /mnt/pvc/opt/* /mnt/pvc/srv/* || true'
                : 'rm -rf /mnt/pvc/usr /mnt/pvc/etc /mnt/pvc/var || true',
            ],
            volumeMounts: [{ name: 'vps-storage', mountPath: '/mnt/pvc' }],
          },
        ]
      : []),
    {
      name: 'rootfs-init',
      image: tpl.image,
      imagePullPolicy: 'IfNotPresent',
      command: [
        'sh',
        '-c',
        [
          'set -e',
          'mkdir -p /mnt/pvc/usr /mnt/pvc/etc /mnt/pvc/var /mnt/pvc/root /mnt/pvc/home /mnt/pvc/var-www /mnt/pvc/opt /mnt/pvc/srv',
          `TARGET_OS="${tpl.id}"`,
          'if [ ! -f /mnt/pvc/usr/.masdika-os ]; then',
          '  rm -rf /mnt/pvc/usr/* /mnt/pvc/etc/* /mnt/pvc/var/* 2>/dev/null || true',
          '  cp -a /usr/. /mnt/pvc/usr/',
          '  cp -a /etc/. /mnt/pvc/etc/',
          '  cp -a /var/. /mnt/pvc/var/',
          '  printf "%s" "$TARGET_OS" > /mnt/pvc/usr/.masdika-os',
          'fi',
        ].join('\n'),
      ],
      volumeMounts: [{ name: 'vps-storage', mountPath: '/mnt/pvc' }],
    },
  ];

  const depBody: k8s.V1Deployment = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      name: depName,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/part-of': 'masdika-nat-vps',
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
    },
    spec: {
      replicas,
      strategy: { type: 'Recreate' },
      selector: {
        matchLabels: { 'nat-vps/subdomain': vps.subdomain },
      },
      template: {
        metadata: {
          labels: {
            'nat-vps/id': String(vps.id),
            'nat-vps/subdomain': vps.subdomain,
            'app.kubernetes.io/part-of': 'masdika-nat-vps',
            ...(hasCustomEgress ? { 'nat-vps/custom-egress': 'true' } : {}),
          },
          annotations: {
            'masdika.id/restarted-at': new Date().toISOString(),
            'kubernetes.io/ingress-bandwidth': `${bwMbps}M`,
            'kubernetes.io/egress-bandwidth': `${bwMbps}M`,
          },
        },
        spec: {
          hostname: vps.hostname.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 63) || vps.subdomain,
          ...(initContainers.length > 0 ? { initContainers } : {}),
          resources: {
            requests: { cpu: `${cpuReqM}m`, memory: `${memReqMi}Mi` },
            limits: { cpu: `${cpuLimM}m`, memory: `${memLimMi}Mi` },
          },
          volumes: [
            {
              name: 'vps-storage',
              persistentVolumeClaim: { claimName: pvcName },
            },
            {
              name: 'docker-run',
              emptyDir: {},
            },
            {
              name: 'tun-device',
              hostPath: { path: '/dev/net/tun', type: 'CharDevice' },
            },
          ],
          containers: [
            {
              name: 'vps',
              image: tpl.image,
              imagePullPolicy: 'IfNotPresent',
              securityContext: {
                capabilities: {
                  add: ['NET_ADMIN'],
                },
              },
              command: ['sh', '-c', bootScript],
              env: [
                { name: 'NAT_ROOT_PASSWORD', value: plainPassword },
                { name: 'NAT_CPU_SHARES', value: String(vps.cpuShares) },
                { name: 'NAT_MEMORY_MB', value: String(vps.memoryMb) },
                { name: 'NAT_STORAGE_GB', value: String(vps.storageGb) },
                { name: 'NAT_DISABLE_PASSWORD_AUTH', value: vps.disablePasswordAuth ? '1' : '0' },
                {
                  name: 'NAT_SSH_KEYS_B64',
                  value:
                    options?.sshKeys && options.sshKeys.length > 0
                      ? Buffer.from(`${options.sshKeys.join('\n')}\n`, 'utf8').toString('base64')
                      : '',
                },
                { name: 'TERM', value: 'xterm-256color' },
              ],
              ports: [{ name: 'ssh', containerPort: 22, protocol: 'TCP' }],
              resources: {
                requests: { cpu: `${vpsCpuReqM}m`, memory: `${vpsMemReqMi}Mi` },
              },
              volumeMounts: [
                { name: 'vps-storage', mountPath: '/usr', subPath: 'usr' },
                { name: 'vps-storage', mountPath: '/etc', subPath: 'etc' },
                { name: 'vps-storage', mountPath: '/var', subPath: 'var' },
                { name: 'vps-storage', mountPath: '/root', subPath: 'root' },
                { name: 'vps-storage', mountPath: '/home', subPath: 'home' },
                { name: 'vps-storage', mountPath: '/var/www', subPath: 'var-www' },
                { name: 'vps-storage', mountPath: '/opt', subPath: 'opt' },
                { name: 'vps-storage', mountPath: '/srv', subPath: 'srv' },
                { name: 'docker-run', mountPath: '/var/run/docker-sock' },
                { name: 'tun-device', mountPath: '/dev/net/tun' },
              ],
              readinessProbe: {
                tcpSocket: { port: 22 },
                initialDelaySeconds: 2,
                periodSeconds: 3,
                timeoutSeconds: 2,
                failureThreshold: 20,
              },
            },
            {
              name: 'dind',
              image: 'docker:27-dind',
              imagePullPolicy: 'IfNotPresent',
              securityContext: {
                privileged: true,
              },
              env: [{ name: 'DOCKER_TLS_CERTDIR', value: '' }],
              command: ['sh', '-c', dindEntrypoint],
              resources: {
                requests: { cpu: `${dindCpuReqM}m`, memory: `${dindMemReqMi}Mi` },
              },
              volumeMounts: [
                { name: 'docker-run', mountPath: '/var/run/docker-sock' },
                { name: 'vps-storage', mountPath: '/var/lib/docker', subPath: 'var-lib-docker' },
                { name: 'vps-storage', mountPath: '/root', subPath: 'root' },
                { name: 'vps-storage', mountPath: '/home', subPath: 'home' },
                { name: 'vps-storage', mountPath: '/var/www', subPath: 'var-www' },
                { name: 'vps-storage', mountPath: '/opt', subPath: 'opt' },
                { name: 'vps-storage', mountPath: '/srv', subPath: 'srv' },
              ],
            },
          ],
        },
      },
    },
  };

  let existingDep: any = null;
  try {
    existingDep = await (appsApi as any).readNamespacedDeployment({ name: depName, namespace });
  } catch {
    existingDep = null;
  }

  if (existingDep) {
    await (appsApi as any).replaceNamespacedDeployment({ name: depName, namespace, body: depBody });
  } else {
    await (appsApi as any).createNamespacedDeployment({ namespace, body: depBody });
  }

  // 3. Create/Update SSH NodePort Service (30000..32767 -> 22)
  const sshSvcBody: k8s.V1Service = {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: sshSvcName,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
    },
    spec: {
      type: 'NodePort',
      externalTrafficPolicy: 'Local',
      selector: { 'nat-vps/subdomain': vps.subdomain },
      ports: [
        {
          name: 'ssh',
          protocol: 'TCP',
          port: 22,
          targetPort: 22,
          nodePort: vps.sshPort,
        },
      ],
    },
  };

  await upsertNamespacedService(coreApi, namespace, sshSvcName, sshSvcBody);

  await syncNatVpsFirewallNetworkPolicy(
    { id: vps.id, subdomain: vps.subdomain, firewallEnabled: effectiveFwEnabled, k8sNamespace: namespace },
    fwRules
  ).catch(() => {});

  return { namespace, depName, pvcName, sshSvcName };
}

/**
 * Applies or removes the Kubernetes host-level NetworkPolicy (`nat-fw-<subdomain>`)
 * for a NAT VPS pod without restarting or modifying the guest container.
 */
export async function syncNatVpsFirewallNetworkPolicy(
  vps: {
    id: number;
    subdomain: string;
    firewallEnabled: boolean;
    k8sNamespace?: string | null;
    k8sDeployment?: string | null;
  },
  rules: NatVpsFirewallRuleRecord[]
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi, appsApi, netApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';

  await ensureNamespaceAndNetworkPolicy(coreApi, netApi, namespace);

  const policyName = `nat-fw-${vps.subdomain}`;
  const { policy, customEgress } = buildNatVpsFirewallNetworkPolicy(
    { id: vps.id, subdomain: vps.subdomain, firewallEnabled: vps.firewallEnabled },
    rules,
    namespace
  );

  // Sync custom-egress label on running pod (metadata patch never restarts pod) and Deployment template
  // only when the custom-egress label state differs from desired.
  const depName = vps.k8sDeployment || `nat-${vps.subdomain}`;
  try {
    const depRes: any = await (appsApi as any).readNamespacedDeployment({ name: depName, namespace });
    const tplLabels =
      depRes?.spec?.template?.metadata?.labels ||
      depRes?.body?.spec?.template?.metadata?.labels ||
      {};
    const currentlyCustom = tplLabels['nat-vps/custom-egress'] === 'true';
    if (currentlyCustom !== customEgress) {
      await (appsApi as any).patchNamespacedDeployment({
        name: depName,
        namespace,
        body: [
          customEgress
            ? { op: 'add', path: '/spec/template/metadata/labels/nat-vps~1custom-egress', value: 'true' }
            : { op: 'remove', path: '/spec/template/metadata/labels/nat-vps~1custom-egress' },
        ],
      });
    }
  } catch {
    // Deployment optional if not created yet
  }

  try {
    const podsRes: any = await (coreApi as any).listNamespacedPod({
      namespace,
      labelSelector: `nat-vps/subdomain=${vps.subdomain}`,
    });
    for (const pod of podsRes?.items || podsRes?.body?.items || []) {
      const podName = pod?.metadata?.name;
      if (!podName) continue;
      const podCustom = pod?.metadata?.labels?.['nat-vps/custom-egress'] === 'true';
      if (podCustom !== customEgress) {
        await (coreApi as any).patchNamespacedPod({
          name: podName,
          namespace,
          body: [
            customEgress
              ? { op: 'add', path: '/metadata/labels/nat-vps~1custom-egress', value: 'true' }
              : { op: 'remove', path: '/metadata/labels/nat-vps~1custom-egress' },
          ],
        }).catch(() => {});
      }
    }
  } catch {
    // Pod metadata sync optional
  }

  if (!policy) {
    await (netApi as any).deleteNamespacedNetworkPolicy({ name: policyName, namespace }).catch((err: any) => {
      const code = err?.code || err?.statusCode || err?.body?.code || err?.response?.statusCode;
      if (code !== 404) throw err;
    });
    return { active: false, customEgress: false };
  }

  // Ensure existing NodePort services (SSH & Port Forwards) preserve real client source IPs
  try {
    const svcsRes: any = await (coreApi as any).listNamespacedService({
      namespace,
      labelSelector: `nat-vps/subdomain=${vps.subdomain}`,
    });
    for (const svc of svcsRes?.items || svcsRes?.body?.items || []) {
      const svcName = svc?.metadata?.name;
      if (svcName && svc?.spec?.type === 'NodePort' && svc?.spec?.externalTrafficPolicy !== 'Local') {
        await (coreApi as any).patchNamespacedService({
          name: svcName,
          namespace,
          body: [{ op: 'replace', path: '/spec/externalTrafficPolicy', value: 'Local' }],
        }).catch(() => {});
      }
    }
  } catch {
    // Non-fatal if listing services fails
  }

  let existing: any = null;
  try {
    existing = await (netApi as any).readNamespacedNetworkPolicy({ name: policyName, namespace });
  } catch {
    existing = null;
  }

  if (existing) {
    await (netApi as any).replaceNamespacedNetworkPolicy({ name: policyName, namespace, body: policy });
  } else {
    await (netApi as any).createNamespacedNetworkPolicy({ namespace, body: policy });
  }

  return { active: true, customEgress };
}

async function upsertNamespacedService(
  coreApi: k8s.CoreV1Api,
  namespace: string,
  name: string,
  svcBody: k8s.V1Service
) {
  let existing: any = null;
  try {
    existing = await (coreApi as any).readNamespacedService({ name, namespace });
  } catch {
    existing = null;
  }

  if (!existing) {
    await (coreApi as any).createNamespacedService({ namespace, body: svcBody });
    return;
  }

  const existingSpec = existing?.spec || existing?.body?.spec || {};
  const existingPorts: any[] = existingSpec.ports || [];
  const desiredPorts = svcBody.spec?.ports || [];
  const portsMatch =
    existingPorts.length === desiredPorts.length &&
    desiredPorts.every((dp, idx) => {
      const ep = existingPorts[idx];
      return (
        ep &&
        ep.port === dp.port &&
        String(ep.targetPort) === String(dp.targetPort) &&
        (ep.protocol || 'TCP') === (dp.protocol || 'TCP') &&
        (dp.nodePort ? ep.nodePort === dp.nodePort : true)
      );
    });

  const desiredTrafficPolicy = svcBody.spec?.externalTrafficPolicy || 'Cluster';
  const currentTrafficPolicy = existingSpec.externalTrafficPolicy || 'Cluster';
  if (
    portsMatch &&
    existingSpec.type === svcBody.spec?.type &&
    currentTrafficPolicy === desiredTrafficPolicy
  ) {
    return;
  }

  const resourceVersion = existing?.metadata?.resourceVersion || existing?.body?.metadata?.resourceVersion;
  const clusterIP = existingSpec.clusterIP;
  await (coreApi as any).replaceNamespacedService({
    name,
    namespace,
    body: {
      ...svcBody,
      metadata: {
        ...svcBody.metadata,
        ...(resourceVersion ? { resourceVersion } : {}),
      },
      spec: {
        ...svcBody.spec,
        ...(clusterIP ? { clusterIP } : {}),
      },
    },
  });
}

export async function scaleNatVpsDeployment(
  vps: { subdomain: string; k8sNamespace?: string | null; k8sDeployment?: string | null },
  replicas: 0 | 1
) {
  const cfg = await getNatVpsClusterConfig();
  const { appsApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  const name = vps.k8sDeployment || `nat-${vps.subdomain}`;
  await (appsApi as any).patchNamespacedDeployment({
    name,
    namespace,
    body: [
      {
        op: 'replace',
        path: '/spec/replicas',
        value: replicas,
      },
    ],
  });
}

export async function applyNatVpsPortForwardService(
  vps: { id: number; subdomain: string; k8sNamespace?: string | null },
  pf: { id: number; protocol: string; publicPort: number; internalPort: number }
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  const svcName = `nat-pf-${vps.subdomain}-${pf.id}`;

  const svcBody: k8s.V1Service = {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: svcName,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
    },
    spec: {
      type: 'NodePort',
      externalTrafficPolicy: 'Local',
      selector: { 'nat-vps/subdomain': vps.subdomain },
      ports: [
        {
          name: `pf-${pf.internalPort}`,
          protocol: pf.protocol === 'UDP' ? 'UDP' : 'TCP',
          port: pf.internalPort,
          targetPort: pf.internalPort,
          nodePort: pf.publicPort,
        },
      ],
    },
  };

  await upsertNamespacedService(coreApi, namespace, svcName, svcBody);

  return svcName;
}

export async function deleteNatVpsPortForwardService(
  vps: { k8sNamespace?: string | null },
  svcName: string
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  await (coreApi as any).deleteNamespacedService({ name: svcName, namespace }).catch(() => {});
}

export async function applyNatVpsDomainIngress(
  vps: { id: number; subdomain: string; k8sNamespace?: string | null },
  dom: { id: number; domain: string; targetPort: number }
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi, netApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  const svcName = `nat-dom-svc-${vps.subdomain}-${dom.id}`;
  const ingName = `nat-dom-ing-${vps.subdomain}-${dom.id}`;

  const svcBody: k8s.V1Service = {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: svcName,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
    },
    spec: {
      type: 'ClusterIP',
      selector: { 'nat-vps/subdomain': vps.subdomain },
      ports: [
        {
          name: 'http',
          protocol: 'TCP',
          port: dom.targetPort,
          targetPort: dom.targetPort,
        },
      ],
    },
  };

  await upsertNamespacedService(coreApi, namespace, svcName, svcBody);

  const ingBody: k8s.V1Ingress = {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'Ingress',
    metadata: {
      name: ingName,
      namespace,
      labels: {
        'nat-vps/id': String(vps.id),
        'nat-vps/subdomain': vps.subdomain,
        'app.kubernetes.io/managed-by': 'masdika-nat-vps',
      },
      annotations: {
        'kubernetes.io/ingress.class': 'traefik',
        'traefik.ingress.kubernetes.io/router.entrypoints': 'web,websecure',
        'traefik.ingress.kubernetes.io/router.tls': 'true',
        'cert-manager.io/cluster-issuer': 'letsencrypt-prod',
      },
    },
    spec: {
      ingressClassName: 'traefik',
      tls: [
        {
          hosts: [dom.domain],
          secretName: `tls-${ingName}`.slice(0, 63),
        },
      ],
      rules: [
        {
          host: dom.domain,
          http: {
            paths: [
              {
                path: '/',
                pathType: 'Prefix',
                backend: {
                  service: {
                    name: svcName,
                    port: { number: dom.targetPort },
                  },
                },
              },
            ],
          },
        },
      ],
    },
  };

  try {
    await (netApi as any).readNamespacedIngress({ name: ingName, namespace });
    await (netApi as any).replaceNamespacedIngress({ name: ingName, namespace, body: ingBody });
  } catch {
    await (netApi as any).createNamespacedIngress({ namespace, body: ingBody });
  }

  return { svcName, ingName };
}

export type NatVpsDomainDnsStatus = 'HTTPS_ACTIVE' | 'ISSUING_SSL' | 'WRONG_IP' | 'PENDING_DNS';

export interface NatVpsDomainLiveCheck {
  dnsStatus: NatVpsDomainDnsStatus;
  dnsResolved: boolean;
  resolvedIp: string | null;
  sslReady: boolean;
  dnsMessage: string;
}

async function resolveDomainIpv4WithTimeout(domain: string, timeoutMs = 2500): Promise<string[]> {
  try {
    return await Promise.race<string[]>([
      dns.promises.resolve4(domain),
      new Promise<string[]>((resolve) => setTimeout(() => resolve([]), timeoutMs)),
    ]);
  } catch {
    return [];
  }
}

export async function checkNatVpsDomainDnsAndSsl(
  vps: { subdomain: string; k8sNamespace?: string | null },
  dom: { id: number; domain: string; ingressName?: string | null },
  expectedPublicIp: string
): Promise<NatVpsDomainLiveCheck> {
  const resolvedIps = await resolveDomainIpv4WithTimeout(dom.domain);
  const resolvedIp = resolvedIps[0] || null;
  const matchesPublicIp = Boolean(expectedPublicIp && resolvedIps.includes(expectedPublicIp));

  let sslReady = false;
  try {
    const cfg = await getNatVpsClusterConfig();
    const { coreApi } = await getNatVpsK8sClients();
    const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
    const ingName = dom.ingressName || `nat-dom-ing-${vps.subdomain}-${dom.id}`;
    const secretName = `tls-${ingName}`.slice(0, 63);
    const sec: any = await (coreApi as any).readNamespacedSecret({ name: secretName, namespace });
    const crt = sec?.data?.['tls.crt'] || sec?.body?.data?.['tls.crt'];
    sslReady = Boolean(crt && String(crt).length > 20);
  } catch {
    sslReady = false;
  }

  const dnsResolved = matchesPublicIp || sslReady;

  if (dnsResolved && sslReady) {
    return {
      dnsStatus: 'HTTPS_ACTIVE',
      dnsResolved: true,
      resolvedIp,
      sslReady: true,
      dnsMessage: `DNS verified & Let's Encrypt HTTPS active on https://${dom.domain}`,
    };
  }
  if (dnsResolved && !sslReady) {
    return {
      dnsStatus: 'ISSUING_SSL',
      dnsResolved: true,
      resolvedIp,
      sslReady: false,
      dnsMessage: `DNS points to ${expectedPublicIp}. Issuing Let's Encrypt HTTPS certificate automatically...`,
    };
  }
  if (resolvedIp) {
    return {
      dnsStatus: 'WRONG_IP',
      dnsResolved: false,
      resolvedIp,
      sslReady: false,
      dnsMessage: `DNS currently resolves to ${resolvedIp}. Update your A record to ${expectedPublicIp} to activate HTTPS.`,
    };
  }
  return {
    dnsStatus: 'PENDING_DNS',
    dnsResolved: false,
    resolvedIp: null,
    sslReady: false,
    dnsMessage: `DNS not resolved yet. Point your A record for ${dom.domain} to ${expectedPublicIp} to auto-issue HTTPS.`,
  };
}

export async function deleteNatVpsDomainIngress(
  vps: { k8sNamespace?: string | null },
  svcName?: string | null,
  ingName?: string | null
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi, netApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  if (ingName) await (netApi as any).deleteNamespacedIngress({ name: ingName, namespace }).catch(() => {});
  if (svcName) await (coreApi as any).deleteNamespacedService({ name: svcName, namespace }).catch(() => {});
}

export async function deleteNatVpsResources(vps: {
  id: number;
  subdomain: string;
  k8sNamespace?: string | null;
  k8sDeployment?: string | null;
  k8sService?: string | null;
  k8sPvc?: string | null;
}) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi, appsApi, netApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  const selector = `nat-vps/subdomain=${vps.subdomain}`;

  await (appsApi as any).deleteNamespacedDeployment({
    name: vps.k8sDeployment || `nat-${vps.subdomain}`,
    namespace,
  }).catch(() => {});

  const [svcsRes, ingsRes]: any[] = await Promise.all([
    (coreApi as any).listNamespacedService({ namespace, labelSelector: selector }).catch(() => null),
    (netApi as any).listNamespacedIngress({ namespace, labelSelector: selector }).catch(() => null),
  ]);

  for (const svc of svcsRes?.items || svcsRes?.body?.items || []) {
    if (svc?.metadata?.name) {
      await (coreApi as any).deleteNamespacedService({ name: svc.metadata.name, namespace }).catch(() => {});
    }
  }
  for (const ing of ingsRes?.items || ingsRes?.body?.items || []) {
    if (ing?.metadata?.name) {
      await (netApi as any).deleteNamespacedIngress({ name: ing.metadata.name, namespace }).catch(() => {});
    }
  }

  await (netApi as any).deleteNamespacedNetworkPolicy({
    name: `nat-fw-${vps.subdomain}`,
    namespace,
  }).catch(() => {});

  await (coreApi as any).deleteNamespacedPersistentVolumeClaim({
    name: vps.k8sPvc || `nat-pvc-${vps.subdomain}`,
    namespace,
  }).catch(() => {});
}

export async function execNatVpsCommand(
  vps: { subdomain: string; k8sNamespace?: string | null },
  command: string,
  container: 'vps' | 'dind' = 'vps'
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const cfg = await getNatVpsClusterConfig();
  const { kc, coreApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';

  const podsRes: any = await (coreApi as any).listNamespacedPod({
    namespace,
    labelSelector: `nat-vps/subdomain=${vps.subdomain}`,
  });
  const pods = podsRes?.items || podsRes?.body?.items || [];
  const pod = pods.find((p: any) => p?.status?.phase === 'Running') || pods[0];
  if (!pod?.metadata?.name) {
    throw new Error('No running NAT VPS container pod found.');
  }

  const exec = new k8s.Exec(kc);
  let stdout = '';
  let stderr = '';

  const { Writable } = await import('stream');
  const outStream = new Writable({
    write(chunk, _enc, cb) {
      stdout += chunk.toString();
      cb();
    },
  });
  const errStream = new Writable({
    write(chunk, _enc, cb) {
      stderr += chunk.toString();
      cb();
    },
  });

  await new Promise<void>((resolve, reject) => {
    exec
      .exec(
        namespace,
        pod.metadata.name,
        container,
        ['sh', '-c', command],
        outStream,
        errStream,
        null,
        false,
        (status) => {
          if (status?.status === 'Failure') {
            resolve();
          } else {
            resolve();
          }
        }
      )
      .catch(reject);
  });

  return { stdout, stderr, exitCode: stderr && !stdout ? 1 : 0 };
}

export async function getNatVpsPodStatus(vps: {
  subdomain: string;
  k8sNamespace?: string | null;
}) {
  try {
    const cfg = await getNatVpsClusterConfig();
    const { coreApi } = await getNatVpsK8sClients();
    const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';

    const podsRes: any = await (coreApi as any).listNamespacedPod({
      namespace,
      labelSelector: `nat-vps/subdomain=${vps.subdomain}`,
    });
    const pods = podsRes?.items || podsRes?.body?.items || [];
    const pod = pods.find((p: any) => p?.status?.phase === 'Running') || pods[0];
    if (!pod) {
      return {
        podReady: false,
        podPhase: 'Pending',
        buildStage: 'SCHEDULING',
        buildMessage: 'Scheduling container pod on Kubernetes node...',
      };
    }

    const phase = String(pod.status?.phase || 'Pending');
    const cs = (pod.status?.containerStatuses || []).find((c: any) => c.name === 'vps') || pod.status?.containerStatuses?.[0];
    const ready = Boolean(phase === 'Running' && cs?.ready);
    if (ready) {
      return {
        podReady: true,
        podPhase: phase,
        buildStage: 'ONLINE',
        buildMessage: 'Container is online and SSH port 22 is ready.',
      };
    }

    const waitingReason = cs?.state?.waiting?.reason;
    const termState = cs?.state?.terminated || cs?.lastState?.terminated;
    const isErrorWaiting =
      waitingReason === 'CrashLoopBackOff' ||
      waitingReason === 'ImagePullBackOff' ||
      waitingReason === 'ErrImagePull' ||
      waitingReason === 'CreateContainerConfigError' ||
      waitingReason === 'RunContainerError';
    const isTerminatedError = Boolean(cs?.state?.terminated && cs.state.terminated.exitCode !== 0);

    if (isErrorWaiting || isTerminatedError) {
      let logSnippet = '';
      if (pod.metadata?.name && waitingReason !== 'ImagePullBackOff' && waitingReason !== 'ErrImagePull') {
        try {
          const logRes: any = await (coreApi as any).readNamespacedPodLog({
            name: pod.metadata.name,
            namespace,
            container: 'vps',
            tailLines: 12,
            previous: waitingReason === 'CrashLoopBackOff',
          });
          const rawLog = typeof logRes === 'string' ? logRes : String(logRes?.body || '');
          const lines = rawLog
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length > 0) {
            logSnippet = lines.slice(-3).join(' | ').slice(0, 320);
          }
        } catch {
          // Pod logs optional
        }
      }
      const fallbackMsg =
        cs?.state?.waiting?.message ||
        termState?.message ||
        `Container exited with ${waitingReason || termState?.reason || 'Error'} (exit code ${termState?.exitCode ?? 1}).`;
      return {
        podReady: false,
        podPhase: waitingReason || termState?.reason || 'Error',
        buildStage: 'ERROR',
        buildMessage: logSnippet ? `${waitingReason || termState?.reason || 'Error'}: ${logSnippet}` : fallbackMsg,
      };
    }

    if (waitingReason === 'ContainerCreating' || waitingReason === 'PodInitializing') {
      return {
        podReady: false,
        podPhase: phase,
        buildStage: 'PULLING_IMAGE',
        buildMessage: 'Pulling Linux OS image & mounting persistent HDD volume...',
      };
    }

    if (phase === 'Running' && !cs?.ready) {
      return {
        podReady: false,
        podPhase: phase,
        buildStage: 'CONFIGURING_SSH',
        buildMessage: 'Booting OS & installing OpenSSH server (waiting for port 22)...',
      };
    }

    return {
      podReady: false,
      podPhase: phase,
      buildStage: 'PROVISIONING',
      buildMessage: cs?.state?.waiting?.message || 'Provisioning container resources...',
    };
  } catch {
    return {
      podReady: false,
      podPhase: 'Unknown',
      buildStage: 'PROVISIONING',
      buildMessage: 'Checking container readiness on cluster...',
    };
  }
}

/**
 * Computes network throughput in Kbps between two pod kernel counter snapshots.
 */
export function computeNatVpsNetRateKbps(
  prevBytes: number,
  curBytes: number,
  prevTimeMs: number,
  curTimeMs: number
): number {
  if (!Number.isFinite(prevBytes) || !Number.isFinite(curBytes) || curBytes <= prevBytes) return 0;
  if (!Number.isFinite(prevTimeMs) || !Number.isFinite(curTimeMs) || curTimeMs <= prevTimeMs) return 0;
  const secs = Math.max(0.1, (curTimeMs - prevTimeMs) / 1000);
  return Number((((curBytes - prevBytes) * 8) / 1000 / secs).toFixed(1));
}

function parseProcNetLine(raw: string): { kernelTimeMs: number; rxBytes: number; txBytes: number } {
  const parts = raw.trim().split(/\s+/);
  const kernelSec = parseFloat(parts[0] || '0');
  const rxBytes = parseInt(parts[1] || '0', 10) || 0;
  const txBytes = parseInt(parts[2] || '0', 10) || 0;
  return {
    kernelTimeMs: Number.isFinite(kernelSec) && kernelSec > 0 ? Math.round(kernelSec * 1000) : 0,
    rxBytes,
    txBytes,
  };
}

const NAT_VPS_NET_SAMPLE_CMD =
  'awk \'NR==FNR{u=$1;next} FNR>2{gsub(/:/," "); if($1=="eth0"){e=u" "$2" "$10; exit} if(!f && $1 !~ /^(lo|docker|br-|veth|tunl|sit|ip6tnl|dummy)/){f=u" "$2" "$10}} END{if(e) print e; else if(f) print f; else print "0 0 0"}\' /proc/uptime /proc/net/dev 2>/dev/null';
const NAT_VPS_CGROUP_MEM_EXPR =
  'if [ -r /sys/fs/cgroup/memory.current ]; then cur=$(cat /sys/fs/cgroup/memory.current); inact=$(awk \'/^inactive_file /{print $2}\' /sys/fs/cgroup/memory.stat 2>/dev/null); [ -z "$inact" ] && inact=0; [ "$cur" -gt "$inact" ] && echo $(( (cur - inact) / 1048576 )) || echo $(( cur / 1048576 )); elif [ -r /sys/fs/cgroup/memory/memory.usage_in_bytes ]; then cur=$(cat /sys/fs/cgroup/memory/memory.usage_in_bytes); inact=$(awk \'/^total_inactive_file /{print $2}\' /sys/fs/cgroup/memory/memory.stat 2>/dev/null); [ -z "$inact" ] && inact=0; [ "$cur" -gt "$inact" ] && echo $(( (cur - inact) / 1048576 )) || echo $(( cur / 1048576 )); else echo 0; fi';

export async function getNatVpsQuickProbe(
  vps: {
    subdomain: string;
    memoryMb: number;
    k8sNamespace?: string | null;
  },
  timeoutMs = 5000
): Promise<{
  diskUsedGb: number;
  cgroupMemMb: number;
  rxBytes: number;
  txBytes: number;
  kernelTimeMs: number;
  miningEvidence: string | null;
}> {
  const probeCmd = `(df -Pk /root 2>/dev/null || df -Pk / 2>/dev/null) | awk 'NR==2{print $3}'; ${NAT_VPS_CGROUP_MEM_EXPR}; ${NAT_VPS_NET_SAMPLE_CMD}; ${NAT_VPS_MINING_PROC_CMD}; echo ""; ${NAT_VPS_MINING_PORT_CMD}; echo ""`;
  const { stdout } = await Promise.race([
    execNatVpsCommand(vps, probeCmd),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('NAT VPS quick probe timeout')), timeoutMs)
    ),
  ]);
  const lines = stdout.split('\n');
  const diskKb = parseInt((lines[0] || '').trim() || '0', 10);
  const diskUsedGb = !isNaN(diskKb) ? Number(((diskKb * 1024) / (1024 * 1024 * 1024)).toFixed(2)) : 0;
  const parsedMem = parseInt((lines[1] || '').trim() || '0', 10);
  const cgroupMemMb = !isNaN(parsedMem) && parsedMem > 0 ? Math.min(vps.memoryMb, parsedMem) : 0;
  const sample = parseProcNetLine((lines[2] || '').trim());
  const mining = detectNatVpsMiningIndicators(lines[3] || '', lines[4] || '');
  return {
    diskUsedGb,
    cgroupMemMb,
    rxBytes: sample.rxBytes,
    txBytes: sample.txBytes,
    kernelTimeMs: sample.kernelTimeMs,
    miningEvidence: mining.evidence,
  };
}

export async function getNatVpsMetrics(
  vps: {
    subdomain: string;
    cpuShares: number;
    memoryMb: number;
    storageGb: number;
    bandwidthMbps?: number | null;
    k8sNamespace?: string | null;
  },
  options?: { sampleWindowMs?: number }
) {
  const cfg = await getNatVpsClusterConfig();
  const { coreApi, customApi } = await getNatVpsK8sClients();
  const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
  const bandwidthMbps = Math.max(100, Number(vps.bandwidthMbps || 100));

  const podsRes: any = await (coreApi as any).listNamespacedPod({
    namespace,
    labelSelector: `nat-vps/subdomain=${vps.subdomain}`,
  });
  const pods = podsRes?.items || podsRes?.body?.items || [];
  const pod = pods.find((p: any) => p?.status?.phase === 'Running') || pods[0];
  if (!pod?.metadata?.name) {
    return {
      podStatus: 'Stopped',
      cpuPercent: 0,
      cpuMillicores: 0,
      memoryUsedMb: 0,
      memoryLimitMb: vps.memoryMb,
      memoryPercent: 0,
      diskUsedGb: 0,
      diskTotalGb: vps.storageGb,
      diskPercent: 0,
      rxBytes: 0,
      txBytes: 0,
      networkRxKbps: 0,
      networkTxKbps: 0,
      kernelTimeMs: 0,
      bandwidthMbps,
    };
  }

  let cpuMillicores = 0;
  let memoryUsedMb = 0;
  try {
    const mRes: any = await (customApi as any).getNamespacedCustomObject({
      group: 'metrics.k8s.io',
      version: 'v1beta1',
      namespace,
      plural: 'pods',
      name: pod.metadata.name,
    });
    const mBody = mRes?.body || mRes;
    const containers: any[] = mBody?.containers || [];
    for (const c of containers) {
      cpuMillicores += parseK8sCpuMillicores(String(c?.usage?.cpu || '0'));
      memoryUsedMb += parseK8sMemoryMb(String(c?.usage?.memory || '0'));
    }
  } catch {
    // metrics-server optional
  }

  let diskUsedGb = 0;
  let rxBytes = 0;
  let txBytes = 0;
  let networkRxKbps = 0;
  let networkTxKbps = 0;
  let kernelTimeMs = 0;
  try {
    const sampleWindowMs =
      options?.sampleWindowMs && options.sampleWindowMs > 0
        ? Math.min(2000, Math.max(250, Math.round(options.sampleWindowMs)))
        : 0;
    const sleepSec = (sampleWindowMs / 1000).toFixed(2);
    // Prioritize eth0 (pod primary CNI interface) and fallback to first non-loopback/virtual-bridge interface.
    const netSampleCmd = NAT_VPS_NET_SAMPLE_CMD;
    const cgroupMemExpr = NAT_VPS_CGROUP_MEM_EXPR;
    const probeCmd =
      sampleWindowMs > 0
        ? `(df -Pk /root 2>/dev/null || df -Pk / 2>/dev/null) | awk 'NR==2{print $3}'; ${cgroupMemExpr}; ${netSampleCmd}; sleep ${sleepSec}; ${netSampleCmd}`
        : `(df -Pk /root 2>/dev/null || df -Pk / 2>/dev/null) | awk 'NR==2{print $3}'; ${cgroupMemExpr}; ${netSampleCmd}`;
    const { stdout } = await execNatVpsCommand(vps, probeCmd);
    const lines = stdout.trim().split('\n');
    const diskKb = parseInt(lines[0] || '0', 10);
    if (!isNaN(diskKb)) diskUsedGb = Number(((diskKb * 1024) / (1024 * 1024 * 1024)).toFixed(2));
    const cgroupMemMb = parseInt(lines[1] || '0', 10);
    if (memoryUsedMb === 0 && !isNaN(cgroupMemMb) && cgroupMemMb > 0) {
      memoryUsedMb = Math.min(vps.memoryMb, cgroupMemMb);
    }
    const sample1 = parseProcNetLine(lines[2] || '');
    const sample2 = lines[3] ? parseProcNetLine(lines[3]) : null;
    if (sample2 && sample2.kernelTimeMs > sample1.kernelTimeMs) {
      rxBytes = sample2.rxBytes;
      txBytes = sample2.txBytes;
      kernelTimeMs = sample2.kernelTimeMs;
      networkRxKbps = computeNatVpsNetRateKbps(
        sample1.rxBytes,
        sample2.rxBytes,
        sample1.kernelTimeMs,
        sample2.kernelTimeMs
      );
      networkTxKbps = computeNatVpsNetRateKbps(
        sample1.txBytes,
        sample2.txBytes,
        sample1.kernelTimeMs,
        sample2.kernelTimeMs
      );
    } else {
      rxBytes = sample1.rxBytes;
      txBytes = sample1.txBytes;
      kernelTimeMs = sample1.kernelTimeMs;
    }
  } catch {
    // pod exec optional
  }

  const cpuLimitM = Math.max(250, Math.round(vps.cpuShares * 1000));
  const cpuPercent = Math.min(100, Number(((cpuMillicores / cpuLimitM) * 100).toFixed(1)));
  const memoryPercent = Math.min(100, Number(((memoryUsedMb / Math.max(1, vps.memoryMb)) * 100).toFixed(1)));
  const diskPercent = Math.min(100, Number(((diskUsedGb / Math.max(1, vps.storageGb)) * 100).toFixed(1)));
  const cs = (pod?.status?.containerStatuses || []).find((c: any) => c.name === 'vps') || pod?.status?.containerStatuses?.[0];
  const podReady = Boolean(pod?.status?.phase === 'Running' && cs?.ready);

  return {
    podStatus: pod?.status?.phase || 'Running',
    podReady,
    cpuPercent,
    cpuMillicores,
    memoryUsedMb,
    memoryLimitMb: vps.memoryMb,
    memoryPercent,
    diskUsedGb,
    diskTotalGb: vps.storageGb,
    diskPercent,
    rxBytes,
    txBytes,
    networkRxKbps,
    networkTxKbps,
    kernelTimeMs,
    bandwidthMbps,
  };
}

function parseK8sCpuMillicores(cpuRaw: string): number {
  if (cpuRaw.endsWith('n')) return Math.round(parseInt(cpuRaw, 10) / 1_000_000) || 0;
  if (cpuRaw.endsWith('u')) return Math.round(parseInt(cpuRaw, 10) / 1_000) || 0;
  if (cpuRaw.endsWith('m')) return parseInt(cpuRaw, 10) || 0;
  return Math.round((parseFloat(cpuRaw) || 0) * 1000);
}

function parseK8sMemoryMb(memRaw: string): number {
  if (memRaw.endsWith('Ki')) return Math.round(parseInt(memRaw, 10) / 1024) || 0;
  if (memRaw.endsWith('Mi')) return parseInt(memRaw, 10) || 0;
  if (memRaw.endsWith('Gi')) return Math.round(parseInt(memRaw, 10) * 1024) || 0;
  if (memRaw.endsWith('Ti')) return Math.round(parseInt(memRaw, 10) * 1024 * 1024) || 0;
  const bytes = parseInt(memRaw, 10);
  return !isNaN(bytes) && bytes > 0 ? Math.round(bytes / (1024 * 1024)) : 0;
}

function parseK8sStorageGb(raw: string): number {
  const s = raw.trim();
  if (s.endsWith('Ti')) return Math.round(parseFloat(s) * 1024) || 0;
  if (s.endsWith('Gi')) return Math.round(parseFloat(s)) || 0;
  if (s.endsWith('Mi')) return Math.round(parseFloat(s) / 1024) || 0;
  if (s.endsWith('Ki')) return Math.round(parseFloat(s) / (1024 * 1024)) || 0;
  if (s.endsWith('T')) return Math.round((parseFloat(s) * 1e12) / 1024 ** 3) || 0;
  if (s.endsWith('G')) return Math.round((parseFloat(s) * 1e9) / 1024 ** 3) || 0;
  if (s.endsWith('M')) return Math.round((parseFloat(s) * 1e6) / 1024 ** 3) || 0;
  if (s.endsWith('K')) return Math.round((parseFloat(s) * 1e3) / 1024 ** 3) || 0;
  const bytes = parseFloat(s);
  return !isNaN(bytes) && bytes > 0 ? bytes / 1024 ** 3 : 0;
}

export interface NatVpsLiveCapacity {
  maxInstances: number;
  maxCpu: number;
  maxRamGb: number;
  maxDiskGb: number;
  rawCpu: number;
  rawRamGb: number;
  rawDiskGb: number;
}

function computeAllocatableCapacityFromNodes(items: any[]): NatVpsLiveCapacity | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  let totalCpuM = 0;
  let totalMemMb = 0;
  let totalDiskGb = 0;
  let totalPods = 0;

  for (const node of items) {
    const alloc = node?.status?.allocatable;
    if (!alloc) continue;
    totalCpuM += parseK8sCpuMillicores(String(alloc.cpu || '0'));
    totalMemMb += parseK8sMemoryMb(String(alloc.memory || '0'));
    totalDiskGb += parseK8sStorageGb(String(alloc['ephemeral-storage'] || '0'));
    totalPods += parseInt(String(alloc.pods || '0'), 10) || 0;
  }

  if (totalCpuM <= 0 || totalMemMb <= 0) return null;
  const rawCpu = Number((totalCpuM / 1000).toFixed(1));
  const rawRamGb = Number((totalMemMb / 1024).toFixed(1));
  const rawDiskGb = Math.round(totalDiskGb);

  // Reserve modest host headroom (3 GB RAM + 30 GB disk for OS/k3s/images, matching auto-grow XFS pool)
  return {
    maxInstances: Math.max(20, totalPods > 15 ? totalPods - 15 : 80),
    maxCpu: Math.max(1, Math.floor(rawCpu)),
    maxRamGb: Math.max(1, Math.floor(rawRamGb - 3)),
    maxDiskGb: Math.max(10, Math.floor(totalDiskGb - 30)),
    rawCpu,
    rawRamGb,
    rawDiskGb,
  };
}

let liveClusterCapCache: { data: NatVpsLiveCapacity; expiresAt: number } | null = null;

export async function getNatVpsLiveClusterCapacity(forceRefresh = false): Promise<NatVpsLiveCapacity | null> {
  if (!forceRefresh && liveClusterCapCache && Date.now() < liveClusterCapCache.expiresAt) {
    return liveClusterCapCache.data;
  }
  const { coreApi } = await getNatVpsKubeConfig().then((kc) => ({
    coreApi: kc.makeApiClient(k8s.CoreV1Api),
  }));
  const nodeRes = await coreApi.listNode();
  const items = (nodeRes as any).items || (nodeRes as any).body?.items || [];
  const cap = computeAllocatableCapacityFromNodes(items);
  if (cap) {
    liveClusterCapCache = { data: cap, expiresAt: Date.now() + 60_000 };
  }
  return cap;
}

export interface NatVpsPodUsageSnapshot {
  podName: string;
  podPhase: string;
  podReady: boolean;
  cpuMillicores: number;
  memoryUsedMb: number;
}

export async function getAllNatVpsLiveUsage(): Promise<Record<string, NatVpsPodUsageSnapshot>> {
  const result: Record<string, NatVpsPodUsageSnapshot> = {};
  try {
    const cfg = await getNatVpsClusterConfig();
    const { coreApi, customApi } = await getNatVpsK8sClients();
    const namespace = cfg.namespace || 'nat-vps';

    const [podsRes, metricsRes] = await Promise.all([
      (coreApi as any).listNamespacedPod({
        namespace,
        labelSelector: 'app.kubernetes.io/part-of=masdika-nat-vps',
      }).catch(() => null),
      (customApi as any).listNamespacedCustomObject({
        group: 'metrics.k8s.io',
        version: 'v1beta1',
        namespace,
        plural: 'pods',
      }).catch(() => null),
    ]);

    const podItems: any[] = podsRes?.items || podsRes?.body?.items || [];
    const metricItems: any[] = metricsRes?.items || metricsRes?.body?.items || [];

    const metricsByPodName = new Map<string, { cpuMillicores: number; memoryUsedMb: number }>();
    for (const m of metricItems) {
      const podName = m?.metadata?.name;
      if (!podName) continue;
      const containers: any[] = m?.containers || [];
      if (containers.length === 0) continue;
      let totalCpuM = 0;
      let totalMemMb = 0;
      for (const c of containers) {
        totalCpuM += parseK8sCpuMillicores(String(c?.usage?.cpu || '0'));
        totalMemMb += parseK8sMemoryMb(String(c?.usage?.memory || '0'));
      }
      metricsByPodName.set(podName, {
        cpuMillicores: totalCpuM,
        memoryUsedMb: totalMemMb,
      });
    }

    for (const pod of podItems) {
      const subdomain = pod?.metadata?.labels?.['nat-vps/subdomain'];
      const podName = pod?.metadata?.name;
      if (!subdomain || !podName) continue;
      const cs = (pod?.status?.containerStatuses || []).find((c: any) => c.name === 'vps') || pod?.status?.containerStatuses?.[0];
      const podReady = Boolean(pod?.status?.phase === 'Running' && cs?.ready);
      const podPhase = pod?.status?.phase || 'Pending';
      const usage = metricsByPodName.get(podName) || { cpuMillicores: 0, memoryUsedMb: 0 };

      const existing = result[subdomain];
      if (!existing || podReady) {
        result[subdomain] = {
          podName,
          podPhase,
          podReady,
          cpuMillicores: usage.cpuMillicores,
          memoryUsedMb: usage.memoryUsedMb,
        };
      }
    }
  } catch {
    // Cluster metrics optional
  }
  return result;
}

export interface NatVpsSocketEntry {
  proto: string;
  state: string;
  localAddr: string;
  process: string;
}

export interface NatVpsProcessEntry {
  pid: string;
  cpu: string;
  mem: string;
  comm: string;
  args: string;
}

export interface NatVpsPodInspection {
  sockets: NatVpsSocketEntry[];
  processes: NatVpsProcessEntry[];
  rawSs: string;
  rawPs: string;
  topOffender: string | null;
}

function parsePsRssToMb(raw: string): number {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 0;
  if (s.endsWith('g')) return Math.round(parseFloat(s) * 1024);
  if (s.endsWith('m')) return Math.round(parseFloat(s));
  const kb = parseFloat(s);
  return Number.isFinite(kb) ? Math.round((kb / 1024) * 10) / 10 : 0;
}

function parseNetstatOrSsLines(raw: string): NatVpsSocketEntry[] {
  const entries: NatVpsSocketEntry[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('Netid') || trimmed.startsWith('Proto') || trimmed.startsWith('Active ')) {
      continue;
    }
    const cols = trimmed.split(/\s+/);
    if (cols.length < 5) continue;
    const proto = cols[0];
    // netstat: Proto Recv-Q Send-Q Local Foreign State PID/Program (cols[1] is numeric)
    // ss: Netid State Recv-Q Send-Q Local Peer Process (cols[1] is state like LISTEN/UNCONN)
    const isNetstat = /^\d+$/.test(cols[1]);
    const state = isNetstat && cols[5] === 'LISTEN' ? 'LISTEN' : cols[1];
    const localAddr = isNetstat ? cols[3] || '' : cols[4] || cols[3] || '';
    if (!localAddr.includes(':')) continue;
    const ssMatch = trimmed.match(/users:\(\("([^"]+)",pid=(\d+)/);
    const nsMatch = trimmed.match(/(\d+\/\S+)\s*$/);
    const process = ssMatch
      ? `${ssMatch[1]} (pid ${ssMatch[2]})`
      : nsMatch && nsMatch[1] !== '-'
      ? nsMatch[1]
      : cols.slice(6).join(' ') || '-';
    entries.push({ proto, state, localAddr, process });
  }
  return entries;
}

export async function inspectNatVpsPod(vps: {
  subdomain: string;
  k8sNamespace?: string | null;
  memoryMb?: number | null;
}): Promise<NatVpsPodInspection> {
  const sep = '___MASDIKA_INSPECT_SEP___';
  const planMemMb = Math.max(128, Number(vps.memoryMb || 512));
  const vpsScript = [
    '(ss -tulpn 2>/dev/null || netstat -tulpn 2>/dev/null || echo "ss/netstat unavailable")',
    `printf '\\n${sep}\\n'`,
    '(ps -eo pid,%cpu,rss,comm,args --sort=-rss 2>/dev/null | head -n 16 || ps -o pid,rss,comm,args 2>/dev/null | head -n 16)',
  ].join('\n');
  const dindScript = [
    '(netstat -tulpn 2>/dev/null || ss -tulpn 2>/dev/null || echo "")',
    `printf '\\n${sep}\\n'`,
    '(ps -o pid,rss,comm,args 2>/dev/null | head -n 30 || echo "")',
  ].join('\n');

  const [vpsExec, dindExec] = await Promise.all([
    execNatVpsCommand(vps, vpsScript, 'vps'),
    execNatVpsCommand(vps, dindScript, 'dind').catch(() => ({ stdout: '', stderr: '', exitCode: 1 })),
  ]);

  const vpsParts = vpsExec.stdout.split(sep);
  const rawSsVps = (vpsParts[0] || '').trim();
  const rawPsVps = (vpsParts[1] || '').trim();

  const dindParts = (dindExec.stdout || '').split(sep);
  const rawSsDind = (dindParts[0] || '').trim();
  const rawPsDind = (dindParts[1] || '').trim();

  const dindSockets = parseNetstatOrSsLines(rawSsDind);
  const vpsSockets = parseNetstatOrSsLines(rawSsVps);
  const socketMap = new Map<string, NatVpsSocketEntry>();
  for (const s of [...vpsSockets, ...dindSockets]) {
    const normKey = `${s.proto.replace(/6$/, '')}|${s.localAddr}`;
    const existing = socketMap.get(normKey);
    if (!existing || (existing.process === '-' && s.process !== '-')) {
      socketMap.set(normKey, s);
    }
  }
  const sockets = Array.from(socketMap.values());

  const processes: (NatVpsProcessEntry & { _cpuNum: number; _memNum: number })[] = [];
  // Parse VPS container processes (pid %cpu rss comm args)
  for (const line of rawPsVps.split('\n').slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length >= 5 && !isNaN(Number(cols[1]))) {
      const cpuNum = Number(cols[1]) || 0;
      const rssMb = parsePsRssToMb(cols[2]);
      const memPct = Math.min(100, Number(((rssMb / planMemMb) * 100).toFixed(1)));
      processes.push({
        pid: cols[0],
        cpu: `${cpuNum.toFixed(1)}%`,
        mem: `${memPct.toFixed(1)}%`,
        comm: cols[3],
        args: cols.slice(4).join(' '),
        _cpuNum: cpuNum,
        _memNum: memPct,
      });
    } else if (cols.length >= 4) {
      const rssMb = parsePsRssToMb(cols[1]);
      const memPct = Math.min(100, Number(((rssMb / planMemMb) * 100).toFixed(1)));
      processes.push({
        pid: cols[0],
        cpu: '-',
        mem: `${memPct.toFixed(1)}%`,
        comm: cols[2],
        args: cols.slice(3).join(' ') || cols[2],
        _cpuNum: 0,
        _memNum: memPct,
      });
    }
  }

  // Parse DinD container processes (BusyBox: pid rss comm args)
  for (const line of rawPsDind.split('\n').slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 4) continue;
    const comm = cols[2];
    if (comm === 'docker-init' || comm === 'sh' || comm === 'ps' || comm === 'head') continue;
    const rssMb = parsePsRssToMb(cols[1]);
    const memPct = Math.min(100, Number(((rssMb / planMemMb) * 100).toFixed(1)));
    processes.push({
      pid: `dind:${cols[0]}`,
      cpu: '-',
      mem: `${memPct.toFixed(1)}%`,
      comm,
      args: cols.slice(3).join(' ') || comm,
      _cpuNum: 0,
      _memNum: memPct,
    });
  }

  processes.sort((a, b) => b._cpuNum - a._cpuNum || b._memNum - a._memNum);

  const visibleProcesses: NatVpsProcessEntry[] = processes.map(({ _cpuNum, _memNum, ...rest }) => rest);
  const topProc = processes.find(
    (p) => p.comm !== 'ps' && p.comm !== 'sh' && p.comm !== 'head' && (p._cpuNum > 0 || p._memNum > 0)
  ) || processes[0];
  const topOffender = topProc
    ? topProc._cpuNum > 0
      ? `${topProc.comm} (${topProc.cpu} CPU)`
      : `${topProc.comm} (${topProc.mem} RAM)`
    : null;

  return {
    sockets,
    processes: visibleProcesses.slice(0, 20),
    rawSs: [rawSsVps, rawSsDind ? `--- dind ---\n${rawSsDind}` : ''].filter(Boolean).join('\n'),
    rawPs: [rawPsVps, rawPsDind ? `--- dind ---\n${rawPsDind}` : ''].filter(Boolean).join('\n'),
    topOffender,
  };
}

const SSH_PUBLIC_KEY_REGEX =
  /^(ssh-(?:ed25519|rsa|dss)|ecdsa-sha2-nistp(?:256|384|521)|sk-(?:ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)\s+([A-Za-z0-9+/=]+)(?:\s+([^\r\n]*))?$/;

/**
 * Validates an OpenSSH public key string and computes its SHA256 fingerprint.
 */
export function parseAndValidateSshPublicKey(rawKey: string): {
  normalizedKey: string;
  fingerprint: string;
  comment: string;
} {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed || trimmed.length > 4096 || /[\r\n]/.test(trimmed)) {
    throw new Error('Invalid SSH public key format (must be a single line under 4096 characters).');
  }
  const match = trimmed.match(SSH_PUBLIC_KEY_REGEX);
  if (!match) {
    throw new Error('Unsupported SSH public key. Supported types: ssh-ed25519, ssh-rsa, ecdsa-sha2-nistp*.');
  }
  const [, keyType, keyBody, rawComment] = match;
  const decoded = Buffer.from(keyBody, 'base64');
  if (!decoded.length || decoded.toString('base64').replace(/=+$/, '') !== keyBody.replace(/=+$/, '')) {
    throw new Error('Malformed base64 body in SSH public key.');
  }
  const sha256 = crypto.createHash('sha256').update(decoded).digest('base64').replace(/=+$/, '');
  const comment = (rawComment || '').trim().slice(0, 120);
  const normalizedKey = comment ? `${keyType} ${keyBody} ${comment}` : `${keyType} ${keyBody}`;
  return {
    normalizedKey,
    fingerprint: `SHA256:${sha256}`,
    comment,
  };
}

/**
 * Generates an OpenSSH key pair (Ed25519, RSA-4096, or ECDSA P-256) in memory.
 */
export function generateNatVpsSshKeyPair(
  algorithm: 'ed25519' | 'rsa' | 'ecdsa',
  comment = 'masdika-nat-vps'
): {
  publicKey: string;
  privateKey: string;
  fingerprint: string;
  algorithm: 'ed25519' | 'rsa' | 'ecdsa';
} {
  const safeComment = String(comment || 'masdika-nat-vps').replace(/[^a-zA-Z0-9._@-]/g, '-').slice(0, 64);
  const kp =
    algorithm === 'rsa'
      ? crypto.generateKeyPairSync('rsa', {
          modulusLength: 4096,
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
      : algorithm === 'ecdsa'
      ? crypto.generateKeyPairSync('ec', {
          namedCurve: 'prime256v1',
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
      : crypto.generateKeyPairSync('ed25519', {
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        });

  const parsedPub = sshpk.parseKey(kp.publicKey, 'pem');
  parsedPub.comment = safeComment;
  const rawPub = parsedPub.toString('ssh').trim();
  const { normalizedKey, fingerprint } = parseAndValidateSshPublicKey(rawPub);

  const parsedPriv = sshpk.parsePrivateKey(kp.privateKey, 'pem');
  const privateKey = parsedPriv.toString('openssh');

  return {
    publicKey: normalizedKey,
    privateKey,
    fingerprint,
    algorithm,
  };
}

/**
 * Writes the authoritative /root/.ssh/authorized_keys inside a running NAT VPS pod.
 */
export async function syncNatVpsSshKeys(
  vps: { id: number; subdomain: string; k8sNamespace?: string | null },
  publicKeys: string[]
) {
  const content = publicKeys.length > 0 ? `${publicKeys.join('\n')}\n` : '';
  const b64 = Buffer.from(content, 'utf8').toString('base64');
  const script = [
    'mkdir -p /root/.ssh && chmod 700 /root/.ssh',
    b64
      ? `printf '%s' '${b64}' | base64 -d > /root/.ssh/authorized_keys`
      : `: > /root/.ssh/authorized_keys`,
    'chmod 600 /root/.ssh/authorized_keys',
  ].join(' && ');
  return execNatVpsCommand(vps, script);
}

/**
 * Updates OpenSSH PasswordAuthentication / PermitRootLogin inside a running NAT VPS pod and reloads sshd.
 */
export async function syncNatVpsPasswordAuth(
  vps: { id: number; subdomain: string; k8sNamespace?: string | null },
  disablePasswordAuth: boolean
) {
  const passAuth = disablePasswordAuth ? 'no' : 'yes';
  const rootLogin = disablePasswordAuth ? 'prohibit-password' : 'yes';
  const script = [
    'mkdir -p /etc/ssh/sshd_config.d',
    `printf 'PermitRootLogin ${rootLogin}\\nPubkeyAuthentication yes\\nPasswordAuthentication ${passAuth}\\nKbdInteractiveAuthentication no\\nUsePAM no\\n' > /etc/ssh/sshd_config.d/00-masdika.conf`,
    `grep -q '^PermitRootLogin ' /etc/ssh/sshd_config 2>/dev/null && sed -i 's/^PermitRootLogin.*/PermitRootLogin ${rootLogin}/' /etc/ssh/sshd_config || echo 'PermitRootLogin ${rootLogin}' >> /etc/ssh/sshd_config`,
    `grep -q '^PubkeyAuthentication ' /etc/ssh/sshd_config 2>/dev/null && sed -i 's/^PubkeyAuthentication.*/PubkeyAuthentication yes/' /etc/ssh/sshd_config || echo 'PubkeyAuthentication yes' >> /etc/ssh/sshd_config`,
    `grep -q '^PasswordAuthentication ' /etc/ssh/sshd_config 2>/dev/null && sed -i 's/^PasswordAuthentication.*/PasswordAuthentication ${passAuth}/' /etc/ssh/sshd_config || echo 'PasswordAuthentication ${passAuth}' >> /etc/ssh/sshd_config`,
    'SSHD_BIN=$(command -v sshd || echo "/usr/sbin/sshd")',
    '"$SSHD_BIN" -t',
    'kill -HUP 1 2>/dev/null || pkill -HUP -x sshd 2>/dev/null || true',
  ].join(' && ');
  return execNatVpsCommand(vps, script);
}

/**
 * Fetches recent console/sshd logs from the NAT VPS pod container.
 */
export async function getNatVpsPodLogs(
  vps: { id: number; subdomain: string; k8sNamespace?: string | null },
  tailLines = 150
): Promise<string> {
  try {
    const cfg = await getNatVpsClusterConfig();
    const { coreApi } = await getNatVpsK8sClients();
    const namespace = vps.k8sNamespace || cfg.namespace || 'nat-vps';
    const depName = `nat-${vps.subdomain}`;

    const podList: any = await (coreApi as any).listNamespacedPod({
      namespace,
      labelSelector: `app=${depName}`,
    });
    const pods = podList?.items || [];
    const runningPod =
      pods.find((p: any) => p.status?.phase === 'Running') || pods[0];
    if (!runningPod?.metadata?.name) {
      return '';
    }
    const res: any = await (coreApi as any).readNamespacedPodLog({
      name: runningPod.metadata.name,
      namespace,
      container: 'vps',
      tailLines,
    });
    return typeof res === 'string' ? res : String(res?.body || res || '');
  } catch {
    return '';
  }
}
