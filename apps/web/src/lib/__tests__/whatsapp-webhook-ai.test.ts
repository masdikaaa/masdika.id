import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFindUniqueSession = vi.fn();
const mockLogUpdate = vi.fn();
const mockReserveQuota = vi.fn();
const mockSendWaMessage = vi.fn();
const mockCheckRateLimit = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    whatsAppSession: {
      findUnique: (...args: any[]) => mockFindUniqueSession(...args),
    },
    whatsAppDeliveryLog: {
      update: (...args: any[]) => mockLogUpdate(...args),
    },
    aiModel: {
      findFirst: vi.fn(),
    },
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: any[]) => mockCheckRateLimit(...args),
}));

vi.mock('@/lib/wa-gateway', () => ({
  reserveWaDailyQuota: (...args: any[]) => mockReserveQuota(...args),
  sendWaMessageOnNode: (...args: any[]) => mockSendWaMessage(...args),
  updateWaWebhookOnNode: vi.fn(),
}));

vi.mock('@/lib/ssrf', () => ({
  validateClusterOrStorageEndpoint: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/encryption', () => ({
  decryptDeterministic: vi.fn((v: string) => v),
  encryptDeterministic: vi.fn((v: string) => v),
}));

import { POST } from '@/app/api/webhooks/whatsapp/[sessionKey]/route';
import { generateWaAiReply } from '@/lib/whatsapp-ai';

function buildSignedRequest(sessionKey: string, secret: string, bodyObj: any): NextRequest {
  const rawBody = JSON.stringify(bodyObj);
  const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return new NextRequest(`https://www.masdika.id/api/webhooks/whatsapp/${sessionKey}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Masdika-Signature': sig,
    },
    body: rawBody,
  });
}

describe('WhatsApp Webhook JID & AI Contextual Prompting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue(true);
    mockReserveQuota.mockResolvedValue({ logId: 99 });
    mockLogUpdate.mockResolvedValue({});
    mockSendWaMessage.mockResolvedValue({ data: { messageId: 'msg-123' } });
    mockFindUniqueSession.mockResolvedValue({
      id: 15,
      sessionKey: 'wa_4_6a21fc783d27',
      webhookUrl: 'https://www.masdika.id/api/webhooks/whatsapp/wa_4_6a21fc783d27',
      webhookSecret: 'test-secret-32',
      service: {
        id: 4,
        userId: 1,
        status: 'RUNNING',
        dailySendLimit: 300,
        autoReplyEnabled: true,
        autoReplyCooldown: 60,
        autoReplyRules: JSON.stringify([
          { id: 'r1', keyword: 'halo', matchType: 'CONTAINS', replyText: 'Hai juga!', enabled: true },
        ]),
        aiAutoReplyEnabled: false,
      },
    });
  });

  it('replies to full @lid JID when wa-gateway sends bare digits in data.from and @lid in data.chat', async () => {
    const req = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      sessionId: 'wa_4_6a21fc783d27',
      data: {
        from: '142352916193333',
        chat: '142352916193333@lid',
        isGroup: false,
        text: 'Halo',
      },
    });

    const res = await POST(req, { params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.replied).toBe(true);
    expect(mockSendWaMessage).toHaveBeenCalledWith(
      'wa_4_6a21fc783d27',
      expect.objectContaining({
        to: '142352916193333@lid',
        text: 'Hai juga!',
      })
    );
  });

  it('skips @newsletter channels and @g.us group chats', async () => {
    const newsletterReq = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      data: {
        from: '120363309768020057',
        chat: '120363309768020057@newsletter',
        isGroup: false,
        text: 'Halo',
      },
    });
    const nlRes = await POST(newsletterReq, { params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }) });
    expect((await nlRes.json()).skipped).toBe('non_personal_chat');

    const groupReq = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      data: {
        from: '628123456789',
        chat: '120363177451408952@g.us',
        isGroup: true,
        text: 'Halo',
      },
    });
    const grpRes = await POST(groupReq, { params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }) });
    expect((await grpRes.json()).skipped).toBe('non_personal_chat');
    expect(mockSendWaMessage).not.toHaveBeenCalled();
  });

  it('omits Knowledge Base restrictions when untrained, and includes them when trained', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { content: 'Halo! Ada yang bisa dibantu?' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    await generateWaAiReply({
      userId: 1,
      provider: 'CUSTOM_OPENAI',
      baseUrl: 'https://api.openai.com/v1',
      plainApiKey: 'sk-test-key',
      model: 'gpt-4o-mini',
      knowledgeBase: { qaPairs: [], products: [], ragChunks: [] },
      incomingText: 'Siapa presiden pertama Indonesia?',
    });

    const untrainedBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body || '{}'));
    expect(untrainedBody.messages[0].content).not.toContain('=== KNOWLEDGE BASE ===');
    expect(untrainedBody.messages[0].content).not.toContain('Only state prices');

    await generateWaAiReply({
      userId: 1,
      provider: 'CUSTOM_OPENAI',
      baseUrl: 'https://api.openai.com/v1',
      plainApiKey: 'sk-test-key',
      model: 'gpt-4o-mini',
      knowledgeBase: {
        qaPairs: [{ id: 'q1', question: 'Jam buka?', answer: '08:00 - 17:00 WIB', enabled: true }],
        products: [],
        ragChunks: [],
      },
      incomingText: 'Jam buka kapan?',
    });

    const trainedBody = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body || '{}'));
    expect(trainedBody.messages[0].content).toContain('=== KNOWLEDGE BASE ===');
    expect(trainedBody.messages[0].content).toContain('08:00 - 17:00 WIB');

    fetchSpy.mockRestore();
  });

  it('skips group chats when groupConfig.enabled is false or group JID is not whitelisted', async () => {
    mockFindUniqueSession.mockResolvedValueOnce({
      id: 15,
      sessionKey: 'wa_4_6a21fc783d27',
      phone: '628111111111',
      webhookUrl: 'https://www.masdika.id/api/webhooks/whatsapp/wa_4_6a21fc783d27',
      webhookSecret: 'test-secret-32',
      service: {
        id: 4,
        userId: 1,
        status: 'RUNNING',
        dailySendLimit: 300,
        autoReplyEnabled: true,
        autoReplyCooldown: 3,
        autoReplyRules: JSON.stringify([
          { id: 'r1', keyword: 'halo', matchType: 'CONTAINS', replyText: 'Hai!', enabled: true },
        ]),
        aiAutoReplyEnabled: false,
        aiKnowledgeJson: JSON.stringify({
          qaPairs: [],
          products: [],
          ragChunks: [],
          groupConfig: {
            enabled: true,
            triggerMode: 'MENTION_OR_REPLY',
            allowedGroupIds: ['120363999999999999@g.us'],
          },
        }),
      },
    });

    const unapprovedReq = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      data: {
        messageId: 'MSG-1',
        from: '628123456789',
        senderJid: '628123456789@s.whatsapp.net',
        chat: '120363177451408952@g.us',
        isGroup: true,
        isMentioned: true,
        mentionedJids: ['628111111111@s.whatsapp.net'],
        text: '@628111111111 halo',
      },
    });
    const unapprovedRes = await POST(unapprovedReq, {
      params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }),
    });
    expect((await unapprovedRes.json()).skipped).toBe('group_not_allowed');
    expect(mockSendWaMessage).not.toHaveBeenCalled();
  });

  it('skips whitelisted group messages without @mention/reply or with hidetag (>5 mentions)', async () => {
    const baseSession = {
      id: 15,
      sessionKey: 'wa_4_6a21fc783d27',
      phone: '628111111111',
      webhookUrl: 'https://www.masdika.id/api/webhooks/whatsapp/wa_4_6a21fc783d27',
      webhookSecret: 'test-secret-32',
      service: {
        id: 4,
        userId: 1,
        status: 'RUNNING',
        dailySendLimit: 300,
        autoReplyEnabled: true,
        autoReplyCooldown: 3,
        autoReplyRules: JSON.stringify([
          { id: 'r1', keyword: 'halo', matchType: 'CONTAINS', replyText: 'Hai!', enabled: true },
        ]),
        aiAutoReplyEnabled: false,
        aiKnowledgeJson: JSON.stringify({
          qaPairs: [],
          products: [],
          ragChunks: [],
          groupConfig: {
            enabled: true,
            triggerMode: 'MENTION_OR_REPLY',
            allowedGroupIds: ['120363177451408952@g.us'],
          },
        }),
      },
    };
    mockFindUniqueSession.mockResolvedValue(baseSession);

    const normalChatReq = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      data: {
        messageId: 'MSG-2',
        from: '628123456789',
        senderJid: '628123456789@s.whatsapp.net',
        chat: '120363177451408952@g.us',
        isGroup: true,
        isMentioned: false,
        isReplyToBot: false,
        text: 'halo semua',
      },
    });
    const normalRes = await POST(normalChatReq, {
      params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }),
    });
    expect((await normalRes.json()).skipped).toBe('group_not_mentioned_or_replied');

    const hidetagReq = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      data: {
        messageId: 'MSG-3',
        from: '628123456789',
        senderJid: '628123456789@s.whatsapp.net',
        chat: '120363177451408952@g.us',
        isGroup: true,
        isMentioned: true,
        mentionedJids: [
          '628111111111@s.whatsapp.net',
          '628222@s.whatsapp.net',
          '628333@s.whatsapp.net',
          '628444@s.whatsapp.net',
          '628555@s.whatsapp.net',
          '628666@s.whatsapp.net',
        ],
        text: 'halo pengumuman tanpa @ tag',
      },
    });
    const hidetagRes = await POST(hidetagReq, {
      params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }),
    });
    expect((await hidetagRes.json()).skipped).toBe('group_not_mentioned_or_replied');
    expect(mockSendWaMessage).not.toHaveBeenCalled();
  });

  it('replies inside whitelisted group with native quote when @mentioned or replied-to-bot', async () => {
    mockFindUniqueSession.mockResolvedValue({
      id: 15,
      sessionKey: 'wa_4_6a21fc783d27',
      phone: '628111111111',
      webhookUrl: 'https://www.masdika.id/api/webhooks/whatsapp/wa_4_6a21fc783d27',
      webhookSecret: 'test-secret-32',
      service: {
        id: 4,
        userId: 1,
        status: 'RUNNING',
        dailySendLimit: 300,
        autoReplyEnabled: true,
        autoReplyCooldown: 3,
        autoReplyRules: JSON.stringify([
          { id: 'r1', keyword: 'halo', matchType: 'CONTAINS', replyText: 'Halo dari bot grup!', enabled: true },
        ]),
        aiAutoReplyEnabled: false,
        aiKnowledgeJson: JSON.stringify({
          qaPairs: [],
          products: [],
          ragChunks: [],
          groupConfig: {
            enabled: true,
            triggerMode: 'MENTION_OR_REPLY',
            allowedGroupIds: ['120363177451408952@g.us'],
          },
        }),
      },
    });

    const mentionReq = buildSignedRequest('wa_4_6a21fc783d27', 'test-secret-32', {
      event: 'message.received',
      data: {
        messageId: 'MSG-GRP-100',
        from: '628123456789',
        senderJid: '628123456789@s.whatsapp.net',
        chat: '120363177451408952@g.us',
        isGroup: true,
        isMentioned: true,
        mentionedJids: ['628111111111@s.whatsapp.net'],
        text: '@628111111111 halo',
      },
    });
    const res = await POST(mentionReq, {
      params: Promise.resolve({ sessionKey: 'wa_4_6a21fc783d27' }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.replied).toBe(true);
    expect(mockSendWaMessage).toHaveBeenCalledWith(
      'wa_4_6a21fc783d27',
      expect.objectContaining({
        to: '120363177451408952@g.us',
        text: 'Halo dari bot grup!',
        replyToMessageId: 'MSG-GRP-100',
        replyToSender: '628123456789@s.whatsapp.net',
      })
    );
  });
});
