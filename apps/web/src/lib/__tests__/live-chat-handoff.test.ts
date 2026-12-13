import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  setting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
}));

const mockSendAdminNotificationEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/email', () => ({
  sendAdminNotificationEmail: mockSendAdminNotificationEmail,
}));

import {
  wantsHumanAgent,
  detectComplaintOrIssue,
  classifyLiveChatEscalation,
  notifyAdminAgentRequestIfNeeded,
  notifyAdminIfAiEscalated,
  escapeHtmlForEmail,
} from '../live-chat-handoff';
import { parseChatMarkdown } from '../render-chat-markdown';

describe('Live Chat agent handoff, complaint alerting & markdown safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects Indonesian & English human agent requests accurately without false positives on Hermes Agent', () => {
    expect(wantsHumanAgent('tolong sambungkan ke agent')).toBe(true);
    expect(wantsHumanAgent('bisa chat sama admin dong?')).toBe(true);
    expect(wantsHumanAgent('connect me to a human agent please')).toBe(true);
    expect(wantsHumanAgent('minta customer service')).toBe(true);

    expect(wantsHumanAgent('berapa harga Cloud VPS 2 core?')).toBe(false);
    expect(wantsHumanAgent('cara install Hermes Agent di managed apps')).toBe(false);
    expect(wantsHumanAgent('kenapa AI Agent membalas lambat?')).toBe(false);
  });

  it('detects customer complaints, spec mismatches, disk full, and access errors automatically', () => {
    expect(
      detectComplaintOrIssue(
        'tolong cek vps hilirydev-42dc spek nya turun ke 512 mb ram dan disk penuh 100%, sudah 2 kali kejadian'
      )
    ).toBe(true);
    expect(
      detectComplaintOrIssue(
        `root@hilirydev-42dc:~/claude_project# free -h
               total        used        free
Mem:           512Mi       512Mi          0B
root@hilirydev-42dc:~/claude_project# df -h
Filesystem       Size  Used Avail Use% Mounted on
/dev/vda1         10G   10G    0K 100% /`
      )
    ).toBe(true);
    expect(detectComplaintOrIssue('saya mau komplain, nat vps tidak bisa ssh login dari tadi')).toBe(true);
    expect(detectComplaintOrIssue('saldo kepotong tapi topup belum masuk ke dashboard')).toBe(true);
    expect(classifyLiveChatEscalation('vps saya down error 502 nih')).toBe('COMPLAINT');

    // Normal pre-sales questions should NOT spam admin email
    expect(detectComplaintOrIssue('berapa harga Cloud VPS 2 core RAM 4 GB?')).toBe(false);
    expect(classifyLiveChatEscalation('cara install Hermes Agent di managed apps')).toBeNull();
  });

  it('sends admin email once on complaint or agent request and enforces 15-min cooldown per session', async () => {
    mockPrisma.setting.findUnique.mockResolvedValueOnce(null);
    mockPrisma.setting.upsert.mockResolvedValueOnce({});

    const sentFirst = await notifyAdminAgentRequestIfNeeded(
      { id: 42, name: '<script>alert(1)</script>', email: 'cust@example.com', phone: '08123456789' },
      'komplain vps hilirydev-42dc down <img src=x onerror=alert(1)>'
    );
    expect(sentFirst).toBe(true);
    expect(mockSendAdminNotificationEmail).toHaveBeenCalledTimes(1);
    const [title, body, link] = mockSendAdminNotificationEmail.mock.calls[0];
    expect(title).toContain('Komplain');
    expect(title).toContain('&lt;script&gt;');
    expect(body).toContain('08123456789');
    expect(body).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(link).toBe('/admin/live-chat');

    // Within cooldown window -> should NOT send duplicate email
    mockPrisma.setting.findUnique.mockResolvedValueOnce({
      key: 'LIVE_CHAT_AGENT_NOTIF_42',
      value: String(Date.now() - 60_000),
    });
    const sentSecond = await notifyAdminAgentRequestIfNeeded(
      { id: 42, name: 'Customer', email: 'cust@example.com' },
      'halo admin sambungkan sekarang'
    );
    expect(sentSecond).toBe(false);
    expect(mockSendAdminNotificationEmail).toHaveBeenCalledTimes(1);
  });

  it('triggers safety-net notification when AI response promises admin email handoff', async () => {
    mockPrisma.setting.findUnique.mockResolvedValueOnce(null);
    mockPrisma.setting.upsert.mockResolvedValueOnce({});

    const sent = await notifyAdminIfAiEscalated(
      { id: 99, name: 'Arief Hiliry', email: 'arief@example.com', phone: '081294040103' },
      'sepertinya ada kendala di akun saya',
      'Tim support sudah diberi tahu lewat email dan akan bergabung di Live Chat.'
    );
    expect(sent).toBe(true);
    expect(mockSendAdminNotificationEmail).toHaveBeenCalledTimes(1);
  });

  it('escapes HTML characters cleanly', () => {
    expect(escapeHtmlForEmail(`<b>"hi" & 'yo'</b>`)).toBe(
      '&lt;b&gt;&quot;hi&quot; &amp; &#39;yo&#39;&lt;/b&gt;'
    );
  });

  it('renders terminal prompts with single tilde (~) without strikethrough, while keeping ~~del~~', () => {
    const html = parseChatMarkdown(
      'techsupport@hilirydev-42dc:~$ nproc\n2\ntechsupport@hilirydev-42dc:~$ free -h\n~~old~~'
    );
    expect(html).not.toContain('<del> nproc');
    expect(html).toContain('<del>old</del>');
    expect(html).toContain('<br>');
  });
});
