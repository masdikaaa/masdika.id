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

export function detectComplaintOrIssue(message: string): boolean {
  const normalized = message.toLowerCase().trim();
  if (!normalized) return false;

  // Exclude general AI meta-question or pre-sales pricing/how-to inquiries without service issue indicators
  const patterns: RegExp[] = [
    /\b(komplain|complain|complaint|keluhan|kecewa|parah|rusak|bermasalah|gangguan|downtime|trouble|stuck|hang|crash)\b/i,
    /\b(vps|nat|server|db|database|app|storage|bucket|smtp|email|whatsapp|domain|tunnel|pod|container)\b.{0,45}\b(down|offline|mati|error|bug|gagal|failed|timeout|macet|lambat|lemot|reset|hilang|turun|penuh|bermasalah)\b/i,
    /\b(spek|spec|spesifikasi|cpu|proc|nproc|ram|mem|memory|memori|disk|storage|df\s*-h|free\s*-h|swap|resource)\b.{0,45}\b(turun|berubah|salah|tidak\s+sesuai|gak\s+sesuai|nggak\s+sesuai|kurang|penuh|full|100%|hilang|reset|0k|oom)\b/i,
    /\b(kehilangan\s+data|data\s+hilang|file\s+hilang|terhapus)\b/i,
    /\b(gabisa|ga\s*bisa|gak\s*bisa|nggak\s*bisa|tidak\s*bisa|can'?t|cannot|unable\s+to)\b.{0,30}\b(ssh|login|akses|connect|koneksi|masuk|deploy|start|restart|reinstall|remote|topup|top\s*up|bayar|buka)\b/i,
    /\b(saldo|balance|top\s*up|topup|pembayaran|payment|invoice|tagihan|refund|voucher)\b.{0,35}\b(hilang|kepotong|terpotong|berkurang|gagal|error|belum\s+masuk|gak\s+masuk|nggak\s+masuk|tidak\s+masuk|dobel|double|logout|salah)\b/i,
    /\b(tolong\s+cek|segera\s+cek|cek\s+cepat|bantu\s+cek|mohon\s+cek|please\s+check|need\s+help\s+with)\b.{0,45}\b(vps|nat|server|akun|account|saldo|invoice|service|layanan|pod|error|down|masalah|spec|spek|disk|ram)\b/i,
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
  return /(diberi tahu lewat email|notified via email|akan bergabung di live chat|join this live chat)/i.test(
    aiReply
  );
}

async function dispatchLiveChatNotificationEmail(params: {
  chatSession: { id: number; name: string; email: string; phone?: string | null };
  cleanMessage: string;
  kind: LiveChatEscalationKind;
}): Promise<boolean> {
  const { chatSession, cleanMessage, kind } = params;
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
    const safeName = escapeHtmlForEmail(chatSession.name || 'Customer');
    const safeEmail = escapeHtmlForEmail(chatSession.email || '-');
    const safePhone = escapeHtmlForEmail(chatSession.phone || '-');
    const safeSnippet = escapeHtmlForEmail(cleanMessage.slice(0, 600));

    const isComplaint = kind === 'COMPLAINT';
    const title = isComplaint
      ? `Live Chat Alert: Komplain / Kendala dari ${safeName}`
      : `Live Chat: Customer ${safeName} Meminta Disambungkan ke Agent`;
    const intro = isComplaint
      ? 'Customer melaporkan komplain atau kendala layanan melalui Live Chat dan membutuhkan perhatian admin/support.'
      : 'Customer meminta terhubung dengan live agent / admin melalui Live Chat.';

    await sendAdminNotificationEmail(
      title,
      `${intro}\n\nNama: ${safeName}\nEmail: ${safeEmail}\nNo. HP: ${safePhone}\nSession ID: #${chatSession.id}\nPesan Customer:\n"${safeSnippet}"`,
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
  cleanMessage: string
): Promise<boolean> {
  const kind = classifyLiveChatEscalation(cleanMessage);
  if (!kind) return false;

  return dispatchLiveChatNotificationEmail({
    chatSession,
    cleanMessage,
    kind,
  });
}

export async function notifyAdminIfAiEscalated(
  chatSession: { id: number; name: string; email: string; phone?: string | null },
  userMessage: string,
  aiReply: string
): Promise<boolean> {
  if (!aiReplyIndicatesSupportEscalation(aiReply)) return false;

  return dispatchLiveChatNotificationEmail({
    chatSession,
    cleanMessage: userMessage,
    kind: wantsHumanAgent(userMessage) ? 'HUMAN_REQUEST' : 'COMPLAINT',
  });
}
