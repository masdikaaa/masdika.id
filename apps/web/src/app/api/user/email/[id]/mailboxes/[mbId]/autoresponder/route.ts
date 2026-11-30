import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { setMailboxAutoresponderOnNode } from '@/lib/kumo-mail';

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string; mbId: string }> }
) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id, mbId } = await props.params;
  const serviceId = Number(id);
  const mailboxId = Number(mbId);

  if (!Number.isFinite(serviceId) || !Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Invalid service or mailbox ID' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) {
    return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });
  }
  if (mb.service.status === 'SUSPENDED' || mb.service.status === 'TERMINATED') {
    return NextResponse.json({ error: `Email service is ${mb.service.status}. Autoresponder settings are unavailable.` }, { status: 403 });
  }

  return NextResponse.json({
    success: true,
    email: mb.email,
    autoresponder: {
      enabled: mb.autoresponderEnabled,
      subject: mb.autoresponderSubject || '',
      body: mb.autoresponderBody || '',
      startDate: mb.autoresponderStartDate ? mb.autoresponderStartDate.toISOString() : null,
      endDate: mb.autoresponderEndDate ? mb.autoresponderEndDate.toISOString() : null,
    },
  });
}

export async function PUT(
  req: NextRequest,
  props: { params: Promise<{ id: string; mbId: string }> }
) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id, mbId } = await props.params;
  const serviceId = Number(id);
  const mailboxId = Number(mbId);

  if (!Number.isFinite(serviceId) || !Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Invalid service or mailbox ID' }, { status: 400 });
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!mb) {
    return NextResponse.json({ error: 'Mailbox not found' }, { status: 404 });
  }
  if (mb.service.status !== 'RUNNING') {
    return NextResponse.json({ error: 'Email service must be RUNNING to update autoresponder.' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const enabled = Boolean(body?.enabled);
  const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
  const messageBody = typeof body?.body === 'string' ? body.body.trim().slice(0, 5000) : '';

  let startDate: Date | null = null;
  let endDate: Date | null = null;

  if (body?.startDate) {
    const parsedStart = new Date(body.startDate);
    if (!Number.isNaN(parsedStart.getTime())) {
      startDate = parsedStart;
    }
  }
  if (body?.endDate) {
    const parsedEnd = new Date(body.endDate);
    if (!Number.isNaN(parsedEnd.getTime())) {
      endDate = parsedEnd;
    }
  }

  if (startDate && endDate && startDate.getTime() >= endDate.getTime()) {
    return NextResponse.json({ error: 'Start date must be before end date.' }, { status: 400 });
  }

  // Update in Database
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

  // Sync to physical mail node
  try {
    await setMailboxAutoresponderOnNode(mb.email, {
      enabled,
      subject,
      body: messageBody,
      startDate: startDate ? startDate.toISOString() : null,
      endDate: endDate ? endDate.toISOString() : null,
    });
  } catch (syncErr: any) {
    console.warn('[Autoresponder] Node sync warning:', syncErr?.message);
  }

  return NextResponse.json({
    success: true,
    message: enabled ? 'Autoresponder activated successfully.' : 'Autoresponder disabled.',
    autoresponder: {
      enabled: updated.autoresponderEnabled,
      subject: updated.autoresponderSubject || '',
      body: updated.autoresponderBody || '',
      startDate: updated.autoresponderStartDate ? updated.autoresponderStartDate.toISOString() : null,
      endDate: updated.autoresponderEndDate ? updated.autoresponderEndDate.toISOString() : null,
    },
  });
}
