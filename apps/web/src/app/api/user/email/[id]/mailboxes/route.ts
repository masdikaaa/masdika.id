import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, provisionMailboxOnNode } from '@/lib/kumo-mail';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const mailboxId = Number(req.nextUrl.searchParams.get('mailboxId'));
  if (!Number.isFinite(serviceId) || !Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Invalid service or mailbox ID' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });
  if (mb.service.status !== 'RUNNING') {
    return NextResponse.json({ error: `Email service is ${mb.service.status}. It must be RUNNING to view mailbox credentials.` }, { status: 403 });
  }

  const password = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;
  return NextResponse.json({ success: true, email: mb.email, password });
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const domainId = Number(body?.domainId);
  const localPart = typeof body?.localPart === 'string' ? body.localPart.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const hasExplicitQuota = body?.quotaMb !== undefined && body?.quotaMb !== null && body?.quotaMb !== '';
  const requestedQuotaMb = hasExplicitQuota ? Number(body?.quotaMb) : null;

  if (!Number.isFinite(domainId)) {
    return NextResponse.json({ error: 'Valid domainId is required.' }, { status: 400 });
  }
  if (!/^[a-z0-9._-]{1,64}$/.test(localPart)) {
    return NextResponse.json({ error: 'Invalid mailbox username (use a-z, 0-9, dot, hyphen, underscore).' }, { status: 400 });
  }
  if (password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: 'Password must be 8-128 characters.' }, { status: 400 });
  }
  if (hasExplicitQuota && (!Number.isFinite(requestedQuotaMb) || (requestedQuotaMb as number) < 50)) {
    return NextResponse.json({ error: 'Mailbox quota must be at least 50 MB.' }, { status: 400 });
  }

  let createdEmail: string | null = null;
  try {
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 2000000})`;

      const service = await tx.emailService.findFirst({
        where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
        include: { mailboxes: true },
      });
      if (!service) throw Object.assign(new Error('Email service not found'), { status: 404 });
      if (service.status !== 'RUNNING') {
        throw Object.assign(new Error('Service must be RUNNING to create mailboxes.'), { status: 403 });
      }
      if (service.mailboxes.length >= service.maxMailboxes) {
        throw Object.assign(
          new Error(`Mailbox limit reached (${service.maxMailboxes} max for ${service.planName}).`),
          { status: 400 }
        );
      }

      // Resolve exact plan storageMb (e.g. Mail Nano 500 MB = 500 MB) and enforce total quota across all mailboxes
      const plan = await tx.plan.findFirst({
        where: { name: service.planName, service: 'EMAIL_SMTP' },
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
      if (requestedQuotaMb !== null) {
        quotaMb = Math.floor(requestedQuotaMb);
        if (remainingQuotaMb < 50 || quotaMb > remainingQuotaMb) {
          throw Object.assign(
            new Error(`Requested quota (${quotaMb} MB) exceeds remaining plan storage (${remainingQuotaMb} MB). Edit existing mailbox quotas first to free up space.`),
            { status: 400 }
          );
        }
      } else if (remainingQuotaMb >= 50 && service.mailboxes.length === 0) {
        // First mailbox gets the full plan storage by default (e.g., 500 MB on a 500 MB plan)
        quotaMb = planStorageMb;
      } else if (remainingQuotaMb >= Math.max(50, Math.floor(planStorageMb / Math.max(1, service.maxMailboxes)))) {
        // Enough unallocated space left: give equal share or remaining
        quotaMb = remainingQuotaMb;
      } else {
        // Auto-rebalance existing mailboxes equally so new mailbox fits within planStorageMb
        const newTotalCount = service.mailboxes.length + 1;
        const equalShareMb = Math.floor(planStorageMb / newTotalCount);
        if (equalShareMb < 50) {
          throw Object.assign(
            new Error(`Total storage quota (${planStorageMb} MB) for ${service.planName} is insufficient to split across ${newTotalCount} mailboxes (minimum 50 MB each).`),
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
          throw Object.assign(
            new Error(`Total storage quota (${planStorageMb} MB) for ${service.planName} is fully allocated.`),
            { status: 400 }
          );
        }
      }

      const dom = await tx.emailDomain.findFirst({
        where: {
          id: domainId,
          OR: [
            { serviceId, userId: user.id },
            { domain: DEFAULT_SHARED_MAIL_DOMAIN },
          ],
        },
      });
      if (!dom) throw Object.assign(new Error('Domain not found'), { status: 404 });

      const email = `${localPart}@${dom.domain}`;
      const exists = await tx.emailMailbox.findUnique({ where: { email } });
      if (exists) {
        throw Object.assign(new Error('Mailbox address already exists.'), { status: 409 });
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
    const status = err?.status || 500;
    return NextResponse.json({ error: err?.message || 'Failed to create mailbox' }, { status });
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const mailboxId = Number(req.nextUrl.searchParams.get('mailboxId'));
  if (!Number.isFinite(serviceId) || !Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Invalid service or mailbox ID' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });
  if (mb.service.status !== 'RUNNING') {
    return NextResponse.json({ error: `Email service is ${mb.service.status}. It must be RUNNING to delete mailboxes.` }, { status: 403 });
  }

  await deleteMailboxOnNode(mb.email).catch(() => {});
  await prisma.emailMailbox.delete({ where: { id: mb.id } });

  return NextResponse.json({ success: true });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const mailboxId = Number(body?.mailboxId);
  const hasPasswordUpdate = typeof body?.password === 'string' && body.password.length > 0;
  const newPassword = hasPasswordUpdate ? body.password : '';
  const hasQuotaUpdate = body?.quotaMb !== undefined && body?.quotaMb !== null && body?.quotaMb !== '';
  const newQuotaMb = hasQuotaUpdate ? Math.floor(Number(body.quotaMb)) : null;

  if (!Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Valid mailboxId is required.' }, { status: 400 });
  }
  if (!hasPasswordUpdate && !hasQuotaUpdate) {
    return NextResponse.json({ error: 'Provide a new password or quotaMb to update.' }, { status: 400 });
  }
  if (hasPasswordUpdate && (newPassword.length < 8 || newPassword.length > 128)) {
    return NextResponse.json({ error: 'Password must be between 8 and 128 characters.' }, { status: 400 });
  }
  if (hasQuotaUpdate && (!Number.isFinite(newQuotaMb) || (newQuotaMb as number) < 50)) {
    return NextResponse.json({ error: 'Mailbox quota must be at least 50 MB.' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: {
      service: {
        select: {
          status: true,
          planName: true,
          storageGb: true,
          mailboxes: { select: { id: true, quotaMb: true } },
        },
      },
    },
  });
  if (!mb) {
    return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });
  }
  if (mb.service.status !== 'RUNNING') {
    return NextResponse.json({ error: 'Service must be RUNNING to update mailbox settings' }, { status: 403 });
  }

  let finalQuotaMb = mb.quotaMb;
  if (hasQuotaUpdate && newQuotaMb !== null) {
    const plan = await prisma.plan.findFirst({
      where: { name: mb.service.planName, service: 'EMAIL_SMTP' },
      select: { limits: true },
    });
    let planStorageMb = mb.service.storageGb * 1024;
    if (plan?.limits) {
      try {
        const parsed = JSON.parse(plan.limits);
        if (Number(parsed.storageMb) > 0) planStorageMb = Number(parsed.storageMb);
      } catch {}
    }
    const otherUsedMb = mb.service.mailboxes
      .filter((m) => m.id !== mb.id)
      .reduce((sum, m) => sum + (m.quotaMb || 0), 0);
    const maxAllowedMb = Math.max(0, planStorageMb - otherUsedMb);
    if (newQuotaMb > maxAllowedMb) {
      return NextResponse.json(
        { error: `Requested quota (${newQuotaMb} MB) exceeds remaining plan storage (${maxAllowedMb} MB available).` },
        { status: 400 }
      );
    }
    finalQuotaMb = newQuotaMb;
  }

  const finalPassword = hasPasswordUpdate
    ? newPassword
    : decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;

  try {
    // Re-provision / update password & quota on physical node (KumoMTA & Dovecot)
    await provisionMailboxOnNode({
      email: mb.email,
      password: finalPassword,
      quotaMb: finalQuotaMb,
    });

    await prisma.emailMailbox.update({
      where: { id: mb.id },
      data: {
        ...(hasPasswordUpdate ? { passwordEnc: encryptDeterministic(newPassword) } : {}),
        ...(hasQuotaUpdate ? { quotaMb: finalQuotaMb } : {}),
      },
    });

    const updatedMsg = hasPasswordUpdate && hasQuotaUpdate
      ? `Password and quota (${finalQuotaMb} MB) for ${mb.email} updated successfully.`
      : hasQuotaUpdate
      ? `Storage quota for ${mb.email} updated to ${finalQuotaMb} MB.`
      : `Password for ${mb.email} updated successfully.`;

    return NextResponse.json({ success: true, message: updatedMsg, quotaMb: finalQuotaMb });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to update mailbox' }, { status: 500 });
  }
}
