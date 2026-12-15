import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  realtimeBus,
  emitAiUsageEvent,
  emitAdminMonitorEvent,
} from '../realtime-events';

const mockRequireAuth = vi.fn();

vi.mock('@/lib/auth-middleware', () => ({
  requireAuth: (...args: any[]) => mockRequireAuth(...args),
}));

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, needle: string): Promise<string> {
  const decoder = new TextDecoder();
  let acc = '';
  for (let i = 0; i < 6; i++) {
    const { value, done } = await reader.read();
    if (done) break;
    acc += decoder.decode(value);
    if (acc.includes(needle)) return acc;
  }
  return acc;
}

describe('Realtime SSE Event Bus & Streams', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. emitAiUsageEvent notifies both user ai_usage and admin_monitor(ai)', () => {
    const aiEvents: any[] = [];
    const adminEvents: any[] = [];

    const onAi = (e: any) => aiEvents.push(e);
    const onAdmin = (e: any) => adminEvents.push(e);
    realtimeBus.on('ai_usage', onAi);
    realtimeBus.on('admin_monitor', onAdmin);

    emitAiUsageEvent(42);
    emitAdminMonitorEvent('payg');

    realtimeBus.off('ai_usage', onAi);
    realtimeBus.off('admin_monitor', onAdmin);

    expect(aiEvents).toHaveLength(1);
    expect(aiEvents[0].userId).toBe(42);
    expect(typeof aiEvents[0].ts).toBe('number');

    expect(adminEvents).toHaveLength(2);
    expect(adminEvents[0].topic).toBe('ai');
    expect(adminEvents[1].topic).toBe('payg');
  });

  it('2. /api/user/ai-gateway/stream rejects unauthenticated users with 401', async () => {
    mockRequireAuth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    const { GET } = await import('@/app/api/user/ai-gateway/stream/route');
    const ac = new AbortController();
    const res = await GET(new Request('http://localhost/api/user/ai-gateway/stream', { signal: ac.signal }));
    expect(res.status).toBe(401);
  });

  it('3. /api/user/ai-gateway/stream isolates events by userId and cleans up on abort', async () => {
    mockRequireAuth.mockResolvedValueOnce({ user: { id: 10, role: 'USER' } });
    const { GET } = await import('@/app/api/user/ai-gateway/stream/route');
    const ac = new AbortController();
    const res = await GET(new Request('http://localhost/api/user/ai-gateway/stream', { signal: ac.signal }));

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');
    expect(res.headers.get('X-Accel-Buffering')).toBe('no');

    const reader = res.body!.getReader();

    // Read initial padding + connected event
    const firstText = await readUntil(reader, 'event: connected');
    expect(firstText).toContain('event: connected');

    // Emit event for another user (should be ignored) and then for user 10
    const beforeListeners = realtimeBus.listenerCount('ai_usage');
    emitAiUsageEvent(999);
    emitAiUsageEvent(10);

    const nextText = await readUntil(reader, 'event: update');
    expect(nextText).toContain('event: update');

    // Abort and verify listener cleanup
    ac.abort();
    await reader.cancel().catch(() => {});
    expect(realtimeBus.listenerCount('ai_usage')).toBeLessThan(beforeListeners);
  });

  it('4. /api/admin/monitoring/stream rejects non-admin and filters by topic', async () => {
    mockRequireAuth.mockResolvedValueOnce({ error: 'Forbidden', status: 403 });
    const { GET } = await import('@/app/api/admin/monitoring/stream/route');
    const ac1 = new AbortController();
    const denied = await GET(new Request('http://localhost/api/admin/monitoring/stream?topic=ai', { signal: ac1.signal }));
    expect(denied.status).toBe(401);

    mockRequireAuth.mockResolvedValueOnce({ user: { id: 1, role: 'ADMIN' } });
    const ac2 = new AbortController();
    const res = await GET(new Request('http://localhost/api/admin/monitoring/stream?topic=ai', { signal: ac2.signal }));
    expect(res.status).toBe(200);

    const reader = res.body!.getReader();
    await readUntil(reader, 'event: connected');

    emitAdminMonitorEvent('payg'); // filtered out for ?topic=ai
    emitAdminMonitorEvent('ai');   // delivered

    const text = await readUntil(reader, 'event: update');
    expect(text).toContain('event: update');
    expect(text).toContain('"topic":"ai"');
    expect(text).not.toContain('"topic":"payg"');

    ac2.abort();
    await reader.cancel().catch(() => {});
  });
});
