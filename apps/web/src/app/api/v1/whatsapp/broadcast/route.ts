import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authenticateWaApiKey, waApiError } from '@/lib/whatsapp-api';
import { reserveWaDailyQuota, sendWaBulkOnNode } from '@/lib/wa-gateway';
import { readWhatsAppBannerFromRustFS } from '@/lib/rustfs';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_MEDIA_BASE64_BYTES = 15 * 1024 * 1024;
const ALLOWED_MEDIA_MIME_REGEX =
  /^(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|webm|3gpp)|application\/(pdf|zip|x-zip-compressed|msword|vnd\.openxmlformats-officedocument\.[a-z0-9.]+|vnd\.ms-excel)|text\/(plain|csv))$/i;

export async function POST(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: 'WA_API_BROADCAST', max: 20, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return waApiError('Invalid JSON payload', 400);
  }

  const recipients: string[] = Array.from(
    new Set<string>(
      (Array.isArray(body.recipients) ? body.recipients : [])
        .map((r: unknown) => String(r || '').trim())
        .filter(Boolean)
    )
  );
  if (recipients.length === 0) {
    return waApiError("'recipients' array is required.", 400);
  }
  if (recipients.length > 250) {
    return waApiError('Maximum 250 recipients per bulk broadcast.', 400);
  }

  const serviceIdFilter =
    body.serviceId !== undefined && body.serviceId !== null ? Number(body.serviceId) : undefined;
  const sessionIdFilter =
    body.sessionId !== undefined && body.sessionId !== null ? Number(body.sessionId) : undefined;

  const sess = await prisma.whatsAppSession.findFirst({
    where: {
      userId: user.id,
      ...(sessionIdFilter ? { id: sessionIdFilter } : { status: 'CONNECTED' }),
      ...(serviceIdFilter ? { serviceId: serviceIdFilter } : {}),
      service: { status: 'RUNNING' },
    },
    include: { service: true },
    orderBy: { createdAt: 'asc' },
  });

  if (!sess) {
    return waApiError('No active connected WhatsApp device found under your account.', 404);
  }

  let mediaOrBanner =
    body.mediaBase64 ||
    body.mediaUrl ||
    (Boolean(body.useDefaultBanner || body.useSavedBanner) ? sess.service.defaultBannerUrl : undefined);

  if (typeof mediaOrBanner === 'string' && mediaOrBanner.startsWith('rustfs://')) {
    const file = await readWhatsAppBannerFromRustFS(mediaOrBanner.replace(/^rustfs:\/\//, ''));
    mediaOrBanner = file ? `data:${file.contentType};base64,${file.buffer.toString('base64')}` : undefined;
  } else if (typeof mediaOrBanner === 'string' && /^https?:\/\//i.test(mediaOrBanner)) {
    try {
      await validateClusterOrStorageEndpoint(mediaOrBanner, 'Media URL');
    } catch (e: any) {
      return waApiError(e?.message || 'Invalid Media URL', 400);
    }
  }

  const isDataUri = typeof mediaOrBanner === 'string' && mediaOrBanner.startsWith('data:');
  if (isDataUri) {
    const match = String(mediaOrBanner).match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match || !ALLOWED_MEDIA_MIME_REGEX.test(match[1])) {
      return waApiError('Unsupported or unsafe mediaBase64 MIME type.', 400);
    }
    const approxBytes = Math.ceil((match[2].length * 3) / 4);
    if (approxBytes > MAX_MEDIA_BASE64_BYTES) {
      return waApiError('mediaBase64 exceeds 15 MB limit.', 400);
    }
  }
  const message = typeof body.message === 'string' ? body.message : typeof body.text === 'string' ? body.text : undefined;
  if (!message && !mediaOrBanner) {
    return waApiError("Provide 'message' or media ('mediaUrl' / 'mediaBase64' / 'useDefaultBanner').", 400);
  }

  const rawDelay = Number(body.delayMs);
  const safeDelayMs = Number.isFinite(rawDelay) ? Math.min(15000, Math.max(1500, rawDelay)) : 2500;
  const dailyLimit = Math.max(1, Number(sess.service.dailySendLimit) || 300);

  let reservation;
  try {
    reservation = await reserveWaDailyQuota({
      serviceId: sess.serviceId,
      sessionId: sess.id,
      userId: user.id,
      recipient: `${recipients.length} recipients (API Bulk)`,
      messageType: 'BULK',
      preview: String(message || body.filename || 'API Media Broadcast'),
      dailyLimit,
      requestedCount: recipients.length,
    });
  } catch (qErr: any) {
    const msg = String(qErr?.message || '');
    if (msg.startsWith('WA_DAILY_LIMIT_EXCEEDED:')) {
      return waApiError(msg.replace('WA_DAILY_LIMIT_EXCEEDED:', ''), 429);
    }
    if (msg === 'WA_SERVICE_NOT_RUNNING') {
      return waApiError('WhatsApp service is not running.', 403);
    }
    throw qErr;
  }

  try {
    const res = await sendWaBulkOnNode(sess.sessionKey, {
      recipients,
      message,
      ...(isDataUri ? { mediaBase64: mediaOrBanner } : mediaOrBanner ? { mediaUrl: mediaOrBanner } : {}),
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      filename: typeof body.filename === 'string' ? body.filename : undefined,
      simulateTyping: body.simulateTyping !== undefined ? Boolean(body.simulateTyping) : sess.simulateTyping,
      delayMs: safeDelayMs,
    });

    await prisma.whatsAppDeliveryLog.update({
      where: { id: reservation.logId },
      data: { status: 'QUEUED', recipient: `${res.queued} recipients (API Bulk)` },
    });

    return NextResponse.json({
      success: true,
      data: {
        serviceId: sess.serviceId,
        sessionId: sess.id,
        queued: res.queued,
        delayMs: safeDelayMs,
      },
    });
  } catch (err: any) {
    await prisma.whatsAppDeliveryLog
      .update({
        where: { id: reservation.logId },
        data: { status: 'FAILED', error: err?.message || 'API bulk send failed' },
      })
      .catch(() => {});
    return waApiError(err?.message || 'Failed to queue WhatsApp broadcast', 502);
  }
}
