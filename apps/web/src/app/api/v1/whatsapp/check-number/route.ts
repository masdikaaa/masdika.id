import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateWaApiKey, waApiError } from "@/lib/whatsapp-api";
import { checkWaNumberOnNode } from "@/lib/wa-gateway";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: "WA_API_CHECK", max: 60, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return waApiError("Invalid JSON payload", 400);
  }

  const sess = await prisma.whatsAppSession.findFirst({
    where: {
      userId: user.id,
      status: "CONNECTED",
      ...(body.sessionId ? { id: Number(body.sessionId) } : {}),
      service: { status: "RUNNING" },
    },
    orderBy: { createdAt: "asc" },
  });

  if (!sess) {
    return waApiError("No connected WhatsApp device found.", 404);
  }

  try {
    const res = await checkWaNumberOnNode(sess.sessionKey, {
      phone: body.phone ? String(body.phone) : undefined,
      phones: Array.isArray(body.phones) ? body.phones.map(String) : undefined,
    });
    return NextResponse.json(res);
  } catch (err: any) {
    return waApiError(err?.message || "Failed to check WhatsApp number", 502);
  }
}
