import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { deleteWaSessionOnNode, getWaDailyUsedCount, getWaSessionStatusOnNode, updateWaWebhookOnNode } from '@/lib/wa-gateway';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';
import { deleteWhatsAppBannerFromRustFS, uploadWhatsAppBannerToRustFS } from '@/lib/rustfs';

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

  const dailyUsedToday = await getWaDailyUsedCount(prisma, service.id).catch(() => 0);

  return NextResponse.json({
    success: true,
    service: { ...service, dailyUsedToday, sessions: enrichedSessions },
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
      ? Math.min(3600, Math.max(15, Number(body.autoReplyCooldown) || 60))
      : undefined;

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
    },
  });

  // Ensure sessions without a custom external webhook point to built-in Masdika Auto-Reply webhook
  if (autoReplyEnabled === true && service.sessions.length > 0) {
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.masdika.id';
    for (const sess of service.sessions) {
      if (!sess.webhookUrl) {
        const builtInWebhook = `${baseUrl}/api/webhooks/whatsapp/${sess.sessionKey}`;
        await updateWaWebhookOnNode(sess.sessionKey, {
          label: sess.label,
          webhookUrl: builtInWebhook,
          webhookSecret: sess.webhookSecret || '',
        }).catch(() => {});
        await prisma.whatsAppSession
          .update({ where: { id: sess.id }, data: { webhookUrl: builtInWebhook } })
          .catch(() => {});
      }
    }
  }

  return NextResponse.json({ success: true, service: updated });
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
