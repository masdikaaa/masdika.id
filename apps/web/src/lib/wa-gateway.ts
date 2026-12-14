import { prisma } from '@/lib/prisma';
import { decryptDeterministic } from '@/lib/encryption';

export interface WaGatewayPlan {
  id: string;
  name: string;
  tagline: string;
  monthlyPrice: number;
  hourlyRate: number;
  maxDevices: number;
  dailySendLimit: number;
  features: string[];
  popular?: boolean;
}

export const WA_GATEWAY_PLANS: WaGatewayPlan[] = [
  {
    id: 'wa-nano',
    name: 'WA Nano',
    tagline: 'Entry-level OTP & notifications for personal projects & UMKM',
    monthlyPrice: 5000,
    hourlyRate: 7,
    maxDevices: 1,
    dailySendLimit: 300,
    features: [
      '1 Active WhatsApp Device (QR / Pairing Code)',
      '300 Messages / Day',
      'Branded Image + OTP Card & Salin OTP',
      'Anti-Ban Queue + Random Jitter',
      'REST API & 30-Day Delivery Logs',
    ],
  },
  {
    id: 'wa-starter',
    name: 'WA Starter',
    tagline: 'Reliable transactional OTP for growing apps & online stores',
    monthlyPrice: 15000,
    hourlyRate: 21,
    maxDevices: 2,
    dailySendLimit: 1500,
    popular: true,
    features: [
      '2 Active WhatsApp Devices',
      '1,500 Messages / Day',
      'Media, PDF Invoice, Location & vCard',
      'Real-Time HMAC Webhooks + Ack Status',
      'Number Checker & Group Messaging',
    ],
  },
  {
    id: 'wa-pro',
    name: 'WA Pro',
    tagline: 'Multi-session gateway for SaaS, fintech & high-volume alerts',
    monthlyPrice: 35000,
    hourlyRate: 49,
    maxDevices: 5,
    dailySendLimit: 5000,
    features: [
      '5 Active WhatsApp Devices',
      '5,000 Messages / Day',
      'Bulk Broadcast Queue (up to 250/batch)',
      'Typing Simulation & Anti-Ban Protection',
      'Priority Queue + Full Webhook Events',
    ],
  },
  {
    id: 'wa-enterprise',
    name: 'WA Enterprise',
    tagline: 'Dedicated multi-device cluster quota for agencies & platforms',
    monthlyPrice: 75000,
    hourlyRate: 104,
    maxDevices: 15,
    dailySendLimit: 20000,
    features: [
      '15 Active WhatsApp Devices',
      '20,000 Messages / Day',
      'Unlimited Branded OTP Templates',
      'Batch Number Verification (100/call)',
      'Full REST API + 30-Day Audit Logs',
    ],
  },
];

export function findStrictWaPlanByIdOrName(input?: string | null): WaGatewayPlan | null {
  const key = (input || '').trim().toLowerCase();
  if (!key) return null;
  return WA_GATEWAY_PLANS.find((p) => p.id === key || p.name.toLowerCase() === key) || null;
}

export function getWaPlanByIdOrName(input?: string | null): WaGatewayPlan {
  return findStrictWaPlanByIdOrName(input) || WA_GATEWAY_PLANS[0];
}

export interface WaGatewayRuntimeConfig {
  enabled: boolean;
  configured: boolean;
  apiUrl: string;
  apiSecret: string;
}

const WA_SETTING_KEYS = ['wa_gateway_enabled', 'wa_gateway_url', 'wa_gateway_secret'] as const;

let cachedWaConfig: { data: WaGatewayRuntimeConfig; expiresAt: number } | null = null;

export function invalidateWaGatewayCache() {
  cachedWaConfig = null;
}

function tryDecryptSetting(val: string | undefined | null): string {
  if (!val) return '';
  try {
    return decryptDeterministic(val) || val;
  } catch {
    return val;
  }
}

export async function getWaGatewayRuntimeConfig(): Promise<WaGatewayRuntimeConfig> {
  if (cachedWaConfig && cachedWaConfig.expiresAt > Date.now()) {
    return cachedWaConfig.data;
  }

  const rows = await prisma.setting.findMany({
    where: { key: { in: [...WA_SETTING_KEYS] } },
  });
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  const enabled =
    map.wa_gateway_enabled !== undefined
      ? map.wa_gateway_enabled === 'true'
      : process.env.WA_GATEWAY_ENABLED !== 'false';

  const apiUrl = (map.wa_gateway_url || process.env.WA_GATEWAY_URL || 'http://192.168.79.23:30880')
    .trim()
    .replace(/\/+$/, '');

  const apiSecret = (
    tryDecryptSetting(map.wa_gateway_secret) ||
    process.env.WA_GATEWAY_SECRET ||
    ''
  ).trim();

  const data: WaGatewayRuntimeConfig = {
    enabled,
    configured: Boolean(enabled && apiUrl),
    apiUrl,
    apiSecret,
  };

  cachedWaConfig = { data, expiresAt: Date.now() + 30_000 };
  return data;
}

async function waFetch<T = any>(
  path: string,
  options: { method?: string; body?: any; timeoutMs?: number } = {}
): Promise<T> {
  const cfg = await getWaGatewayRuntimeConfig();
  if (!cfg.configured) {
    throw new Error('WhatsApp Gateway is not configured or disabled in Admin Settings.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 25_000);

  try {
    const res = await fetch(`${cfg.apiUrl}${path}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiSecret ? { 'X-Internal-Secret': cfg.apiSecret } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `WA Gateway returned HTTP ${res.status}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function getWaGatewayHealth(overrideUrl?: string, overrideSecret?: string) {
  const cfg = await getWaGatewayRuntimeConfig();
  const targetUrl = (overrideUrl || cfg.apiUrl).trim().replace(/\/+$/, '');
  const targetSecret = (overrideSecret || cfg.apiSecret).trim();
  if (!targetUrl) throw new Error('WA Gateway URL is required');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const healthRes = await fetch(`${targetUrl}/healthz`, { signal: controller.signal, cache: 'no-store' });
    const healthJson = await healthRes.json().catch(() => ({}));
    if (!healthRes.ok || !healthJson?.ok) {
      throw new Error(healthJson?.error || `Health check failed (HTTP ${healthRes.status})`);
    }
    // Also verify internal secret auth
    const authRes = await fetch(`${targetUrl}/api/sessions`, {
      headers: targetSecret ? { 'X-Internal-Secret': targetSecret } : {},
      signal: controller.signal,
      cache: 'no-store',
    });
    if (authRes.status === 401) {
      throw new Error('Health OK, but X-Internal-Secret authentication failed (401).');
    }
    return healthJson;
  } finally {
    clearTimeout(timer);
  }
}

export async function connectWaSessionOnNode(
  sessionKey: string,
  payload: { label?: string; webhookUrl?: string; webhookSecret?: string; pairingPhone?: string }
) {
  return waFetch<{ success: boolean; session: any }>(`/api/sessions/${encodeURIComponent(sessionKey)}/connect`, {
    method: 'POST',
    body: payload,
    timeoutMs: 20_000,
  });
}

export async function getWaSessionStatusOnNode(sessionKey: string) {
  return waFetch<{ success: boolean; session: any }>(`/api/sessions/${encodeURIComponent(sessionKey)}/status`, {
    method: 'GET',
    timeoutMs: 10_000,
  });
}

export async function pauseWaSessionOnNode(sessionKey: string) {
  return waFetch(`/api/sessions/${encodeURIComponent(sessionKey)}/pause`, { method: 'POST' });
}

export async function resumeWaSessionOnNode(sessionKey: string) {
  return waFetch(`/api/sessions/${encodeURIComponent(sessionKey)}/resume`, { method: 'POST' });
}

export async function logoutWaSessionOnNode(sessionKey: string) {
  return waFetch(`/api/sessions/${encodeURIComponent(sessionKey)}/logout`, { method: 'POST' });
}

export async function deleteWaSessionOnNode(sessionKey: string) {
  return waFetch(`/api/sessions/${encodeURIComponent(sessionKey)}`, { method: 'DELETE' });
}

export async function updateWaWebhookOnNode(
  sessionKey: string,
  payload: { label?: string; webhookUrl?: string; webhookSecret?: string }
) {
  return waFetch(`/api/sessions/${encodeURIComponent(sessionKey)}/webhook`, {
    method: 'POST',
    body: payload,
  });
}

export async function sendWaMessageOnNode(
  sessionKey: string,
  payload: {
    to: string;
    message?: string;
    text?: string;
    mediaBase64?: string;
    mediaUrl?: string;
    mimeType?: string;
    filename?: string;
    caption?: string;
    location?: { latitude: number; longitude: number; name?: string; address?: string };
    contact?: { name: string; phone: string };
    simulateTyping?: boolean;
    delayMs?: number;
    replyToMessageId?: string;
    replyToSender?: string;
    replyToText?: string;
  }
) {
  return waFetch<{ success: boolean; data: { messageId: string; to: string; status: string } }>(
    `/api/sessions/${encodeURIComponent(sessionKey)}/send`,
    { method: 'POST', body: payload, timeoutMs: 45_000 }
  );
}

export async function sendWaBulkOnNode(
  sessionKey: string,
  payload: {
    recipients: string[];
    message?: string;
    mediaUrl?: string;
    mediaBase64?: string;
    mimeType?: string;
    filename?: string;
    simulateTyping?: boolean;
    delayMs?: number;
  }
) {
  return waFetch<{ success: boolean; queued: number; queueDepth: number }>(
    `/api/sessions/${encodeURIComponent(sessionKey)}/send-bulk`,
    { method: 'POST', body: payload, timeoutMs: 25_000 }
  );
}

export async function checkWaNumberOnNode(sessionKey: string, payload: { phone?: string; phones?: string[] }) {
  return waFetch<{ success: boolean; registered: boolean; jid: string; results: any[] }>(
    `/api/sessions/${encodeURIComponent(sessionKey)}/check-number`,
    { method: 'POST', body: payload }
  );
}

export async function getWaGroupsOnNode(sessionKey: string) {
  return waFetch<{
    success: boolean;
    groups: Array<{
      id: string;
      name: string;
      participantCount?: number;
      avatarUrl?: string | null;
      pictureUrl?: string | null;
      profilePicUrl?: string | null;
    }>;
  }>(
    `/api/sessions/${encodeURIComponent(sessionKey)}/groups`,
    { method: 'GET' }
  );
}

export function buildBrandedOtpText(params: {
  otpCode: string;
  brandName?: string | null;
  footerText?: string | null;
  customMessage?: string | null;
}) {
  const brand = (params.brandName || 'Masdika Cloud').trim();
  const footer = (params.footerText || 'Jangan bagikan kode ini kepada siapapun termasuk pihak ' + brand + '.').trim();
  if (params.customMessage && params.customMessage.trim()) {
    return params.customMessage
      .replace(/\{otp\}/gi, params.otpCode)
      .replace(/\{brand\}/gi, brand);
  }
  return `Kode verifikasi (OTP) Anda adalah:\n*${params.otpCode}*\n\n${footer}\n\n*${brand}*`;
}

export function getWaWibStartOfDay(now = new Date()): Date {
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const wib = new Date(now.getTime() + wibOffsetMs);
  wib.setUTCHours(0, 0, 0, 0);
  return new Date(wib.getTime() - wibOffsetMs);
}

/** Counts messages sent/queued/sending today (WIB) for a service, including bulk batch counts. */
export async function getWaDailyUsedCount(
  tx: { whatsAppDeliveryLog: typeof prisma.whatsAppDeliveryLog },
  serviceId: number
): Promise<number> {
  const startOfDay = getWaWibStartOfDay();
  const logs = await tx.whatsAppDeliveryLog.findMany({
    where: {
      serviceId,
      createdAt: { gte: startOfDay },
      status: { in: ['SENT', 'QUEUED', 'SENDING'] },
    },
    select: { messageType: true, recipient: true },
  });
  let total = 0;
  for (const row of logs) {
    if (row.messageType === 'BULK') {
      const m = row.recipient.match(/^(\d+)\s+recipients/i);
      total += m ? Math.max(1, Number(m[1])) : 1;
    } else {
      total += 1;
    }
  }
  return total;
}

/**
 * Atomically reserves daily send quota inside PostgreSQL using an advisory lock
 * so concurrent single/bulk sends cannot exceed the plan's dailySendLimit.
 */
export async function reserveWaDailyQuota(params: {
  serviceId: number;
  sessionId: number;
  userId: number;
  recipient: string;
  messageType: string;
  preview: string;
  dailyLimit: number;
  requestedCount?: number;
}): Promise<{ logId: number; usedBefore: number; remainingAfter: number }> {
  const requestedCount = Math.max(1, Math.floor(params.requestedCount ?? 1));
  const dailyLimit = Math.max(1, Math.floor(params.dailyLimit));

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${params.serviceId + 7800000})`;
    const svc = await tx.whatsAppService.findUnique({
      where: { id: params.serviceId },
      select: { dailySendLimit: true, status: true, planName: true },
    });
    if (!svc || svc.status !== 'RUNNING') {
      throw new Error('WA_SERVICE_NOT_RUNNING');
    }
    const effectiveLimit = Math.max(1, Number(svc.dailySendLimit) || dailyLimit);
    const usedBefore = await getWaDailyUsedCount(tx, params.serviceId);
    if (usedBefore + requestedCount > effectiveLimit) {
      const remaining = Math.max(0, effectiveLimit - usedBefore);
      throw new Error(
        `WA_DAILY_LIMIT_EXCEEDED:Daily send limit (${effectiveLimit}/day for ${svc.planName}) reached. Remaining today: ${remaining}.`
      );
    }
    const log = await tx.whatsAppDeliveryLog.create({
      data: {
        serviceId: params.serviceId,
        sessionId: params.sessionId,
        userId: params.userId,
        recipient: params.recipient,
        messageType: params.messageType,
        status: 'SENDING',
        preview: params.preview.slice(0, 300),
      },
      select: { id: true },
    });
    return {
      logId: log.id,
      usedBefore,
      remainingAfter: Math.max(0, effectiveLimit - usedBefore - requestedCount),
    };
  });
}
