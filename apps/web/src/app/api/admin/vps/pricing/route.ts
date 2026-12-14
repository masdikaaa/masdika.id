import { NextResponse } from "next/server";
import { requireAuth } from '@/lib/auth-middleware';
import { prisma } from "@/lib/prisma";
import { syncActiveVpsAndReservedIpsToPricing } from "@/lib/plan-rate-sync";

const DEFAULT_PRICING = [
  { key: "vcpu", name: "vCPU Core", pricePerHour: 100, unit: "core" },
  { key: "ram", name: "RAM", pricePerHour: 50, unit: "GB" },
  { key: "disk", name: "Disk Storage", pricePerHour: 50, unit: "GB" },
  { key: "ipv4", name: "IPv4 Address", pricePerHour: 10, unit: "ip" },
  { key: "ipv6", name: "IPv6 Address", pricePerHour: 5, unit: "ip" },
  { key: "backup", name: "Backup Storage", pricePerHour: 30, unit: "GB" },
  { key: "addon_disk", name: "Add-on Disk", pricePerHour: 10, unit: "GB" },
  { key: "diskSsd", name: "SSD Storage", pricePerHour: 100, unit: "GB" },
  { key: "bandwidth", name: "Bandwidth (+50 Mbps over 100M)", pricePerHour: 69, unit: "50 Mbps" },
];

export async function GET(req: Request) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const user = auth.user!;

    let pricing = await prisma.vpsPricing.findMany({
      orderBy: { id: "asc" },
    });

    // Initialize defaults if empty
    if (pricing.length === 0) {
      await prisma.vpsPricing.createMany({ data: DEFAULT_PRICING });
      pricing = await prisma.vpsPricing.findMany({ orderBy: { id: "asc" } });
    } else {
      // Check for missing addon_disk
      const hasAddonDisk = pricing.find(p => p.key === "addon_disk");
      if (!hasAddonDisk) {
        const maxItem = await prisma.vpsPricing.findFirst({ orderBy: { id: 'desc' } });
        await prisma.vpsPricing.upsert({
          where: { key: "addon_disk" },
          update: {},
          create: { id: (maxItem?.id || 0) + 1, key: "addon_disk", name: "Add-on Disk", pricePerHour: 10, unit: "GB" }
        });
        pricing = await prisma.vpsPricing.findMany({ orderBy: { id: "asc" } });
      }
      
      const hasDiskSsd = pricing.find(p => p.key === "diskSsd");
      if (!hasDiskSsd) {
        const maxItem = await prisma.vpsPricing.findFirst({ orderBy: { id: 'desc' } });
        await prisma.vpsPricing.upsert({
          where: { key: "diskSsd" },
          update: {},
          create: { id: (maxItem?.id || 0) + 1, key: "diskSsd", name: "SSD Storage", pricePerHour: 100, unit: "GB" }
        });
        pricing = await prisma.vpsPricing.findMany({ orderBy: { id: "asc" } });
      }

      const hasBandwidth = pricing.find(p => p.key === "bandwidth");
      if (!hasBandwidth) {
        const maxItem = await prisma.vpsPricing.findFirst({ orderBy: { id: 'desc' } });
        await prisma.vpsPricing.upsert({
          where: { key: "bandwidth" },
          update: {},
          create: { id: (maxItem?.id || 0) + 1, key: "bandwidth", name: "Bandwidth (+50 Mbps over 100M)", pricePerHour: 69, unit: "50 Mbps" }
        });
        pricing = await prisma.vpsPricing.findMany({ orderBy: { id: "asc" } });
      }
    }

    return NextResponse.json(pricing);
  } catch (error) {
    console.error("GET VPS pricing error:", error);
    return NextResponse.json({ error: "Failed to fetch pricing" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const user = auth.user!;

    const body = await req.json().catch(() => null); // Array of { id, pricePerHour }
    const items = Array.isArray(body?.items) ? body.items : null;
    if (!items || items.length === 0) {
      return NextResponse.json({ error: "Invalid pricing items payload" }, { status: 400 });
    }

    for (const item of items) {
      const parsedId = Number(item?.id);
      const parsedPrice = Number(item?.pricePerHour);
      if (!Number.isSafeInteger(parsedId) || parsedId <= 0 || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return NextResponse.json({ error: "Each pricing item must have a valid ID and non-negative pricePerHour" }, { status: 400 });
      }
    }

    const oldPricingRows = await prisma.vpsPricing.findMany();
    const oldPricingMap: Record<string, number> = {};
    for (const p of oldPricingRows) {
      oldPricingMap[p.key] = p.pricePerHour;
    }

    const updates = items.map((item: any) =>
      prisma.vpsPricing.update({
        where: { id: Number(item.id) },
        data: { pricePerHour: Math.round(Number(item.pricePerHour)) }
      })
    );

    const updatedRows = await prisma.$transaction(updates);
    const newPricingMap: Record<string, number> = { ...oldPricingMap };
    for (const p of updatedRows) {
      newPricingMap[p.key] = p.pricePerHour;
    }

    const syncResult = await syncActiveVpsAndReservedIpsToPricing(oldPricingMap, newPricingMap).catch(() => ({
      syncedVpsCount: 0,
      syncedReservedIpCount: 0,
    }));

    return NextResponse.json({
      success: true,
      syncedVpsCount: syncResult.syncedVpsCount,
      syncedReservedIpCount: syncResult.syncedReservedIpCount,
    });
  } catch (error: any) {
    console.error("POST VPS pricing error:", error);
    return NextResponse.json({ error: "Failed to save pricing" }, { status: 500 });
  }
}
