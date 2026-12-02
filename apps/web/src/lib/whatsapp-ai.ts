import * as crypto from 'crypto';
import { prisma } from './prisma';
import { redis } from './redis';
import { decryptDeterministic } from './encryption';
import { validateClusterOrStorageEndpoint } from './ssrf';
import { updateWaWebhookOnNode } from './wa-gateway';
import {
  calculateTokenCostRp,
  ensureAiModelsExist,
  estimatePromptTokensFromBody,
  getAiGatewayConfig,
  recordAiUsageAndCharge,
  releaseAiBalanceHold,
  reserveAiBalanceHold,
} from './ai-gateway';

export type WaAiProvider = 'MASDIKA_AI' | 'CUSTOM_OPENAI' | 'GEMINI' | 'ANTHROPIC';

export interface WaQaPair {
  id: string;
  question: string;
  answer: string;
  enabled: boolean;
}

export interface WaProductItem {
  id: string;
  name: string;
  price: string;
  stock: string;
  buyUrl?: string;
  imageUrl?: string;
  description: string;
  enabled: boolean;
}

export interface WaRagChunk {
  id: string;
  title: string;
  content: string;
  source?: string;
  enabled: boolean;
}

export type WaGroupTriggerMode = 'MENTION_OR_REPLY' | 'MENTION_ONLY' | 'REPLY_ONLY';

export interface WaGroupReplyConfig {
  enabled: boolean;
  triggerMode: WaGroupTriggerMode;
  allowedGroupIds: string[];
  allowedGroupNames?: Record<string, string>;
}

export interface WaKnowledgeBase {
  qaPairs: WaQaPair[];
  products: WaProductItem[];
  ragChunks: WaRagChunk[];
  groupConfig?: WaGroupReplyConfig;
}

export interface WaChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const MEMORY_TTL_SEC = 1800; // 30 minutes
const MAX_HISTORY_TURNS = 8; // 4 user + 4 assistant messages
const inMemoryChatHistory = new Map<string, { turns: WaChatTurn[]; expiresAt: number }>();

export function sanitizeWaGroupConfig(input: any): WaGroupReplyConfig {
  const triggerRaw = String(input?.triggerMode || 'MENTION_OR_REPLY');
  const triggerMode: WaGroupTriggerMode =
    triggerRaw === 'MENTION_ONLY' || triggerRaw === 'REPLY_ONLY' || triggerRaw === 'MENTION_OR_REPLY'
      ? triggerRaw
      : 'MENTION_OR_REPLY';

  const allowedGroupIds: string[] = Array.isArray(input?.allowedGroupIds)
    ? Array.from(
        new Set<string>(
          input.allowedGroupIds
            .map((id: unknown) => String(id || '').trim().toLowerCase())
            .filter((id: string) => /^[0-9-]{5,40}@g\.us$/.test(id))
        )
      ).slice(0, 200)
    : [];

  const allowedGroupNames: Record<string, string> = {};
  if (input?.allowedGroupNames && typeof input.allowedGroupNames === 'object') {
    for (const gid of allowedGroupIds) {
      const rawName = (input.allowedGroupNames as Record<string, unknown>)[gid];
      if (typeof rawName === 'string' && rawName.trim()) {
        allowedGroupNames[gid] = rawName.trim().slice(0, 120);
      }
    }
  }

  return {
    enabled: Boolean(input?.enabled),
    triggerMode,
    allowedGroupIds,
    allowedGroupNames,
  };
}

export function parseWaKnowledgeBase(raw?: string | null): WaKnowledgeBase {
  if (!raw) {
    return {
      qaPairs: [],
      products: [],
      ragChunks: [],
      groupConfig: sanitizeWaGroupConfig(undefined),
    };
  }
  try {
    const parsed = JSON.parse(raw);
    return sanitizeWaKnowledgeBase(parsed);
  } catch {
    return {
      qaPairs: [],
      products: [],
      ragChunks: [],
      groupConfig: sanitizeWaGroupConfig(undefined),
    };
  }
}

export function sanitizeWaKnowledgeBase(input: any): WaKnowledgeBase {
  const qaPairs: WaQaPair[] = Array.isArray(input?.qaPairs)
    ? input.qaPairs
        .slice(0, 100)
        .filter((q: any) => q && typeof q === 'object' && String(q.question || '').trim() && String(q.answer || '').trim())
        .map((q: any, idx: number) => ({
          id: String(q.id || `qa-${idx + 1}`).slice(0, 50),
          question: String(q.question || '').trim().slice(0, 400),
          answer: String(q.answer || '').trim().slice(0, 2000),
          enabled: q.enabled !== false,
        }))
    : [];

  const products: WaProductItem[] = Array.isArray(input?.products)
    ? input.products
        .slice(0, 150)
        .filter((p: any) => p && typeof p === 'object' && String(p.name || '').trim())
        .map((p: any, idx: number) => {
          const rawBuyUrl = String(p.buyUrl || '').trim().slice(0, 500);
          const rawImageUrl = String(p.imageUrl || '').trim().slice(0, 500);
          return {
            id: String(p.id || `prod-${idx + 1}`).slice(0, 50),
            name: String(p.name || '').trim().slice(0, 160),
            price: String(p.price || '').trim().slice(0, 80),
            stock: String(p.stock || 'Available').trim().slice(0, 60),
            buyUrl: /^https?:\/\//i.test(rawBuyUrl) ? rawBuyUrl : undefined,
            imageUrl: /^https?:\/\//i.test(rawImageUrl) ? rawImageUrl : undefined,
            description: String(p.description || '').trim().slice(0, 1000),
            enabled: p.enabled !== false,
          };
        })
    : [];

  const ragChunks: WaRagChunk[] = Array.isArray(input?.ragChunks)
    ? input.ragChunks
        .slice(0, 100)
        .filter((c: any) => c && typeof c === 'object' && String(c.content || '').trim())
        .map((c: any, idx: number) => ({
          id: String(c.id || `rag-${idx + 1}`).slice(0, 50),
          title: String(c.title || `Knowledge #${idx + 1}`).trim().slice(0, 160),
          content: String(c.content || '').trim().slice(0, 3500),
          source: c.source ? String(c.source).trim().slice(0, 120) : undefined,
          enabled: c.enabled !== false,
        }))
    : [];

  return {
    qaPairs,
    products,
    ragChunks,
    groupConfig: sanitizeWaGroupConfig(input?.groupConfig),
  };
}

export function maskSecretKey(encryptedOrRaw?: string | null): string | null {
  if (!encryptedOrRaw) return null;
  let plain = encryptedOrRaw;
  try {
    plain = decryptDeterministic(encryptedOrRaw);
  } catch {
    // fallback if already plain
  }
  const s = String(plain || '').trim();
  if (!s) return null;
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function scoreMatch(queryTokens: string[], rawQuery: string, targetText: string): number {
  const lowerTarget = targetText.toLowerCase();
  const lowerQuery = rawQuery.toLowerCase().trim();
  let score = 0;
  if (lowerQuery.length >= 4 && lowerTarget.includes(lowerQuery)) {
    score += 6;
  }
  for (const tok of queryTokens) {
    if (lowerTarget.includes(tok)) {
      score += tok.length >= 5 ? 2.5 : 1.5;
    }
  }
  return score;
}

export function retrieveRelevantKnowledge(query: string, kb: WaKnowledgeBase): {
  contextText: string;
  retrievedCount: number;
  topProductImageUrl?: string;
} {
  const queryTokens = tokenize(query);
  const sections: string[] = [];
  let retrievedCount = 0;
  let topProductImageUrl: string | undefined;

  const activeQa = kb.qaPairs.filter((q) => q.enabled !== false);
  if (activeQa.length > 0) {
    const rankedQa = activeQa
      .map((q) => ({ q, score: scoreMatch(queryTokens, query, `${q.question} ${q.answer}`) }))
      .sort((a, b) => b.score - a.score);
    const pickedQa = (rankedQa[0]?.score > 0 ? rankedQa.filter((x) => x.score > 0) : rankedQa).slice(0, 6);
    if (pickedQa.length > 0) {
      retrievedCount += pickedQa.length;
      sections.push(
        `### FAQ / Q&A Knowledge\n` +
          pickedQa.map(({ q }) => `- Q: ${q.question}\n  A: ${q.answer}`).join('\n')
      );
    }
  }

  const activeProducts = kb.products.filter((p) => p.enabled !== false);
  if (activeProducts.length > 0) {
    const rankedProds = activeProducts
      .map((p) => ({
        p,
        score: scoreMatch(queryTokens, query, `${p.name} ${p.price} ${p.stock} ${p.description}`),
      }))
      .sort((a, b) => b.score - a.score);
    const topMatchedWithImage = rankedProds.find((x) => x.score > 0 && x.p.imageUrl);
    if (topMatchedWithImage?.p.imageUrl) {
      topProductImageUrl = topMatchedWithImage.p.imageUrl;
    }
    const pickedProds =
      activeProducts.length <= 10
        ? rankedProds
        : (rankedProds[0]?.score > 0 ? rankedProds.filter((x) => x.score > 0) : rankedProds).slice(0, 10);
    if (pickedProds.length > 0) {
      retrievedCount += pickedProds.length;
      sections.push(
        `### Product / Service Catalog\n` +
          pickedProds
            .map(
              ({ p }) =>
                `- **${p.name}**${p.price ? ` | Price: ${p.price}` : ''}${p.stock ? ` | Stock: ${p.stock}` : ''}${p.buyUrl ? ` | Order Link: ${p.buyUrl}` : ''}${p.description ? ` — ${p.description}` : ''}`
            )
            .join('\n')
      );
    }
  }

  const activeRag = kb.ragChunks.filter((c) => c.enabled !== false);
  if (activeRag.length > 0) {
    const rankedRag = activeRag
      .map((c) => ({ c, score: scoreMatch(queryTokens, query, `${c.title} ${c.content}`) }))
      .sort((a, b) => b.score - a.score);
    const pickedRag = (rankedRag[0]?.score > 0 ? rankedRag.filter((x) => x.score > 0) : rankedRag).slice(0, 5);
    if (pickedRag.length > 0) {
      retrievedCount += pickedRag.length;
      sections.push(
        `### Knowledge Documents (RAG)\n` +
          pickedRag.map(({ c }) => `[${c.title}]\n${c.content}`).join('\n\n')
      );
    }
  }

  return {
    contextText: sections.join('\n\n'),
    retrievedCount,
    topProductImageUrl,
  };
}

export async function getWaChatHistory(serviceId: number, senderKey: string): Promise<WaChatTurn[]> {
  const key = `wa_ai_mem:${serviceId}:${senderKey}`;
  if (redis) {
    try {
      const raw = await redis.get(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(-MAX_HISTORY_TURNS);
      }
    } catch {
      // fallback
    }
  }
  const mem = inMemoryChatHistory.get(key);
  if (mem && mem.expiresAt > Date.now()) {
    return mem.turns.slice(-MAX_HISTORY_TURNS);
  }
  return [];
}

export async function appendWaChatHistory(
  serviceId: number,
  senderKey: string,
  userMessage: string,
  assistantReply: string
): Promise<void> {
  const key = `wa_ai_mem:${serviceId}:${senderKey}`;
  const prev = await getWaChatHistory(serviceId, senderKey);
  const next: WaChatTurn[] = [
    ...prev,
    { role: 'user' as const, content: userMessage.slice(0, 1000) },
    { role: 'assistant' as const, content: assistantReply.slice(0, 1500) },
  ].slice(-MAX_HISTORY_TURNS);

  if (redis) {
    try {
      await redis.set(key, JSON.stringify(next), 'EX', MEMORY_TTL_SEC);
      return;
    } catch {
      // fallback
    }
  }
  inMemoryChatHistory.set(key, { turns: next, expiresAt: Date.now() + MEMORY_TTL_SEC * 1000 });
}

function resolveOpenAiCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v\d+$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

export async function generateWaAiReply(params: {
  userId: number;
  provider: string;
  baseUrl?: string | null;
  encryptedApiKey?: string | null;
  plainApiKey?: string | null;
  model?: string | null;
  systemPrompt?: string | null;
  temperature?: number;
  maxTokens?: number;
  knowledgeBase: WaKnowledgeBase;
  history?: WaChatTurn[];
  incomingText: string;
}): Promise<{ replyText: string; provider: string; model: string; retrievedCount: number; mediaUrl?: string }> {
  const provider = (['MASDIKA_AI', 'CUSTOM_OPENAI', 'GEMINI', 'ANTHROPIC'].includes(params.provider)
    ? params.provider
    : 'CUSTOM_OPENAI') as WaAiProvider;

  const defaultModel =
    provider === 'GEMINI'
      ? 'gemini-2.0-flash'
      : provider === 'ANTHROPIC'
        ? 'claude-3-5-haiku-latest'
        : 'gpt-4o-mini';

  const modelCandidates = (params.model || '')
    .split(/[\n,]+/)
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 5);
  if (modelCandidates.length === 0) modelCandidates.push(defaultModel);

  const timeoutMs = modelCandidates.length > 1 ? 15000 : 25000;
  let lastError: Error | null = null;
  for (const model of modelCandidates) {
    try {
      return await callSingleWaAiModel({ ...params, provider, model, timeoutMs });
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error(String(err || 'AI model failed'));
    }
  }
  throw lastError || new Error('All configured AI models failed.');
}

async function callSingleWaAiModel(params: {
  userId: number;
  provider: WaAiProvider;
  baseUrl?: string | null;
  encryptedApiKey?: string | null;
  plainApiKey?: string | null;
  model: string;
  timeoutMs: number;
  systemPrompt?: string | null;
  temperature?: number;
  maxTokens?: number;
  knowledgeBase: WaKnowledgeBase;
  history?: WaChatTurn[];
  incomingText: string;
}): Promise<{ replyText: string; provider: string; model: string; retrievedCount: number; mediaUrl?: string }> {
  const { provider, model, timeoutMs } = params;
  const temperature = Math.min(1.5, Math.max(0, Number.isFinite(params.temperature) ? Number(params.temperature) : 0.4));
  const maxTokens = Math.min(2048, Math.max(64, Math.floor(Number(params.maxTokens) || 500)));

  const { contextText, retrievedCount, topProductImageUrl } = retrieveRelevantKnowledge(
    params.incomingText,
    params.knowledgeBase
  );

  let safeMediaUrl: string | undefined;
  if (topProductImageUrl) {
    try {
      await validateClusterOrStorageEndpoint(topProductImageUrl, 'Product Photo URL');
      safeMediaUrl = topProductImageUrl;
    } catch {
      safeMediaUrl = undefined;
    }
  }

  const hasKnowledge = Boolean(contextText.trim());
  const customPersona = (params.systemPrompt || '').trim();

  const basePersona = hasKnowledge
    ? customPersona ||
      'You are a helpful, polite, and concise WhatsApp assistant. Answer in the same language as the user.'
    : customPersona ||
      'You are a smart, friendly, and helpful AI assistant on WhatsApp. Reply naturally, accurately, and concisely according to the context and language of the user message.';

  const fullSystemPrompt = hasKnowledge
    ? [
        basePersona,
        'Rules: Reply naturally for WhatsApp (clear, concise, friendly, no overly long essays). Prioritize facts, prices, packages, troubleshooting steps, links, and policies from the Knowledge Base below. When an item includes a Reference/Action Link, share that exact link when relevant. If specific store/company data is requested and missing from the Knowledge Base, politely let the user know.',
        `=== KNOWLEDGE BASE ===\n${contextText}`,
      ].join('\n\n')
    : [
        basePersona,
        'Keep responses natural and easy to read on WhatsApp (concise, helpful, and directly addressing what the user asked).',
      ].join('\n\n');

  const historyTurns = (params.history || []).slice(-MAX_HISTORY_TURNS);
  const messages = [
    { role: 'system' as const, content: fullSystemPrompt },
    ...historyTurns.map((h) => ({ role: h.role, content: h.content })),
    { role: 'user' as const, content: params.incomingText },
  ];

  // 1. Masdika AI Gateway (uses user's Masdika AI balance)
  if (provider === 'MASDIKA_AI') {
    await ensureAiModelsExist();
    const [config, modelRecord] = await Promise.all([
      getAiGatewayConfig(),
      prisma.aiModel.findFirst({ where: { modelId: model, isActive: true } }),
    ]);
    if (!modelRecord) {
      throw new Error(`Masdika AI model '${model}' not found or inactive.`);
    }
    if (!config.enabled || !config.upstreamKey) {
      throw new Error('Masdika AI Gateway is currently unavailable.');
    }

    const estimatedInput = estimatePromptTokensFromBody({ messages });
    const { costRp: estimatedCost } = calculateTokenCostRp(
      { inputTokens: estimatedInput, cachedTokens: 0, outputTokens: maxTokens },
      modelRecord,
      config.markupPercent
    );
    const holdRp = Math.max(1, Math.ceil(estimatedCost));
    const reserved = await reserveAiBalanceHold(params.userId, holdRp);
    if (!reserved) {
      throw new Error('Insufficient Masdika AI Gateway balance.');
    }

    const requestId = `wa-ai-${crypto.randomBytes(8).toString('hex')}`;
    const startedAt = Date.now();
    try {
      const upstreamRes = await fetch(`${config.upstreamUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${config.upstreamKey}`,
          'x-api-key': config.upstreamKey,
        },
        body: JSON.stringify({
          model: modelRecord.modelId,
          messages,
          max_completion_tokens: maxTokens,
          temperature,
          stream: false,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await upstreamRes.json().catch(() => null);
      if (!upstreamRes.ok || !data) {
        await releaseAiBalanceHold(params.userId, holdRp);
        throw new Error(data?.error?.message || 'Masdika AI Gateway upstream error.');
      }

      const usage = data.usage || {};
      const inputTokens = Number(usage.prompt_tokens || 0);
      const cachedTokens = Number(usage.prompt_tokens_details?.cached_tokens || 0);
      const outputTokens = Number(usage.completion_tokens || 0);
      const uncachedInput = Math.max(0, inputTokens - cachedTokens);
      const { costRp, upstreamCostRp } = calculateTokenCostRp(
        { inputTokens: uncachedInput, cachedTokens, outputTokens },
        modelRecord,
        config.markupPercent
      );
      await recordAiUsageAndCharge({
        userId: params.userId,
        apiKeyId: null,
        requestId,
        modelId: modelRecord.modelId,
        endpoint: '/v1/chat/completions',
        inputTokens: uncachedInput,
        cachedTokens,
        outputTokens,
        costRp,
        upstreamCostRp,
        latencyMs: Date.now() - startedAt,
        statusCode: 200,
        heldRp: holdRp,
      });

      const replyText = String(data.choices?.[0]?.message?.content || '').trim();
      if (!replyText) throw new Error('Empty response from Masdika AI model.');
      return { replyText, provider, model: modelRecord.modelId, retrievedCount, mediaUrl: safeMediaUrl };
    } catch (err) {
      await releaseAiBalanceHold(params.userId, holdRp).catch(() => {});
      throw err;
    }
  }

  // Resolve decrypted API key for BYO AI providers
  const apiKey = (
    params.plainApiKey ||
    (params.encryptedApiKey ? decryptDeterministic(params.encryptedApiKey) : '')
  ).trim();
  if (!apiKey) {
    throw new Error(`API key is required for ${provider}.`);
  }

  // 2. Google Gemini API
  if (provider === 'GEMINI') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = [
      ...historyTurns.map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.content }],
      })),
      { role: 'user', parts: [{ text: params.incomingText }] },
    ];
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: fullSystemPrompt }] },
        contents,
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      throw new Error(data?.error?.message || `Gemini API returned ${res.status}`);
    }
    const replyText = String(
      data.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('') || ''
    ).trim();
    if (!replyText) throw new Error('Empty response from Gemini API.');
    return { replyText, provider, model, retrievedCount, mediaUrl: safeMediaUrl };
  }

  // 3. Anthropic Claude API
  if (provider === 'ANTHROPIC') {
    const endpoint = params.baseUrl?.trim()
      ? `${params.baseUrl.trim().replace(/\/+$/, '')}/v1/messages`
      : 'https://api.anthropic.com/v1/messages';
    await validateClusterOrStorageEndpoint(endpoint, 'Anthropic Base URL');
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        system: fullSystemPrompt,
        max_tokens: maxTokens,
        temperature,
        messages: [
          ...historyTurns.map((h) => ({ role: h.role, content: h.content })),
          { role: 'user', content: params.incomingText },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      throw new Error(data?.error?.message || `Anthropic API returned ${res.status}`);
    }
    const replyText = String(
      data.content?.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('') || ''
    ).trim();
    if (!replyText) throw new Error('Empty response from Anthropic API.');
    return { replyText, provider, model, retrievedCount, mediaUrl: safeMediaUrl };
  }

  // 4. Custom OpenAI-Compatible API (9Router, OpenAI, Groq, DeepSeek, OpenRouter, etc.)
  const rawBaseUrl = (params.baseUrl || 'https://api.openai.com/v1').trim();
  const endpoint = resolveOpenAiCompletionsUrl(rawBaseUrl);
  await validateClusterOrStorageEndpoint(endpoint, 'AI API Base URL');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error?.message || `AI API returned ${res.status}`);
  }
  const replyText = String(data.choices?.[0]?.message?.content || '').trim();
  if (!replyText) throw new Error('Empty response from AI provider.');
  return { replyText, provider, model, retrievedCount, mediaUrl: safeMediaUrl };
}

export async function ensureBuiltInAutoReplyWebhooks(serviceId: number): Promise<void> {
  const sessions = await prisma.whatsAppSession.findMany({
    where: { serviceId },
    select: { id: true, sessionKey: true, label: true, webhookUrl: true, webhookSecret: true },
  });
  if (sessions.length === 0) return;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.masdika.id';
  for (const sess of sessions) {
    const builtInWebhook = `${baseUrl}/api/webhooks/whatsapp/${sess.sessionKey}`;
    if (!sess.webhookUrl || sess.webhookUrl.includes(`/api/webhooks/whatsapp/${sess.sessionKey}`)) {
      await updateWaWebhookOnNode(sess.sessionKey, {
        label: sess.label,
        webhookUrl: builtInWebhook,
        webhookSecret: sess.webhookSecret || '',
      }).catch(() => {});
      if (sess.webhookUrl !== builtInWebhook) {
        await prisma.whatsAppSession
          .update({ where: { id: sess.id }, data: { webhookUrl: builtInWebhook } })
          .catch(() => {});
      }
    }
  }
}
