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
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';

const MAX_MEDIA_BASE64_BYTES = 15 * 1024 * 1024; // 15 MB
const ALLOWED_MEDIA_MIME_REGEX =
  /^(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|webm|3gpp)|application\/(pdf|zip|x-zip-compressed|msword|vnd\.openxmlformats-officedocument\.[a-z0-9.]+|vnd\.ms-excel)|text\/(plain|csv))$/i;

async function resolveSafeMedia(params: {
  mediaUrl?: unknown;
  mediaBase64?: unknown;
  useSavedBanner?: boolean;
  defaultBannerUrl?: string | null;
}): Promise<{ mediaUrl?: string; mediaBase64?: string }> {
  let rawBase64 = typeof params.mediaBase64 === 'string' ? params.mediaBase64.trim() : '';
  let rawUrl = typeof params.mediaUrl === 'string' ? params.mediaUrl.trim() : '';

  if (!rawBase64 && !rawUrl && params.useSavedBanner && params.defaultBannerUrl) {
    if (params.defaultBannerUrl.startsWith('rustfs://')) {
      const file = await readWhatsAppBannerFromRustFS(params.defaultBannerUrl.replace(/^rustfs:\/\//, ''));
      if (file) {
        rawBase64 = `data:${file.contentType};base64,${file.buffer.toString('base64')}`;
      }
    } else {
      rawUrl = params.defaultBannerUrl;
    }
  }

  if (rawBase64) {
    const match = rawBase64.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match || !ALLOWED_MEDIA_MIME_REGEX.test(match[1])) {
      throw new Error('Unsupported or unsafe media attachment MIME type.');
    }
    const approxBytes = Math.ceil((match[2].length * 3) / 4);
    if (approxBytes > MAX_MEDIA_BASE64_BYTES) {
      throw new Error('Media attachment exceeds 15 MB limit.');
    }
    return { mediaBase64: rawBase64 };
  }

  if (rawUrl) {
    await validateClusterOrStorageEndpoint(rawUrl, 'Media URL');
    return { mediaUrl: rawUrl };
  }

  return {};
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
    const recipients: string[] = Array.from(
      new Set<string>(
        (Array.isArray(body.recipients) ? body.recipients : [])
          .map((r: unknown) => String(r || '').trim())
          .filter(Boolean)
      )
    );
    if (recipients.length === 0) {
      return NextResponse.json({ error: 'At least one recipient is required.' }, { status: 400 });
    }
    if (recipients.length > 250) {
      return NextResponse.json({ error: 'Maximum 250 recipients per bulk batch.' }, { status: 400 });
    }

    let resolvedMedia: { mediaUrl?: string; mediaBase64?: string } = {};
    try {
      resolvedMedia = await resolveSafeMedia({
        mediaUrl: body.mediaUrl,
        mediaBase64: body.mediaBase64,
        useSavedBanner: Boolean(body.useSavedBanner || body.useDefaultBanner),
        defaultBannerUrl: service.defaultBannerUrl,
      });
    } catch (mErr: any) {
      return NextResponse.json({ error: mErr?.message || 'Invalid media attachment' }, { status: 400 });
    }

    // Anti-ban pacing: clamp delayMs between 1500ms and 15000ms (default 2500ms)
    const rawDelay = Number(body.delayMs);
    const safeDelayMs = Number.isFinite(rawDelay) ? Math.min(15000, Math.max(1500, rawDelay)) : 2500;

    let reservation;
    try {
      reservation = await reserveWaDailyQuota({
        serviceId: service.id,
        sessionId: sess.id,
        userId: user.id,
        recipient: `${recipients.length} recipients (Bulk)`,
        messageType: 'BULK',
        preview: String(body.message || body.filename || 'Media Broadcast'),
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
        mediaUrl: resolvedMedia.mediaUrl,
        mediaBase64: resolvedMedia.mediaBase64,
        mimeType: body.mimeType ? String(body.mimeType) : undefined,
        filename: body.filename ? String(body.filename) : undefined,
        simulateTyping: body.simulateTyping ?? sess.simulateTyping,
        delayMs: safeDelayMs,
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

  const useBanner = isOtpMode
    ? body.useDefaultBanner !== false && body.useBanner !== false
    : Boolean(body.useSavedBanner || body.useDefaultBanner);

  let resolvedSingleMedia: { mediaUrl?: string; mediaBase64?: string } = {};
  try {
    resolvedSingleMedia = await resolveSafeMedia({
      mediaUrl: body.mediaUrl,
      mediaBase64: body.mediaBase64,
      useSavedBanner: useBanner,
      defaultBannerUrl: service.defaultBannerUrl,
    });
  } catch (mErr: any) {
    return NextResponse.json({ error: mErr?.message || 'Invalid media attachment' }, { status: 400 });
  }

  const hasMedia = Boolean(resolvedSingleMedia.mediaBase64 || resolvedSingleMedia.mediaUrl);
  const mimeLower = String(body.mimeType || '').toLowerCase();
  const messageType = isOtpMode
    ? 'OTP'
    : body.location
      ? 'LOCATION'
      : body.contact
        ? 'CONTACT'
        : hasMedia
          ? mimeLower.startsWith('video/')
            ? 'VIDEO'
            : mimeLower.startsWith('image/')
              ? 'IMAGE'
              : 'DOCUMENT'
          : 'TEXT';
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
      ...(resolvedSingleMedia.mediaBase64
        ? { mediaBase64: resolvedSingleMedia.mediaBase64 }
        : resolvedSingleMedia.mediaUrl
          ? { mediaUrl: resolvedSingleMedia.mediaUrl }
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
