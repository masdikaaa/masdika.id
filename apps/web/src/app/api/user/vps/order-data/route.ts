import { NextResponse } from "next/server";
import { requireAuth } from '@/lib/auth-middleware';
import { prisma } from "@/lib/prisma";
import { ProxmoxClient } from "@/lib/proxmox";
import { decryptDeterministic } from "@/lib/encryption";
import { getBandwidthOptions } from "@/lib/vps-bandwidth";
import { VPS_APPS } from "@/lib/vps-apps";
import { isServiceEnabled } from "@/lib/service-availability";

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const DEFAULT_MAX_SPECS: Record<string, number> = {
  cpu: 32,
  ram: 128,
  diskHdd: 2000,
  diskSsd: 1000,
  backup: 500,
};

const MAX_SPECS_CACHE_TTL_MS = 60_000;
const PROXMOX_SPECS_TIMEOUT_MS = 2_500;

let maxSpecsCache: { value: Record<string, number>; expiresAt: number } | null = null;
let inFlightMaxSpecs: Promise<Record<string, number>> | null = null;

async function fetchProxmoxMaxSpecs(): Promise<Record<string, number>> {
  const specs: Record<string, number> = { ...DEFAULT_MAX_SPECS };
  try {
    const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
    if (!server) return specs;

    const proxmox = new ProxmoxClient(
      server.host,
      server.tokenId,
      decryptDeterministic(server.tokenSecret)
    );

    let activeNode = "proxmox";
    try {
      const nodes = await proxmox.getNodes();
      if (nodes && nodes.length > 0) {
        activeNode = nodes[0].node;
      }
    } catch {
      console.warn("Failed to list nodes, falling back to default node 'proxmox'");
    }

    const [nodeStatusRes, storagesRes] = await Promise.allSettled([
      proxmox.getNodeStatus(activeNode),
      proxmox.getStorages(activeNode),
    ]);

    if (nodeStatusRes.status === "fulfilled") {
      const nodeStatus = nodeStatusRes.value;
      if (nodeStatus && nodeStatus.memory && nodeStatus.cpuinfo) {
        specs.cpu = Math.min(32, nodeStatus.cpuinfo.cpus || 32);
        specs.ram = Math.min(128, Math.floor(nodeStatus.memory.total / (1024 * 1024 * 1024)) || 64);
      }
    }

    if (storagesRes.status === "fulfilled" && Array.isArray(storagesRes.value)) {
      const storages = storagesRes.value;
      const mainStorageName = server.mainDiskStorage || 'local-lvm';
      const mainStorageSsdName = server.mainDiskStorageSsd || mainStorageName;

      const targetStorage = storages.find((s: any) => s.storage === mainStorageName);
      const targetStorageSsd = storages.find((s: any) => s.storage === mainStorageSsdName);

      if (targetStorage && targetStorage.avail) {
        specs.diskHdd = Math.min(1000, Math.floor(targetStorage.avail / (1024 * 1024 * 1024)));
      }
      if (targetStorageSsd && targetStorageSsd.avail) {
        specs.diskSsd = Math.min(500, Math.floor(targetStorageSsd.avail / (1024 * 1024 * 1024)));
      }

      const backupStorageName = server.backupStorage;
      if (backupStorageName) {
        const backupTarget = storages.find((s: any) => s.storage === backupStorageName);
        if (backupTarget && backupTarget.avail) {
          specs.backup = Math.floor(backupTarget.avail / (1024 * 1024 * 1024));
        }
      }
    }

    maxSpecsCache = { value: specs, expiresAt: Date.now() + MAX_SPECS_CACHE_TTL_MS };
  } catch (e) {
    console.warn("Failed to get node max specs for order data", e);
  }
  return specs;
}

async function getCachedMaxSpecs(): Promise<Record<string, number>> {
  const now = Date.now();
  if (maxSpecsCache && now < maxSpecsCache.expiresAt) {
    return maxSpecsCache.value;
  }

  if (!inFlightMaxSpecs) {
    inFlightMaxSpecs = fetchProxmoxMaxSpecs().finally(() => {
      inFlightMaxSpecs = null;
    });
  }

  const fallback = maxSpecsCache?.value ?? { ...DEFAULT_MAX_SPECS };
  return Promise.race([
    inFlightMaxSpecs,
    new Promise<Record<string, number>>((resolve) =>
      setTimeout(() => resolve(fallback), PROXMOX_SPECS_TIMEOUT_MS)
    ),
  ]);
}

export async function GET(req: Request) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN', 'USER'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const user = auth.user!;
    const url = new URL(req.url);
    const clusterIdStr = url.searchParams.get("cluster_id");
    const clusterId = clusterIdStr ? parseInt(clusterIdStr) : NaN;

    const [
      templates,
      plans,
      pricingItems,
      maxSpecs,
      ipv4PoolsCount,
      ipv6PoolsCount,
      unattachedReservedIps,
      userVpcs,
      bandwidthOptions,
      vpsEnabled,
      cluster,
      activeServer,
    ] = await Promise.all([
      prisma.vpsTemplate.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.vpsPlan.findMany({
        where: { isActive: true },
        orderBy: { order: "asc" },
      }),
      prisma.vpsPricing.findMany(),
      getCachedMaxSpecs(),
      prisma.ipPool.count({ where: { version: 4, type: "PUBLIC" } }),
      prisma.ipPool.count({ where: { version: 6, type: "PUBLIC" } }),
      prisma.reservedIp.findMany({
        where: { userId: user.id, isAttached: false },
      }),
      prisma.vpcNetwork.findMany({
        where: { userId: user.id },
        include: {
          vpsServices: {
            where: { status: { notIn: ["TERMINATED", "TERMINATING"] } },
            select: { vpcIp: true },
          },
        },
        orderBy: { name: "asc" },
      }),
      getBandwidthOptions(),
      isServiceEnabled('vps_enabled'),
      !isNaN(clusterId)
        ? prisma.kubernetesCluster.findFirst({
            where: { id: clusterId, userId: user.id },
            include: { nodes: true },
          })
        : Promise.resolve(null),
      prisma.proxmoxServer.findFirst({
        where: { isActive: true },
        select: {
          backupStorage: true,
          backupStorageEnabled: true,
          mainDiskStorage: true,
          mainDiskStorageEnabled: true,
          mainDiskStorageSsd: true,
          mainDiskStorageSsdEnabled: true,
          addonDiskStorages: true,
          addonDiskStoragesEnabled: true,
        },
      }),
    ]);

    const pricingMap: Record<string, number> = {};
    pricingItems.forEach(item => {
      pricingMap[item.key] = item.pricePerHour;
    });
    if (pricingMap.bandwidth === undefined) {
      pricingMap.bandwidth = 69;
    }

    const forcedBillingMode: string | null =
      cluster && cluster.nodes.length > 0 ? "PAYG" : null;

    const storageAvailability = {
      backupStorageEnabled: Boolean(activeServer?.backupStorage && activeServer.backupStorageEnabled !== false),
      hddStorageEnabled: Boolean(activeServer?.mainDiskStorage && activeServer.mainDiskStorageEnabled !== false),
      ssdStorageEnabled: Boolean(activeServer?.mainDiskStorageSsd && activeServer.mainDiskStorageSsdEnabled !== false),
      addonStorageEnabled: Boolean(activeServer?.addonDiskStorages && activeServer.addonDiskStoragesEnabled !== false),
    };

    return NextResponse.json({
      templates,
      plans,
      pricing: pricingMap,
      bandwidthOptions,
      hasIpv4Pool: ipv4PoolsCount > 0,
      hasIpv6Pool: ipv6PoolsCount > 0,
      maxSpecs,
      forcedBillingMode,
      vpsEnabled,
      storageAvailability,
      reservedIps: unattachedReservedIps,
      vpcs: userVpcs,
      apps: VPS_APPS
    });
  } catch (error) {
    console.error("Order Data Error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
