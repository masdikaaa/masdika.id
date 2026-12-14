import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-ip";


export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await params;
    const auth = await requireAuth({ allowedRoles: ['ADMIN', 'USER'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const userId = auth.userId!;
    const subscriptionId = Number(resolvedParams.id);
    if (!Number.isSafeInteger(subscriptionId) || subscriptionId <= 0) {
      return NextResponse.json({ error: "Invalid subscription ID" }, { status: 400 });
    }

    if (!(await checkRateLimit("SUB_DELETE", `${userId}:${subscriptionId}:${getClientIp(req)}`, 10, 60))) {
      return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
    }

    // 1. Fetch Subscription and verify ownership
    const subscription = await prisma.subscription.findFirst({
      where: {
        id: subscriptionId,
        userId: userId,
      },
      include: {
        plan: true,
        user: { select: { email: true, name: true } },
      }
    });

    if (!subscription) {
      return NextResponse.json({ error: "Subscription not found" }, { status: 404 });
    }

    if (subscription.status === 'TERMINATED' || subscription.status === 'TERMINATING') {
      return NextResponse.json({ error: "Subscription is already terminated or terminating" }, { status: 409 });
    }

    // Anti-Race Condition: Ensure we lock the status
    const lock = await prisma.subscription.updateMany({
      where: { id: subscriptionId, userId, status: { notIn: ['TERMINATED', 'TERMINATING'] } },
      data: { status: 'TERMINATING' }
    });

    if (lock.count === 0) {
       return NextResponse.json({ error: "Action in progress by another process" }, { status: 409 });
    }

    // 2. Perform cleanup based on service type
    const serviceType = subscription.plan.service;

    try {
      if (serviceType === 'CDN') {
        const { cleanupSubscriptionCdnResources } = await import('@/lib/cdn-bucket');
        await cleanupSubscriptionCdnResources(subscription.id, userId);
      }

      // 3 & 4. Atomically finalize PAYG invoices and mark subscription TERMINATED
      await prisma.$transaction(async (tx) => {
        if (subscription.cycle === 'HOURLY') {
          await tx.invoice.updateMany({
            where: {
              subscriptionId: subscription.id,
              reference: 'PAYG_RUNNING',
              status: 'PAID'
            },
            data: {
              reference: 'PAYG_COMPLETED'
            }
          });
        }

        await tx.subscription.update({
          where: { id: subscription.id },
          data: {
            status: 'TERMINATED',
            terminationDate: new Date(),
            autoRenew: false
          }
        });
      });

      if (subscription.user?.email) {
        const { sendTerminationEmail } = await import('@/lib/email');
        sendTerminationEmail(
          subscription.user.email,
          subscription.user.name || 'Customer',
          subscription.name || subscription.plan.name,
          serviceType,
          'Terminated by user from dashboard'
        ).catch((err) => console.error('[SUBSCRIPTION_TERMINATION_EMAIL_ERROR]', err));
      }

      return NextResponse.json({ success: true, message: "Subscription terminated successfully." });

    } catch (cleanupError: any) {
      // Revert lock if massive failure
      await prisma.subscription.update({
         where: { id: subscriptionId },
         data: { status: subscription.status }
      });
      console.error("Termination cleanup error:", cleanupError);
      return NextResponse.json({ error: "Failed to cleanup resources. Please contact support." }, { status: 500 });
    }
  } catch (error: any) {
    console.error("Subscription deletion error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
