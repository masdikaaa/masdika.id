import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { syncActiveServicesForUpdatedPlan } from "@/lib/plan-rate-sync";
import { VALID_SERVICES } from "../route";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const resolvedParams = await params;
    const id = parseInt(resolvedParams.id);
    if (isNaN(id)) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });

    const { name, service, description, price, hourlyPrice, limits, isActive, isPopular } = await req.json();
    const cleanName = typeof name === "string" ? name.trim() : "";

    if (!cleanName || !service || price === undefined || !limits) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (!VALID_SERVICES.includes(service as any)) {
      return NextResponse.json({ error: `Invalid service. Allowed: ${VALID_SERVICES.join(', ')}` }, { status: 400 });
    }

    // Validate JSON
    let parsedLimits: Record<string, any> = {};
    try {
      parsedLimits = JSON.parse(limits);
    } catch(e) {
      return NextResponse.json({ error: "Invalid JSON for limits" }, { status: 400 });
    }

    const duplicate = await prisma.plan.findFirst({
      where: {
        id: { not: id },
        service,
        name: { equals: cleanName, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `A plan named "${cleanName}" already exists for ${service}. Please use a unique plan name.` },
        { status: 409 }
      );
    }

    const plan = await prisma.plan.update({
      where: { id },
      data: {
        name: cleanName,
        service,
        description,
        price: Number(price),
        hourlyPrice: Number(hourlyPrice || 0),
        limits,
        isActive: Boolean(isActive),
        isPopular: Boolean(isPopular)
      }
    });

    if (
      service === 'DATABASE' &&
      (cleanName.toLowerCase() === 'shared database' || Boolean(parsedLimits?.shared)) &&
      Number(price) > 0
    ) {
      await prisma.setting.upsert({
        where: { key: 'database_shared_rate_per_gb' },
        update: { value: String(Math.round(Number(price))) },
        create: { key: 'database_shared_rate_per_gb', value: String(Math.round(Number(price))) },
      }).catch(() => {});
    }

    const syncResult = await syncActiveServicesForUpdatedPlan(plan).catch(() => ({ updatedCount: 0 }));

    return NextResponse.json({
      success: true,
      data: plan,
      syncedServicesCount: syncResult.updatedCount,
    });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const resolvedParams = await params;
    const id = parseInt(resolvedParams.id);
    if (isNaN(id)) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });

    // Check for subscriptions
    const subCount = await prisma.subscription.count({
      where: { planId: id }
    });

    if (subCount > 0) {
      // Disconnect invoices to avoid foreign key constraints
      await prisma.invoice.updateMany({
        where: { subscription: { planId: id } },
        data: { subscriptionId: null }
      });
      
      // Delete all subscriptions for this plan
      await prisma.subscription.deleteMany({
        where: { planId: id }
      });
    }

    await prisma.plan.delete({
      where: { id }
    });

    return NextResponse.json({ success: true, message: "Plan and all associated subscriptions deleted successfully" });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
