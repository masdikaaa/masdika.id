import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { checkRateLimit } from '@/lib/rate-limit';
import { generateWaAiReply, parseWaKnowledgeBase, sanitizeWaKnowledgeBase } from '@/lib/whatsapp-ai';

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;

  const allowed = await checkRateLimit('WA_AI_TEST', String(user.id), 20, 60);
  if (!allowed) {
    return NextResponse.json({ error: 'Too many AI simulator requests. Please wait a minute.' }, { status: 429 });
  }

  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.whatsAppService.findFirst({
    where: { id: serviceId, userId: user.id },
  });
  if (!service) {
    return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const testMessage = String(body?.message || '').trim();
  if (!testMessage) {
    return NextResponse.json({ error: 'Test message is required.' }, { status: 400 });
  }

  const kb = body?.aiKnowledge
    ? sanitizeWaKnowledgeBase(body.aiKnowledge)
    : parseWaKnowledgeBase(service.aiKnowledgeJson);

  const history = Array.isArray(body?.history)
    ? body.history
        .slice(-8)
        .filter((h: any) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
        .map((h: any) => ({ role: h.role as 'user' | 'assistant', content: String(h.content) }))
    : [];

  try {
    const result = await generateWaAiReply({
      userId: user.id,
      provider: String(body?.aiProvider || service.aiProvider || 'CUSTOM_OPENAI'),
      baseUrl: body?.aiBaseUrl !== undefined ? String(body.aiBaseUrl || '') : service.aiBaseUrl,
      encryptedApiKey: service.aiApiKey,
      plainApiKey: typeof body?.aiApiKey === 'string' && body.aiApiKey.trim() ? body.aiApiKey.trim() : undefined,
      model: body?.aiModel !== undefined ? String(body.aiModel || '') : service.aiModel,
      systemPrompt:
        body?.aiSystemPrompt !== undefined ? String(body.aiSystemPrompt || '') : service.aiSystemPrompt,
      temperature: body?.aiTemperature !== undefined ? Number(body.aiTemperature) : service.aiTemperature,
      maxTokens: body?.aiMaxTokens !== undefined ? Number(body.aiMaxTokens) : service.aiMaxTokens,
      knowledgeBase: kb,
      history,
      incomingText: testMessage,
    });

    return NextResponse.json({
      success: true,
      replyText: result.replyText,
      mediaUrl: result.mediaUrl || null,
      provider: result.provider,
      model: result.model,
      retrievedCount: result.retrievedCount,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to generate AI test reply' },
      { status: 400 }
    );
  }
}
