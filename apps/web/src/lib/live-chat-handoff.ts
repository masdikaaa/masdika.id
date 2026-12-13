import { prisma } from '@/lib/prisma';

const AGENT_HANDOFF_COOLDOWN_MS = 15 * 60 * 1000;

export type LiveChatEscalationKind = 'HUMAN_REQUEST' | 'COMPLAINT';

export function escapeHtmlForEmail(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function wantsHumanAgent(message: string): boolean {
  const normalized = message
    .toLowerCase()
    .replace(/\b(hermes\s+agent|ai\s+agent)\b/g, ' ')
    .trim();
  if (!normalized) return false;

  const patterns: RegExp[] = [
    /\b(sambung(?:kan)?|hubungkan|oper|alihkan|panggil(?:kan)?|minta|butuh|bicara|ngobrol|chat)\b.{0,30}\b(admin|agent|cs|customer\s*service|staff|manusia|orang|support|teknisi|live\s*chat)\b/i,
    /\b(admin|agent|cs|customer\s*service|live\s*agent|human\s*agent|human|support)\b.{0,25}\b(dong|tolong|please|now|sekarang|bisa|ada|mana|aktif|online)\b/i,
    /\b(talk|speak|connect|transfer|chat|escalate)\b.{0,25}\b(human|agent|admin|person|support|representative|staff)\b/i,
    /\b(live\s*agent|human\s*agent|real\s*person|real\s*human|customer\s*service)\b/i,
    /\bmau\s+(?:ke|sama|chat)\s+(?:admin|cs|agent|support)\b/i,
  ];
  return patterns.some((rx) => rx.test(normalized));
}

const SERVICE_PATH_MATCHERS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /^\/dashboard\/nat-vps/i, label: 'NAT VPS' },
  { pattern: /^\/dashboard\/(vps|cloud-vps|servers)/i, label: 'Cloud VPS (KVM)' },
  { pattern: /^\/dashboard\/(apps|managed-apps)/i, label: 'Managed Applications' },
  { pattern: /^\/dashboard\/(paas|app-platform|projects)/i, label: 'App Platform (PaaS)' },
  { pattern: /^\/dashboard\/(database|databases|db)/i, label: 'Managed Database' },
  { pattern: /^\/dashboard\/(ai-gateway|api-hub|ai)/i, label: 'AI Gateway' },
  { pattern: /^\/dashboard\/(storage|object-storage|s3)/i, label: 'Object Storage (S3)' },
  { pattern: /^\/dashboard\/(cdn|files|file-cdn)/i, label: 'File CDN' },
  { pattern: /^\/dashboard\/(email|smtp|mail)/i, label: 'Email & SMTP' },
  { pattern: /^\/dashboard\/(whatsapp|wa)/i, label: 'WhatsApp OTP Gateway' },
  { pattern: /^\/dashboard\/(dns|safedns|vpc|tunnel|firewall|networking|elastic-ip)/i, label: 'SafeDNS & Networking' },
  { pattern: /^\/(dashboard\/(billing|topup|promos|vouchers|invoices|settings)|invoice\/)/i, label: 'Billing & Account' },
];

const SERVICE_MESSAGE_MATCHERS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(nat\s*vps|nat-vps|nat-[a-z0-9-]+|port\s+forward(?:ing)?|nodeport)\b/i, label: 'NAT VPS' },
  { pattern: /\b(whatsapp(?:\s+otp)?|wa\s+otp|wa\s+gateway|scan\s+qr|qr\s+wa|otp\s+wa)\b/i, label: 'WhatsApp OTP Gateway' },
  { pattern: /\b(smtp|imap|pop3|dkim|spf|dmarc|webmail|roundcube|email\s+relay|email\s+bounce|mx\s+record)\b/i, label: 'Email & SMTP' },
  { pattern: /\b(ai\s+gateway|ai\s+balance|masdika_ai_|\/api\/ai\/(?:openai|anthropic)|openai\s+endpoint|anthropic\s+endpoint|token\s+rate|rate\s+limit\s+ai)\b/i, label: 'AI Gateway' },
  { pattern: /\b(object\s+storage|s3(?:\s+bucket|\s+storage)?|presigned\s+url|access\s+key\s+s3|bucket\s+policy|minio|ceph)\b/i, label: 'Object Storage (S3)' },
  { pattern: /\b(file\s+cdn|cdn\s+file|upload\s+cdn|link\s+cdn|file\s+storage)\b/i, label: 'File CDN' },
  { pattern: /\b(postgresql|postgres|mysql|mariadb|mongodb|redis|pgadmin|phpmyadmin|mongo\s+express|redis\s+commander|managed\s+db|managed\s+database|\bdb\b)\b/i, label: 'Managed Database' },
  { pattern: /\b(hermes(?:\s+agent)?|9router|omniroute|n8n|opencode|openclaw|uptime\s*kuma|qwenpaw|managed\s+app(?:lication)?s?)\b/i, label: 'Managed Applications' },
  { pattern: /\b(app\s+platform|paas|kaniko|dockerfile|git\s+push|git\s+clone|webhook\s+deploy|crashloopbackoff|imagepullbackoff|redeploy)\b/i, label: 'App Platform (PaaS)' },
  { pattern: /\b(safedns|nameserver|ns1\.masdika|ns2\.masdika|cloudflare\s+tunnel|cloudflared|\bvpc\b|elastic\s+ip|host\s+firewall)\b/i, label: 'SafeDNS & Networking' },
  { pattern: /\b(cloud\s+vps|\bkvm\b|proxmox|novnc|\bvnc\b|vmid|kubernetes\s+cluster|k3s|k8s)\b/i, label: 'Cloud VPS (KVM)' },
  { pattern: /\b(top\s*up|topup|saldo|balance|invoice|tagihan|pembayaran|payment|qris|virtual\s+account|refund|voucher|promo|suspend(?:ed)?|grace\s+period)\b/i, label: 'Billing & Account' },
];

export function detectAffectedServiceLabel(message: string, currentPath?: string | null): string {
  const normalized = message.toLowerCase().replace(/\s+/g, ' ').trim();
  for (const matcher of SERVICE_MESSAGE_MATCHERS) {
    if (matcher.pattern.test(normalized)) {
      return matcher.label;
    }
  }

  const trimmedPath = (currentPath || '').trim();
  if (trimmedPath) {
    for (const matcher of SERVICE_PATH_MATCHERS) {
      if (matcher.pattern.test(trimmedPath)) {
        return matcher.label;
      }
    }
  }

  return 'Masdika Cloud';
}

export function detectComplaintOrIssue(message: string): boolean {
  const normalized = message.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) return false;

  const patterns: RegExp[] = [
    // Explicit complaint, dissatisfaction, disruption, or urgent help keywords
    /\b(komplain|complain|complaint|keluhan|kecewa|parah|rusak|bermasalah|gangguan|downtime|trouble|stuck|hang|crash|urgent|darurat|kendala|errornya)\b/i,
    // Any Masdika Cloud service noun paired with failure, degradation, HTTP/runtime error, or access rejection
    /\b(vps|kvm|nat|server|instance|node|vm|db|database|postgres|postgresql|mysql|mariadb|mongo|mongodb|redis|app|aplikasi|paas|build|deploy|deployment|pipeline|kaniko|docker|pod|container|storage|s3|bucket|cdn|file|smtp|email|mail|imap|dkim|spf|whatsapp|wa|otp|qr|gateway|ai|api|endpoint|token|model|dns|safedns|nameserver|domain|ssl|https|certificate|tunnel|cloudflared|firewall|vpc|elastic\s*ip|port)\b.{0,90}\b(down|offline|mati|error|eror|bug|gagal|failed|fail|timeout|timed?\s*out|macet|lambat|lemot|reset|hilang|turun|penuh|full|bermasalah|refused|rejected|blocked|diblokir|ditolak|expire[d]?|invalid|401|403|404|429|500|502|503|504|crashloop|crashloopbackoff|imagepullbackoff|oom|oomkilled|unhealthy|disconnected|putus|terputus|disconnect|pending\s+lama|tidak\s+resolve|gak\s+resolve|nggak\s+resolve|not\s+resolving|nxdomain|tidak\s+jalan|gak\s+jalan|nggak\s+jalan|tidak\s+muncul|gak\s+muncul|nggak\s+muncul|tidak\s+bisa|gabisa|gak\s+bisa|nggak\s+bisa|tidak\s+masuk|gak\s+masuk|nggak\s+masuk|bounced?|spam)\b/i,
    // Distinct runtime/protocol/build failure signatures across App Platform, DB, Email, WA, AI Gateway, Storage, DNS
    /\b(502\s*bad\s*gateway|503\s*service|504\s*gateway|connection\s+refused|connection\s+timed?\s*out|crashloopbackoff|imagepullbackoff|oomkilled|err_connection|permission\s+denied|access\s+denied|authentication\s+failed|smtp\s+error|mailbox\s+unavailable|bounce[d]?\s+back|webhook\s+(?:gagal|failed|error)|build\s+(?:gagal|failed|error)|deploy\s+(?:gagal|failed|error)|ssl\s+(?:gagal|failed|error|pending)|dns\s+(?:tidak\s+resolve|not\s+resolving|gagal))\b/i,
    // Spec/resource mismatch & terminal output (df -h 100%, free -h, OOM, nproc)
    /\b(spek|spec|spesifikasi|cpu|proc|nproc|ram|mem|memory|memori|disk|storage|df\s*-h|free\s*-h|swap|resource|quota|kuota)\b.{0,120}\b(turun|berubah|salah|tidak\s+sesuai|gak\s+sesuai|nggak\s+sesuai|kurang|penuh|full|100%|hilang|reset|0k|oom|0b)\b/i,
    /\/dev\/[a-z0-9]+.{0,60}100%/i,
    // Data or file loss across any service
    /\b(kehilangan\s+data|data\s+hilang|file\s+hilang|terhapus|bucket\s+hilang|database\s+hilang)\b/i,
    // Inability to perform core operational actions across any service
    /\b(gabisa|ga\s*bisa|gak\s*bisa|nggak\s*bisa|tidak\s*bisa|can'?t|cannot|unable\s+to)\b.{0,50}\b(ssh|login|akses|connect|koneksi|masuk|buka|deploy|build|push|pull|start|restart|reinstall|remote|upload|download|kirim|send|terima|receive|scan|topup|top\s*up|bayar|claim|klaim|pakai\s+voucher)\b/i,
    // Billing, payment, top-up, voucher, and unexpected suspension issues
    /\b(saldo|balance|ai\s*balance|top\s*up|topup|pembayaran|payment|invoice|tagihan|refund|voucher|promo|qris|va|virtual\s+account)\b.{0,50}\b(hilang|kepotong|terpotong|berkurang|gagal|error|belum\s+masuk|gak\s+masuk|nggak\s+masuk|tidak\s+masuk|dobel|double|logout|salah|invalid|tidak\s+bisa|gak\s+bisa|ditolak|expired|pending)\b/i,
    /\b(layanan|service|akun|account|vps|app|db|database)\b.{0,40}\b(ke-?suspend|ter-?suspend|suspended|ter-?terminate|terminated)\b.{0,40}\b(padahal|tiba-tiba|salah|kenapa|tolong|sudah\s+top\s*up|udah\s+top\s*up)\b/i,
    // Explicit user check requests
    /\b(tolong\s+cek|segera\s+cek|cek\s+cepat|bantu\s+cek|mohon\s+cek|please\s+check|need\s+help\s+with)\b/i,
  ];

  return patterns.some((rx) => rx.test(normalized));
}

export function classifyLiveChatEscalation(message: string): LiveChatEscalationKind | null {
  if (wantsHumanAgent(message)) return 'HUMAN_REQUEST';
  if (detectComplaintOrIssue(message)) return 'COMPLAINT';
  return null;
}

export function aiReplyIndicatesSupportEscalation(aiReply: string): boolean {
  if (!aiReply) return false;
  return /(diberi tahu lewat email|notified via email|akan bergabung di live chat|join this live chat|support ticket|\/dashboard\/tickets|tiket\s+bantuan|tim\s+(?:support|engineering)\s+(?:akan|sedang|sudah)\s+(?:cek|periksa|menangani))/i.test(
    aiReply
  );
}

async function dispatchLiveChatNotificationEmail(params: {
  chatSession: { id: number; name: string; email: string; phone?: string | null };
  cleanMessage: string;
  kind: LiveChatEscalationKind;
  currentPath?: string | null;
}): Promise<boolean> {
  const { chatSession, cleanMessage, kind, currentPath } = params;
  const cooldownKey = `LIVE_CHAT_AGENT_NOTIF_${chatSession.id}`;
  const nowMs = Date.now();

  try {
    const existing = await prisma.setting.findUnique({ where: { key: cooldownKey } });
    if (existing && nowMs - Number(existing.value || 0) < AGENT_HANDOFF_COOLDOWN_MS) {
      return false;
    }

    await prisma.setting.upsert({
      where: { key: cooldownKey },
      update: { value: String(nowMs) },
      create: { key: cooldownKey, value: String(nowMs) },
    });

    const { sendAdminNotificationEmail } = await import('@/lib/email');
    const serviceLabel = detectAffectedServiceLabel(cleanMessage, currentPath);
    const safeServiceLabel = escapeHtmlForEmail(serviceLabel);
    const safeName = escapeHtmlForEmail(chatSession.name || 'Customer');
    const safeEmail = escapeHtmlForEmail(chatSession.email || '-');
    const safePhone = escapeHtmlForEmail(chatSession.phone || '-');
    const safePath = escapeHtmlForEmail(currentPath || '-');
    const safeSnippet = escapeHtmlForEmail(cleanMessage.slice(0, 600));

    const isComplaint = kind === 'COMPLAINT';
    const title = isComplaint
      ? `Live Chat [${safeServiceLabel}]: Komplain / Kendala dari ${safeName}`
      : `Live Chat [${safeServiceLabel}]: Customer ${safeName} Meminta Agent`;
    const intro = isComplaint
      ? `Customer melaporkan komplain atau kendala pada layanan ${safeServiceLabel} melalui Live Chat dan membutuhkan perhatian admin/support.`
      : `Customer meminta terhubung dengan live agent / admin terkait ${safeServiceLabel} melalui Live Chat.`;

    await sendAdminNotificationEmail(
      title,
      `${intro}\n\nLayanan: ${safeServiceLabel}\nHalaman: ${safePath}\nNama: ${safeName}\nEmail: ${safeEmail}\nNo. HP: ${safePhone}\nSession ID: #${chatSession.id}\nPesan Customer:\n"${safeSnippet}"`,
      '/admin/live-chat'
    );
    return true;
  } catch (err) {
    console.warn('[LiveChat] Admin notification error:', err);
    return false;
  }
}

export async function notifyAdminAgentRequestIfNeeded(
  chatSession: { id: number; name: string; email: string; phone?: string | null },
  cleanMessage: string,
  options?: { currentPath?: string | null }
): Promise<boolean> {
  const kind = classifyLiveChatEscalation(cleanMessage);
  if (!kind) return false;

  return dispatchLiveChatNotificationEmail({
    chatSession,
    cleanMessage,
    kind,
    currentPath: options?.currentPath,
  });
}

export async function notifyAdminIfAiEscalated(
  chatSession: { id: number; name: string; email: string; phone?: string | null },
  userMessage: string,
  aiReply: string,
  options?: { currentPath?: string | null }
): Promise<boolean> {
  if (!aiReplyIndicatesSupportEscalation(aiReply)) return false;

  return dispatchLiveChatNotificationEmail({
    chatSession,
    cleanMessage: userMessage,
    kind: wantsHumanAgent(userMessage) ? 'HUMAN_REQUEST' : 'COMPLAINT',
    currentPath: options?.currentPath,
  });
}
