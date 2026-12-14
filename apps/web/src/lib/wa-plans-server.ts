import { prisma } from './prisma';
import { WA_GATEWAY_PLANS, type WaGatewayPlan } from './wa-plans';
import { deduplicateServicePlans, filterServicePlanRows, withPlanSeedLock } from './plan-seeder-lock';

function extractWaPlanId(limitsJson: string): string | null {
  try {
    const parsed = JSON.parse(limitsJson || '{}');
    return typeof parsed?.planId === 'string' && parsed.planId.trim()
      ? parsed.planId.trim().toLowerCase()
      : null;
  } catch {
    return null;
  }
}

/**
 * Ensures the 8 official WhatsApp OTP Gateway plans exist in `Plan` without duplicates
 * and without overwriting or deleting admin customizations.
 */
export async function ensureWhatsAppPlansExist(): Promise<void> {
  await withPlanSeedLock('WHATSAPP_OTP', async (db) => {
    const seenNames = await deduplicateServicePlans(db, 'WHATSAPP_OTP', (row) =>
      extractWaPlanId(row.limits)
    );

    for (const def of WA_GATEWAY_PLANS) {
      if (!seenNames.has(def.name.trim().toLowerCase())) {
        await db.plan.create({
          data: {
            name: def.name,
            service: 'WHATSAPP_OTP',
            description: def.tagline,
            price: def.monthlyPrice,
            hourlyPrice: def.hourlyRate,
            limits: JSON.stringify({
              planId: def.id,
              maxDevices: def.maxDevices,
              dailySendLimit: def.dailySendLimit,
            }),
            isActive: true,
            isPopular: Boolean(def.popular),
          },
        });
      }
    }
  });
}

/**
 * Fetches active WhatsApp OTP plans dynamically from `Plan` (`service='WHATSAPP_OTP'`)
 * so pricing/quota edits or custom tiers in `/admin/plans` apply immediately.
 */
export async function getDynamicWaPlans(): Promise<WaGatewayPlan[]> {
  try {
    let dbPlans = await prisma.plan.findMany({
      where: { service: 'WHATSAPP_OTP', isActive: true },
      orderBy: { price: 'asc' },
    });

    if (dbPlans.length === 0) {
      await ensureWhatsAppPlansExist();
      dbPlans = await prisma.plan.findMany({
        where: { service: 'WHATSAPP_OTP', isActive: true },
        orderBy: { price: 'asc' },
      });
    }

    const filteredPlans = filterServicePlanRows(
      dbPlans,
      'WHATSAPP_OTP',
      (l) => Boolean(l.planId || l.maxDevices !== undefined || l.dailySendLimit !== undefined)
    );

    if (filteredPlans.length === 0) {
      return WA_GATEWAY_PLANS;
    }

    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const mapped: WaGatewayPlan[] = [];

    for (const row of filteredPlans) {
      let parsed: Record<string, any> = {};
      try {
        parsed = JSON.parse(row.limits || '{}');
      } catch {
        parsed = {};
      }

      const fallback = WA_GATEWAY_PLANS.find(
        (d) =>
          (parsed.planId && d.id.toLowerCase() === String(parsed.planId).toLowerCase()) ||
          d.name.toLowerCase() === row.name.trim().toLowerCase()
      );

      const id = String(
        parsed.planId ||
          fallback?.id ||
          row.name
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') ||
          `wa-${row.id}`
      );
      const normId = id.toLowerCase();
      const normName = row.name.trim().toLowerCase();
      if (seenIds.has(normId) || seenNames.has(normName)) {
        continue;
      }
      seenIds.add(normId);
      seenNames.add(normName);

      const maxDevices = Math.max(1, Number(parsed.maxDevices ?? fallback?.maxDevices ?? 1));
      const dailySendLimit = Math.max(50, Number(parsed.dailySendLimit ?? fallback?.dailySendLimit ?? 300));
      const monthlyPrice = Math.max(0, Number(row.price) || fallback?.monthlyPrice || 0);
      const hourlyRate =
        Number(row.hourlyPrice) > 0
          ? Number(row.hourlyPrice)
          : fallback?.hourlyRate || Math.max(1, Math.ceil(monthlyPrice / 720));

      const features =
        Array.isArray(parsed.features) && parsed.features.length > 0
          ? parsed.features.map(String)
          : fallback?.features || [
              `${maxDevices} Active WhatsApp ${maxDevices === 1 ? 'Device' : 'Devices'}`,
              `${dailySendLimit.toLocaleString('en-US')} Messages / Day`,
              'AI Chat Bot + Branded OTP Studio',
              'Real-Time HMAC Webhooks & REST API',
            ];

      mapped.push({
        id,
        name: row.name,
        tagline: row.description || fallback?.tagline || 'Pay-As-You-Go WhatsApp OTP & AI Gateway.',
        monthlyPrice,
        hourlyRate,
        maxDevices,
        dailySendLimit,
        features,
        popular: Boolean(row.isPopular),
      });
    }

    return mapped.length > 0 ? mapped : WA_GATEWAY_PLANS;
  } catch (err) {
    console.error('[WaPlans] Error fetching dynamic WhatsApp plans:', err);
    return WA_GATEWAY_PLANS;
  }
}

export async function findStrictDynamicWaPlan(
  input: string | null | undefined,
  plans?: WaGatewayPlan[]
): Promise<WaGatewayPlan | null> {
  const key = (input || '').trim().toLowerCase();
  if (!key) return null;
  const pool = plans && plans.length > 0 ? plans : await getDynamicWaPlans();
  return pool.find((p) => p.id.toLowerCase() === key || p.name.toLowerCase() === key) || null;
}

export async function getDynamicWaPlanByIdOrName(
  input: string | null | undefined,
  plans?: WaGatewayPlan[]
): Promise<WaGatewayPlan> {
  const pool = plans && plans.length > 0 ? plans : await getDynamicWaPlans();
  const key = (input || '').trim().toLowerCase();
  return (
    (await findStrictDynamicWaPlan(input, pool)) ||
    pool.find((p) => key.startsWith(p.name.toLowerCase())) ||
    pool[0]
  );
}
