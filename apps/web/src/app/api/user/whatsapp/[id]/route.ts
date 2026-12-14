import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { deleteWaSessionOnNode, getWaDailyUsedCount, getWaSessionStatusOnNode, updateWaWebhookOnNode } from '@/lib/wa-gateway';
import { getDynamicWaPlans } from '@/lib/wa-plans-server';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';
import { deleteWhatsAppBannerFromRustFS, uploadWhatsAppBannerToRustFS } from '@/lib/rustfs';
import { encryptDeterministic } from '@/lib/encryption';
import { maskSecretKey, parseWaKnowledgeBase, sanitizeWaGroupConfig, sanitizeWaKnowledgeBase } from '@/lib/whatsapp-ai';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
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
    include: {
      sessions: { orderBy: { createdAt: 'desc' } },
    },
  });

  if (!service) {
    return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
  }

  // Sync live status/QR/queueDepth from Go whatsmeow node
  const enrichedSessions = await Promise.all(
    service.sessions.map(async (s) => {
      try {
        const live = await getWaSessionStatusOnNode(s.sessionKey);
        const nodeSess = live?.session;
        if (nodeSess) {
          const nextStatus = nodeSess.status || s.status;
          const nextPhone = nodeSess.phone || s.phone;
          const nextPushName = nodeSess.pushName || s.pushName;
          if (nextStatus !== s.status || nextPhone !== s.phone || nextPushName !== s.pushName) {
            await prisma.whatsAppSession
              .update({
                where: { id: s.id },
                data: { status: nextStatus, phone: nextPhone, pushName: nextPushName },
              })
              .catch(() => {});
          }
          return {
            ...s,
            status: nextStatus,
            phone: nextPhone,
            pushName: nextPushName,
            qrCode: nodeSess.qrCode || null,
            qrDataUrl: nodeSess.qrDataUrl || null,
            pairingCode: nodeSess.pairingCode || null,
            queueDepth: nodeSess.queueDepth || 0,
            lastError: nodeSess.lastError || null,
          };
        }
      } catch {}
      return {
        ...s,
        qrCode: null,
        qrDataUrl: null,
        pairingCode: null,
        queueDepth: 0,
        lastError: null,
      };
    })
  );

  const [dailyUsedToday, availableAiModels, dynamicPlans] = await Promise.all([
    getWaDailyUsedCount(prisma, service.id).catch(() => 0),
    prisma.aiModel
      .findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { modelId: true, name: true, provider: true },
      })
      .catch(() => []),
    getDynamicWaPlans(),
  ]);

  const { aiApiKey: rawEncryptedAiKey, ...safeService } = service;

  return NextResponse.json({
    success: true,
    service: {
      ...safeService,
      hasAiApiKey: Boolean(rawEncryptedAiKey),
      aiApiKeyMasked: maskSecretKey(rawEncryptedAiKey),
      aiKnowledge: parseWaKnowledgeBase(service.aiKnowledgeJson),
      dailyUsedToday,
      sessions: enrichedSessions,
    },
    availableAiModels,
    plans: dynamicPlans,
  });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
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
  if (!service) {
    return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  let autoReplyRulesJson: string | undefined = undefined;
  if (body.autoReplyRules !== undefined) {
    if (!Array.isArray(body.autoReplyRules)) {
      return NextResponse.json({ error: 'autoReplyRules must be an array' }, { status: 400 });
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

  const autoReplyEnabled =
    body.autoReplyEnabled !== undefined ? Boolean(body.autoReplyEnabled) : undefined;
  const autoReplyCooldown =
    body.autoReplyCooldown !== undefined
      ? Math.min(3600, Math.max(0, Number.isFinite(Number(body.autoReplyCooldown)) ? Number(body.autoReplyCooldown) : 60))
      : undefined;

  // AI Auto-Reply & Knowledge Base (RAG) validation
  const aiAutoReplyEnabled =
    body.aiAutoReplyEnabled !== undefined ? Boolean(body.aiAutoReplyEnabled) : undefined;
  const aiProvider =
    body.aiProvider !== undefined
      ? ['MASDIKA_AI', 'CUSTOM_OPENAI', 'GEMINI', 'ANTHROPIC'].includes(String(body.aiProvider))
        ? String(body.aiProvider)
        : 'CUSTOM_OPENAI'
      : undefined;

  let aiBaseUrl: string | null | undefined = undefined;
  if (body.aiBaseUrl !== undefined) {
    const rawBase = String(body.aiBaseUrl || '').trim().slice(0, 300);
    if (!rawBase) {
      aiBaseUrl = null;
    } else {
      try {
        await validateClusterOrStorageEndpoint(rawBase, 'AI API Base URL');
        aiBaseUrl = rawBase.replace(/\/+$/, '');
      } catch (e: any) {
        return NextResponse.json({ error: e?.message || 'Invalid AI API Base URL' }, { status: 400 });
      }
    }
  }

  let aiApiKeyUpdate: string | null | undefined = undefined;
  if (body.clearAiApiKey === true) {
    aiApiKeyUpdate = null;
  } else if (typeof body.aiApiKey === 'string' && body.aiApiKey.trim().length > 0) {
    const trimmedKey = body.aiApiKey.trim().slice(0, 500);
    aiApiKeyUpdate = encryptDeterministic(trimmedKey);
  }

  const aiModel =
    body.aiModel !== undefined
      ? String(body.aiModel || '').trim().slice(0, 300) || 'gpt-4o-mini'
      : undefined;
  const aiSystemPrompt =
    body.aiSystemPrompt !== undefined
      ? String(body.aiSystemPrompt || '').trim().slice(0, 6000) || null
      : undefined;
  const aiTemperature =
    body.aiTemperature !== undefined
      ? Math.min(1.5, Math.max(0, Number(body.aiTemperature) || 0.4))
      : undefined;
  const aiMaxTokens =
    body.aiMaxTokens !== undefined
      ? Math.min(2048, Math.max(64, Math.floor(Number(body.aiMaxTokens) || 500)))
      : undefined;

  let aiKnowledgeJson: string | undefined = undefined;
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
    const sanitizedKb = sanitizeWaKnowledgeBase({
      ...baseInput,
      groupConfig: mergedGroupConfig,
    });
    const serialized = JSON.stringify(sanitizedKb);
    if (serialized.length > 200_000) {
      return NextResponse.json(
        { error: 'Knowledge Base size exceeds 200 KB limit. Please trim large documents.' },
        { status: 400 }
      );
    }
    aiKnowledgeJson = serialized;
  }

  let defaultBannerUrl: string | null | undefined = undefined;
  if (body.defaultBannerUrl !== undefined) {
    const raw = String(body.defaultBannerUrl || '').trim();
    if (!raw) {
      await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl);
      defaultBannerUrl = null;
    } else if (raw.startsWith('rustfs://')) {
      defaultBannerUrl = raw;
    } else if (raw.startsWith('data:image/')) {
      const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) {
        return NextResponse.json({ error: 'Invalid base64 image format.' }, { status: 400 });
      }
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 2 * 1024 * 1024) {
        return NextResponse.json({ error: 'Banner image exceeds 2 MB limit.' }, { status: 400 });
      }
      const objectKey = await uploadWhatsAppBannerToRustFS({
        serviceId: service.id,
        buffer,
        contentType: match[1],
      });
      if (service.defaultBannerUrl && service.defaultBannerUrl !== `rustfs://${objectKey}`) {
        await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl);
      }
      defaultBannerUrl = `rustfs://${objectKey}`;
    } else {
      try {
        await validateClusterOrStorageEndpoint(raw, 'Banner URL');
        if (service.defaultBannerUrl?.startsWith('rustfs://')) {
          await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl);
        }
        defaultBannerUrl = raw;
      } catch (e: any) {
        return NextResponse.json({ error: e?.message || 'Invalid banner URL' }, { status: 400 });
      }
    }
  }

  const updated = await prisma.whatsAppService.update({
    where: { id: service.id },
    data: {
      ...(body.defaultBrandName !== undefined
        ? { defaultBrandName: String(body.defaultBrandName || '').trim().slice(0, 80) || 'Masdika Cloud' }
        : {}),
      ...(defaultBannerUrl !== undefined ? { defaultBannerUrl } : {}),
      ...(body.defaultFooterText !== undefined
        ? { defaultFooterText: String(body.defaultFooterText || '').trim().slice(0, 300) }
        : {}),
      ...(body.defaultCopyLabel !== undefined
        ? { defaultCopyLabel: String(body.defaultCopyLabel || '').trim().slice(0, 40) || 'Salin OTP' }
        : {}),
      ...(autoReplyEnabled !== undefined ? { autoReplyEnabled } : {}),
      ...(autoReplyCooldown !== undefined ? { autoReplyCooldown } : {}),
      ...(autoReplyRulesJson !== undefined ? { autoReplyRules: autoReplyRulesJson } : {}),
      ...(aiAutoReplyEnabled !== undefined ? { aiAutoReplyEnabled } : {}),
      ...(aiProvider !== undefined ? { aiProvider } : {}),
      ...(aiBaseUrl !== undefined ? { aiBaseUrl } : {}),
      ...(aiApiKeyUpdate !== undefined ? { aiApiKey: aiApiKeyUpdate } : {}),
      ...(aiModel !== undefined ? { aiModel } : {}),
      ...(aiSystemPrompt !== undefined ? { aiSystemPrompt } : {}),
      ...(aiTemperature !== undefined ? { aiTemperature } : {}),
      ...(aiMaxTokens !== undefined ? { aiMaxTokens } : {}),
      ...(aiKnowledgeJson !== undefined ? { aiKnowledgeJson } : {}),
    },
  });

  // Ensure sessions without a custom external webhook point to built-in Masdika Auto-Reply webhook
  if ((autoReplyEnabled === true || aiAutoReplyEnabled === true) && service.sessions.length > 0) {
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.masdika.id';
    for (const sess of service.sessions) {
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

  const { aiApiKey: updatedRawKey, ...safeUpdated } = updated;
  return NextResponse.json({
    success: true,
    service: {
      ...safeUpdated,
      hasAiApiKey: Boolean(updatedRawKey),
      aiApiKeyMasked: maskSecretKey(updatedRawKey),
      aiKnowledge: parseWaKnowledgeBase(updated.aiKnowledgeJson),
    },
  });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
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
  if (!service) {
    return NextResponse.json({ error: 'WhatsApp service not found' }, { status: 404 });
  }

  for (const sess of service.sessions) {
    await deleteWaSessionOnNode(sess.sessionKey).catch(() => {});
  }
  await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl).catch(() => {});

  await prisma.$transaction([
    prisma.whatsAppSession.deleteMany({ where: { serviceId: service.id } }),
    prisma.whatsAppService.update({
      where: { id: service.id },
      data: { status: 'TERMINATED', terminationDate: new Date() },
    }),
  ]);

  if (user.email) {
    const { sendTerminationEmail } = await import('@/lib/email');
    sendTerminationEmail(
      user.email,
      user.name || 'Customer',
      service.planName || 'WhatsApp OTP Gateway',
      service.name,
      'Terminated by user from dashboard'
    ).catch((err) => console.error('[WHATSAPP_TERMINATION_EMAIL_ERROR]', err));
  }

  return NextResponse.json({ success: true });
}
