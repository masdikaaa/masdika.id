import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateWaApiKey } from "@/lib/whatsapp-api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: "WA_API_LIST", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const services = await prisma.whatsAppService.findMany({
    where: { userId: user.id, status: { not: "TERMINATED" } },
    select: {
      id: true,
      name: true,
      planName: true,
      status: true,
      maxDevices: true,
      dailySendLimit: true,
      defaultBrandName: true,
      sessions: {
        select: {
          id: true,
          label: true,
          phone: true,
          pushName: true,
          status: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ success: true, services });
}
