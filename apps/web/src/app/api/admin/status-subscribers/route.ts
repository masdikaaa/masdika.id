import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ["ADMIN"] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const subscribers = await prisma.statusSubscriber.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        isActive: true,
        lastNotifiedAt: true,
        createdAt: true,
      },
    });
    return NextResponse.json(subscribers);
  } catch (error) {
    console.error("[AdminStatusSubscribers] GET failed:", error);
    return NextResponse.json({ error: "Failed to fetch status subscribers" }, { status: 500 });
  }
}
