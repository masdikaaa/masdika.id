import { requireAuth } from '@/lib/auth-middleware';
import { realtimeBus, type AdminMonitorRealtimeEvent, type AdminMonitorTopic } from '@/lib/realtime-events';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/monitoring/stream
 * Instant SSE stream for Admin AI Gateway, PAYG Monitor, and Overview Dashboard.
 */
export async function GET(req: Request) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN', 'SUPER_ADMIN'] });
  if (auth.error || !auth.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { searchParams } = new URL(req.url);
  const topicFilter = searchParams.get('topic') as AdminMonitorTopic | null;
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

      safeEnqueue(`: ${' '.repeat(2048)}\n\n`);
      safeEnqueue(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);

      const onMonitorEvent = (evt: AdminMonitorRealtimeEvent) => {
        if (topicFilter && evt.topic !== topicFilter && topicFilter !== 'dashboard') return;
        safeEnqueue(`event: update\ndata: ${JSON.stringify(evt)}\n\n`);
      };

      realtimeBus.on('admin_monitor', onMonitorEvent);

      const keepAlive = setInterval(() => {
        safeEnqueue(`: keepalive ${Date.now()}\n\n`);
      }, 25000);

      req.signal.addEventListener('abort', () => {
        isClosed = true;
        realtimeBus.off('admin_monitor', onMonitorEvent);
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
