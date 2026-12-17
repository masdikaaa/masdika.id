import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-middleware";
import { prisma } from "@/lib/prisma";
import { ProxmoxClient } from "@/lib/proxmox";
import { assertSufficientCommitmentBalance } from "@/lib/billing-commitment";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-ip";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let user: any = null;
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    user = authResult.user!;

    const { id } = await params;
    const vpsId = Number(id);
    if (!Number.isSafeInteger(vpsId) || vpsId <= 0) {
      return NextResponse.json({ error: "Invalid VPS ID" }, { status: 400 });
    }

    if (!(await checkRateLimit("VPS_ADDON_DISK", `${user.id}:${vpsId}:${getClientIp(req)}`, 10, 60))) {
      return NextResponse.json({ error: "Too many add-on disk requests. Please wait a moment." }, { status: 429 });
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
    const sizeGb = Number(body?.sizeGb);

    if (!Number.isSafeInteger(sizeGb) || sizeGb < 1 || sizeGb > 2000) {
      return NextResponse.json({ error: "Invalid disk size. Must be an integer between 1 GB and 2000 GB." }, { status: 400 });
    }

    const vps = await prisma.vpsService.findFirst({
      where: { id: vpsId, userId: user.id },
    });

    if (!vps) return NextResponse.json({ error: "VPS not found" }, { status: 404 });
    if (!vps.vmid) return NextResponse.json({ error: "VPS not provisioned yet" }, { status: 400 });
    if (vps.status === "SUSPENDED" || vps.status === "TERMINATED" || vps.status === "PROVISIONING") {
      return NextResponse.json({ error: `Cannot attach add-on disk while VPS is ${vps.status}` }, { status: 400 });
    }

    const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
    if (!server) return NextResponse.json({ error: "No active Proxmox server configured" }, { status: 500 });
    if (!server.addonDiskStorages || server.addonDiskStoragesEnabled === false) {
      return NextResponse.json({ error: "Add-on disk storage is currently disabled by administrator." }, { status: 503 });
    }

    const targetStorage = vps.storageId;
    const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);

    // Before adding new disk, calculate pricing (fail closed if addon_disk pricing is missing/zero)
    const addonPricing = await prisma.vpsPricing.findUnique({ where: { key: "addon_disk" } });
    if (!addonPricing || !Number.isSafeInteger(addonPricing.pricePerHour) || addonPricing.pricePerHour <= 0) {
      return NextResponse.json({ error: "Add-on disk pricing is not configured" }, { status: 503 });
    }
    const pricePerHour = addonPricing.pricePerHour;
    const hourlyCost = sizeGb * pricePerHour;
    const newHourlyRate = vps.hourlyRate + hourlyCost;
    const requiredBalance = newHourlyRate * 730;

    if (!Number.isSafeInteger(hourlyCost) || !Number.isSafeInteger(requiredBalance)) {
      return NextResponse.json({ error: "Disk pricing calculation out of range" }, { status: 400 });
    }

    // Atomic VPS Lock + User row lock + multi-service commitment check + 1st hour upfront deduction BEFORE Provisioning
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
        const freshUser = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true, isSuspended: true } });
        if (!freshUser || (user.role !== "ADMIN" && freshUser.isSuspended)) {
          throw new Error("USER_SUSPENDED");
        }

        const freshVps = await tx.vpsService.findFirst({ where: { id: vpsId, userId: user.id } });
        if (!freshVps || freshVps.status !== vps.status || freshVps.hourlyRate !== vps.hourlyRate) {
          throw new Error("VPS_LOCKED");
        }

        let txRequiredBalance = requiredBalance;
        try {
          const commitmentCheck = await assertSufficientCommitmentBalance({
            userId: user.id,
            userBalance: freshUser?.balance || 0,
            newServiceMonthly: hourlyCost * 730,
            serviceName: "VPS Add-on Disk",
            tx,
          });
          txRequiredBalance = commitmentCheck.requiredBalance;
        } catch (commitmentErr: any) {
          throw new Error(`COMMITMENT_ERROR:${commitmentErr.message}`);
        }

        const lockResult = await tx.vpsService.updateMany({
          where: { id: vpsId, userId: user.id, status: freshVps.status },
          data: { status: "PROVISIONING" }
        });
        if (lockResult.count === 0) {
          throw new Error("VPS_LOCKED");
        }

        const deductResult = await tx.user.updateMany({
          where: { id: user.id, ...(user.role !== "ADMIN" ? { isSuspended: false } : {}), balance: { gte: txRequiredBalance } },
          data: { balance: { decrement: hourlyCost } }
        });
        if (deductResult.count === 0) {
          throw new Error("INSUFFICIENT_BALANCE");
        }
      });
    } catch (err: any) {
      if (err.message === "USER_SUSPENDED") {
        return NextResponse.json({ error: "Your account is currently suspended." }, { status: 403 });
      }
      if (err.message?.startsWith("COMMITMENT_ERROR:")) {
        return NextResponse.json({ error: err.message.slice("COMMITMENT_ERROR:".length) }, { status: 400 });
      }
      if (err.message === "VPS_LOCKED") {
        return NextResponse.json({ error: "VPS is currently being modified by another process. Please wait." }, { status: 409 });
      }
      if (err.message === "INSUFFICIENT_BALANCE") {
        return NextResponse.json(
          { error: `A minimum balance of Rp ${requiredBalance.toLocaleString("id-ID")} (1 month estimation) is required to attach this add-on disk.` },
          { status: 400 }
        );
      }
      throw err;
    }

    const refundAndUnlock = async () => {
      await prisma.$transaction([
        prisma.user.update({
          where: { id: user.id },
          data: { balance: { increment: hourlyCost } }
        }),
        prisma.vpsService.update({
          where: { id: vpsId },
          data: { status: vps.status }
        })
      ]).catch((rollbackErr) => console.error("Failed to rollback addon-disk lock/charge:", rollbackErr));
    };

    // Get current VM config to find an empty scsi slot
    let config: any;
    try {
      config = await proxmox.getVmConfig(vps.node, vps.vmid);
    } catch (cfgErr: any) {
      await refundAndUnlock();
      return NextResponse.json({ error: "Failed to read VM configuration from hypervisor" }, { status: 502 });
    }

    // Find empty slot (scsi1..scsi31; scsi0 is reserved for OS disk)
    let nextIndex = -1;
    for (let i = 1; i < 32; i++) {
      if (!config[`scsi${i}`]) {
        nextIndex = i;
        break;
      }
    }

    if (nextIndex < 1 || nextIndex >= 32) {
      await refundAndUnlock();
      return NextResponse.json({ error: "Maximum number of disks reached" }, { status: 400 });
    }

    // Add new disk
    try {
      await proxmox.configVm(vps.node, vps.vmid, {
        [`scsi${nextIndex}`]: `${targetStorage}:${sizeGb}`,
      });
    } catch (proxmoxErr: any) {
      await refundAndUnlock();
      throw new Error(proxmoxErr.message || "Failed to attach add-on disk in Proxmox");
    }

    // Update Billing, running PAYG invoice, and unlock VPS state
    try {
      await prisma.$transaction(async (tx) => {
        const runningInvoice = await tx.invoice.findFirst({
          where: { vpsServiceId: vps.id, reference: "PAYG_RUNNING" },
          orderBy: { createdAt: "desc" }
        });
        if (runningInvoice) {
          await tx.invoice.update({
            where: { id: runningInvoice.id },
            data: { amount: { increment: hourlyCost } }
          });
        }

        await tx.vpsService.update({
          where: { id: vps.id },
          data: {
            status: vps.status,
            hourlyRate: { increment: hourlyCost },
            stoppedRate: { increment: hourlyCost },
            accumulatedCost: { increment: hourlyCost }
          }
        });
      });
    } catch (dbErr) {
      console.error(`CRITICAL: Proxmox successfully created disk for VPS ${vps.id} but billing update failed:`, dbErr);
      throw dbErr;
    }

    return NextResponse.json({ message: "Add-on disk attached successfully", slot: `scsi${nextIndex}` });

  } catch (error: any) {
    console.error("Addon Disk API Error:", error);
    return NextResponse.json({ error: error.message || "Failed to attach add-on disk" }, { status: 500 });
  }
}
