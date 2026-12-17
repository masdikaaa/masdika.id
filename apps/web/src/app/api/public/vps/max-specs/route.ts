import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ProxmoxClient } from "@/lib/proxmox";
import { decryptDeterministic } from "@/lib/encryption";
import { getBandwidthOptions } from "@/lib/vps-bandwidth";

export const dynamic = 'force-dynamic';

const DEFAULT_MAX_SPECS: Record<string, number> = {
  cpu: 16,
  ram: 64,
  diskHdd: 1000,
  diskSsd: 500,
  backup: 500,
};

let maxSpecsCache: { value: Record<string, number>; expiresAt: number } | null = null;
let inFlightMaxSpecs: Promise<Record<string, number>> | null = null;

async function fetchPublicMaxSpecs(server: {
  host: string;
  tokenId: string;
  tokenSecret: string;
  mainDiskStorage: string | null;
  mainDiskStorageSsd: string | null;
  backupStorage: string | null;
}): Promise<Record<string, number>> {
  const specs: Record<string, number> = { ...DEFAULT_MAX_SPECS };
  try {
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
        specs.cpu = nodeStatus.cpuinfo.cpus;
        specs.ram = Math.floor(nodeStatus.memory.total / (1024 * 1024 * 1024));
      }
    }

    if (storagesRes.status === "fulfilled" && Array.isArray(storagesRes.value)) {
      const storages = storagesRes.value;
      const mainStorageName = server.mainDiskStorage || 'local-lvm';
      const mainStorageSsdName = server.mainDiskStorageSsd || mainStorageName;

      const targetStorage = storages.find((s: any) => s.storage === mainStorageName);
      const targetStorageSsd = storages.find((s: any) => s.storage === mainStorageSsdName);

      if (targetStorage && targetStorage.avail) {
        specs.diskHdd = Math.floor(targetStorage.avail / (1024 * 1024 * 1024));
      }
      if (targetStorageSsd && targetStorageSsd.avail) {
        specs.diskSsd = Math.floor(targetStorageSsd.avail / (1024 * 1024 * 1024));
      }

      const backupStorageName = server.backupStorage;
      if (backupStorageName) {
        const backupTarget = storages.find((s: any) => s.storage === backupStorageName);
        if (backupTarget && backupTarget.avail) {
          specs.backup = Math.floor(backupTarget.avail / (1024 * 1024 * 1024));
        }
      }
    }

    maxSpecsCache = { value: specs, expiresAt: Date.now() + 60_000 };
  } catch {
    // fallback to defaults
  }
  return specs;
}

export async function GET() {
  try {
    const [bandwidthOptions, server] = await Promise.all([
      getBandwidthOptions(),
      prisma.proxmoxServer.findFirst({ where: { isActive: true } }),
    ]);

    let maxSpecs: Record<string, number> = { ...DEFAULT_MAX_SPECS };
    if (server) {
      if (maxSpecsCache && Date.now() < maxSpecsCache.expiresAt) {
        maxSpecs = maxSpecsCache.value;
      } else {
        if (!inFlightMaxSpecs) {
          inFlightMaxSpecs = fetchPublicMaxSpecs(server).finally(() => {
            inFlightMaxSpecs = null;
          });
        }
        const fallback = maxSpecsCache?.value ?? { ...DEFAULT_MAX_SPECS };
        maxSpecs = await Promise.race([
          inFlightMaxSpecs,
          new Promise<Record<string, number>>((resolve) =>
            setTimeout(() => resolve(fallback), 2_500)
          ),
        ]);
      }
    }

    const storageAvailability = {
      backupStorageEnabled: Boolean(server?.backupStorage && server.backupStorageEnabled !== false),
      hddStorageEnabled: Boolean(server?.mainDiskStorage && server.mainDiskStorageEnabled !== false),
      ssdStorageEnabled: Boolean(server?.mainDiskStorageSsd && server.mainDiskStorageSsdEnabled !== false),
    };

    return NextResponse.json({ maxSpecs, bandwidthOptions, storageAvailability });
  } catch {
    return NextResponse.json({
      maxSpecs: { ...DEFAULT_MAX_SPECS },
      bandwidthOptions: [100, 150, 200, 250, 300],
      storageAvailability: {
        backupStorageEnabled: true,
        hddStorageEnabled: true,
        ssdStorageEnabled: true,
      },
    });
  }
}
