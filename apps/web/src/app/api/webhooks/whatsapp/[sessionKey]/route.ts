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
    (!chatJid && !rawFrom) ||
    chatJid === 'status@broadcast' ||
    rawFrom === 'status@broadcast' ||
    chatJid.endsWith('@broadcast') ||
    rawFrom.endsWith('@broadcast') ||
    chatJid.endsWith('@newsletter') ||
    rawFrom.endsWith('@newsletter')
  ) {
    return NextResponse.json({ success: true, skipped: 'non_personal_chat' });
  }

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

  const kb = parseWaKnowledgeBase(service.aiKnowledgeJson);
  const isGroupChat = Boolean(isGroup || chatJid.endsWith('@g.us') || rawFrom.endsWith('@g.us'));
  const dataObj = payload?.data && typeof payload.data === 'object' ? payload.data : payload;

  let replyTarget = '';
  let historyKey = '';
  let cooldownKey = '';
  let quotedContextText = '';
  let replyToMessageId: string | undefined;
  let replyToSender: string | undefined;
  let effectiveIncomingText = incomingText;

  if (isGroupChat) {
    const groupJid = chatJid.toLowerCase();
    if (!/^[0-9-]{5,40}@g\.us$/.test(groupJid)) {
      return NextResponse.json({ success: true, skipped: 'non_personal_chat' });
    }
    const groupConfig = kb.groupConfig;
    if (!groupConfig?.enabled) {
      return NextResponse.json({ success: true, skipped: 'non_personal_chat' });
    }
    if (!groupConfig.allowedGroupIds.includes(groupJid)) {
      return NextResponse.json({ success: true, skipped: 'group_not_allowed' });
    }

    const botIdentities = new Set<string>();
    const addBotIdentity = (raw?: string | null) => {
      const s = stripJidDevice(String(raw || '')).toLowerCase();
      if (!s) return;
      botIdentities.add(s);
      const userPart = s.split('@')[0]?.replace(/^\+/, '');
      if (userPart) botIdentities.add(userPart);
    };
    addBotIdentity(sess.phone);
    addBotIdentity(dataObj?.botPhone);
    addBotIdentity(dataObj?.botJid);
    addBotIdentity(dataObj?.botLid);

    const matchesBotIdentity = (jidOrUser: string): boolean => {
      const norm = stripJidDevice(jidOrUser).toLowerCase();
      if (!norm) return false;
      const userPart = norm.split('@')[0]?.replace(/^\+/, '');
      return botIdentities.has(norm) || (Boolean(userPart) && botIdentities.has(userPart));
    };

    const rawMentioned: string[] = Array.isArray(dataObj?.mentionedJids)
      ? dataObj.mentionedJids.map((m: unknown) => stripJidDevice(String(m || '')).toLowerCase()).filter(Boolean)
      : [];

    // Anti-hidetag / anti-mass-tag: reject >5 mentions or mentions without literal '@' in text
    const isValidMentionPayload = rawMentioned.length <= 5 && incomingText.includes('@');
    const explicitPhoneMention =
      Boolean(sess.phone || dataObj?.botPhone) &&
      rawMentioned.length <= 5 &&
      incomingText.includes(`@${String(sess.phone || dataObj?.botPhone).replace(/^\+/, '')}`);

    const isBotMentioned =
      (Boolean(dataObj?.isMentioned) && isValidMentionPayload) ||
      (isValidMentionPayload && rawMentioned.some(matchesBotIdentity)) ||
      explicitPhoneMention;

    const quotedParticipant = stripJidDevice(String(dataObj?.quotedParticipant || '')).toLowerCase();
    const isReplyToBot =
      Boolean(dataObj?.isReplyToBot) ||
      (Boolean(quotedParticipant) && matchesBotIdentity(quotedParticipant));

    const triggered =
      groupConfig.triggerMode === 'MENTION_ONLY'
        ? isBotMentioned
        : groupConfig.triggerMode === 'REPLY_ONLY'
          ? isReplyToBot
          : isBotMentioned || isReplyToBot;

    if (!triggered) {
      return NextResponse.json({ success: true, skipped: 'group_not_mentioned_or_replied' });
    }

    const groupSenderJid = stripJidDevice(
      String(dataObj?.senderJid || rawFrom || '')
    );
    if (!groupSenderJid) {
      return NextResponse.json({ success: true, skipped: 'missing_group_sender' });
    }

    // Anti-ping-pong & flood guard in groups
    const effectiveCooldown = Math.max(2, Math.min(3600, Number(service.autoReplyCooldown ?? 3)));
    const allowedCooldown = await checkRateLimit(
      'WA_AUTO_REPLY',
      `${service.id}:${groupJid}:${groupSenderJid}`,
      1,
      effectiveCooldown
    );
    if (!allowedCooldown) {
      return NextResponse.json({ success: true, skipped: 'cooldown_active' });
    }
    const senderBurstOk = await checkRateLimit(
      'WA_GRP_SENDER_BURST',
      `${service.id}:${groupJid}:${groupSenderJid}`,
      6,
      60
    );
    const groupBurstOk = await checkRateLimit(
      'WA_GRP_TOTAL_BURST',
      `${service.id}:${groupJid}`,
      15,
      60
    );
    if (!senderBurstOk || !groupBurstOk) {
      return NextResponse.json({ success: true, skipped: 'group_rate_limited' });
    }

    // Strip @botPhone / @botLidUser from incoming text for cleaner AI/rule matching
    let cleaned = incomingText;
    for (const idToken of botIdentities) {
      if (/^[0-9]{5,25}$/.test(idToken)) {
        cleaned = cleaned.replace(new RegExp(`@${idToken}\\b`, 'gi'), '');
      }
    }
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    effectiveIncomingText = cleaned || 'Halo';

    quotedContextText = String(dataObj?.quotedText || '').trim().slice(0, 400);
    replyToMessageId = String(dataObj?.messageId || payload?.messageId || '').trim() || undefined;
    replyToSender = groupSenderJid;
    replyTarget = groupJid;
    historyKey = `${groupJid}:${groupSenderJid}`;
    cooldownKey = `${service.id}:${groupJid}:${groupSenderJid}`;
  } else {
    // Personal 1-on-1 chat: prefer full chatJid (@s.whatsapp.net or @lid)
    const senderJid =
      chatJid.endsWith('@s.whatsapp.net') || chatJid.endsWith('@lid')
        ? chatJid
        : rawFrom.endsWith('@s.whatsapp.net') || rawFrom.endsWith('@lid')
          ? rawFrom
          : rawFrom;

    replyTarget = senderJid.endsWith('@lid')
      ? senderJid
      : senderJid.replace(/@s\.whatsapp\.net$/i, '');
    historyKey = senderJid;
    cooldownKey = `${service.id}:${senderJid}`;
  }

  const rules = service.autoReplyEnabled ? parseAutoReplyRules(service.autoReplyRules) : [];
  const candidateRules =
    isGroupChat && service.aiAutoReplyEnabled
      ? rules.filter((r) => r.matchType !== 'ALL')
      : rules;
  const matched = matchAutoReplyRule(effectiveIncomingText, candidateRules);
  if (!matched && !service.aiAutoReplyEnabled) {
    return NextResponse.json({ success: true, skipped: 'no_rule_matched' });
  }

  // Per-sender cooldown for personal chats (groups already enforced above)
  if (!isGroupChat) {
    const cooldown = Math.min(3600, Math.max(0, Number(service.autoReplyCooldown ?? 3)));
    if (cooldown > 0) {
      const allowed = await checkRateLimit('WA_AUTO_REPLY', cooldownKey, 1, cooldown);
      if (!allowed) {
        return NextResponse.json({ success: true, skipped: 'cooldown_active' });
      }
    }
  }

  let replyText = matched?.replyText || '';
  let replySource: 'RULE' | 'AI' = 'RULE';
  let aiMediaUrl: string | undefined;

  if (!matched && service.aiAutoReplyEnabled) {
    try {
      const history = await getWaChatHistory(service.id, historyKey);
      const aiInputText = quotedContextText
        ? `[Replying to message: "${quotedContextText}"]\n${effectiveIncomingText}`
        : effectiveIncomingText;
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
        incomingText: aiInputText,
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

  const recipientPhone = replyTarget;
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

  const quotePayload =
    isGroupChat && replyToMessageId && replyToSender
      ? {
          replyToMessageId,
          replyToSender,
          replyToText: incomingText.slice(0, 300),
        }
      : {};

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
          ...quotePayload,
        });
      } catch {
        // Fallback to text-only if external product image URL is unreachable
        res = await sendWaMessageOnNode(sess.sessionKey, {
          to: recipientPhone,
          text: replyText,
          simulateTyping: sess.simulateTyping,
          ...quotePayload,
        });
      }
    } else {
      res = await sendWaMessageOnNode(sess.sessionKey, {
        to: recipientPhone,
        text: replyText,
        simulateTyping: sess.simulateTyping,
        ...quotePayload,
      });
    }
    await Promise.allSettled([
      prisma.whatsAppDeliveryLog.update({
        where: { id: reservation.logId },
        data: { status: 'SENT', messageId: res.data?.messageId || null },
      }),
      ...(replySource === 'AI'
        ? [appendWaChatHistory(service.id, historyKey, effectiveIncomingText, replyText)]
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
