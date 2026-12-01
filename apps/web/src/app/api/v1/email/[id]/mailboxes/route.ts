import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey, emailApiError, parseEmailServiceId } from "@/lib/email-api";
import { decryptDeterministic, encryptDeterministic } from "@/lib/encryption";
import { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, provisionMailboxOnNode } from "@/lib/kumo-mail";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_MAILBOX_LIST", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
    include: {
      mailboxes: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          domainId: true,
          localPart: true,
          email: true,
          quotaMb: true,
          isActive: true,
          isSuspended: true,
          createdAt: true,
        },
      },
    },
  });
  if (!service) return emailApiError("Email service not found", 404);

  return NextResponse.json({ success: true, data: service.mailboxes });
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_MAILBOX_CREATE", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const body = await req.json().catch(() => null);
  const domainId = Number(body?.domainId);
  const localPart = typeof body?.localPart === "string" ? body.localPart.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!Number.isFinite(domainId)) {
    return emailApiError("Valid domainId is required.", 400);
  }
  if (!/^[a-z0-9._-]{1,64}$/.test(localPart)) {
    return emailApiError("Invalid mailbox username (use a-z, 0-9, dot, hyphen, underscore).", 400);
  }
  if (password.length < 8 || password.length > 128) {
    return emailApiError("Password must be 8-128 characters.", 400);
  }

  let createdEmail: string | null = null;
  try {
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 2000000})`;

      const service = await tx.emailService.findFirst({
        where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
        include: { mailboxes: true },
      });
      if (!service) throw Object.assign(new Error("Email service not found"), { status: 404 });
      if (service.status !== "RUNNING") {
        throw Object.assign(new Error("Service must be RUNNING to create mailboxes."), { status: 403 });
      }
      if (service.mailboxes.length >= service.maxMailboxes) {
        throw Object.assign(
          new Error(`Mailbox limit reached (${service.maxMailboxes} max for ${service.planName}).`),
          { status: 400 }
        );
      }

      const plan = await tx.plan.findFirst({
        where: { name: service.planName, service: "EMAIL_SMTP" },
        select: { limits: true },
      });
      let planStorageMb = service.storageGb * 1024;
      if (plan?.limits) {
        try {
          const parsed = JSON.parse(plan.limits);
          if (Number(parsed.storageMb) > 0) planStorageMb = Number(parsed.storageMb);
        } catch {}
      }

      const usedQuotaMb = service.mailboxes.reduce((sum, m) => sum + (m.quotaMb || 0), 0);
      let remainingQuotaMb = Math.max(0, planStorageMb - usedQuotaMb);

      let quotaMb: number;
      if (remainingQuotaMb >= 50 && service.mailboxes.length === 0) {
        quotaMb = planStorageMb;
      } else if (remainingQuotaMb >= Math.max(50, Math.floor(planStorageMb / Math.max(1, service.maxMailboxes)))) {
        quotaMb = remainingQuotaMb;
      } else {
        const newTotalCount = service.mailboxes.length + 1;
        const equalShareMb = Math.floor(planStorageMb / newTotalCount);
        if (equalShareMb < 50) {
          throw Object.assign(
            new Error(`Total storage quota (${planStorageMb} MB) is insufficient for ${newTotalCount} mailboxes.`),
            { status: 400 }
          );
        }
        for (const existingMb of service.mailboxes) {
          if ((existingMb.quotaMb || 0) > equalShareMb) {
            const existingPass = decryptDeterministic(existingMb.passwordEnc) || existingMb.passwordEnc;
            await provisionMailboxOnNode({
              email: existingMb.email,
              password: existingPass,
              quotaMb: equalShareMb,
            });
            await tx.emailMailbox.update({
              where: { id: existingMb.id },
              data: { quotaMb: equalShareMb },
            });
          }
        }
        const newUsedQuotaMb = service.mailboxes.reduce(
          (sum, m) => sum + Math.min(m.quotaMb || 0, equalShareMb),
          0
        );
        remainingQuotaMb = Math.max(0, planStorageMb - newUsedQuotaMb);
        quotaMb = Math.min(equalShareMb, remainingQuotaMb);
        if (quotaMb < 50) {
          throw Object.assign(new Error("Total storage quota is fully allocated."), { status: 400 });
        }
      }

      const dom = await tx.emailDomain.findFirst({
        where: {
          id: domainId,
          OR: [{ serviceId, userId: user.id }, { domain: DEFAULT_SHARED_MAIL_DOMAIN }],
        },
      });
      if (!dom) throw Object.assign(new Error("Domain not found"), { status: 404 });

      const email = `${localPart}@${dom.domain}`;
      const exists = await tx.emailMailbox.findUnique({ where: { email } });
      if (exists) {
        throw Object.assign(new Error("Mailbox address already exists."), { status: 409 });
      }

      await provisionMailboxOnNode({ email, password, quotaMb });
      createdEmail = email;

      return tx.emailMailbox.create({
        data: {
          serviceId,
          domainId: dom.id,
          userId: user.id,
          localPart,
          email,
          passwordEnc: encryptDeterministic(password),
          quotaMb,
          isActive: true,
          isSuspended: false,
        },
        select: {
          id: true,
          domainId: true,
          localPart: true,
          email: true,
          quotaMb: true,
          isActive: true,
          isSuspended: true,
          createdAt: true,
        },
      });
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err: any) {
    if (createdEmail) {
      await deleteMailboxOnNode(createdEmail).catch(() => {});
    }
    return emailApiError(err?.message || "Failed to create mailbox", err?.status || 500);
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_MAILBOX_PATCH", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const body = await req.json().catch(() => null);
  const mailboxId = Number(body?.mailboxId);
  const newPassword = typeof body?.password === "string" ? body.password : "";

  if (!Number.isFinite(mailboxId)) return emailApiError("Valid mailboxId is required.", 400);
  if (newPassword.length < 8 || newPassword.length > 128) {
    return emailApiError("Password must be 8-128 characters.", 400);
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) return emailApiError("Mailbox not found", 404);
  if (mb.service.status !== "RUNNING") {
    return emailApiError("Service must be RUNNING to change mailbox password", 403);
  }

  try {
    await provisionMailboxOnNode({ email: mb.email, password: newPassword, quotaMb: mb.quotaMb });
    await prisma.emailMailbox.update({
      where: { id: mb.id },
      data: { passwordEnc: encryptDeterministic(newPassword) },
    });
    return NextResponse.json({ success: true, message: `Password for ${mb.email} updated.` });
  } catch (err: any) {
    return emailApiError(err?.message || "Failed to update mailbox password", 500);
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_MAILBOX_DEL", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  const body = await req.json().catch(() => null);
  const mailboxId = Number(req.nextUrl.searchParams.get("mailboxId") ?? body?.mailboxId);
  if (!serviceId || !Number.isFinite(mailboxId)) {
    return emailApiError("Valid service ID and mailboxId are required", 400);
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) return emailApiError("Mailbox not found", 404);
  if (mb.service.status !== "RUNNING") {
    return emailApiError(`Email service is ${mb.service.status}. Must be RUNNING.`, 403);
  }

  await deleteMailboxOnNode(mb.email).catch(() => {});
  await prisma.emailMailbox.delete({ where: { id: mb.id } });
  return NextResponse.json({ success: true, message: `Mailbox '${mb.email}' deleted.` });
}
