import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey, emailApiError, parseEmailServiceId } from "@/lib/email-api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_LOGS", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
    select: { id: true, name: true },
  });
  if (!service) return emailApiError("Email service not found", 404);

  const limitParam = Number(req.nextUrl.searchParams.get("limit") || 50);
  const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 50;

  const logs = await prisma.emailDeliveryLog.findMany({
    where: { serviceId: service.id, userId: user.id },
    orderBy: { eventTime: "desc" },
    take: limit,
    select: {
      id: true,
      eventId: true,
      type: true,
      sender: true,
      recipient: true,
      code: true,
      message: true,
      eventTime: true,
    },
  });

  return NextResponse.json({ success: true, data: logs });
}
