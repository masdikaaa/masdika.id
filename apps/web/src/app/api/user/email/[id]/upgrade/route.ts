import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { OFFICIAL_EMAIL_SERVICE_PLANS, formatEmailStorageLabel } from "@/lib/email-service-plans";
import { getUserServicesCommitment } from "@/lib/billing-commitment";
import { getClientIp } from "@/lib/get-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { logClientActivity } from "@/lib/activity-log";

export async function POST(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const authUser = authResult.user!;

    // 1. Anti-Brute-Force & Rate Limiting (5 requests per 30s per user)
    const clientIp = getClientIp(req);
    const rateLimitAllowed = await checkRateLimit(
      "EMAIL_UPGRADE",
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

    // 2. Fetch fresh user data from database (prevents stale balance / token exploitation)
    const user = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: { id: true, email: true, name: true, role: true, balance: true, isSuspended: true, suspendReason: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User account not found" }, { status: 401 });
    }

    if (user.isSuspended) {
      return NextResponse.json(
        { error: user.suspendReason || "Your account is currently suspended. Email service upgrade is disabled." },
        { status: 403 }
      );
    }

    // 3. IDOR Protection: Email Service lookup & ownership verification
    const { id: serviceIdStr } = await props.params;
    const serviceId = Number(serviceIdStr);
    if (!Number.isSafeInteger(serviceId) || serviceId <= 0) {
      return NextResponse.json({ error: "Invalid email service ID" }, { status: 400 });
    }

    const emailService = await prisma.emailService.findFirst({
      where: user.role === "ADMIN" ? { id: serviceId } : { id: serviceId, userId: user.id },
    });

    if (!emailService || emailService.status === "TERMINATED") {
      return NextResponse.json({ error: "Email service instance not found" }, { status: 404 });
    }

    if (emailService.status === "PROVISIONING") {
      return NextResponse.json(
        { error: "Email service is currently initializing. Please wait until it is ready." },
        { status: 400 }
      );
    }

    if (emailService.status === "SUSPENDED") {
      return NextResponse.json(
        { error: "Suspended services cannot be upgraded. Please top up your account balance first." },
        { status: 400 }
      );
    }

    // 4. Strict Request Payload Parsing & Validation
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload format" }, { status: 400 });
    }

    const { planName } = body;
    if (!planName || typeof planName !== "string") {
      return NextResponse.json({ error: "Target plan name is required for upgrade" }, { status: 400 });
    }

    const cleanTargetName = planName.toLowerCase().trim();
    const dbPlan = await Promise.resolve(
      (prisma as any).plan?.findFirst?.({
        where: {
          service: "EMAIL_SMTP",
          isActive: true,
          name: { equals: planName.trim(), mode: "insensitive" },
        },
      })
    ).catch(() => null);

    let targetPlan: {
      name: string;
      price: number;
      hourlyPrice: number;
      limits: {
        storage: string;
        storageGb: number;
        storageMb: number;
        maxDomains: number;
        maxMailboxes: number;
        dailySendLimit: number;
      };
    } | null = null;

    if (dbPlan) {
      let parsed: Record<string, any> = {};
      try {
        parsed = JSON.parse(dbPlan.limits || "{}");
      } catch {}
      const fallback = OFFICIAL_EMAIL_SERVICE_PLANS.find(
        (p) => p.name.toLowerCase() === String(dbPlan.name || "").trim().toLowerCase()
      );
      const storageGb = Number(parsed.storageGb) || fallback?.limits.storageGb || 1;
      const storageMb = Number(parsed.storageMb) || fallback?.limits.storageMb || storageGb * 1024;
      const storage =
        (typeof parsed.storage === "string" && parsed.storage.trim()) ||
        fallback?.limits.storage ||
        formatEmailStorageLabel(dbPlan.name, storageGb, storageMb);
      targetPlan = {
        name: dbPlan.name,
        price: Number(dbPlan.price) > 0 ? Number(dbPlan.price) : fallback?.price || 0,
        hourlyPrice:
          Number(dbPlan.hourlyPrice) > 0
            ? Number(dbPlan.hourlyPrice)
            : fallback?.hourlyPrice || Math.max(1, Math.ceil((Number(dbPlan.price) || 0) / 720)),
        limits: {
          storage,
          storageGb,
          storageMb,
          maxDomains: Number(parsed.maxDomains) || fallback?.limits.maxDomains || 1,
          maxMailboxes: Number(parsed.maxMailboxes) || fallback?.limits.maxMailboxes || 5,
          dailySendLimit: Number(parsed.dailySendLimit) || fallback?.limits.dailySendLimit || 500,
        },
      };
    } else {
      targetPlan =
        OFFICIAL_EMAIL_SERVICE_PLANS.find((p) => p.name.toLowerCase() === cleanTargetName) || null;
    }

    if (!targetPlan || targetPlan.price <= 0) {
      return NextResponse.json(
        { error: `Invalid email plan name: '${planName}'.` },
        { status: 400 }
      );
    }

    // Check if new specs are identical or downgrade
    if (emailService.planName.toLowerCase() === targetPlan.name.toLowerCase()) {
      return NextResponse.json(
        { error: "Your service is already on this plan." },
        { status: 400 }
      );
    }

    const monthlyPrice = targetPlan.price;
    const hourlyRate = targetPlan.hourlyPrice;
    const currentMonthlyPreCheck = emailService.monthlyPrice || Math.round((emailService.hourlyRate || 0) * 720);
    const currentStorageGb = Number(emailService.storageGb || 0.5);
    const targetStorageGb = Number(targetPlan.limits.storageGb || 1);
    if (targetStorageGb < currentStorageGb || monthlyPrice < currentMonthlyPreCheck) {
      return NextResponse.json(
        { error: "Downgrading email service tier is not allowed." },
        { status: 400 }
      );
    }

    // 5. Pre-Flight Email Cluster Capacity Check (Smart capacity protection)
    const { getEmailClusterCapacity } = await import("@/lib/kumo-mail");
    const clusterCapacity = await getEmailClusterCapacity();
    const additionalStorageGb = Math.max(0, targetStorageGb - currentStorageGb);

    if (!clusterCapacity.available) {
      return NextResponse.json(
        {
          error: clusterCapacity.reason || "Email cluster has reached full capacity or is temporarily paused. Upgrades are currently unavailable.",
          capacity: clusterCapacity,
        },
        { status: 400 }
      );
    }

    if (additionalStorageGb > 0 && clusterCapacity.freeGb < additionalStorageGb) {
      return NextResponse.json(
        {
          error: `Cluster capacity limit reached. Upgrading to ${targetPlan.name} requires ${additionalStorageGb} GB additional storage, but only ${clusterCapacity.freeGb.toFixed(1)} GB is currently available in the cluster. Please choose a smaller tier or contact support.`,
          capacity: clusterCapacity,
          requiredAdditionalGb: additionalStorageGb,
          availableGb: clusterCapacity.freeGb,
        },
        { status: 400 }
      );
    }

    // 6. Atomic Transaction: Lock owner, re-read freshService, enforce commitment & debit MONTHLY upgrade diff, and update DB
    const ownerId = emailService.userId;
    const shortfallState = { requiredBalance: 0, currentBalance: 0, shortfall: 0 };
    let updatedService: any;
    try {
      updatedService = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${ownerId} FOR UPDATE`;

        const freshOwner = await tx.user.findUnique({
          where: { id: ownerId },
          select: { balance: true, isSuspended: true },
        });
        if (!freshOwner || (user.role !== "ADMIN" && freshOwner.isSuspended)) {
          throw new Error("USER_SUSPENDED");
        }

        const freshSvc = await tx.emailService.findUnique({ where: { id: emailService.id } });
        if (!freshSvc || ["PROVISIONING", "TERMINATED", "SUSPENDED"].includes(freshSvc.status)) {
          throw new Error("SERVICE_LOCKED");
        }

        const freshStorageGb = Number(freshSvc.storageGb || 0.5);
        const currentMonthly = freshSvc.monthlyPrice || Math.round((freshSvc.hourlyRate || 0) * 720);
        if (targetStorageGb < freshStorageGb || monthlyPrice < currentMonthly) {
          throw new Error("INVALID_DOWNGRADE");
        }

        const diffMonthly = Math.max(0, monthlyPrice - currentMonthly);
        const txMonthlyCharge = freshSvc.billingMode === "MONTHLY" && diffMonthly > 0 ? diffMonthly : 0;

        if (diffMonthly > 0) {
          const commitment = await getUserServicesCommitment(ownerId, tx);
          const requiredBalance = Math.max(commitment.totalMonthly - currentMonthly + monthlyPrice, txMonthlyCharge);
          if (freshOwner.balance < requiredBalance) {
            shortfallState.requiredBalance = requiredBalance;
            shortfallState.currentBalance = freshOwner.balance;
            shortfallState.shortfall = requiredBalance - freshOwner.balance;
            throw new Error("INSUFFICIENT_COMMITMENT");
          }

          if (txMonthlyCharge > 0) {
            const debited = await tx.user.updateMany({
              where: {
                id: ownerId,
                ...(user.role !== "ADMIN" ? { isSuspended: false } : {}),
                balance: { gte: requiredBalance },
              },
              data: { balance: { decrement: txMonthlyCharge } },
            });
            if (debited.count === 0) {
              shortfallState.requiredBalance = requiredBalance;
              shortfallState.currentBalance = freshOwner.balance;
              shortfallState.shortfall = requiredBalance - freshOwner.balance;
              throw new Error("INSUFFICIENT_COMMITMENT");
            }

            const upgInvNo = `INV-UPG-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
            await tx.invoice.create({
              data: {
                invoiceNumber: upgInvNo,
                merchantOrderId: upgInvNo,
                userId: ownerId,
                emailServiceId: freshSvc.id,
                amount: txMonthlyCharge,
                status: "PAID",
                type: "EMAIL_SMTP",
                paymentMethod: "Account Balance",
                reference: "MONTHLY_UPGRADE",
                paidAt: new Date(),
                details: JSON.stringify({
                  emailServiceId: freshSvc.id,
                  name: freshSvc.name,
                  previousPlan: freshSvc.planName,
                  planName: targetPlan.name,
                  storageGb: targetPlan.limits.storageGb,
                  billingMode: "MONTHLY",
                }),
              },
            });
          }
        }

        return await tx.emailService.update({
          where: { id: freshSvc.id },
          data: {
            planName: targetPlan.name,
            storageGb: targetPlan.limits.storageGb,
            storageMb: targetPlan.limits.storageMb,
            maxDomains: targetPlan.limits.maxDomains,
            maxMailboxes: targetPlan.limits.maxMailboxes,
            dailySendLimit: targetPlan.limits.dailySendLimit,
            monthlyPrice,
            hourlyRate,
            ...(txMonthlyCharge > 0 ? { accumulatedCost: { increment: txMonthlyCharge } } : {}),
          },
        });
      });
    } catch (txErr: any) {
      if (txErr?.message === "USER_SUSPENDED") {
        return NextResponse.json({ error: "Account is currently suspended." }, { status: 403 });
      }
      if (txErr?.message === "INVALID_DOWNGRADE") {
        return NextResponse.json({ error: "Downgrading email service tier is not allowed." }, { status: 400 });
      }
      if (txErr?.message === "SERVICE_LOCKED") {
        return NextResponse.json({ error: "Email service is currently busy or unavailable for upgrade." }, { status: 409 });
      }
      if (txErr?.message === "INSUFFICIENT_COMMITMENT") {
        return NextResponse.json(
          {
            error: `Insufficient account balance for this upgrade. Upgrading to ${targetPlan.name} requires an account balance of at least Rp ${shortfallState.requiredBalance.toLocaleString("id-ID")} to cover your monthly commitment, but your balance is Rp ${shortfallState.currentBalance.toLocaleString("id-ID")}. Please top up your balance.`,
            requiredBalance: shortfallState.requiredBalance,
            currentBalance: shortfallState.currentBalance,
            shortfall: shortfallState.shortfall,
          },
          { status: 400 }
        );
      }
      throw txErr;
    }

    // Sync all existing mailboxes under this service to the new shared pool quota
    const existingMailboxes = await prisma.emailMailbox.findMany({
      where: { serviceId: emailService.id },
      select: { id: true, email: true, passwordEnc: true, disableStrictFromCheck: true, discardIncoming: true },
    });
    if (existingMailboxes.length > 0) {
      await prisma.emailMailbox.updateMany({
        where: { serviceId: emailService.id },
        data: { quotaMb: targetPlan.limits.storageMb },
      });
      const { decryptDeterministic } = await import("@/lib/encryption");
      const { provisionMailboxOnNode } = await import("@/lib/kumo-mail");
      for (const mb of existingMailboxes) {
        const pw = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;
        await provisionMailboxOnNode({
          email: mb.email,
          password: pw,
          quotaMb: targetPlan.limits.storageMb,
          disableStrictFromCheck: mb.disableStrictFromCheck,
          discardIncoming: mb.discardIncoming,
        }).catch(() => {});
      }
    }

    // 7. Audit Log
    await logClientActivity({
      userId: user.id,
      description: `Upgraded Email & SMTP Relay '${emailService.name}' from ${emailService.planName} to ${targetPlan.name} (${targetPlan.limits.storage}, ${targetPlan.limits.dailySendLimit} emails/day) with zero downtime/data loss`,
      ipAddress: clientIp,
      category: "service",
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Successfully upgraded to ${targetPlan.name} (${targetPlan.limits.storage}, ${targetPlan.limits.dailySendLimit} emails/day) with zero data loss.`,
      data: updatedService,
    });
  } catch (error: any) {
    console.error("Error upgrading email service:", error);
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}
