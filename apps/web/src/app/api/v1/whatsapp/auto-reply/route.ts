import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authenticateWaApiKey, waApiError } from '@/lib/whatsapp-api';
import { encryptDeterministic } from '@/lib/encryption';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';
import { ensureBuiltInAutoReplyWebhooks, maskSecretKey, parseWaKnowledgeBase, sanitizeWaGroupConfig, sanitizeWaKnowledgeBase } from '@/lib/whatsapp-ai';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: 'WA_API_AUTOREPLY_GET', max: 60, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const serviceIdParam = req.nextUrl.searchParams.get('serviceId');
  const serviceIdFilter = serviceIdParam ? Number(serviceIdParam) : undefined;

  const service = await prisma.whatsAppService.findFirst({
    where: {
      userId: user.id,
      status: { not: 'TERMINATED' },
      ...(serviceIdFilter ? { id: serviceIdFilter } : {}),
    },
    orderBy: { createdAt: 'asc' },
  });

  if (!service) {
    return waApiError('WhatsApp service not found.', 404);
  }

  let rules: any[] = [];
  try {
    rules = service.autoReplyRules ? JSON.parse(service.autoReplyRules) : [];
  } catch {
    rules = [];
  }

  const parsedKb = parseWaKnowledgeBase(service.aiKnowledgeJson);
  return NextResponse.json({
    success: true,
    data: {
      serviceId: service.id,
      autoReplyEnabled: service.autoReplyEnabled,
      autoReplyCooldown: service.autoReplyCooldown,
      autoReplyRules: rules,
      aiAutoReplyEnabled: service.aiAutoReplyEnabled,
      aiProvider: service.aiProvider,
      aiBaseUrl: service.aiBaseUrl,
      hasAiApiKey: Boolean(service.aiApiKey),
      aiApiKeyMasked: maskSecretKey(service.aiApiKey),
      aiModel: service.aiModel,
      aiSystemPrompt: service.aiSystemPrompt,
      aiTemperature: service.aiTemperature,
      aiMaxTokens: service.aiMaxTokens,
      aiKnowledge: parsedKb,
      groupConfig: parsedKb.groupConfig,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: 'WA_API_AUTOREPLY_PATCH', max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return waApiError('Invalid JSON payload.', 400);
  }

  const serviceIdFilter =
    body.serviceId !== undefined && body.serviceId !== null ? Number(body.serviceId) : undefined;

  const service = await prisma.whatsAppService.findFirst({
    where: {
      userId: user.id,
      status: { not: 'TERMINATED' },
      ...(serviceIdFilter ? { id: serviceIdFilter } : {}),
    },
    orderBy: { createdAt: 'asc' },
  });

  if (!service) {
    return waApiError('WhatsApp service not found.', 404);
  }

  let autoReplyRulesJson: string | undefined;
  if (body.autoReplyRules !== undefined) {
    if (!Array.isArray(body.autoReplyRules)) {
      return waApiError('autoReplyRules must be an array.', 400);
    }
    const cleanRules = body.autoReplyRules
      .slice(0, 30)
      .filter((r: any) => r && typeof r === 'object' && String(r.replyText || '').trim().length > 0)
      .map((r: any, idx: number) => ({
        id: String(r.id || `rule-${idx + 1}`).slice(0, 40),
        keyword: String(r.keyword || '').trim().slice(0, 120),
        matchType: ['EXACT', 'CONTAINS', 'STARTS_WITH', 'ALL'].includes(String(r.matchType))
          ? String(r.matchType)
          : 'CONTAINS',
        replyText: String(r.replyText || '').trim().slice(0, 2000),
        enabled: r.enabled !== false,
      }));
    autoReplyRulesJson = JSON.stringify(cleanRules);
  }

  let aiBaseUrl: string | null | undefined;
  if (body.aiBaseUrl !== undefined) {
    const rawBase = String(body.aiBaseUrl || '').trim().slice(0, 300);
    if (!rawBase) {
      aiBaseUrl = null;
    } else {
      try {
        await validateClusterOrStorageEndpoint(rawBase, 'AI API Base URL');
        aiBaseUrl = rawBase.replace(/\/+$/, '');
      } catch (e: any) {
        return waApiError(e?.message || 'Invalid AI API Base URL', 400);
      }
    }
  }

  let aiApiKeyUpdate: string | null | undefined;
  if (body.clearAiApiKey === true) {
    aiApiKeyUpdate = null;
  } else if (typeof body.aiApiKey === 'string' && body.aiApiKey.trim().length > 0) {
    aiApiKeyUpdate = encryptDeterministic(body.aiApiKey.trim().slice(0, 500));
  }

  let aiKnowledgeJson: string | undefined;
  if (body.aiKnowledge !== undefined || body.groupConfig !== undefined) {
    const existingKb = parseWaKnowledgeBase(service.aiKnowledgeJson);
    const baseInput =
      body.aiKnowledge !== undefined && typeof body.aiKnowledge === 'object'
        ? body.aiKnowledge
        : existingKb;
    const mergedGroupConfig =
      body.groupConfig !== undefined
        ? sanitizeWaGroupConfig(body.groupConfig)
        : body.aiKnowledge?.groupConfig !== undefined
          ? sanitizeWaGroupConfig(body.aiKnowledge.groupConfig)
          : existingKb.groupConfig;
    const sanitized = sanitizeWaKnowledgeBase({
      ...baseInput,
      groupConfig: mergedGroupConfig,
    });
    const serialized = JSON.stringify(sanitized);
    if (serialized.length > 200_000) {
      return waApiError('aiKnowledge exceeds 200 KB limit.', 400);
    }
    aiKnowledgeJson = serialized;
  }

  const updated = await prisma.whatsAppService.update({
    where: { id: service.id },
    data: {
      ...(body.autoReplyEnabled !== undefined ? { autoReplyEnabled: Boolean(body.autoReplyEnabled) } : {}),
      ...(body.autoReplyCooldown !== undefined
        ? { autoReplyCooldown: Math.min(3600, Math.max(0, Number.isFinite(Number(body.autoReplyCooldown)) ? Number(body.autoReplyCooldown) : 60)) }
        : {}),
      ...(autoReplyRulesJson !== undefined ? { autoReplyRules: autoReplyRulesJson } : {}),
      ...(body.aiAutoReplyEnabled !== undefined ? { aiAutoReplyEnabled: Boolean(body.aiAutoReplyEnabled) } : {}),
      ...(body.aiProvider !== undefined &&
      ['MASDIKA_AI', 'CUSTOM_OPENAI', 'GEMINI', 'ANTHROPIC'].includes(String(body.aiProvider))
        ? { aiProvider: String(body.aiProvider) }
        : {}),
      ...(aiBaseUrl !== undefined ? { aiBaseUrl } : {}),
      ...(aiApiKeyUpdate !== undefined ? { aiApiKey: aiApiKeyUpdate } : {}),
      ...(body.aiModel !== undefined ? { aiModel: String(body.aiModel || '').trim().slice(0, 300) || 'gpt-4o-mini' } : {}),
      ...(body.aiSystemPrompt !== undefined
        ? { aiSystemPrompt: String(body.aiSystemPrompt || '').trim().slice(0, 6000) || null }
        : {}),
      ...(body.aiTemperature !== undefined
        ? { aiTemperature: Math.min(1.5, Math.max(0, Number(body.aiTemperature) || 0.4)) }
        : {}),
      ...(body.aiMaxTokens !== undefined
        ? { aiMaxTokens: Math.min(2048, Math.max(64, Math.floor(Number(body.aiMaxTokens) || 500))) }
        : {}),
      ...(aiKnowledgeJson !== undefined ? { aiKnowledgeJson } : {}),
    },
  });

  if (updated.autoReplyEnabled || updated.aiAutoReplyEnabled) {
    await ensureBuiltInAutoReplyWebhooks(updated.id).catch(() => {});
  }

  return NextResponse.json({
    success: true,
    data: {
      serviceId: updated.id,
      autoReplyEnabled: updated.autoReplyEnabled,
      aiAutoReplyEnabled: updated.aiAutoReplyEnabled,
      aiProvider: updated.aiProvider,
      aiModel: updated.aiModel,
      hasAiApiKey: Boolean(updated.aiApiKey),
    },
  });
}
