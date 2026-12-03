import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey, emailApiError } from "@/lib/email-api";
import { checkRateLimit } from "@/lib/rate-limit";
import { DEFAULT_SHARED_MAIL_DOMAIN, sendMailViaNode } from "@/lib/kumo-mail";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const cleanHeader = (v: string) => v.replace(/[\r\n]+/g, " ").trim();

const parseAddrList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map((x) => cleanHeader(String(x))).filter(Boolean)
    : String(v || "")
        .split(",")
        .map((x) => cleanHeader(x))
        .filter(Boolean);

export async function POST(req: NextRequest) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_SEND", max: 60, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return emailApiError("Invalid JSON payload", 400);
  }

  const fromEmail = typeof body.from === "string" ? body.from.trim().toLowerCase() : "";
  if (!fromEmail || !fromEmail.includes("@")) {
    return emailApiError("Valid 'from' mailbox email address is required.", 400);
  }

  const serviceIdFilter =
    body.serviceId !== undefined && body.serviceId !== null ? Number(body.serviceId) : undefined;
  if (serviceIdFilter !== undefined && (!Number.isInteger(serviceIdFilter) || serviceIdFilter <= 0)) {
    return emailApiError("Invalid serviceId", 400);
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: {
      email: fromEmail,
      userId: user.id,
      ...(serviceIdFilter ? { serviceId: serviceIdFilter } : {}),
    },
    include: { service: true, domain: true },
  });

  if (!mb) {
    return emailApiError(`Mailbox '${fromEmail}' not found under your account.`, 404);
  }
  if (mb.isSuspended || mb.service.status !== "RUNNING") {
    return emailApiError(
      `Email service '${mb.service.name}' is ${mb.service.status}. Sending is disabled.`,
      403
    );
  }
  if (mb.domain.domain !== DEFAULT_SHARED_MAIL_DOMAIN && !mb.domain.dnsVerified) {
    return emailApiError(
      `Domain '${mb.domain.domain}' DNS (MX, SPF, DKIM, DMARC) is not verified yet. Verify DNS before sending to protect deliverability.`,
      403
    );
  }

  const to = parseAddrList(body.to);
  const cc = parseAddrList(body.cc);
  const bcc = parseAddrList(body.bcc);
  const totalRecipients = to.length + cc.length + bcc.length;

  if (totalRecipients === 0) {
    return emailApiError("At least one recipient ('to') is required.", 400);
  }
  if (totalRecipients > 50) {
    return emailApiError("Maximum 50 recipients per email.", 400);
  }

  const subject = cleanHeader(String(body.subject || "(No Subject)"));
  const text = body.text ? String(body.text) : undefined;
  const html = body.html ? String(body.html) : undefined;
  if (!text && !html) {
    return emailApiError("Either 'text' or 'html' content is required.", 400);
  }

  const fromName = body.fromName ? cleanHeader(String(body.fromName)).slice(0, 100) : undefined;
  const replyTo = body.replyTo ? cleanHeader(String(body.replyTo)) : undefined;
  const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (rawAttachments.length > 10) {
    return emailApiError("Maximum 10 attachments per email.", 400);
  }

  let totalAttBytes = 0;
  const attachments = rawAttachments.map((a: any) => {
    const b64 = String(a?.contentBase64 || "");
    totalAttBytes += Math.floor((b64.length * 3) / 4);
    return {
      filename: cleanHeader(String(a?.filename || "attachment.bin")).slice(0, 180),
      contentType: cleanHeader(String(a?.contentType || "application/octet-stream")).slice(0, 120),
      contentBase64: b64,
    };
  });
  if (totalAttBytes > 25 * 1024 * 1024) {
    return emailApiError("Total attachments exceed 25 MB limit.", 400);
  }

  const dailyLimit = Math.max(1, Number(mb.service.dailySendLimit) || 300);
  const withinDailyLimit = await checkRateLimit("EMAIL_DAILY_SEND", `svc:${mb.serviceId}`, dailyLimit, 86400);
  if (!withinDailyLimit) {
    return emailApiError(
      `Daily send limit (${dailyLimit}/day for ${mb.service.planName}) reached.`,
      429
    );
  }

  try {
    const res = await sendMailViaNode({
      from: mb.email,
      fromName,
      to,
      cc,
      bcc,
      subject,
      text,
      html,
      replyTo,
      attachments,
      authUser: mb.email,
    });

    return NextResponse.json({
      success: true,
      data: {
        serviceId: mb.serviceId,
        from: mb.email,
        status: res.status,
        messageId: res.messageId || null,
      },
    });
  } catch (err: any) {
    return emailApiError(err?.message || "Failed to send email via SMTP relay", 500);
  }
}
