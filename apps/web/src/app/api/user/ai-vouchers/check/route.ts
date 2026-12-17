import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-ip";
import {
  assertNewUserVoucherEligibility,
  getVoucherNewUsersOnly,
  normalizeVoucherCode,
  validateAiVoucherEligibility,
  VoucherValidationError,
} from "@/lib/vouchers";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const user = auth.user!;

    const ip = getClientIp(req);
    const allowed = await checkRateLimit("USER_AI_VOUCHER_CHECK", `${user.id}:${ip}`, 20, 60);
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many voucher validation attempts. Please wait a moment." },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const cleanCode = normalizeVoucherCode(body.code);
    if (!cleanCode) {
      return NextResponse.json({ error: "Voucher code is required." }, { status: 400 });
    }

    const topupAmount = Math.max(0, Math.floor(Number(body.amount) || 0));
    if (topupAmount < 10000) {
      return NextResponse.json(
        { error: "Minimum AI Credit top-up is Rp 10.000." },
        { status: 400 }
      );
    }

    const voucher = await prisma.voucher.findUnique({ where: { code: cleanCode } });
    const existingUsage = voucher
      ? await prisma.voucherUsage.findUnique({
          where: { userId_voucherId: { userId: user.id, voucherId: voucher.id } },
        })
      : null;

    const bonus = await validateAiVoucherEligibility({
      voucher,
      alreadyUsed: Boolean(existingUsage),
      topupAmount,
    });

    if (voucher) {
      await assertNewUserVoucherEligibility(prisma, user.id, voucher.id);
    }

    const newUsersOnly = voucher ? await getVoucherNewUsersOnly(voucher.id, prisma) : false;

    return NextResponse.json({
      valid: true,
      data: {
        voucherCode: voucher!.code,
        description: voucher!.description || null,
        newUsersOnly,
        ...bonus,
      },
    });
  } catch (err: any) {
    if (err instanceof VoucherValidationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: err?.message || "Failed to validate AI voucher." }, { status: 500 });
  }
}
