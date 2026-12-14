import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { checkAppPlatformCapacity, applyAppPlatformResources } from "@/lib/k8s-app-platform";
import { OFFICIAL_APP_PLATFORM_PLANS } from "@/lib/app-platform-plans";
import { getDynamicAppPlatformPlans } from "@/lib/app-platform-plans-server";
import { getUserServicesCommitment } from "@/lib/billing-commitment";
import { getClientIp } from "@/lib/get-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { logClientActivity } from "@/lib/activity-log";

/**
 * POST /api/user/app-platform/[id]/upgrade
 * Upgrade or resize App Platform compute tier (CPU & RAM) without losing container data or PVC storage.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const authUser = authResult.user!;

    const clientIp = getClientIp(req);
    const rateLimitAllowed = await checkRateLimit(
      "APP_PLATFORM_UPGRADE",
      `${authUser.id}:${clientIp}`,
      5,
      30
    );
    if (!rateLimitAllowed) {
      return NextResponse.json(
        { error: "Too many upgrade requests. Please wait a moment before trying again." },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: { id: true, email: true, name: true, role: true, balance: true, isSuspended: true, suspendReason: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User account not found" }, { status: 401 });
    }

    if (user.isSuspended) {
      return NextResponse.json(
        { error: user.suspendReason || "Your account is currently suspended. Scaling is disabled." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const appId = Number(id);
    if (!Number.isSafeInteger(appId) || appId <= 0) {
      return NextResponse.json({ error: "Invalid app ID" }, { status: 400 });
    }

    const app = await prisma.appPlatformService.findFirst({
      where: user.role === "ADMIN" ? { id: appId } : { id: appId, userId: user.id },
    });

    if (!app || app.status === "TERMINATED") {
      return NextResponse.json({ error: "Application not found" }, { status: 404 });
    }

    if (app.status === "PROVISIONING" || app.status === "BUILDING") {
      return NextResponse.json(
        { error: "Application is currently building/provisioning. Please wait until it finishes before resizing." },
        { status: 400 }
      );
    }

    if (app.status === "SUSPENDED") {
      return NextResponse.json(
        { error: "Suspended applications cannot be resized. Please top up your balance first." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const planCode = typeof body?.planCode === "string" ? body.planCode.trim().toUpperCase() : "";
    const dynamicPlans = await getDynamicAppPlatformPlans().catch(() => OFFICIAL_APP_PLATFORM_PLANS);
    const targetPlan = dynamicPlans.find(
      (p) => p.planCode.toUpperCase() === planCode || p.name.toUpperCase() === planCode
    );

    if (!targetPlan) {
      return NextResponse.json(
        { error: `Invalid plan code '${planCode}'. Allowed: ${dynamicPlans.map((p) => p.planCode).join(", ")}` },
        { status: 400 }
      );
    }

    const currentAppMonthlyPreCheck = app.monthlyPrice || Math.round((app.hourlyRate || 0) * 720);
    if (
      targetPlan.cpuShares < app.cpuShares ||
      targetPlan.memoryMb < app.memoryMb ||
      targetPlan.monthlyPrice < currentAppMonthlyPreCheck
    ) {
      return NextResponse.json(
        { error: "Downgrading compute tier or monthly plan price is not allowed." },
        { status: 400 }
      );
    }

    if (
      app.planName.toUpperCase() === targetPlan.planCode.toUpperCase() &&
      Math.abs(app.cpuShares - targetPlan.cpuShares) < 0.05 &&
      app.memoryMb === targetPlan.memoryMb
    ) {
      return NextResponse.json(
        { error: "Selected compute plan is identical to the current plan." },
        { status: 400 }
      );
    }

    // Cluster capacity check for scale-up delta
    const cpuDelta = Math.max(0, targetPlan.cpuShares - app.cpuShares);
    const ramDelta = Math.max(0, targetPlan.memoryMb - app.memoryMb);
    if (cpuDelta > 0 || ramDelta > 0) {
      const cap = await checkAppPlatformCapacity(cpuDelta, ramDelta, 0);
      if (!cap.available) {
        return NextResponse.json(
          { error: cap.userMessage || "Cluster capacity is full for this upgrade." },
          { status: 400 }
        );
      }
    }

    // Serialize commitment check, lock app row, check freshUser & freshApp, and debit MONTHLY upgrade diff atomically
    let previousStatus = app.status;
    let monthlyChargeAmount = 0;
    let upgradeInvoiceId: number | null = null;
    const shortfallState = { required: 0, available: 0 };

    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${app.userId} FOR UPDATE`;

        const freshUser = await tx.user.findUnique({
          where: { id: app.userId },
          select: { balance: true, isSuspended: true },
        });
        if (!freshUser || (user.role !== "ADMIN" && freshUser.isSuspended)) {
          throw new Error("USER_SUSPENDED");
        }

        const freshApp = await tx.appPlatformService.findUnique({ where: { id: app.id } });
        if (!freshApp || ["PROVISIONING", "BUILDING", "TERMINATED", "SUSPENDED"].includes(freshApp.status)) {
          throw new Error("APP_LOCKED");
        }

        const currentMonthly = freshApp.monthlyPrice || Math.round((freshApp.hourlyRate || 0) * 720);
        if (
          targetPlan.cpuShares < freshApp.cpuShares ||
          targetPlan.memoryMb < freshApp.memoryMb ||
          targetPlan.monthlyPrice < currentMonthly
        ) {
          throw new Error("INVALID_DOWNGRADE");
        }

        previousStatus = freshApp.status;
        const diffMonthly = Math.max(0, targetPlan.monthlyPrice - currentMonthly);
        const txMonthlyCharge = freshApp.billingMode === "MONTHLY" && diffMonthly > 0 ? diffMonthly : 0;
        monthlyChargeAmount = txMonthlyCharge;

        if (diffMonthly > 0) {
          const commitment = await getUserServicesCommitment(app.userId, tx);
          const newRequired = Math.max(commitment.totalMonthly - currentMonthly + targetPlan.monthlyPrice, txMonthlyCharge);
          if (freshUser.balance < newRequired) {
            shortfallState.required = newRequired;
            shortfallState.available = freshUser.balance;
            throw new Error("INSUFFICIENT_COMMITMENT");
          }

          if (txMonthlyCharge > 0) {
            const debited = await tx.user.updateMany({
              where: {
                id: app.userId,
                ...(user.role !== "ADMIN" ? { isSuspended: false } : {}),
                balance: { gte: newRequired },
              },
              data: { balance: { decrement: txMonthlyCharge } },
            });
            if (debited.count === 0) {
              shortfallState.required = newRequired;
              shortfallState.available = freshUser.balance;
              throw new Error("INSUFFICIENT_COMMITMENT");
            }

            const upgInvNo = `INV-UPG-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
            const inv = await tx.invoice.create({
              data: {
                invoiceNumber: upgInvNo,
                merchantOrderId: upgInvNo,
                userId: app.userId,
                appPlatformServiceId: freshApp.id,
                amount: txMonthlyCharge,
                status: "PAID",
                type: "APP_PLATFORM",
                paymentMethod: "Account Balance",
                reference: "MONTHLY_UPGRADE",
                paidAt: new Date(),
                details: JSON.stringify({
                  appPlatformServiceId: freshApp.id,
                  name: freshApp.name,
                  previousPlan: freshApp.planName,
                  planName: targetPlan.planCode,
                  billingMode: "MONTHLY",
                }),
              },
            });
            upgradeInvoiceId = inv.id;
          }
        }

        const locked = await tx.appPlatformService.updateMany({
          where: { id: app.id, status: { notIn: ["PROVISIONING", "BUILDING", "TERMINATED", "SUSPENDED"] } },
          data: { status: "PROVISIONING" },
        });
        if (locked.count === 0) {
          throw new Error("APP_LOCKED");
        }
      });
    } catch (txErr: any) {
      if (txErr?.message === "USER_SUSPENDED") {
        return NextResponse.json({ error: "Your account is currently suspended." }, { status: 403 });
      }
      if (txErr?.message === "INVALID_DOWNGRADE") {
        return NextResponse.json({ error: "Downgrading compute tier is not allowed." }, { status: 400 });
      }
      if (txErr?.message === "INSUFFICIENT_COMMITMENT") {
        return NextResponse.json(
          {
            error: `Insufficient balance for upgrade commitment. Required: Rp ${shortfallState.required.toLocaleString("id-ID")}, Available: Rp ${shortfallState.available.toLocaleString("id-ID")}.`,
          },
          { status: 402 }
        );
      }
      return NextResponse.json(
        { error: "Application is currently busy or locked by another upgrade request." },
        { status: 409 }
      );
    }

    // Apply new CPU/RAM limits in Kubernetes using existing imageTag and keeping PVC intact (zero data loss)
    const lastSuccess = await prisma.appPlatformDeployment.findFirst({
      where: { appId: app.id, status: "SUCCESS", imageTag: { not: null } },
      orderBy: { createdAt: "desc" },
    });

    try {
      await applyAppPlatformResources(
        {
          ...app,
          planName: targetPlan.planCode,
          cpuShares: targetPlan.cpuShares,
          memoryMb: targetPlan.memoryMb,
          storageGb: targetPlan.storageGb,
        } as any,
        lastSuccess?.imageTag || "latest"
      );
    } catch (k8sErr: any) {
      await prisma.$transaction(async (tx) => {
        if (monthlyChargeAmount > 0) {
          await tx.user.update({
            where: { id: app.userId },
            data: { balance: { increment: monthlyChargeAmount } },
          });
        }
        if (upgradeInvoiceId) {
          await tx.invoice.update({
            where: { id: upgradeInvoiceId },
            data: { status: "CANCELLED", reference: "UPGRADE_ROLLBACK" },
          });
        }
        await tx.appPlatformService.update({
          where: { id: app.id },
          data: { status: previousStatus },
        });
      }).catch(() => {});
      return NextResponse.json(
        { error: `Failed to scale application in cluster: ${k8sErr?.message || "Cluster error"}` },
        { status: 500 }
      );
    }

    const updated = await prisma.appPlatformService.update({
      where: { id: app.id },
      data: {
        planName: targetPlan.planCode,
        cpuShares: targetPlan.cpuShares,
        memoryMb: targetPlan.memoryMb,
        storageGb: targetPlan.storageGb,
        monthlyPrice: targetPlan.monthlyPrice,
        hourlyRate: targetPlan.hourlyRate,
        ...(monthlyChargeAmount > 0 ? { accumulatedCost: { increment: monthlyChargeAmount } } : {}),
        status: previousStatus === "STOPPED" ? "STOPPED" : "RUNNING",
      },
    });

    await logClientActivity({
      userId: user.id,
      description: `Resized App Platform ${app.name} (${app.subdomain}) from ${app.planName} to ${targetPlan.planCode}`,
      category: "service",
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Compute plan updated to ${targetPlan.planCode} (${targetPlan.cpuShares} vCPU / ${targetPlan.memoryMb} MB RAM) with zero data loss.`,
      data: updated,
    });
  } catch (error: any) {
    console.error("[AppPlatform Upgrade] Error:", error);
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}
