import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { normalizeTargetScopes } from "@/lib/voucher-catalog";
import {
  deleteVoucherDurationMode,
  deleteVoucherNewUsersOnly,
  getVoucherDurationMode,
  getVoucherNewUsersOnly,
  normalizeVoucherDurationMode,
  parseAiVoucherConfig,
  serializeAiVoucherConfig,
  setVoucherDurationMode,
  setVoucherNewUsersOnly,
} from "@/lib/vouchers";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { id } = await params;
    const voucherId = parseInt(id, 10);
    if (isNaN(voucherId)) {
      return NextResponse.json({ error: "Invalid voucher ID" }, { status: 400 });
    }

    const existing = await prisma.voucher.findUnique({ where: { id: voucherId } });
    if (!existing) {
      return NextResponse.json({ error: "Voucher not found" }, { status: 404 });
    }

    const body = await req.json();
    const {
      code,
      description,
      discountType,
      discountPercent,
      discountAmount,
      appliesTo,
      targetScopes,
      minTopupAmount,
      maxBonusAmount,
      durationMode,
      newUsersOnly,
      maxUses,
      validUntil,
      isActive,
    } = body;

    const cleanCode = code !== undefined ? String(code).trim().toUpperCase() : existing.code;
    if (!/^[A-Z0-9_-]{2,40}$/.test(cleanCode)) {
      return NextResponse.json(
        { error: "Voucher code can only contain letters, numbers, hyphens, and underscores (2-40 characters)" },
        { status: 400 }
      );
    }

    if (cleanCode !== existing.code) {
      const dup = await prisma.voucher.findUnique({ where: { code: cleanCode } });
      if (dup && dup.id !== voucherId) {
        return NextResponse.json({ error: "Voucher code already exists" }, { status: 400 });
      }
    }

    const resolvedType =
      discountType !== undefined
        ? (String(discountType).toUpperCase() === "FIXED" ? "FIXED" : "PERCENTAGE")
        : existing.discountType;

    let resolvedPercent = existing.discountPercent;
    let resolvedAmount = existing.discountAmount;

    const resolvedAppliesTo =
      appliesTo !== undefined
        ? (String(appliesTo).toUpperCase() === "AI_CREDIT"
            ? "AI_CREDIT"
            : String(appliesTo).toUpperCase() === "ALL"
              ? "ALL"
              : "SERVICE")
        : existing.appliesTo;

    if (discountType !== undefined || discountPercent !== undefined || discountAmount !== undefined) {
      if (resolvedType === "PERCENTAGE") {
        resolvedPercent = parseInt(String(discountPercent ?? existing.discountPercent), 10);
        const maxPct = resolvedAppliesTo === "AI_CREDIT" ? 500 : 100;
        if (isNaN(resolvedPercent) || resolvedPercent < 1 || resolvedPercent > maxPct) {
          return NextResponse.json(
            { error: `Percentage ${resolvedAppliesTo === "AI_CREDIT" ? "bonus" : "discount"} must be between 1 and ${maxPct}` },
            { status: 400 }
          );
        }
        resolvedAmount = 0;
      } else {
        resolvedAmount = parseInt(String(discountAmount ?? existing.discountAmount), 10);
        if (isNaN(resolvedAmount) || resolvedAmount < 1) {
          return NextResponse.json(
            { error: `Fixed ${resolvedAppliesTo === "AI_CREDIT" ? "bonus" : "discount"} amount (Rp) must be greater than 0` },
            { status: 400 }
          );
        }
        resolvedPercent = 0;
      }
    }

    let resolvedScopes = existing.targetScopes;
    if (resolvedAppliesTo === "AI_CREDIT") {
      if (minTopupAmount !== undefined || maxBonusAmount !== undefined) {
        const prevCfg = parseAiVoucherConfig(existing.targetScopes);
        resolvedScopes = serializeAiVoucherConfig({
          minTopupAmount: minTopupAmount !== undefined ? minTopupAmount : prevCfg.minTopupAmount,
          maxBonusAmount: maxBonusAmount !== undefined ? maxBonusAmount : prevCfg.maxBonusAmount,
        });
      }
    } else if (targetScopes !== undefined) {
      const normalizedScopes = normalizeTargetScopes(targetScopes);
      resolvedScopes = normalizedScopes.length > 0 ? JSON.stringify(normalizedScopes) : null;
    }

    const updatedVoucher = await prisma.voucher.update({
      where: { id: voucherId },
      data: {
        code: cleanCode,
        description: description !== undefined ? (description || null) : existing.description,
        discountType: resolvedType,
        discountPercent: resolvedPercent,
        discountAmount: resolvedAmount,
        appliesTo: resolvedAppliesTo,
        targetScopes: resolvedScopes,
        maxUses: maxUses !== undefined ? Math.max(0, parseInt(String(maxUses), 10) || 0) : existing.maxUses,
        validUntil: validUntil !== undefined ? (validUntil ? new Date(validUntil) : null) : existing.validUntil,
        isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      }
    });

    const resolvedDurationMode =
      resolvedAppliesTo === "AI_CREDIT"
        ? "RECURRING"
        : durationMode !== undefined
          ? await setVoucherDurationMode(voucherId, normalizeVoucherDurationMode(durationMode), prisma)
          : await getVoucherDurationMode(voucherId, prisma);

    const resolvedNewUsersOnly =
      newUsersOnly !== undefined
        ? await setVoucherNewUsersOnly(voucherId, Boolean(newUsersOnly), prisma)
        : await getVoucherNewUsersOnly(voucherId, prisma);

    return NextResponse.json({
      success: true,
      data: {
        ...updatedVoucher,
        durationMode: resolvedDurationMode,
        newUsersOnly: resolvedNewUsersOnly,
        ...(resolvedAppliesTo === "AI_CREDIT"
          ? { aiConfig: parseAiVoucherConfig(updatedVoucher.targetScopes) }
          : {}),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { id } = await params;
    const voucherId = parseInt(id, 10);
    if (isNaN(voucherId)) {
      return NextResponse.json({ error: "Invalid voucher ID" }, { status: 400 });
    }

    await prisma.voucher.delete({ where: { id: voucherId } });
    await deleteVoucherDurationMode(voucherId, prisma).catch(() => {});
    await deleteVoucherNewUsersOnly(voucherId, prisma).catch(() => {});

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
