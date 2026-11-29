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

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
  });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });

  const password = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;
  return NextResponse.json({ success: true, email: mb.email, password });
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
    include: { mailboxes: true },
  });
  if (!service) return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  if (service.status === 'SUSPENDED') {
    return NextResponse.json({ error: 'Service is suspended. Please top up your balance first.' }, { status: 403 });
  }
  if (service.mailboxes.length >= service.maxMailboxes) {
    return NextResponse.json({ error: `Mailbox limit reached (${service.maxMailboxes} max for ${service.planName}).` }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const domainId = Number(body?.domainId);
  const localPart = typeof body?.localPart === 'string' ? body.localPart.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const quotaMb = Math.min(Math.max(Number(body?.quotaMb) || 1024, 100), service.storageGb * 1024);

  if (!/^[a-z0-9._-]{1,64}$/.test(localPart)) {
    return NextResponse.json({ error: 'Invalid mailbox username (use a-z, 0-9, dot, hyphen, underscore).' }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
  }

  const dom = await prisma.emailDomain.findFirst({
    where: {
      id: domainId,
      OR: [
        { serviceId, userId: user.id },
        { domain: DEFAULT_SHARED_MAIL_DOMAIN },
      ],
    },
  });
  if (!dom) return NextResponse.json({ error: 'Domain not found' }, { status: 404 });

  const email = `${localPart}@${dom.domain}`;
  const exists = await prisma.emailMailbox.findUnique({ where: { email } });
  if (exists) {
    return NextResponse.json({ error: 'Mailbox address already exists.' }, { status: 409 });
  }

  await provisionMailboxOnNode({ email, password, quotaMb });

  const created = await prisma.emailMailbox.create({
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

  return NextResponse.json({ success: true, data: created }, { status: 201 });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const mailboxId = Number(req.nextUrl.searchParams.get('mailboxId'));

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
  });
  if (!mb) return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });

  await deleteMailboxOnNode(mb.email).catch(() => {});
  await prisma.emailMailbox.delete({ where: { id: mb.id } });

  return NextResponse.json({ success: true });
}
