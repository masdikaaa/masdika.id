import { prisma } from '@/lib/prisma';

const AGENT_HANDOFF_COOLDOWN_MS = 15 * 60 * 1000;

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

export async function notifyAdminAgentRequestIfNeeded(
  chatSession: { id: number; name: string; email: string },
  cleanMessage: string
): Promise<boolean> {
  if (!wantsHumanAgent(cleanMessage)) return false;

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
    const safeSnippet = escapeHtmlForEmail(cleanMessage.slice(0, 400));

    sendAdminNotificationEmail(
      `Live Chat: Customer ${safeName} Meminta Disambungkan ke Agent`,
      `Customer meminta terhubung dengan live agent / admin.\n\nNama: ${safeName}\nEmail: ${safeEmail}\nSession ID: #${chatSession.id}\nPesan:\n"${safeSnippet}"`,
      '/admin/live-chat'
    ).catch((err) => {
      console.error('[LiveChat] Failed to send admin handoff notification email:', err);
    });
    return true;
  } catch (err) {
    console.warn('[LiveChat] Agent handoff notification error:', err);
    return false;
  }
}
