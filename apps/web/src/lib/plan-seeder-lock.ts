import { prisma } from './prisma';

const inflightSeeders = new Map<string, Promise<void>>();

/**
 * Computes a stable signed 32-bit integer lock key for PostgreSQL `pg_advisory_xact_lock`.
 */
function hashServiceLockKey(service: string): number {
  let hash = 2166136261;
  const key = `plan_seed:${service}`;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

export type PlanDbClient = Pick<typeof prisma, 'plan' | 'subscription'>;

/**
 * Serializes plan seeding both in-process (via single-flight promise per service)
 * and across multi-pod/concurrent PostgreSQL clients (via `pg_advisory_xact_lock`).
 * This prevents duplicate rows when SSR/API requests race on an empty Plan table.
 */
export async function withPlanSeedLock(
  service: string,
  fn: (db: PlanDbClient) => Promise<void>
): Promise<void> {
  const existing = inflightSeeders.get(service);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (typeof (prisma as any)?.$transaction === 'function' && (prisma as any)?.plan) {
        const lockKey = hashServiceLockKey(service);
        const MAX_ATTEMPTS = 3;
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
          let acquired = true;
          await prisma.$transaction(
            async (tx) => {
              if (typeof (tx as any)?.$executeRaw === 'function') {
                await (tx as any).$executeRaw`SET LOCAL statement_timeout = '10000'`;
              }
              if (typeof (tx as any)?.$queryRaw === 'function') {
                const rows = await (tx as any).$queryRaw<Array<{ acquired: boolean }>>`
                  SELECT pg_try_advisory_xact_lock(${lockKey}) AS acquired
                `;
                acquired = Boolean(rows?.[0]?.acquired);
              } else if (typeof (tx as any)?.$executeRaw === 'function') {
                // Fallback for unit-test mocks that only stub $executeRaw
                await (tx as any).$executeRaw`SELECT pg_try_advisory_xact_lock(${lockKey})`;
              }
              if (!acquired) return;
              const dbClient: PlanDbClient = (tx as any)?.plan ? (tx as unknown as PlanDbClient) : prisma;
              await fn(dbClient);
            },
            { timeout: 15000 }
          );
          if (acquired) break;
          if (attempt < MAX_ATTEMPTS - 1) {
            await new Promise((r) => setTimeout(r, 200));
          }
        }
      } else {
        await fn(prisma);
      }
    } catch (error) {
      console.error(`[PlanSeeder:${service}] Failed:`, error);
    }
  })().finally(() => {
    inflightSeeders.delete(service);
  });

  inflightSeeders.set(service, task);
  return task;
}

/**
 * Deduplicates Plan rows for a given service by normalized name and optional secondary key
 * (such as canonical `planCode` / `planId`). Unused duplicates are deleted; referenced duplicates
 * are deactivated so existing subscriptions never break.
 */
export async function deduplicateServicePlans(
  db: PlanDbClient,
  service: string,
  getSecondaryKey?: (row: { id: number; name: string; limits: string }) => string | null | undefined
): Promise<Set<string>> {
  const rows = await db.plan.findMany({
    where: { service },
    orderBy: { id: 'asc' },
  });

  const seenNames = new Set<string>();
  const seenSecondaryKeys = new Set<string>();

  for (const row of rows) {
    const normName = row.name.trim().toLowerCase();
    const rawSecondary = getSecondaryKey ? getSecondaryKey(row) : null;
    const normSecondary = rawSecondary ? rawSecondary.trim().toLowerCase() : null;

    const isDuplicate =
      seenNames.has(normName) || (Boolean(normSecondary) && seenSecondaryKeys.has(normSecondary!));

    if (isDuplicate) {
      const subCount = await db.subscription.count({ where: { planId: row.id } });
      if (subCount === 0) {
        await db.plan.delete({ where: { id: row.id } });
      } else if (row.isActive) {
        await db.plan.update({ where: { id: row.id }, data: { isActive: false } });
      }
      continue;
    }

    seenNames.add(normName);
    if (normSecondary) {
      seenSecondaryKeys.add(normSecondary);
    }
  }

  return seenNames;
}

/**
 * Filters fetched `Plan` rows so cross-service mock leakage or rows without valid metadata
 * are excluded cleanly when converting to service-specific plan catalogs.
 */
export function filterServicePlanRows(
  rows: unknown,
  service: string,
  hasValidUntaggedLimits: (limits: Record<string, any>) => boolean
): any[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((p: any) => {
    if (p?.service && p.service !== service) return false;
    if (!p?.service) {
      try {
        const parsed = JSON.parse(p?.limits || '{}');
        return hasValidUntaggedLimits(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        return false;
      }
    }
    return true;
  });
}
