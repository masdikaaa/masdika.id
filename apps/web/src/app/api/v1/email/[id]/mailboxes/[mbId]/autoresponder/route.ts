import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey, emailApiError, parseEmailServiceId } from "@/lib/email-api";
import { setMailboxAutoresponderOnNode } from "@/lib/kumo-mail";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string; mbId: string }> }
) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_AUTORESPONDER_GET", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id, mbId } = await props.params;
  const serviceId = parseEmailServiceId(id);
  const mailboxId = parseEmailServiceId(mbId);
  if (!serviceId || !mailboxId) return emailApiError("Invalid service or mailbox ID", 400);

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) return emailApiError("Mailbox not found", 404);
  if (mb.service.status === "SUSPENDED" || mb.service.status === "TERMINATED") {
    return emailApiError(`Email service is ${mb.service.status}. Autoresponder unavailable.`, 403);
  }

  return NextResponse.json({
    success: true,
    email: mb.email,
    autoresponder: {
      enabled: mb.autoresponderEnabled,
      subject: mb.autoresponderSubject || "",
      body: mb.autoresponderBody || "",
      startDate: mb.autoresponderStartDate ? mb.autoresponderStartDate.toISOString() : null,
      endDate: mb.autoresponderEndDate ? mb.autoresponderEndDate.toISOString() : null,
    },
  });
}

export async function PUT(
  req: NextRequest,
  props: { params: Promise<{ id: string; mbId: string }> }
) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_AUTORESPONDER_PUT", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id, mbId } = await props.params;
  const serviceId = parseEmailServiceId(id);
  const mailboxId = parseEmailServiceId(mbId);
  if (!serviceId || !mailboxId) return emailApiError("Invalid service or mailbox ID", 400);

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) return emailApiError("Mailbox not found", 404);
  if (mb.service.status !== "RUNNING") {
    return emailApiError("Email service must be RUNNING to update autoresponder.", 403);
  }

  const body = await req.json().catch(() => null);
  const enabled = Boolean(body?.enabled);
  const subject = typeof body?.subject === "string" ? body.subject.trim().slice(0, 200) : "";
  const messageBody = typeof body?.body === "string" ? body.body.trim().slice(0, 5000) : "";

  let startDate: Date | null = null;
  let endDate: Date | null = null;
  if (body?.startDate) {
    const parsedStart = new Date(body.startDate);
    if (!Number.isNaN(parsedStart.getTime())) startDate = parsedStart;
  }
  if (body?.endDate) {
    const parsedEnd = new Date(body.endDate);
    if (!Number.isNaN(parsedEnd.getTime())) endDate = parsedEnd;
  }
  if (startDate && endDate && startDate.getTime() >= endDate.getTime()) {
    return emailApiError("Start date must be before end date.", 400);
  }

  const updated = await prisma.emailMailbox.update({
    where: { id: mb.id },
    data: {
      autoresponderEnabled: enabled,
      autoresponderSubject: subject || null,
      autoresponderBody: messageBody || null,
      autoresponderStartDate: startDate,
      autoresponderEndDate: endDate,
    },
  });

  await setMailboxAutoresponderOnNode(mb.email, {
    enabled,
    subject,
    body: messageBody,
    startDate: startDate ? startDate.toISOString() : null,
    endDate: endDate ? endDate.toISOString() : null,
  }).catch(() => {});

  return NextResponse.json({
    success: true,
    autoresponder: {
      enabled: updated.autoresponderEnabled,
      subject: updated.autoresponderSubject || "",
      body: updated.autoresponderBody || "",
      startDate: updated.autoresponderStartDate ? updated.autoresponderStartDate.toISOString() : null,
      endDate: updated.autoresponderEndDate ? updated.autoresponderEndDate.toISOString() : null,
    },
  });
}
