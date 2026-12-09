import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import {
  DEFAULT_SHARED_MAIL_DOMAIN,
  deleteMailboxOnNode,
  provisionMailDomainOnNode,
  provisionMailboxOnNode,
  updateMailboxSettingsOnNode,
} from '@/lib/kumo-mail';
import { ensureSharedDefaultMailDomain } from '@/lib/email-shared-domain';

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * GET /api/admin/email/mailboxes?mailboxId=...
 * Reveal decrypted password for any mailbox (Admin only).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const mailboxId = Number(req.nextUrl.searchParams.get('mailboxId'));
  if (!Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Valid mailboxId is required' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findUnique({
    where: { id: mailboxId },
  });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });

  const password = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;
  return NextResponse.json({ success: true, email: mb.email, password });
}

/**
 * POST /api/admin/email/mailboxes
 * Admin creates a mailbox (or custom domain + mailbox) without plan/quota limitations.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const serviceId = Number(body?.serviceId);
  const localPart = typeof body?.localPart === 'string' ? body.localPart.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const domainId = Number(body?.domainId);
  const customDomain = typeof body?.customDomain === 'string' ? body.customDomain.trim().toLowerCase() : '';
  const quotaMb = Number.isFinite(Number(body?.quotaMb)) && Number(body.quotaMb) >= 50 ? Math.round(Number(body.quotaMb)) : 10240;
  const disableStrictFromCheck = Boolean(body?.disableStrictFromCheck);
  const discardIncoming = Boolean(body?.discardIncoming);

  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Valid serviceId is required' }, { status: 400 });
  }
  if (!/^[a-z0-9._-]{1,64}$/.test(localPart)) {
    return NextResponse.json({ error: 'Invalid mailbox username (use a-z, 0-9, dot, hyphen, underscore).' }, { status: 400 });
  }
  if (password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: 'Password must be 8-128 characters.' }, { status: 400 });
  }

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, status: { not: 'TERMINATED' } },
  });
  if (!service) {
    return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  }

  let createdEmail: string | null = null;
  try {
    let targetDomain = Number.isFinite(domainId)
      ? await prisma.emailDomain.findFirst({
          where: {
            id: domainId,
            OR: [{ serviceId }, { domain: DEFAULT_SHARED_MAIL_DOMAIN }],
          },
        })
      : null;

    if (!targetDomain && customDomain) {
      if (!DOMAIN_REGEX.test(customDomain)) {
        return NextResponse.json({ error: 'Invalid custom domain format' }, { status: 400 });
      }
      if (customDomain === DEFAULT_SHARED_MAIL_DOMAIN) {
        targetDomain = await ensureSharedDefaultMailDomain(service.id, service.userId);
      } else {
        targetDomain = await prisma.emailDomain.findUnique({ where: { domain: customDomain } });
        if (!targetDomain) {
          const dkim = await provisionMailDomainOnNode(customDomain);
          targetDomain = await prisma.emailDomain.create({
            data: {
              serviceId: service.id,
              userId: service.userId,
              domain: customDomain,
              dkimSelector: dkim.dkimSelector,
              dkimPublicKey: dkim.dkimPublicKey,
              spfRecord: dkim.spfRecord,
              dmarcRecord: dkim.dmarcRecord,
              mxRecord: dkim.mxRecord,
              dnsVerified: true,
            },
          });
        }
      }
    }

    if (!targetDomain) {
      targetDomain = await ensureSharedDefaultMailDomain(service.id, service.userId);
    }
    if (!targetDomain) {
      return NextResponse.json({ error: 'Unable to resolve target domain' }, { status: 400 });
    }

    const email = `${localPart}@${targetDomain.domain}`;
    const exists = await prisma.emailMailbox.findUnique({ where: { email } });
    if (exists) {
      return NextResponse.json({ error: 'Mailbox address already exists.' }, { status: 409 });
    }

    await provisionMailboxOnNode({
      email,
      password,
      quotaMb,
      disableStrictFromCheck,
      discardIncoming,
    });
    createdEmail = email;

    const created = await prisma.emailMailbox.create({
      data: {
        serviceId: service.id,
        domainId: targetDomain.id,
        userId: service.userId,
        localPart,
        email,
        passwordEnc: encryptDeterministic(password),
        quotaMb,
        isActive: true,
        isSuspended: false,
        disableStrictFromCheck,
        discardIncoming,
      },
      select: {
        id: true,
        domainId: true,
        localPart: true,
        email: true,
        quotaMb: true,
        isActive: true,
        isSuspended: true,
        disableStrictFromCheck: true,
        discardIncoming: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err: any) {
    if (createdEmail) {
      await deleteMailboxOnNode(createdEmail).catch(() => {});
    }
    return NextResponse.json({ error: err?.message || 'Failed to create mailbox' }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/email/mailboxes
 * Admin updates mailbox password, quota, disableStrictFromCheck, or discardIncoming.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const mailboxId = Number(body?.mailboxId);
  const newPassword = typeof body?.password === 'string' ? body.password : '';
  const hasPasswordUpdate = body?.password !== undefined && newPassword.length > 0;
  const hasDisableStrictFromCheck = typeof body?.disableStrictFromCheck === 'boolean';
  const hasDiscardIncoming = typeof body?.discardIncoming === 'boolean';
  const hasQuotaUpdate = Number.isFinite(Number(body?.quotaMb)) && Number(body?.quotaMb) >= 50;

  if (!Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Valid mailboxId is required.' }, { status: 400 });
  }
  if (hasPasswordUpdate && (newPassword.length < 8 || newPassword.length > 128)) {
    return NextResponse.json({ error: 'Password must be 8-128 characters.' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findUnique({ where: { id: mailboxId } });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });

  const nextDisableStrictFromCheck = hasDisableStrictFromCheck ? Boolean(body.disableStrictFromCheck) : mb.disableStrictFromCheck;
  const nextDiscardIncoming = hasDiscardIncoming ? Boolean(body.discardIncoming) : mb.discardIncoming;
  const nextQuotaMb = hasQuotaUpdate ? Math.round(Number(body.quotaMb)) : mb.quotaMb;
  const effectivePassword = hasPasswordUpdate ? newPassword : decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;

  try {
    await provisionMailboxOnNode({
      email: mb.email,
      password: effectivePassword,
      quotaMb: nextQuotaMb,
      disableStrictFromCheck: nextDisableStrictFromCheck,
      discardIncoming: nextDiscardIncoming,
    });
    await updateMailboxSettingsOnNode({
      email: mb.email,
      disableStrictFromCheck: nextDisableStrictFromCheck,
      discardIncoming: nextDiscardIncoming,
    });

    const updated = await prisma.emailMailbox.update({
      where: { id: mb.id },
      data: {
        ...(hasPasswordUpdate ? { passwordEnc: encryptDeterministic(newPassword) } : {}),
        ...(hasQuotaUpdate ? { quotaMb: nextQuotaMb } : {}),
        disableStrictFromCheck: nextDisableStrictFromCheck,
        discardIncoming: nextDiscardIncoming,
      },
      select: {
        id: true,
        email: true,
        quotaMb: true,
        disableStrictFromCheck: true,
        discardIncoming: true,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to update mailbox' }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/email/mailboxes?mailboxId=...
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const mailboxId = Number(req.nextUrl.searchParams.get('mailboxId'));
  if (!Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Valid mailboxId is required' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findUnique({ where: { id: mailboxId } });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });

  await deleteMailboxOnNode(mb.email).catch(() => {});
  await prisma.emailMailbox.delete({ where: { id: mb.id } });
  return NextResponse.json({ success: true });
}
