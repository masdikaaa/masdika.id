import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-middleware";
import { prisma } from "@/lib/prisma";
import { ProxmoxClient } from "@/lib/proxmox";
import { createDuitkuTransaction } from "@/lib/duitku";
import { decryptDeterministic } from "@/lib/encryption";
import { getBandwidthOptions, bandwidthUpgradeHourlyCost, bandwidthToProxmoxRate, BASE_BANDWIDTH_MBPS } from "@/lib/vps-bandwidth";
import { assertSufficientCommitmentBalance } from "@/lib/billing-commitment";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-ip";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    const user = authResult.user!;

    const { id } = await params;
    const vpsId = Number(id);
    if (!Number.isSafeInteger(vpsId) || vpsId <= 0) {
      return NextResponse.json({ error: "Invalid VPS ID" }, { status: 400 });
    }

    if (!(await checkRateLimit("VPS_UPGRADE", `${user.id}:${vpsId}:${getClientIp(req)}`, 10, 60))) {
      return NextResponse.json({ error: "Too many upgrade requests. Please wait a moment." }, { status: 429 });
    }

    const accountUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { isSuspended: true, suspendReason: true },
    });
    if (!accountUser || (user.role !== "ADMIN" && accountUser.isSuspended)) {
      return NextResponse.json(
        { error: accountUser?.suspendReason || "Your account is currently suspended." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const { cpuCores, ramGb, diskGb, backupGb, bandwidthMbps, addIpv4Count = 0, addIpv6Count = 0 } = body;

    const rawAddIpv4 = Number(addIpv4Count ?? 0);
    const rawAddIpv6 = Number(addIpv6Count ?? 0);
    if (!Number.isSafeInteger(rawAddIpv4) || rawAddIpv4 < 0 || rawAddIpv4 > 5 || !Number.isSafeInteger(rawAddIpv6) || rawAddIpv6 < 0 || rawAddIpv6 > 5) {
      return NextResponse.json({ error: "Invalid IP addition count (must be an integer between 0 and 5)." }, { status: 400 });
    }

    const safeAddIpv4 = rawAddIpv4;
    const safeAddIpv6 = rawAddIpv6;

    const vps = await prisma.vpsService.findFirst({
      where: { id: vpsId, userId: user.id },
    });

    if (!vps) {
      return NextResponse.json({ error: "VPS not found" }, { status: 404 });
    }
    if (!vps.vmid) return NextResponse.json({ error: "VPS not provisioned yet" }, { status: 400 });

    // Security: Block upgrades on suspended/terminated/provisioning VPS
    if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED' || vps.status === 'PROVISIONING') {
      return NextResponse.json({ error: `VPS is ${vps.status}. Upgrade is not allowed.` }, { status: 403 });
    }

    // Security: Validate resource inputs strictly (reject floats, negatives, NaN, Infinity, or out-of-bounds values)
    const currentBandwidth = vps.bandwidthMbps || BASE_BANDWIDTH_MBPS;
    const parseOptionalInt = (raw: unknown, fallback: number, min: number, max: number, label: string) => {
      if (raw === undefined || raw === null || raw === "") return { ok: true as const, value: fallback };
      const n = Number(raw);
      if (!Number.isSafeInteger(n) || n < min || n > max) {
        return { ok: false as const, error: `Invalid ${label} (must be an integer between ${min} and ${max}).` };
      }
      return { ok: true as const, value: n };
    };

    const cpuCheck = parseOptionalInt(cpuCores, vps.cpuCores, 1, 32, "CPU cores");
    if (!cpuCheck.ok) return NextResponse.json({ error: cpuCheck.error }, { status: 400 });
    const ramCheck = parseOptionalInt(ramGb, vps.ramGb, 1, 128, "RAM GB");
    if (!ramCheck.ok) return NextResponse.json({ error: ramCheck.error }, { status: 400 });
    const diskCheck = parseOptionalInt(diskGb, vps.diskGb, 10, 2000, "Disk GB");
    if (!diskCheck.ok) return NextResponse.json({ error: diskCheck.error }, { status: 400 });
    const backupCheck = parseOptionalInt(backupGb, vps.backupGb || 0, 0, 2000, "Backup GB");
    if (!backupCheck.ok) return NextResponse.json({ error: backupCheck.error }, { status: 400 });

    const safeCpu = cpuCheck.value;
    const safeRam = ramCheck.value;
    const safeDisk = diskCheck.value;
    const safeBackup = backupCheck.value;

    // Security: bandwidth target must be the current value (no change) or an admin-approved tier
    let safeBandwidth = currentBandwidth;
    if (bandwidthMbps !== undefined && bandwidthMbps !== null && bandwidthMbps !== "") {
      const requestedBandwidth = Number(bandwidthMbps);
      if (!Number.isInteger(requestedBandwidth)) {
        return NextResponse.json({ error: "Invalid bandwidth value" }, { status: 400 });
      }
      if (requestedBandwidth !== currentBandwidth) {
        const allowedBandwidth = await getBandwidthOptions();
        if (!allowedBandwidth.includes(requestedBandwidth)) {
          return NextResponse.json({ error: `Invalid bandwidth tier. Allowed: ${allowedBandwidth.join(", ")} Mbps` }, { status: 400 });
        }
      }
      safeBandwidth = requestedBandwidth;
    }

    if (safeCpu < vps.cpuCores || safeRam < vps.ramGb || safeDisk < vps.diskGb || safeBackup < (vps.backupGb || 0) || safeBandwidth < currentBandwidth) {
      return NextResponse.json({ error: "Downgrading specifications is not allowed" }, { status: 400 });
    }

    const hasChanges = safeCpu > vps.cpuCores || safeRam > vps.ramGb || safeDisk > vps.diskGb || safeBackup > (vps.backupGb || 0) || safeBandwidth > currentBandwidth || safeAddIpv4 > 0 || safeAddIpv6 > 0;
    if (!hasChanges) {
      return NextResponse.json({ error: "No specification changes requested" }, { status: 400 });
    }

    // Calculate new pricing FIRST
    const pricingItems = await prisma.vpsPricing.findMany();
    const pricing: Record<string, number> = {};
    pricingItems.forEach(item => {
      pricing[item.key] = item.pricePerHour;
    });

    let additionalHourlyRate = 0;
    let additionalStorageRate = 0;
    if (safeCpu > vps.cpuCores) {
      const addedCpuCores = safeCpu - vps.cpuCores;
      // Active VPS CPU upgrade pricing: Rp 50.000 / Core / month
      const addedCpuMonthly = addedCpuCores * 50000;
      const addedCpuHourly = Math.ceil(addedCpuMonthly / 730);
      additionalHourlyRate += addedCpuHourly;
    }
    if (safeRam > vps.ramGb) {
      const addedRamGb = safeRam - vps.ramGb;
      // Active VPS RAM upgrade pricing: Rp 25.000 / GB / month
      const addedRamMonthly = addedRamGb * 25000;
      const addedRamHourly = Math.ceil(addedRamMonthly / 730);
      additionalHourlyRate += addedRamHourly;
    }
    if (safeDisk > vps.diskGb) {
      const addedDiskGb = safeDisk - vps.diskGb;
      // Active VPS disk upgrade pricing: HDD Rp 4.000 / GB / month, SSD Rp 5.000 / GB / month
      // Determine diskType strictly from database record (cannot be forged by client payload)
      const isSsd = (vps.diskType || "").toUpperCase() === "SSD";
      const diskRateMonthlyPerGb = isSsd ? 5000 : 4000;
      const addedDiskMonthly = addedDiskGb * diskRateMonthlyPerGb;
      // Standard hours per month is 730; Math.ceil ensures host never suffers fractional loss
      const addedDiskHourly = Math.ceil(addedDiskMonthly / 730);
      additionalHourlyRate += addedDiskHourly;
      additionalStorageRate += addedDiskHourly;
    }
    if (safeBackup > (vps.backupGb || 0)) {
      const activeServer = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
      if (!activeServer || !activeServer.backupStorage || activeServer.backupStorageEnabled === false) {
        return NextResponse.json({ error: "Backup storage is currently disabled by administrator." }, { status: 503 });
      }
      if (!Number.isSafeInteger(pricing.backup) || pricing.backup <= 0) {
        return NextResponse.json({ error: "Backup storage pricing is not configured." }, { status: 503 });
      }
      additionalHourlyRate += (safeBackup - (vps.backupGb || 0)) * pricing.backup;
      additionalStorageRate += (safeBackup - (vps.backupGb || 0)) * pricing.backup;
    }
    if (safeBandwidth > currentBandwidth) {
      // Charged as full-tier difference so splitting upgrades can never skip payment
      const addedBandwidthHourly = bandwidthUpgradeHourlyCost(currentBandwidth, safeBandwidth, pricing);
      additionalHourlyRate += addedBandwidthHourly;
      additionalStorageRate += addedBandwidthHourly;
    }
    if (safeAddIpv4 > 0 || safeAddIpv6 > 0) {
      const existingIpsCount = await prisma.vpsIpAssignment.count({ where: { vpsId: vps.id } });
      if (existingIpsCount + safeAddIpv4 + safeAddIpv6 > 8) {
        return NextResponse.json({ error: "Total alamat IP pada satu VPS tidak boleh melebihi 8." }, { status: 400 });
      }
    }
    if (safeAddIpv4 > 0) {
      const ipv4Pool = await prisma.ipPool.findFirst({ where: { version: 4, type: 'PUBLIC' } });
      if (!ipv4Pool) {
        return NextResponse.json({ error: "Pool IP Publik IPv4 belum tersedia di datacenter." }, { status: 400 });
      }

      // Active VPS IPv4 upgrade pricing: Rp 50.000 / IP / month (konsisten dengan upgrade CPU Rp 50.000 / Core / month)
      const addedIpv4Monthly = safeAddIpv4 * 50000;
      const addedIpv4Hourly = Math.ceil(addedIpv4Monthly / 730);
      additionalHourlyRate += addedIpv4Hourly;
      additionalStorageRate += addedIpv4Hourly;
    }
    if (safeAddIpv6 > 0) {
      const ipv6Pool = await prisma.ipPool.findFirst({ where: { version: 6, type: 'PUBLIC' } });
      if (!ipv6Pool) {
        return NextResponse.json({ error: "Pool IP Publik IPv6 belum tersedia di datacenter." }, { status: 400 });
      }
      const ipv6Hourly = Math.max(1, pricing.ipv6 || Math.ceil(10000 / 730));
      additionalHourlyRate += safeAddIpv6 * ipv6Hourly;
      additionalStorageRate += safeAddIpv6 * ipv6Hourly;
    }

    const newHourlyRate = vps.hourlyRate + additionalHourlyRate;
    const newStoppedRate = newHourlyRate;
    const requiredBalance = newHourlyRate * 730;

    if (!Number.isSafeInteger(newHourlyRate) || !Number.isSafeInteger(requiredBalance) || additionalHourlyRate < 0) {
      return NextResponse.json({ error: "Invalid upgrade billing calculation." }, { status: 400 });
    }

    const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
    if (!server) return NextResponse.json({ error: "No active Proxmox server configured" }, { status: 500 });

    // Atomically lock User & VPS, verify multi-service commitment + 730h balance, and deduct initial hour BEFORE touching Proxmox hypervisor!
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
        const freshUser = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true, isSuspended: true } });
        if (!freshUser || (user.role !== "ADMIN" && freshUser.isSuspended)) {
          throw new Error("USER_SUSPENDED");
        }

        const freshVps = await tx.vpsService.findFirst({ where: { id: vpsId, userId: user.id } });
        if (
          !freshVps ||
          freshVps.status !== vps.status ||
          freshVps.cpuCores !== vps.cpuCores ||
          freshVps.ramGb !== vps.ramGb ||
          freshVps.diskGb !== vps.diskGb ||
          (freshVps.backupGb || 0) !== (vps.backupGb || 0) ||
          (freshVps.bandwidthMbps || BASE_BANDWIDTH_MBPS) !== currentBandwidth ||
          freshVps.hourlyRate !== vps.hourlyRate
        ) {
          throw new Error("VPS_LOCKED");
        }

        let txRequiredBalance = requiredBalance;
        if (additionalHourlyRate > 0) {
          try {
            const commitmentCheck = await assertSufficientCommitmentBalance({
              userId: user.id,
              userBalance: freshUser?.balance || 0,
              newServiceMonthly: additionalHourlyRate * 730,
              serviceName: "VPS Spec Upgrade",
              tx,
            });
            txRequiredBalance = commitmentCheck.requiredBalance;
          } catch (commitmentErr: any) {
            throw new Error(`COMMITMENT_ERROR:${commitmentErr.message}`);
          }
        }

        const lockResult = await tx.vpsService.updateMany({
          where: { id: vpsId, userId: user.id, status: freshVps.status },
          data: { status: 'PROVISIONING' }
        });
        if (lockResult.count === 0) {
          throw new Error("VPS_LOCKED");
        }

        const deductResult = await tx.user.updateMany({
          where: { id: user.id, ...(user.role !== "ADMIN" ? { isSuspended: false } : {}), balance: { gte: txRequiredBalance } },
          data: {
            ...(additionalHourlyRate > 0 ? { balance: { decrement: additionalHourlyRate } } : {})
          }
        });
        if (deductResult.count === 0) {
          throw new Error("INSUFFICIENT_BALANCE");
        }
      });
    } catch (lockErr: any) {
      if (lockErr.message === "USER_SUSPENDED") {
        return NextResponse.json({ error: "Your account is currently suspended." }, { status: 403 });
      }
      if (lockErr.message?.startsWith("COMMITMENT_ERROR:")) {
        return NextResponse.json({ error: lockErr.message.slice("COMMITMENT_ERROR:".length) }, { status: 400 });
      }
      if (lockErr.message === "VPS_LOCKED") {
        return NextResponse.json({ error: "VPS is currently being modified by another process. Please wait." }, { status: 409 });
      }
      if (lockErr.message === "INSUFFICIENT_BALANCE") {
        return NextResponse.json({ error: `A minimum balance of Rp ${requiredBalance.toLocaleString('id-ID')} (1 month estimation) is required to upgrade to this specification to prevent abuse. Please top up first.` }, { status: 400 });
      }
      throw lockErr;
    }

    const refundAndUnlock = async () => {
      await prisma.$transaction([
        ...(additionalHourlyRate > 0
          ? [prisma.user.update({ where: { id: user.id }, data: { balance: { increment: additionalHourlyRate } } })]
          : []),
        prisma.vpsService.update({ where: { id: vpsId }, data: { status: vps.status } })
      ]).catch((rbErr) => console.error("[VPS Upgrade] Rollback error:", rbErr));
    };

    const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);

    try {
      // Upgrade CPU and RAM if changed
      if (safeCpu > vps.cpuCores || safeRam > vps.ramGb) {
        await proxmox.configVm(vps.node, vps.vmid, {
          cores: safeCpu,
          memory: safeRam * 1024,
        });
      }

      // Upgrade Bandwidth rate limit if changed
      if (safeBandwidth > currentBandwidth) {
        const rateMBs = bandwidthToProxmoxRate(safeBandwidth);
        const currentConfig = await proxmox.getVmConfig(vps.node, vps.vmid);
        const netConfigUpdates: Record<string, string> = {};
        for (let i = 0; i < 5; i++) {
          const netKey = `net${i}`;
          if (currentConfig[netKey]) {
            let netStr = currentConfig[netKey];
            if (netStr.includes("rate=")) {
              netStr = netStr.replace(/rate=[0-9.]+/g, `rate=${rateMBs}`);
            } else {
              netStr = `${netStr},rate=${rateMBs}`;
            }
            netConfigUpdates[netKey] = netStr;
          }
        }
        if (Object.keys(netConfigUpdates).length > 0) {
          await proxmox.configVm(vps.node, vps.vmid, netConfigUpdates);
        }
      }

    // Upgrade Disk if changed
    if (safeDisk > vps.diskGb) {
      const addedGb = safeDisk - vps.diskGb;

      // Anti-manipulation / fail-safe: Check Proxmox node storage capacity before executing resize
      try {
        const storages = await proxmox.getStorages(vps.node);
        const targetStorage = storages.find((s: any) => s.storage === (vps.storageId || server.mainDiskStorage || 'local-lvm'));
        if (targetStorage && typeof targetStorage.avail === 'number') {
          const neededBytes = addedGb * 1024 * 1024 * 1024;
          if (neededBytes > targetStorage.avail) {
            await refundAndUnlock();
            return NextResponse.json({
              error: `Insufficient storage space on node. Available: ${Math.floor(targetStorage.avail / (1024 * 1024 * 1024))} GB, requested: ${addedGb} GB.`
            }, { status: 400 });
          }
        }
      } catch (capErr: any) {
        console.warn("[VPS Upgrade] Could not verify Proxmox storage capacity pre-flight:", capErr?.message);
      }
      
      const config = await proxmox.getVmConfig(vps.node, vps.vmid);
      
      let mainDisk = "scsi0";
      if (config.virtio0 && config.virtio0.includes(vps.storageId)) mainDisk = "virtio0";
      else if (config.sata0 && config.sata0.includes(vps.storageId)) mainDisk = "sata0";
      else if (config.scsi0) mainDisk = "scsi0";

      await proxmox.resizeVmDisk(vps.node, vps.vmid, mainDisk, `+${addedGb}G`);
    }

    // Network Upgrades (Add IPs) for PAYG and Balance-paid Fixed upgrades
    let networkConfigUpdate: any = {};
    if (safeAddIpv4 > 0 || safeAddIpv6 > 0) {
      const { VpsProvisioningService } = await import('@/lib/vps-provisioning');
      const vmConfig = await proxmox.getVmConfig(vps.node, vps.vmid);
      
      const getNextAvailableNetIndex = () => {
          for (let i = 0; i < 10; i++) {
              if (i === 1) continue; // Reserved strictly for VPC
              if (vmConfig[`net${i}`] === undefined && networkConfigUpdate[`net${i}`] === undefined) {
                  return i;
              }
          }
          return 10; // Fallback
      };

      const provisionIps = async (count: number, ipVersion: number) => {
          if (!count) return;
          const pool = await prisma.ipPool.findFirst({ where: { version: ipVersion, type: 'PUBLIC' } });
          if (!pool) return;

          for (let i = 0; i < count; i++) {
            try {
                const ipAddress = await VpsProvisioningService.allocateIp(pool.id);
                await prisma.vpsIpAssignment.create({
                  data: { vpsId: vps.id, ipPoolId: pool.id, ipAddress: ipAddress, isPrimary: false }
                });

                const cidrSuffix = pool.network.split('/')[1] || (ipVersion === 4 ? '24' : '64');
                const ipKey = ipVersion === 4 ? 'ip' : 'ip6';
                const gwKey = ipVersion === 4 ? 'gw' : 'gw6';
                
                const nextNetIndex = getNextAvailableNetIndex();
                const bridgeToUse = pool.type === 'PUBLIC' && server.publicNetworkBridge ? server.publicNetworkBridge : vps.networkBridge;
                const rateMBs = bandwidthToProxmoxRate(safeBandwidth);
                networkConfigUpdate[`net${nextNetIndex}`] = `model=virtio,bridge=${bridgeToUse},rate=${rateMBs}`;
                networkConfigUpdate[`ipconfig${nextNetIndex}`] = `${ipKey}=${ipAddress}/${cidrSuffix}`;
            } catch (e) {
                console.error(`Failed to provision IP version ${ipVersion} for VPS ${vps.id}`, e);
            }
          }
      };

      await provisionIps(safeAddIpv4, 4);
      await provisionIps(safeAddIpv6, 6);
      
      if (Object.keys(networkConfigUpdate).length > 0) {
          await proxmox.configVm(vps.node, vps.vmid, networkConfigUpdate);
      }
    }
    } catch (proxmoxErr: any) {
      // Refund upfront charge & unlock VPS state on failure
      await refundAndUnlock();
      throw new Error(proxmoxErr.message || "Failed to upgrade VPS in Proxmox");
    }

    // Update Database and unlock VPS state atomically (balance was already deducted upfront)
    const updatedVps = await prisma.$transaction(async (tx) => {
      if (additionalHourlyRate > 0) {
        const runningInvoice = await tx.invoice.findFirst({
          where: { vpsServiceId: vps.id, reference: 'PAYG_RUNNING' },
          orderBy: { createdAt: 'desc' }
        });
        if (runningInvoice) {
          await tx.invoice.update({
            where: { id: runningInvoice.id },
            data: { amount: { increment: additionalHourlyRate } }
          });
        }
      }

      return await tx.vpsService.update({
        where: { id: vps.id },
        data: {
          cpuCores: safeCpu,
          ramGb: safeRam,
          diskGb: safeDisk,
          backupGb: safeBackup,
          bandwidthMbps: safeBandwidth,
          hourlyRate: newHourlyRate,
          stoppedRate: newStoppedRate,
          ...(additionalHourlyRate > 0 ? { accumulatedCost: { increment: additionalHourlyRate } } : {}),
          status: vps.status, // Restore original status
        }
      });
    });

    return NextResponse.json({ message: "Specifications upgraded successfully", vps: updatedVps });

  } catch (error: any) {
    console.error("Upgrade API Error:", error);
    return NextResponse.json({ error: error.message || "Failed to upgrade VPS specifications" }, { status: 500 });
  }
}
