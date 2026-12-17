import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  formatVoucherScopesSummary,
  VOUCHER_SERVICE_TYPES,
  VoucherServiceType,
} from "@/lib/voucher-catalog";
import {
  assertNewUserVoucherEligibility,
  getVoucherDurationMode,
  getVoucherNewUsersOnly,
  normalizeVoucherCode,
  validateVoucherEligibility,
  VoucherValidationError,
} from "@/lib/vouchers";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN', 'USER'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const allowed = await checkRateLimit("USER_VOUCHER_CHECK", String(auth.userId), 20, 60);
    if (!allowed) {
      return NextResponse.json({ error: "Too many voucher attempts. Please wait a minute." }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    const cleanCode = normalizeVoucherCode(body?.code);
    if (!cleanCode) {
      return NextResponse.json({ error: "Voucher code is required" }, { status: 400 });
    }

    const rawService = typeof body?.serviceType === 'string' ? body.serviceType.trim().toUpperCase() : '';
    const validServices = new Set<string>(VOUCHER_SERVICE_TYPES);
    const serviceType: VoucherServiceType | null = validServices.has(rawService)
      ? (rawService as VoucherServiceType)
      : null;

    const planName = typeof body?.planName === 'string' ? body.planName.trim() : null;
    const baseMonthlyPrice = Math.max(0, Math.round(Number(body?.baseMonthlyPrice ?? body?.amount ?? 0) || 0));
    const baseHourlyRate = Math.max(0, Math.round(Number(body?.baseHourlyRate ?? 0) || 0));

    const voucher = await prisma.voucher.findUnique({ where: { code: cleanCode } });
    const usage = voucher
      ? await prisma.voucherUsage.findUnique({
          where: { userId_voucherId: { userId: auth.userId!, voucherId: voucher.id } },
        })
      : null;

    const computation = await validateVoucherEligibility({
      voucher,
      userId: auth.userId!,
      alreadyUsed: Boolean(usage),
      serviceType,
      planName,
      baseMonthlyPrice,
      baseHourlyRate,
    });

    if (voucher) {
      await assertNewUserVoucherEligibility(prisma, auth.userId!, voucher.id);
    }

    const [durationMode, newUsersOnly] = voucher
      ? await Promise.all([
          getVoucherDurationMode(voucher.id, prisma),
          getVoucherNewUsersOnly(voucher.id, prisma),
        ])
      : ["RECURRING" as const, false];

    return NextResponse.json({
      success: true,
      data: {
        code: voucher!.code,
        description: voucher!.description,
        targetSummary: formatVoucherScopesSummary(voucher!.targetScopes),
        durationMode,
        newUsersOnly,
        ...computation,
      },
    });
  } catch (err: any) {
    if (err instanceof VoucherValidationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: err.message || "Failed to validate voucher" }, { status: 500 });
  }
}
