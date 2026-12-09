import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const promos = await prisma.promo.findMany({
      orderBy: { createdAt: "desc" }
    });

    return NextResponse.json({ success: true, data: promos });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { title, description, image, link, isActive, isReward, promoType, minTopupAmount, rewardAmount, maxClaims, validUntil } = await req.json();

    if (!title || !description) {
      return NextResponse.json({ success: false, error: "Title and description are required" }, { status: 400 });
    }

    const normalizedType = promoType === "TOPUP_BONUS" ? "TOPUP_BONUS" : "CLAIMABLE";
    const parsedReward = Math.max(0, parseInt(rewardAmount) || 0);
    const parsedMinTopup = normalizedType === "TOPUP_BONUS" ? Math.max(0, parseInt(minTopupAmount) || 0) : 0;
    const parsedMaxClaims = Math.max(0, parseInt(maxClaims) || 0);
    const effectiveIsReward = normalizedType === "TOPUP_BONUS" ? true : Boolean(isReward);

    if (normalizedType === "TOPUP_BONUS" && (parsedMinTopup <= 0 || parsedReward <= 0)) {
      return NextResponse.json(
        { success: false, error: "Minimum top-up amount and bonus reward must be greater than 0" },
        { status: 400 }
      );
    }

    const newPromo = await prisma.promo.create({
      data: {
        title,
        description,
        image: image || null,
        link: link || null,
        isActive: isActive !== undefined ? isActive : true,
        isReward: effectiveIsReward,
        promoType: normalizedType,
        minTopupAmount: parsedMinTopup,
        rewardAmount: parsedReward,
        maxClaims: parsedMaxClaims,
        validUntil: validUntil ? new Date(validUntil) : null,
      }
    });

    return NextResponse.json({ success: true, data: newPromo });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
