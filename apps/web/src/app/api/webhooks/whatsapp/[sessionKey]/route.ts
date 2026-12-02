import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit } from '@/lib/rate-limit';
import { reserveWaDailyQuota, sendWaMessageOnNode } from '@/lib/wa-gateway';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';
import {
  appendWaChatHistory,
  generateWaAiReply,
  getWaChatHistory,
  parseWaKnowledgeBase,
} from '@/lib/whatsapp-ai';

export interface WaAutoReplyRule {
  id: string;
  keyword: string;
  matchType: 'EXACT' | 'CONTAINS' | 'STARTS_WITH' | 'ALL';
  replyText: string;
  enabled: boolean;
}

function parseAutoReplyRules(raw?: string | null): WaAutoReplyRule[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r) =>
        r &&
        typeof r === 'object' &&
        typeof r.replyText === 'string' &&
        r.replyText.trim().length > 0
    );
  } catch {
    return [];
  }
}

function verifyWebhookSignature(rawBody: string, secret: string, sigHeader: string | null): boolean {
  if (!secret || !sigHeader) return false;
  const cleanSig = sigHeader.replace(/^sha256=/i, '').trim();
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try {
    const a = Buffer.from(cleanSig, 'utf8');
    const b = Buffer.from(expectedHex, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function matchAutoReplyRule(text: string, rules: WaAutoReplyRule[]): WaAutoReplyRule | null {
  const normalized = text.trim().toLowerCase();
  for (const rule of rules) {
    if (rule.enabled === false) continue;
    const kw = (rule.keyword || '').trim().toLowerCase();
    if (rule.matchType === 'ALL') return rule;
    if (!kw) continue;
    if (rule.matchType === 'EXACT' && normalized === kw) return rule;
    if (rule.matchType === 'STARTS_WITH' && normalized.startsWith(kw)) return rule;
    if (rule.matchType === 'CONTAINS' && normalized.includes(kw)) return rule;
  }
  return null;
}

export async function POST(
  req: NextRequest,
  props: { params: Promise<{ sessionKey: string }> }
) {
  const { sessionKey } = await props.params;
  if (!sessionKey || sessionKey.length > 80) {
    return NextResponse.json({ error: 'Invalid sessionKey' }, { status: 400 });
  }

  const rawBody = await req.text();
  const sess = await prisma.whatsAppSession.findUnique({
    where: { sessionKey },
    include: { service: true },
  });

  if (!sess || !sess.service) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  // Require webhookSecret and verify authenticity (prevents unauthenticated webhook spoofing)
  if (!sess.webhookSecret) {
    return NextResponse.json({ error: 'Webhook secret not configured for this session' }, { status: 403 });
  }
  const sigHeader =
    req.headers.get('x-masdika-signature') ||
    req.headers.get('x-webhook-signature') ||
    req.headers.get('x-wa-signature') ||
    req.headers.get('x-signature') ||
    req.headers.get('x-hub-signature-256');
  const tokenHeader = req.headers.get('x-webhook-secret');
  const sigValid = verifyWebhookSignature(rawBody, sess.webhookSecret, sigHeader);
  const tokenValid = Boolean(tokenHeader && tokenHeader === sess.webhookSecret);
  if (!sigValid && !tokenValid) {
    console.warn(`[WA_WEBHOOK] Unauthorized webhook attempt for session=${sessionKey}`);
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  // Ignore non-message events (e.g. receipt, presence, qr, connected) if event field is explicitly provided
  const evt = String(payload?.event || payload?.type || '').toLowerCase();
  if (evt && !['message', 'messages.upsert', 'message.received', 'incoming_message', 'chat'].includes(evt)) {
    return NextResponse.json({ success: true, skipped: `ignored_event:${evt}` });
  }

  // Forward to customer's external webhookUrl if it's not pointing back to this endpoint (prevent loop)
  if (
    sess.webhookUrl &&
    !sess.webhookUrl.includes(`/api/webhooks/whatsapp/${sess.sessionKey}`)
  ) {
    try {
      await validateClusterOrStorageEndpoint(sess.webhookUrl, 'Webhook URL');
      fetch(sess.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sess.webhookSecret
            ? {
                'x-webhook-signature': crypto
                  .createHmac('sha256', sess.webhookSecret)
                  .update(rawBody)
                  .digest('hex'),
              }
            : {}),
        },
        body: rawBody,
        signal: AbortSignal.timeout(8000),
      }).catch(() => {});
    } catch {
      // ignore invalid external webhook
    }
  }

  const service = sess.service;
  if ((!service.autoReplyEnabled && !service.aiAutoReplyEnabled) || service.status !== 'RUNNING') {
    return NextResponse.json({ success: true, skipped: 'auto_reply_disabled_or_not_running' });
  }

  // Extract incoming message fields across common whatsmeow webhook shapes
  const fromMe = Boolean(
    payload?.fromMe ?? payload?.isFromMe ?? payload?.data?.fromMe ?? payload?.key?.fromMe
  );
  if (fromMe) {
    return NextResponse.json({ success: true, skipped: 'own_message' });
  }

  const isGroup = Boolean(
    payload?.isGroup ?? payload?.data?.isGroup ?? payload?.Info?.IsGroup
  );

  const stripJidDevice = (jid: string): string => jid.trim().replace(/:\d+(?=@)/, '');

  const chatJid = stripJidDevice(
    String(payload?.chat || payload?.key?.remoteJid || payload?.data?.chat || payload?.Info?.Chat || '')
  );

  const rawFrom = stripJidDevice(
    String(
      payload?.from ||
        payload?.sender ||
        payload?.data?.from ||
        payload?.Info?.Sender ||
        chatJid ||
        ''
    )
  );

  if (
    isGroup ||
    (!chatJid && !rawFrom) ||
    chatJid === 'status@broadcast' ||
    rawFrom === 'status@broadcast' ||
    chatJid.endsWith('@broadcast') ||
    rawFrom.endsWith('@broadcast') ||
    chatJid.endsWith('@g.us') ||
    rawFrom.endsWith('@g.us') ||
    chatJid.endsWith('@newsletter') ||
    rawFrom.endsWith('@newsletter')
  ) {
    return NextResponse.json({ success: true, skipped: 'non_personal_chat' });
  }

  // Prefer full chatJid when it is a personal @s.whatsapp.net or @lid JID
  // (wa-gateway sends data.from as bare digits without @lid, while data.chat has full @lid/@s.whatsapp.net)
  const senderJid =
    chatJid.endsWith('@s.whatsapp.net') || chatJid.endsWith('@lid')
      ? chatJid
      : rawFrom.endsWith('@s.whatsapp.net') || rawFrom.endsWith('@lid')
        ? rawFrom
        : rawFrom;

  const msgObj = typeof payload?.message === 'object' && payload.message ? payload.message : null;
  const incomingText = String(
    payload?.text ??
      (typeof payload?.message === 'string' ? payload.message : undefined) ??
      payload?.body ??
      payload?.caption ??
      payload?.data?.text ??
      payload?.data?.body ??
      (typeof payload?.data?.message === 'string' ? payload.data.message : undefined) ??
      msgObj?.conversation ??
      msgObj?.extendedTextMessage?.text ??
      msgObj?.imageMessage?.caption ??
      msgObj?.videoMessage?.caption ??
      ''
  ).trim();

  if (!incomingText) {
    return NextResponse.json({ success: true, skipped: 'empty_text' });
  }

  const rules = service.autoReplyEnabled ? parseAutoReplyRules(service.autoReplyRules) : [];
  const matched = matchAutoReplyRule(incomingText, rules);
  if (!matched && !service.aiAutoReplyEnabled) {
    return NextResponse.json({ success: true, skipped: 'no_rule_matched' });
  }

  // Anti-loop & anti-ban per-sender cooldown (0 = instant every chat, default 3s)
  const cooldown = Math.min(3600, Math.max(0, Number(service.autoReplyCooldown ?? 3)));
  if (cooldown > 0) {
    const allowed = await checkRateLimit(
      'WA_AUTO_REPLY',
      `${service.id}:${senderJid}`,
      1,
      cooldown
    );
    if (!allowed) {
      return NextResponse.json({ success: true, skipped: 'cooldown_active' });
    }
  }

  let replyText = matched?.replyText || '';
  let replySource: 'RULE' | 'AI' = 'RULE';
  let aiMediaUrl: string | undefined;

  if (!matched && service.aiAutoReplyEnabled) {
    try {
      const kb = parseWaKnowledgeBase(service.aiKnowledgeJson);
      const history = await getWaChatHistory(service.id, senderJid);
      const aiRes = await generateWaAiReply({
        userId: service.userId,
        provider: service.aiProvider,
        baseUrl: service.aiBaseUrl,
        encryptedApiKey: service.aiApiKey,
        model: service.aiModel,
        systemPrompt: service.aiSystemPrompt,
        temperature: service.aiTemperature,
        maxTokens: service.aiMaxTokens,
        knowledgeBase: kb,
        history,
        incomingText,
      });
      replyText = aiRes.replyText;
      aiMediaUrl = aiRes.mediaUrl;
      replySource = 'AI';
    } catch (aiErr: any) {
      console.error('[WA_AI_AUTOREPLY_ERROR]', aiErr?.message || aiErr);
      return NextResponse.json({ success: true, skipped: 'ai_generation_failed' });
    }
  }

  if (!replyText) {
    return NextResponse.json({ success: true, skipped: 'empty_reply' });
  }

  // Keep @lid intact for wa-gateway parseTargetJID; strip @s.whatsapp.net for clean phone display
  const recipientPhone = senderJid.endsWith('@lid')
    ? senderJid
    : senderJid.replace(/@s\.whatsapp\.net$/i, '');
  const dailyLimit = Math.max(1, Number(service.dailySendLimit) || 300);

  let reservation;
  try {
    reservation = await reserveWaDailyQuota({
      serviceId: service.id,
      sessionId: sess.id,
      userId: service.userId,
      recipient: recipientPhone,
      messageType: aiMediaUrl ? 'IMAGE' : 'TEXT',
      preview: `[${replySource === 'AI' ? 'AI Auto-Reply' : 'Auto-Reply'}] ${replyText}`,
      dailyLimit,
      requestedCount: 1,
    });
  } catch {
    return NextResponse.json({ success: true, skipped: 'quota_exceeded' });
  }

  try {
    let res;
    if (aiMediaUrl) {
      try {
        res = await sendWaMessageOnNode(sess.sessionKey, {
          to: recipientPhone,
          text: replyText,
          caption: replyText,
          mediaUrl: aiMediaUrl,
          simulateTyping: sess.simulateTyping,
        });
      } catch {
        // Fallback to text-only if external product image URL is unreachable
        res = await sendWaMessageOnNode(sess.sessionKey, {
          to: recipientPhone,
          text: replyText,
          simulateTyping: sess.simulateTyping,
        });
      }
    } else {
      res = await sendWaMessageOnNode(sess.sessionKey, {
        to: recipientPhone,
        text: replyText,
        simulateTyping: sess.simulateTyping,
      });
    }
    await Promise.allSettled([
      prisma.whatsAppDeliveryLog.update({
        where: { id: reservation.logId },
        data: { status: 'SENT', messageId: res.data?.messageId || null },
      }),
      ...(replySource === 'AI'
        ? [appendWaChatHistory(service.id, senderJid, incomingText, replyText)]
        : []),
    ]);
    return NextResponse.json({
      success: true,
      replied: true,
      source: replySource,
      ...(matched ? { ruleId: matched.id } : {}),
    });
  } catch (err: any) {
    await prisma.whatsAppDeliveryLog
      .update({
        where: { id: reservation.logId },
        data: { status: 'FAILED', error: err?.message || 'Auto-reply send failed' },
      })
      .catch(() => {});
    return NextResponse.json({ success: false, error: 'Failed to send auto-reply' }, { status: 502 });
  }
}
