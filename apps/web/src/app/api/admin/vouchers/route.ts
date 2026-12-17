import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { getVoucherCatalogWithDbPlans, normalizeTargetScopes } from "@/lib/voucher-catalog";
import {
  getVoucherDurationModesMap,
  getVoucherNewUsersOnlyMap,
  normalizeVoucherDurationMode,
  parseAiVoucherConfig,
  serializeAiVoucherConfig,
  setVoucherDurationMode,
  setVoucherNewUsersOnly,
} from "@/lib/vouchers";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const [vouchers, plans, durationModes, newUsersOnlyMap] = await Promise.all([
      prisma.voucher.findMany({
        orderBy: { createdAt: "desc" }
      }),
      prisma.plan.findMany({
        where: { isActive: true },
        select: { id: true, name: true, service: true, price: true, limits: true },
        orderBy: { price: "asc" },
      }),
      getVoucherDurationModesMap(prisma),
      getVoucherNewUsersOnlyMap(prisma),
    ]);

    const catalog = getVoucherCatalogWithDbPlans(plans);
    const enrichedVouchers = vouchers.map((v) => ({
      ...v,
      durationMode: durationModes[String(v.id)] || "RECURRING",
      newUsersOnly: Boolean(newUsersOnlyMap[String(v.id)]),
      ...(String(v.appliesTo || "").toUpperCase() === "AI_CREDIT"
        ? { aiConfig: parseAiVoucherConfig(v.targetScopes) }
        : {}),
    }));

    return NextResponse.json({ success: true, data: enrichedVouchers, catalog });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json();
    const {
      code,
      description,
      discountType = "PERCENTAGE",
      discountPercent,
      discountAmount,
      appliesTo = "SERVICE",
      targetScopes,
      minTopupAmount,
      maxBonusAmount,
      durationMode,
      newUsersOnly,
      maxUses,
      validUntil,
    } = body;

    const cleanCode = typeof code === "string" ? code.trim().toUpperCase() : "";
    if (!cleanCode) {
      return NextResponse.json({ error: "Voucher code is required" }, { status: 400 });
    }
    if (!/^[A-Z0-9_-]{2,40}$/.test(cleanCode)) {
      return NextResponse.json(
        { error: "Voucher code can only contain letters, numbers, hyphens, and underscores (2-40 characters)" },
        { status: 400 }
      );
    }

    const normalizedType = String(discountType || "PERCENTAGE").toUpperCase() === "FIXED" ? "FIXED" : "PERCENTAGE";
    let parsedPercent = 0;
    let parsedAmount = 0;

    const rawAppliesTo = String(appliesTo || "SERVICE").toUpperCase();
    const normalizedAppliesTo =
      rawAppliesTo === "AI_CREDIT" ? "AI_CREDIT" : rawAppliesTo === "ALL" ? "ALL" : "SERVICE";

    if (normalizedType === "PERCENTAGE") {
      parsedPercent = parseInt(String(discountPercent ?? 0), 10);
      const maxPct = normalizedAppliesTo === "AI_CREDIT" ? 500 : 100;
      if (isNaN(parsedPercent) || parsedPercent < 1 || parsedPercent > maxPct) {
        return NextResponse.json(
          { error: `Percentage ${normalizedAppliesTo === "AI_CREDIT" ? "bonus" : "discount"} must be between 1 and ${maxPct}` },
          { status: 400 }
        );
      }
    } else {
      parsedAmount = parseInt(String(discountAmount ?? 0), 10);
      if (isNaN(parsedAmount) || parsedAmount < 1) {
        return NextResponse.json(
          { error: `Fixed ${normalizedAppliesTo === "AI_CREDIT" ? "bonus" : "discount"} amount (Rp) must be greater than 0` },
          { status: 400 }
        );
      }
    }

    const normalizedScopes = normalizedAppliesTo === "AI_CREDIT" ? [] : normalizeTargetScopes(targetScopes);
    const serializedTargetScopes =
      normalizedAppliesTo === "AI_CREDIT"
        ? serializeAiVoucherConfig({ minTopupAmount, maxBonusAmount })
        : normalizedScopes.length > 0
          ? JSON.stringify(normalizedScopes)
          : null;

    const existing = await prisma.voucher.findUnique({ where: { code: cleanCode } });
    if (existing) {
      return NextResponse.json({ error: "Voucher code already exists" }, { status: 400 });
    }

    const parsedMaxUses = Math.max(0, parseInt(String(maxUses ?? 0), 10) || 0);

    const newVoucher = await prisma.voucher.create({
      data: {
        code: cleanCode,
        description: description || null,
        discountType: normalizedType,
        discountPercent: parsedPercent,
        discountAmount: parsedAmount,
        appliesTo: normalizedAppliesTo,
        targetScopes: serializedTargetScopes,
        maxUses: parsedMaxUses,
        validUntil: validUntil ? new Date(validUntil) : null
      }
    });

    const resolvedDurationMode = normalizeVoucherDurationMode(durationMode);
    if (normalizedAppliesTo === "SERVICE") {
      await setVoucherDurationMode(newVoucher.id, resolvedDurationMode, prisma);
    }
    const resolvedNewUsersOnly = Boolean(newUsersOnly);
    if (resolvedNewUsersOnly) {
      await setVoucherNewUsersOnly(newVoucher.id, true, prisma);
    }

    return NextResponse.json({
      success: true,
      data: {
        ...newVoucher,
        durationMode: resolvedDurationMode,
        newUsersOnly: resolvedNewUsersOnly,
        ...(normalizedAppliesTo === "AI_CREDIT"
          ? { aiConfig: parseAiVoucherConfig(newVoucher.targetScopes) }
          : {}),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
