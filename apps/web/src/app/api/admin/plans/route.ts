import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { ensureDatabasePlansExist } from "@/lib/database-plans-server";
import { ensureAppPlansExist } from "@/lib/app-plans-server";
import { ensureAppPlatformPlansExist } from "@/lib/app-platform-plans-server";
import { ensureObjectStoragePlansExist } from "@/lib/object-storage-plans-server";
import { ensureEmailServicePlansExist } from "@/lib/email-service-plans-server";
import { ensureCdnPlansExist } from "@/lib/cdn-plans-server";
import { ensureWhatsAppPlansExist } from "@/lib/wa-plans-server";
import { ensureNatVpsPlansExist } from "@/lib/nat-vps-plans-server";

export const VALID_SERVICES = [
  'DATABASE',
  'APP',
  'APP_PLATFORM',
  'NAT_VPS',
  'OBJECT_STORAGE',
  'EMAIL_SMTP',
  'WHATSAPP_OTP',
  'CDN',
] as const;

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    // Ensure all managed database, managed app, app platform, object storage, email/SMTP, WhatsApp OTP & CDN plans exist
    await Promise.all([
      ensureDatabasePlansExist(),
      ensureAppPlansExist(),
      ensureAppPlatformPlansExist(),
      ensureObjectStoragePlansExist(),
      ensureEmailServicePlansExist(),
      ensureWhatsAppPlansExist(),
      ensureCdnPlansExist(),
      ensureNatVpsPlansExist(),
    ]);

    // Auto-purge any lingering obsolete plans outside the official active services (safe against FK constraints)
    await prisma.plan.deleteMany({
      where: {
        service: { notIn: VALID_SERVICES as unknown as string[] },
        subscriptions: { none: {} },
      },
    }).catch(console.error);

    const plans = await prisma.plan.findMany({
      where: {
        service: { in: VALID_SERVICES as unknown as string[] }
      },
      orderBy: [
        { service: 'asc' },
        { price: 'asc' }
      ]
    });

    return NextResponse.json({ success: true, data: plans });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { name, service, description, price, hourlyPrice, limits, isActive, isPopular } = await req.json();
    const cleanName = typeof name === "string" ? name.trim() : "";

    if (!cleanName || !service || price === undefined || !limits) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (!VALID_SERVICES.includes(service as any)) {
      return NextResponse.json({ error: `Invalid service. Allowed: ${VALID_SERVICES.join(', ')}` }, { status: 400 });
    }

    // Validate JSON
    try {
      JSON.parse(limits);
    } catch(e) {
      return NextResponse.json({ error: "Invalid JSON for limits" }, { status: 400 });
    }

    const duplicate = await prisma.plan.findFirst({
      where: {
        service,
        name: { equals: cleanName, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `A plan named "${cleanName}" already exists for ${service}. Please edit the existing plan or choose a unique name.` },
        { status: 409 }
      );
    }

    const plan = await prisma.plan.create({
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

    return NextResponse.json({ success: true, data: plan });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await req.json();
    if (body.ids && Array.isArray(body.ids)) {
      // First, forcefully delete all subscriptions associated with these plans
      await prisma.subscription.deleteMany({
        where: { planId: { in: body.ids } }
      });

      // Then delete the plans themselves
      await prisma.plan.deleteMany({
        where: { id: { in: body.ids } }
      });
      return NextResponse.json({ success: true });
    }
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  } catch (error) {
    console.error("Bulk delete plans error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
