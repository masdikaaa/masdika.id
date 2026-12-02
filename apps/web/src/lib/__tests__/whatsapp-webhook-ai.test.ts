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
});
