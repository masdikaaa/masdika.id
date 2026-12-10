import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { OFFICIAL_EMAIL_SERVICE_PLANS } from "@/lib/email-service-plans";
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
    const serviceId = parseInt(serviceIdStr, 10);
    if (isNaN(serviceId) || serviceId <= 0) {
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

    const targetPlan = OFFICIAL_EMAIL_SERVICE_PLANS.find(
      (p) => p.name.toLowerCase() === planName.toLowerCase().trim()
    );

    if (!targetPlan) {
      return NextResponse.json(
        { error: `Invalid email plan name: '${planName}'.` },
        { status: 400 }
      );
    }

    // Check if new specs are identical to current specs
    if (emailService.planName.toLowerCase() === targetPlan.name.toLowerCase()) {
      return NextResponse.json(
        { error: "Your service is already on this plan." },
        { status: 400 }
      );
    }

    // 5. Pre-Flight Email Cluster Capacity Check (Smart capacity protection)
    const { getEmailClusterCapacity } = await import("@/lib/kumo-mail");
    const clusterCapacity = await getEmailClusterCapacity();
    const currentStorageGb = Number(emailService.storageGb || 0.5);
    const targetStorageGb = Number(targetPlan.limits.storageGb || 1);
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

    // 6. Pricing & Balance Commitment Check
    const monthlyPrice = targetPlan.price;
    const hourlyRate = targetPlan.hourlyPrice;
    const currentMonthly = emailService.monthlyPrice || Math.round((emailService.hourlyRate || 0) * 720);
    const diffMonthly = monthlyPrice - currentMonthly;

    if (diffMonthly > 0) {
      const commitment = await getUserServicesCommitment(user.id);
      const requiredBalance = commitment.totalMonthly - currentMonthly + monthlyPrice;

      if (user.balance < requiredBalance) {
        return NextResponse.json(
          {
            error: `Insufficient account balance for this upgrade. Upgrading to ${targetPlan.name} requires an account balance of at least Rp ${requiredBalance.toLocaleString("id-ID")} to cover your monthly commitment, but your balance is Rp ${user.balance.toLocaleString("id-ID")}. Please top up your balance.`,
            requiredBalance,
            currentBalance: user.balance,
            shortfall: requiredBalance - user.balance,
          },
          { status: 400 }
        );
      }
    }

    // 6. Zero-Data-Loss Plan Upgrade (In-place database quota & plan metadata bump)
    const updatedService = await prisma.emailService.update({
      where: { id: emailService.id },
      data: {
        planName: targetPlan.name,
        storageGb: targetPlan.limits.storageGb,
        storageMb: targetPlan.limits.storageMb,
        dailySendLimit: targetPlan.limits.dailySendLimit,
        monthlyPrice,
        hourlyRate,
      },
    });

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
