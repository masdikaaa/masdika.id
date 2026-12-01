import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import {
  buildBrandedOtpText,
  checkWaNumberOnNode,
  getWaGroupsOnNode,
  reserveWaDailyQuota,
  sendWaBulkOnNode,
  sendWaMessageOnNode,
} from '@/lib/wa-gateway';
import { readWhatsAppBannerFromRustFS } from '@/lib/rustfs';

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
    return NextResponse.json({ error: `Service is ${service.status}. Sending is disabled.` }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const sessionId = Number(body.sessionId);
  const sess = service.sessions.find((s) => (sessionId ? s.id === sessionId : s.status === 'CONNECTED'));
  if (!sess) {
    return NextResponse.json({ error: 'No connected WhatsApp device found for this service.' }, { status: 400 });
  }

  const action = String(body.action || 'send');

  if (action === 'check-number') {
    const res = await checkWaNumberOnNode(sess.sessionKey, {
      phone: body.phone ? String(body.phone) : undefined,
      phones: Array.isArray(body.phones) ? body.phones.map(String) : undefined,
    });
    return NextResponse.json(res);
  }

  if (action === 'groups') {
    const res = await getWaGroupsOnNode(sess.sessionKey);
    return NextResponse.json(res);
  }

  const dailyLimit = Math.max(1, Number(service.dailySendLimit) || 300);

  if (action === 'send-bulk') {
    const recipients = Array.isArray(body.recipients) ? body.recipients.map(String).filter(Boolean) : [];
    if (recipients.length === 0) {
      return NextResponse.json({ error: 'At least one recipient is required.' }, { status: 400 });
    }
    if (recipients.length > 250) {
      return NextResponse.json({ error: 'Maximum 250 recipients per bulk batch.' }, { status: 400 });
    }

    let reservation;
    try {
      reservation = await reserveWaDailyQuota({
        serviceId: service.id,
        sessionId: sess.id,
        userId: user.id,
        recipient: `${recipients.length} recipients (Bulk)`,
        messageType: 'BULK',
        preview: String(body.message || ''),
        dailyLimit,
        requestedCount: recipients.length,
      });
    } catch (qErr: any) {
      const msg = String(qErr?.message || '');
      if (msg.startsWith('WA_DAILY_LIMIT_EXCEEDED:')) {
        return NextResponse.json({ error: msg.replace('WA_DAILY_LIMIT_EXCEEDED:', '') }, { status: 429 });
      }
      if (msg === 'WA_SERVICE_NOT_RUNNING') {
        return NextResponse.json({ error: 'Service is not running.' }, { status: 403 });
      }
      throw qErr;
    }

    try {
      const res = await sendWaBulkOnNode(sess.sessionKey, {
        recipients,
        message: body.message ? String(body.message) : undefined,
        mediaUrl: body.mediaUrl ? String(body.mediaUrl) : undefined,
        mediaBase64: body.mediaBase64 ? String(body.mediaBase64) : undefined,
        mimeType: body.mimeType ? String(body.mimeType) : undefined,
        filename: body.filename ? String(body.filename) : undefined,
        simulateTyping: body.simulateTyping ?? sess.simulateTyping,
      });
      await prisma.whatsAppDeliveryLog.update({
        where: { id: reservation.logId },
        data: { status: 'QUEUED', recipient: `${res.queued} recipients (Bulk)` },
      });
      return NextResponse.json(res);
    } catch (err: any) {
      await prisma.whatsAppDeliveryLog
        .update({
          where: { id: reservation.logId },
          data: { status: 'FAILED', error: err?.message || 'Bulk send failed' },
        })
        .catch(() => {});
      return NextResponse.json({ error: err?.message || 'Failed to queue bulk WhatsApp messages' }, { status: 502 });
    }
  }

  // Single send / OTP Dummy Test
  const to = String(body.to || '').trim();
  if (!to) {
    return NextResponse.json({ error: 'Recipient phone number is required.' }, { status: 400 });
  }

  const isOtpMode = action === 'send-otp' || Boolean(body.otpCode);
  const otpCode = String(body.otpCode || Math.floor(100000 + Math.random() * 900000));
  const finalText = isOtpMode
    ? buildBrandedOtpText({
        otpCode,
        brandName: body.brandName ?? service.defaultBrandName,
        footerText: body.footerText ?? service.defaultFooterText,
        customMessage: body.message ? String(body.message) : undefined,
      })
    : String(body.message || body.text || '');

  const useBanner = body.useDefaultBanner !== false && body.useBanner !== false;
  let mediaOrBanner = body.mediaBase64 || body.mediaUrl || (isOtpMode && useBanner ? service.defaultBannerUrl : undefined);
  if (typeof mediaOrBanner === 'string' && mediaOrBanner.startsWith('rustfs://')) {
    const file = await readWhatsAppBannerFromRustFS(mediaOrBanner.replace(/^rustfs:\/\//, ''));
    mediaOrBanner = file ? `data:${file.contentType};base64,${file.buffer.toString('base64')}` : undefined;
  }
  const isDataUri = typeof mediaOrBanner === 'string' && mediaOrBanner.startsWith('data:');

  const messageType = isOtpMode ? 'OTP' : body.location ? 'LOCATION' : body.contact ? 'CONTACT' : mediaOrBanner ? 'IMAGE' : 'TEXT';
  let reservation;
  try {
    reservation = await reserveWaDailyQuota({
      serviceId: service.id,
      sessionId: sess.id,
      userId: user.id,
      recipient: to,
      messageType,
      preview: finalText,
      dailyLimit,
      requestedCount: 1,
    });
  } catch (qErr: any) {
    const msg = String(qErr?.message || '');
    if (msg.startsWith('WA_DAILY_LIMIT_EXCEEDED:')) {
      return NextResponse.json({ error: msg.replace('WA_DAILY_LIMIT_EXCEEDED:', '') }, { status: 429 });
    }
    if (msg === 'WA_SERVICE_NOT_RUNNING') {
      return NextResponse.json({ error: 'Service is not running.' }, { status: 403 });
    }
    throw qErr;
  }

  try {
    const res = await sendWaMessageOnNode(sess.sessionKey, {
      to,
      text: finalText,
      caption: finalText,
      ...(isDataUri
        ? { mediaBase64: mediaOrBanner }
        : mediaOrBanner
          ? { mediaUrl: mediaOrBanner }
          : {}),
      mimeType: body.mimeType ? String(body.mimeType) : undefined,
      filename: body.filename ? String(body.filename) : undefined,
      location: body.location || undefined,
      contact: body.contact || undefined,
      simulateTyping: body.simulateTyping ?? sess.simulateTyping,
    });

    await prisma.whatsAppDeliveryLog.update({
      where: { id: reservation.logId },
      data: {
        status: 'SENT',
        messageId: res.data?.messageId || null,
      },
    });

    return NextResponse.json({ success: true, data: res.data, otpCode: isOtpMode ? otpCode : undefined });
  } catch (err: any) {
    await prisma.whatsAppDeliveryLog
      .update({
        where: { id: reservation.logId },
        data: {
          status: 'FAILED',
          error: err?.message || 'Send failed',
        },
      })
      .catch(() => {});
    return NextResponse.json({ error: err?.message || 'Failed to send WhatsApp message' }, { status: 502 });
  }
}
