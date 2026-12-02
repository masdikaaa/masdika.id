import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import {
  connectWaSessionOnNode,
  deleteWaSessionOnNode,
  logoutWaSessionOnNode,
  resumeWaSessionOnNode,
  updateWaWebhookOnNode,
} from '@/lib/wa-gateway';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.whatsAppService.findFirst({
    where: { id: serviceId, userId: user.id },
    include: { sessions: true },
  });
  if (!service) return NextResponse.json({ error: 'Service not found' }, { status: 404 });
  if (service.status !== 'RUNNING') {
    return NextResponse.json({ error: `Service is ${service.status}. Cannot connect device.` }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || 'connect');

  if (action === 'reconnect' && body?.sessionId) {
    const sess = service.sessions.find((s) => s.id === Number(body.sessionId));
    if (!sess) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    const res = await connectWaSessionOnNode(sess.sessionKey, {
      label: sess.label,
      webhookUrl: sess.webhookUrl || undefined,
      webhookSecret: sess.webhookSecret || undefined,
      pairingPhone: body?.pairingPhone ? String(body.pairingPhone) : undefined,
    });
    return NextResponse.json({ success: true, session: res.session });
  }

  if (action === 'resume' && body?.sessionId) {
    const sess = service.sessions.find((s) => s.id === Number(body.sessionId));
    if (!sess) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    await resumeWaSessionOnNode(sess.sessionKey);
    return NextResponse.json({ success: true });
  }

  if (action === 'logout' && body?.sessionId) {
    const sess = service.sessions.find((s) => s.id === Number(body.sessionId));
    if (!sess) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    await logoutWaSessionOnNode(sess.sessionKey);
    await prisma.whatsAppSession.update({
      where: { id: sess.id },
      data: { status: 'LOGGED_OUT', phone: null },
    });
    return NextResponse.json({ success: true });
  }

  // Create new device session atomically with advisory lock to prevent maxDevices race-condition bypass
  const label = String(body?.label || `Device ${service.sessions.length + 1}`)
    .trim()
    .slice(0, 60);
  const pairingPhone = body?.pairingPhone ? String(body.pairingPhone).trim() : undefined;
  const sessionKey = `wa_${service.id}_${crypto.randomBytes(6).toString('hex')}`;
  const webhookSecret = crypto.randomBytes(16).toString('hex');
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.masdika.id';
  const builtInWebhookUrl =
    service.autoReplyEnabled || service.aiAutoReplyEnabled
      ? `${baseUrl}/api/webhooks/whatsapp/${sessionKey}`
      : undefined;

  let dbSession;
  try {
    dbSession = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${service.id + 7700000})`;
      const currentCount = await tx.whatsAppSession.count({ where: { serviceId: service.id } });
      if (currentCount >= service.maxDevices) {
        throw new Error('DEVICE_LIMIT_REACHED');
      }
      return tx.whatsAppSession.create({
        data: {
          serviceId: service.id,
          userId: user.id,
          sessionKey,
          label,
          status: 'QR_PENDING',
          webhookSecret,
          ...(builtInWebhookUrl ? { webhookUrl: builtInWebhookUrl } : {}),
        },
      });
    });
  } catch (txErr: any) {
    if (txErr?.message === 'DEVICE_LIMIT_REACHED') {
      return NextResponse.json(
        { error: `Device limit reached (${service.maxDevices} devices for ${service.planName}).` },
        { status: 403 }
      );
    }
    throw txErr;
  }

  try {
    const nodeRes = await connectWaSessionOnNode(sessionKey, {
      label,
      webhookSecret,
      ...(builtInWebhookUrl ? { webhookUrl: builtInWebhookUrl } : {}),
      pairingPhone,
    });
    return NextResponse.json({
      success: true,
      dbSession,
      nodeSession: nodeRes.session,
    });
  } catch (err: any) {
    // Rollback orphan session record if node fails
    await prisma.whatsAppSession.delete({ where: { id: dbSession.id } }).catch(() => {});
    return NextResponse.json({ error: err?.message || 'Failed to initialize WhatsApp session' }, { status: 502 });
  }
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
  const sessionId = Number(body?.sessionId);
  if (!Number.isFinite(sessionId)) {
    return NextResponse.json({ error: 'Valid sessionId is required' }, { status: 400 });
  }

  const sess = await prisma.whatsAppSession.findFirst({
    where: { id: sessionId, serviceId, userId: user.id },
  });
  if (!sess) return NextResponse.json({ error: 'Session not found' }, { status: 404 });

  let webhookUrl: string | null = sess.webhookUrl;
  if (body?.webhookUrl !== undefined) {
    const raw = String(body.webhookUrl || '').trim();
    if (!raw) {
      webhookUrl = null;
    } else {
      await validateClusterOrStorageEndpoint(raw, 'Webhook URL');
      webhookUrl = raw;
    }
  }

  const webhookSecret =
    body?.webhookSecret !== undefined
      ? String(body.webhookSecret || '').trim().slice(0, 128) || sess.webhookSecret
      : sess.webhookSecret;
  const simulateTyping = body?.simulateTyping !== undefined ? Boolean(body.simulateTyping) : sess.simulateTyping;
  const label = body?.label !== undefined ? String(body.label || '').trim().slice(0, 60) || sess.label : sess.label;

  await updateWaWebhookOnNode(sess.sessionKey, {
    label,
    webhookUrl: webhookUrl || '',
    webhookSecret: webhookSecret || '',
  }).catch(() => {});

  const updated = await prisma.whatsAppSession.update({
    where: { id: sess.id },
    data: { label, webhookUrl, webhookSecret, simulateTyping },
  });

  return NextResponse.json({ success: true, session: updated });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const sessionId = Number(req.nextUrl.searchParams.get('sessionId'));
  if (!Number.isFinite(serviceId) || !Number.isFinite(sessionId)) {
    return NextResponse.json({ error: 'Invalid serviceId or sessionId' }, { status: 400 });
  }

  const sess = await prisma.whatsAppSession.findFirst({
    where: { id: sessionId, serviceId, userId: user.id },
  });
  if (!sess) {
    // Idempotent: if double-clicked, return success if already deleted
    return NextResponse.json({ success: true, alreadyDeleted: true });
  }

  await deleteWaSessionOnNode(sess.sessionKey).catch(() => {});
  await prisma.whatsAppSession.deleteMany({
    where: { id: sess.id, serviceId, userId: user.id },
  });

  return NextResponse.json({ success: true });
}
