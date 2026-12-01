import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateWaApiKey, waApiError } from "@/lib/whatsapp-api";
import { checkRateLimit } from "@/lib/rate-limit";
import { buildBrandedOtpText, sendWaMessageOnNode } from "@/lib/wa-gateway";
import { readWhatsAppBannerFromRustFS } from "@/lib/rustfs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: "WA_API_SEND", max: 60, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return waApiError("Invalid JSON payload", 400);
  }

  const to = typeof body.to === "string" ? body.to.trim() : "";
  if (!to) {
    return waApiError("Recipient phone number ('to') is required.", 400);
  }

  const serviceIdFilter =
    body.serviceId !== undefined && body.serviceId !== null ? Number(body.serviceId) : undefined;
  const sessionIdFilter =
    body.sessionId !== undefined && body.sessionId !== null ? Number(body.sessionId) : undefined;

  const sess = await prisma.whatsAppSession.findFirst({
    where: {
      userId: user.id,
      ...(sessionIdFilter ? { id: sessionIdFilter } : { status: "CONNECTED" }),
      ...(serviceIdFilter ? { serviceId: serviceIdFilter } : {}),
      service: { status: "RUNNING" },
    },
    include: { service: true },
    orderBy: { createdAt: "asc" },
  });

  if (!sess) {
    return waApiError("No active connected WhatsApp device found under your account.", 404);
  }

  const dailyLimit = Math.max(1, Number(sess.service.dailySendLimit) || 300);
  const withinDaily = await checkRateLimit("WA_DAILY_SEND", `svc:${sess.serviceId}`, dailyLimit, 86400);
  if (!withinDaily) {
    return waApiError(
      `Daily send limit (${dailyLimit}/day for ${sess.service.planName}) reached.`,
      429
    );
  }

  const otpCode = body.otpCode !== undefined && body.otpCode !== null ? String(body.otpCode).trim() : "";
  const isOtpMode = Boolean(otpCode);
  const finalText = isOtpMode
    ? buildBrandedOtpText({
        otpCode,
        brandName: body.brandName ?? sess.service.defaultBrandName,
        footerText: body.footerText ?? sess.service.defaultFooterText,
        customMessage: typeof body.message === "string" ? body.message : undefined,
      })
    : String(body.message || body.text || "");

  if (!finalText && !body.mediaUrl && !body.mediaBase64 && !body.location && !body.contact) {
    return waApiError("Provide 'otpCode', 'message', 'mediaUrl', 'location', or 'contact'.", 400);
  }

  let mediaOrBanner =
    body.mediaBase64 ||
    body.mediaUrl ||
    (isOtpMode && body.useDefaultBanner !== false ? sess.service.defaultBannerUrl : undefined);
  if (typeof mediaOrBanner === "string" && mediaOrBanner.startsWith("rustfs://")) {
    const file = await readWhatsAppBannerFromRustFS(mediaOrBanner.replace(/^rustfs:\/\//, ""));
    mediaOrBanner = file ? `data:${file.contentType};base64,${file.buffer.toString("base64")}` : undefined;
  }
  const isDataUri = typeof mediaOrBanner === "string" && mediaOrBanner.startsWith("data:");

  try {
    const res = await sendWaMessageOnNode(sess.sessionKey, {
      to,
      text: finalText,
      caption: finalText,
      ...(isDataUri ? { mediaBase64: mediaOrBanner } : mediaOrBanner ? { mediaUrl: mediaOrBanner } : {}),
      mimeType: typeof body.mimeType === "string" ? body.mimeType : undefined,
      filename: typeof body.filename === "string" ? body.filename : undefined,
      location: body.location || undefined,
      contact: body.contact || undefined,
      simulateTyping: body.simulateTyping !== undefined ? Boolean(body.simulateTyping) : sess.simulateTyping,
    });

    await prisma.whatsAppDeliveryLog.create({
      data: {
        serviceId: sess.serviceId,
        sessionId: sess.id,
        userId: user.id,
        recipient: to,
        messageType: isOtpMode ? "OTP" : body.location ? "LOCATION" : body.contact ? "CONTACT" : mediaOrBanner ? "IMAGE" : "TEXT",
        status: "SENT",
        messageId: res.data?.messageId || null,
        preview: finalText.slice(0, 300),
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        serviceId: sess.serviceId,
        sessionId: sess.id,
        messageId: res.data?.messageId || null,
        to: res.data?.to || to,
        status: "SENT",
      },
    });
  } catch (err: any) {
    await prisma.whatsAppDeliveryLog
      .create({
        data: {
          serviceId: sess.serviceId,
          sessionId: sess.id,
          userId: user.id,
          recipient: to,
          messageType: isOtpMode ? "OTP" : "TEXT",
          status: "FAILED",
          preview: finalText.slice(0, 300),
          error: err?.message || "Send failed",
        },
      })
      .catch(() => {});
    return waApiError(err?.message || "Failed to send WhatsApp message", 502);
  }
}
