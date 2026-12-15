import { EventEmitter } from 'events';

export type AdminMonitorTopic = 'ai' | 'payg' | 'dashboard';

export interface AiUsageRealtimeEvent {
  userId: number;
  ts: number;
}

export interface AdminMonitorRealtimeEvent {
  topic: AdminMonitorTopic;
  ts: number;
}

const globalForRealtime = globalThis as unknown as {
  __masdikaRealtimeBus?: EventEmitter;
};

function getRealtimeBus(): EventEmitter {
  if (!globalForRealtime.__masdikaRealtimeBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(500);
    globalForRealtime.__masdikaRealtimeBus = emitter;
  }
  return globalForRealtime.__masdikaRealtimeBus;
}

export const realtimeBus = getRealtimeBus();

/**
 * Notify a user's AI Gateway SSE stream and the Admin AI monitor immediately
 * when AI tokens are consumed or AI balance changes.
 */
export function emitAiUsageEvent(userId: number): void {
  const ts = Date.now();
  realtimeBus.emit('ai_usage', { userId, ts } satisfies AiUsageRealtimeEvent);
  realtimeBus.emit('admin_monitor', { topic: 'ai', ts } satisfies AdminMonitorRealtimeEvent);
}

/**
 * Notify Admin monitoring SSE streams immediately when billing/service state changes.
 */
export function emitAdminMonitorEvent(topic: AdminMonitorTopic): void {
  realtimeBus.emit('admin_monitor', { topic, ts: Date.now() } satisfies AdminMonitorRealtimeEvent);
}
