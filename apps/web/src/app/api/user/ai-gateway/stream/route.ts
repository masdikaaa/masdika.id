import { requireAuth } from '@/lib/auth-middleware';
import { realtimeBus, type AiUsageRealtimeEvent } from '@/lib/realtime-events';

export const dynamic = 'force-dynamic';

/**
 * GET /api/user/ai-gateway/stream
 * Instant SSE stream notifying the authenticated user whenever their AI usage or balance updates.
 */
export async function GET(req: Request) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error || !auth.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const userId = auth.user.id;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let isClosed = false;

      const safeEnqueue = (str: string) => {
        if (isClosed) return;
        try {
          controller.enqueue(encoder.encode(str));
        } catch {
          isClosed = true;
        }
      };

      // Bypass proxy/CDN buffering immediately
      safeEnqueue(`: ${' '.repeat(2048)}\n\n`);
      safeEnqueue(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);

      const onAiUsage = (evt: AiUsageRealtimeEvent) => {
        if (evt.userId !== userId) return;
        safeEnqueue(`event: update\ndata: ${JSON.stringify({ ts: evt.ts })}\n\n`);
      };

      realtimeBus.on('ai_usage', onAiUsage);

      const keepAlive = setInterval(() => {
        safeEnqueue(`: keepalive ${Date.now()}\n\n`);
      }, 25000);

      req.signal.addEventListener('abort', () => {
        isClosed = true;
        realtimeBus.off('ai_usage', onAiUsage);
        clearInterval(keepAlive);
        try {
          controller.close();
        } catch {}
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
