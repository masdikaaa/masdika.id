import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { DEFAULT_SHARED_MAIL_DOMAIN, getMailLogsFromNode } from '@/lib/kumo-mail';

export interface FormattedDeliveryLog {
  id: string | number;
  eventId: string;
  type: 'Delivery' | 'Reception' | 'TransientFailure' | 'Bounce';
  statusLabel: string;
  sender: string;
  recipient: string;
  code: number | null;
  rawMessage: string;
  friendlyMessage: string;
  eventTime: string;
}

/**
 * Human-friendly parser for SMTP response codes and messages.
 * Prevents confusion caused by remote MTA phrases like "250 Ok: queued as <ID>".
 */
export function formatSmtpLogMessage(
  type: string,
  code: number | null,
  rawMsg?: string | null
): { friendlyMessage: string; statusLabel: string } {
  const normType = (type || '').trim().toLowerCase();
  const raw = (rawMsg || '').trim();
  const codeNum = typeof code === 'number' ? code : 0;

  if (normType === 'delivery') {
    // 250 from remote MTA means successfully delivered
    const matchQueueId = raw.match(/queued as\s+([A-Za-z0-9_-]+)/i);
    const queueId = matchQueueId ? matchQueueId[1] : '';
    const cleanRaw = raw.replace(/^\[?\d{3}\]?\s*/, '').trim();

    const friendlyMessage = queueId
      ? `Delivered to recipient mail server (Accepted as ${queueId})`
      : cleanRaw
      ? `Delivered to recipient mail server (${cleanRaw})`
      : 'Delivered successfully to destination mail server';

    return {
      friendlyMessage,
      statusLabel: 'Delivered',
    };
  }

  if (normType === 'reception') {
    return {
      friendlyMessage: 'Accepted by Masdika SMTP relay (Queued for transmission)',
      statusLabel: 'Received',
    };
  }

  if (normType === 'transientfailure') {
    let cleanRaw = raw.replace(/^\[?\d{3}\]?\s*/, '').trim();
    if (cleanRaw.includes('failed to resolve queue')) {
      cleanRaw = 'Recipient domain DNS MX resolution timeout';
    } else if (cleanRaw.includes('failed to connect to any candidate hosts')) {
      cleanRaw = 'Connection timeout to recipient mail server';
    }
    return {
      friendlyMessage: cleanRaw ? `Temporary delivery delay (${cleanRaw})` : 'Temporary transmission delay (Auto-retry scheduled)',
      statusLabel: 'Retrying',
    };
  }

  if (normType === 'bounce') {
    const cleanRaw = raw.replace(/^\[?\d{3}\]?\s*/, '').trim();
    return {
      friendlyMessage: cleanRaw ? `Rejected by recipient mail server: ${cleanRaw}` : 'Mailbox rejected or unavailable',
      statusLabel: 'Bounced',
    };
  }

  return {
    friendlyMessage: raw || 'Event recorded',
    statusLabel: type || 'Unknown',
  };
}

let tableEnsured = false;

export async function ensureEmailDeliveryLogTable(): Promise<void> {
  if (tableEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "EmailDeliveryLog" (
        "id" SERIAL PRIMARY KEY,
        "serviceId" INTEGER NOT NULL,
        "userId" INTEGER NOT NULL,
        "eventId" TEXT NOT NULL,
        "type" TEXT NOT NULL,
        "sender" TEXT NOT NULL,
        "recipient" TEXT NOT NULL,
        "code" INTEGER,
        "message" TEXT,
        "eventTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "EmailDeliveryLog_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "EmailService"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "EmailDeliveryLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "EmailDeliveryLog_serviceId_eventId_type_key" ON "EmailDeliveryLog"("serviceId", "eventId", "type");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_serviceId_idx" ON "EmailDeliveryLog"("serviceId");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_userId_idx" ON "EmailDeliveryLog"("userId");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_type_idx" ON "EmailDeliveryLog"("type");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_sender_idx" ON "EmailDeliveryLog"("sender");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_recipient_idx" ON "EmailDeliveryLog"("recipient");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_eventTime_idx" ON "EmailDeliveryLog"("eventTime");
      CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_createdAt_idx" ON "EmailDeliveryLog"("createdAt");
    `);
    tableEnsured = true;
  } catch {
    // If it already exists or cannot execute DDL, mark true and continue
    tableEnsured = true;
  }
}

/**
 * Ingest live log events from physical KumoMTA mail node into the persistent PostgreSQL database.
 * Strictly verifies tenant boundaries so tenant A can NEVER see or inject logs of tenant B.
 */
export async function syncEmailLogsForService(serviceId: number, userId: number): Promise<number> {
  await ensureEmailDeliveryLogTable().catch(() => {});
  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId, status: { not: 'TERMINATED' } },
    include: {
      domains: { select: { domain: true } },
      mailboxes: { select: { email: true } },
    },
  });

  if (!service) return 0;

  const customDomains = new Set(
    service.domains
      .map((d) => d.domain.toLowerCase().trim())
      .filter((d) => d && d !== DEFAULT_SHARED_MAIL_DOMAIN)
  );

  const ownMailboxes = new Set(
    service.mailboxes.map((m) => m.email.toLowerCase().trim()).filter(Boolean)
  );

  const hasSharedMailboxes = service.mailboxes.some((m) =>
    m.email.toLowerCase().trim().endsWith(`@${DEFAULT_SHARED_MAIL_DOMAIN}`)
  );

  const rawLogs: any[] = [];

  // Fetch for up to 5 custom domains
  for (const dom of Array.from(customDomains).slice(0, 5)) {
    try {
      const logs = await getMailLogsFromNode(dom, 100);
      if (Array.isArray(logs)) rawLogs.push(...logs);
    } catch {}
  }

  // Fetch shared domain logs if applicable
  if (hasSharedMailboxes) {
    try {
      const sharedLogs = await getMailLogsFromNode(DEFAULT_SHARED_MAIL_DOMAIN, 200);
      if (Array.isArray(sharedLogs)) {
        for (const log of sharedLogs) {
          const s = String(log.sender || '').toLowerCase().trim();
          const r = String(log.recipient || '').toLowerCase().trim();
          if (ownMailboxes.has(s) || ownMailboxes.has(r)) {
            rawLogs.push(log);
          }
        }
      }
    } catch {}
  }

  if (rawLogs.length === 0) return 0;

  let upsertCount = 0;

  for (const item of rawLogs) {
    const s = String(item.sender || '').toLowerCase().trim();
    const r = String(item.recipient || '').toLowerCase().trim();

    // Verification check: Sender or Recipient must belong to tenant's custom domain or exact mailbox
    const senderDomain = s.includes('@') ? s.split('@')[1] : '';
    const recipientDomain = r.includes('@') ? r.split('@')[1] : '';

    const matchesDomain = customDomains.has(senderDomain) || customDomains.has(recipientDomain);
    const matchesMailbox = ownMailboxes.has(s) || ownMailboxes.has(r);

    if (!matchesDomain && !matchesMailbox) {
      continue; // Skip logs that do not belong to this tenant
    }

    const rawType = String(item.type || '').trim();
    let normalizedType: 'Delivery' | 'Reception' | 'TransientFailure' | 'Bounce' = 'Reception';
    const lowerType = rawType.toLowerCase();

    if (lowerType === 'delivery') normalizedType = 'Delivery';
    else if (lowerType === 'transientfailure') normalizedType = 'TransientFailure';
    else if (lowerType === 'bounce') normalizedType = 'Bounce';
    else normalizedType = 'Reception';

    const eventTime = item.eventTime ? new Date(item.eventTime) : new Date();
    const validEventTime = !isNaN(eventTime.getTime()) ? eventTime : new Date();

    const rawEventId = String(item.id || '').trim();
    const eventId = rawEventId || crypto
      .createHash('sha256')
      .update(`${normalizedType}_${s}_${r}_${validEventTime.toISOString()}_${item.message || ''}`)
      .digest('hex')
      .slice(0, 32);

    const code = Number.isFinite(Number(item.code)) ? Number(item.code) : null;
    const message = item.message ? String(item.message).slice(0, 2000) : null;

    try {
      await prisma.emailDeliveryLog.upsert({
        where: {
          serviceId_eventId_type: {
            serviceId: service.id,
            eventId,
            type: normalizedType,
          },
        },
        create: {
          serviceId: service.id,
          userId: service.userId,
          eventId,
          type: normalizedType,
          sender: s,
          recipient: r,
          code,
          message,
          eventTime: validEventTime,
        },
        update: {
          code,
          message,
          eventTime: validEventTime,
        },
      });
      upsertCount++;
    } catch {}
  }

  return upsertCount;
}

/**
 * Retrieve persistent delivery logs from PostgreSQL with search, filtering, and pagination.
 */
export async function getPersistedEmailLogs(params: {
  serviceId: number;
  userId: number;
  filter?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const { serviceId, userId, filter = 'all', search = '', limit = 100, offset = 0 } = params;

  // Sync latest from node in background or inline
  await syncEmailLogsForService(serviceId, userId).catch(() => 0);

  const whereClause: any = {
    serviceId,
    userId,
  };

  if (filter === 'Delivery') {
    whereClause.type = 'Delivery';
  } else if (filter === 'Reception') {
    whereClause.type = 'Reception';
  } else if (filter === 'Bounce') {
    whereClause.type = { in: ['Bounce', 'TransientFailure'] };
  }

  if (search.trim()) {
    const q = search.trim();
    whereClause.OR = [
      { sender: { contains: q, mode: 'insensitive' } },
      { recipient: { contains: q, mode: 'insensitive' } },
      { message: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [dbLogs, totalCount, deliveryCount, receptionCount, bounceCount] = await Promise.all([
    prisma.emailDeliveryLog.findMany({
      where: whereClause,
      orderBy: { eventTime: 'desc' },
      take: Math.min(limit, 200),
      skip: Math.max(offset, 0),
    }),
    prisma.emailDeliveryLog.count({ where: { serviceId, userId } }),
    prisma.emailDeliveryLog.count({ where: { serviceId, userId, type: 'Delivery' } }),
    prisma.emailDeliveryLog.count({ where: { serviceId, userId, type: 'Reception' } }),
    prisma.emailDeliveryLog.count({ where: { serviceId, userId, type: { in: ['Bounce', 'TransientFailure'] } } }),
  ]);

  const formattedLogs: FormattedDeliveryLog[] = dbLogs.map((l) => {
    const { friendlyMessage, statusLabel } = formatSmtpLogMessage(l.type, l.code, l.message);
    return {
      id: l.id,
      eventId: l.eventId,
      type: l.type as any,
      statusLabel,
      sender: l.sender,
      recipient: l.recipient,
      code: l.code,
      rawMessage: l.message || '',
      friendlyMessage,
      eventTime: l.eventTime.toISOString(),
    };
  });

  return {
    success: true,
    logs: formattedLogs,
    counts: {
      all: totalCount,
      delivery: deliveryCount,
      reception: receptionCount,
      bounce: bounceCount,
    },
    totalCount,
  };
}
