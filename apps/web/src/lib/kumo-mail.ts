import { prisma } from '@/lib/prisma';
import { decryptDeterministic } from '@/lib/encryption';

export interface SmtpRuntimeConfig {
  enabled: boolean;
  configured: boolean;
  apiUrl: string;
  apiKey: string;
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  publicIp: string;
}

const SMTP_SETTING_KEYS = [
  'smtp_service_enabled',
  'smtp_api_url',
  'smtp_api_key',
  'smtp_host',
  'smtp_port',
  'imap_host',
  'imap_port',
  'smtp_public_ip',
] as const;

let cachedConfig: { data: SmtpRuntimeConfig; expiresAt: number } | null = null;

export function invalidateSmtpConfigCache() {
  cachedConfig = null;
}

function decryptSafe(val: string | undefined): string {
  if (!val) return '';
  try {
    return decryptDeterministic(val) || val;
  } catch {
    return val;
  }
}

export async function getSmtpRuntimeConfig(): Promise<SmtpRuntimeConfig> {
  if (cachedConfig && Date.now() < cachedConfig.expiresAt) {
    return cachedConfig.data;
  }

  const rows = await prisma.setting.findMany({
    where: { key: { in: [...SMTP_SETTING_KEYS] } },
  });
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;

  const enabled = (map.smtp_service_enabled ?? process.env.SMTP_SERVICE_ENABLED ?? 'true') !== 'false';
  const apiUrl = (map.smtp_api_url || process.env.SMTP_CONTROL_API_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (decryptSafe(map.smtp_api_key) || process.env.SMTP_CONTROL_API_KEY || '').trim();
  const smtpHost = (map.smtp_host || process.env.KUMO_SMTP_HOST || 'smtp.masdikacloud.my.id').trim();
  const smtpPort = Number(map.smtp_port || process.env.KUMO_SMTP_PORT || 587) || 587;
  const imapHost = (map.imap_host || process.env.KUMO_IMAP_HOST || smtpHost).trim();
  const imapPort = Number(map.imap_port || process.env.KUMO_IMAP_PORT || 993) || 993;
  const publicIp = (map.smtp_public_ip || process.env.KUMO_PUBLIC_IP || '103.247.10.61').trim();

  const cfg: SmtpRuntimeConfig = {
    enabled,
    configured: Boolean(apiUrl && apiKey),
    apiUrl,
    apiKey,
    smtpHost,
    smtpPort,
    imapHost,
    imapPort,
    publicIp,
  };

  cachedConfig = { data: cfg, expiresAt: Date.now() + 15_000 };
  return cfg;
}

async function mailAgentRequest<T = any>(
  path: string,
  options: { method?: string; body?: any; overrideUrl?: string; overrideKey?: string; timeoutMs?: number } = {}
): Promise<T> {
  const cfg = await getSmtpRuntimeConfig();
  const baseUrl = (options.overrideUrl || cfg.apiUrl).replace(/\/+$/, '');
  const apiKey = options.overrideKey || cfg.apiKey;

  if (!baseUrl || !apiKey) {
    throw new Error('KumoMTA Mail Control API is not configured in Admin Settings.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers: {
        'X-API-Key': apiKey,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    if (!res.ok) {
      throw new Error(json?.error || json?.message || `Mail Control API returned HTTP ${res.status}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function testSmtpConnection(params: {
  apiUrl: string;
  apiKey: string;
}): Promise<{ success: boolean; message: string; latencyMs?: number; details?: any }> {
  const started = Date.now();
  try {
    const data = await mailAgentRequest<any>('/health', {
      overrideUrl: params.apiUrl,
      overrideKey: params.apiKey,
      timeoutMs: 6000,
    });
    const latencyMs = Date.now() - started;
    return {
      success: true,
      message: `Connected to KumoMTA (${data.kumomta || 'active'}) & Dovecot (${data.dovecot || 'active'}) on ${data.hostname || 'mail node'}`,
      latencyMs,
      details: data,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Failed to connect to KumoMTA Mail Control API',
      latencyMs: Date.now() - started,
    };
  }
}

export const DEFAULT_SHARED_MAIL_DOMAIN = 'masdikacloud.my.id';

export async function provisionMailDomainOnNode(domain: string): Promise<{
  dkimSelector: string;
  dkimPublicKey: string;
  spfRecord: string;
  dmarcRecord: string;
  mxRecord: string;
}> {
  return mailAgentRequest('/domains', { method: 'POST', body: { domain } });
}

export async function deleteMailDomainOnNode(domain: string): Promise<void> {
  if (domain.trim().toLowerCase() === DEFAULT_SHARED_MAIL_DOMAIN) return;
  await mailAgentRequest(`/domains/${encodeURIComponent(domain)}`, { method: 'DELETE' });
}

export async function provisionMailboxOnNode(params: {
  email: string;
  password: string;
  quotaMb: number;
  disableStrictFromCheck?: boolean;
  discardIncoming?: boolean;
}): Promise<void> {
  await mailAgentRequest('/mailboxes', { method: 'POST', body: params });
}

export async function updateMailboxSettingsOnNode(params: {
  email: string;
  disableStrictFromCheck: boolean;
  discardIncoming: boolean;
}): Promise<void> {
  await mailAgentRequest(`/mailboxes/${encodeURIComponent(params.email)}/settings`, {
    method: 'PATCH',
    body: {
      disableStrictFromCheck: params.disableStrictFromCheck,
      discardIncoming: params.discardIncoming,
    },
  }).catch(() => {});
}

export async function setMailboxSuspendedOnNode(email: string, suspended: boolean): Promise<void> {
  await mailAgentRequest(`/mailboxes/${encodeURIComponent(email)}/status`, {
    method: 'PATCH',
    body: { suspended },
  });
}

export async function deleteMailboxOnNode(email: string): Promise<void> {
  await mailAgentRequest(`/mailboxes/${encodeURIComponent(email)}`, { method: 'DELETE' });
}

export async function sendMailViaNode(params: {
  from: string;
  fromName?: string;
  organization?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  inReplyTo?: string;
  attachments?: Array<{ filename: string; contentType: string; contentBase64: string }>;
  authUser: string;
}): Promise<{ messageId?: string; status: string; rawBase64?: string }> {
  return mailAgentRequest('/send', { method: 'POST', body: params, timeoutMs: 60_000 });
}

export async function learnSpamOnNode(action: 'spam' | 'ham', rawBase64: string): Promise<void> {
  if (!rawBase64) return;
  try {
    await mailAgentRequest('/spam-learn', { method: 'POST', body: { action, rawBase64 }, timeoutMs: 5000 });
  } catch {}
}

export interface MailboxUsageStats {
  email: string;
  usedBytes: number;
  messageCount: number;
  folders: Record<string, { bytes: number; messages: number }>;
}

export async function getMailboxUsageFromNode(emails: string[]): Promise<MailboxUsageStats[]> {
  if (!emails.length) return [];
  try {
    const res = await mailAgentRequest<{ usage: MailboxUsageStats[] }>(
      `/usage?emails=${encodeURIComponent(emails.join(','))}`,
      { timeoutMs: 5000 }
    );
    return res.usage || [];
  } catch {
    return [];
  }
}

export interface EmailClusterCapacity {
  available: boolean;
  totalPoolGb: number;
  allocatedGb: number;
  freeGb: number;
  reason?: string;
}

export async function getEmailClusterCapacity(): Promise<EmailClusterCapacity> {
  try {
    const [cfg, poolSetting, agg] = await Promise.all([
      getSmtpRuntimeConfig(),
      prisma.setting.findUnique({ where: { key: 'smtp_max_pool_gb' } }),
      prisma.emailService.aggregate({
        _sum: { storageGb: true },
        where: { status: { not: 'TERMINATED' } },
      }),
    ]);

    const totalPoolGb = Math.max(10, Number(poolSetting?.value || 500) || 500);
    const allocatedGb = Number(agg._sum.storageGb || 0);
    let freeGb = Math.max(0, totalPoolGb - allocatedGb);

    if (!cfg.enabled || !cfg.configured) {
      return {
        available: false,
        totalPoolGb,
        allocatedGb,
        freeGb: 0,
        reason: 'Email & SMTP Relay cluster is disabled or not configured',
      };
    }

    const health = await testSmtpConnection({ apiUrl: cfg.apiUrl, apiKey: cfg.apiKey });
    if (!health.success) {
      return {
        available: false,
        totalPoolGb,
        allocatedGb,
        freeGb: 0,
        reason: health.message || 'Mail server cluster is offline',
      };
    }

    // If mail agent reports physical free disk space, also respect it
    const diskFreeGb = health.details?.diskFreeGb;
    if (diskFreeGb !== undefined && Number.isFinite(Number(diskFreeGb))) {
      freeGb = Math.min(freeGb, Math.max(0, Number(diskFreeGb)));
    }

    return {
      available: freeGb > 0,
      totalPoolGb,
      allocatedGb,
      freeGb,
      reason: freeGb <= 0 ? 'Mail server storage capacity is full' : undefined,
    };
  } catch (error: any) {
    return {
      available: false,
      totalPoolGb: 500,
      allocatedGb: 0,
      freeGb: 0,
      reason: error?.message || 'Failed to check mail server capacity',
    };
  }
}

export async function getMailLogsFromNode(domain?: string, limit = 50): Promise<any[]> {
  const qs = new URLSearchParams();
  if (domain) qs.set('domain', domain);
  qs.set('limit', String(limit));
  const res = await mailAgentRequest<{ logs: any[] }>(`/logs?${qs.toString()}`);
  return Array.isArray(res?.logs) ? res.logs : [];
}

export async function rotateMailDomainDkimOnNode(domain: string, selector?: string): Promise<{
  success: boolean;
  domain: string;
  dkimSelector: string;
  dkimPublicKey: string;
  dnsRecordName: string;
  dnsRecordType: string;
  dnsRecordValue: string;
}> {
  return mailAgentRequest(`/domains/${encodeURIComponent(domain)}/rotate-dkim`, {
    method: 'POST',
    body: { selector },
  });
}

export interface MailboxAutoresponderConfig {
  enabled: boolean;
  subject: string;
  body: string;
  startDate: string | null;
  endDate: string | null;
}

export async function getMailboxAutoresponderFromNode(email: string): Promise<MailboxAutoresponderConfig> {
  const res = await mailAgentRequest<{ email: string; autoresponder: MailboxAutoresponderConfig }>(
    `/mailboxes/${encodeURIComponent(email)}/autoresponder`
  );
  return res.autoresponder;
}

export async function setMailboxAutoresponderOnNode(
  email: string,
  autoresponder: {
    enabled: boolean;
    subject?: string;
    body?: string;
    startDate?: string | null;
    endDate?: string | null;
  }
): Promise<void> {
  await mailAgentRequest(`/mailboxes/${encodeURIComponent(email)}/autoresponder`, {
    method: 'POST',
    body: autoresponder,
  });
}

