import { prisma } from './prisma';
import { OFFICIAL_APP_PLATFORM_PLANS, AppPlatformPlan } from './app-platform-plans';
import { deduplicateServicePlans, filterServicePlanRows, withPlanSeedLock } from './plan-seeder-lock';

function extractPlanCode(limitsJson: string): string | null {
  try {
    const parsed = JSON.parse(limitsJson || '{}');
    return typeof parsed?.planCode === 'string' && parsed.planCode.trim()
      ? parsed.planCode.trim().toUpperCase()
      : null;
  } catch {
    return null;
  }
}

/**
 * Ensures all default App Platform plans exist in DB with service='APP_PLATFORM'.
 * Never overwrites existing plans so admin customizations made in /admin/plans persist dynamically.
 */
export async function ensureAppPlatformPlansExist(): Promise<void> {
  await withPlanSeedLock('APP_PLATFORM', async (db) => {
    await deduplicateServicePlans(db, 'APP_PLATFORM', (row) => extractPlanCode(row.limits));

    for (const def of OFFICIAL_APP_PLATFORM_PLANS) {
      const existing = await db.plan.findFirst({
        where: {
          service: 'APP_PLATFORM',
          OR: [
            { name: def.name },
            { limits: { contains: def.planCode } },
          ],
        },
      });

      if (!existing) {
        await db.plan.create({
          data: {
            name: def.name,
            service: 'APP_PLATFORM',
            description: `${def.cpuLabel} & ${def.ramLabel} Git web deployment tier with isolated container runtime & SSD storage.`,
            price: def.monthlyPrice,
            hourlyPrice: def.hourlyRate,
            limits: JSON.stringify({
              cpu: def.cpuLabel,
              ram: def.ramLabel,
              cpuShares: def.cpuShares,
              memoryMb: def.memoryMb,
              storageGb: def.storageGb,
              region: 'Sidoarjo',
              storage: `${def.storageGb} GB SSD`,
              planCode: def.planCode,
              shared: true,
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
 * Fetches active App Platform plans dynamically from database,
 * converting them into the canonical AppPlatformPlan format.
 */
export async function getDynamicAppPlatformPlans(): Promise<AppPlatformPlan[]> {
  try {
    let dbPlans = await prisma.plan.findMany({
      where: { service: 'APP_PLATFORM', isActive: true },
      orderBy: { price: 'asc' },
    });

    if (dbPlans.length === 0) {
      await ensureAppPlatformPlansExist();
      dbPlans = await prisma.plan.findMany({
        where: { service: 'APP_PLATFORM', isActive: true },
        orderBy: { price: 'asc' },
      });
    }

    const filteredPlans = filterServicePlanRows(
      dbPlans,
      'APP_PLATFORM',
      (l) => Boolean(l.planCode || l.cpuShares !== undefined || l.cpu !== undefined)
    );

    if (filteredPlans.length === 0) {
      return OFFICIAL_APP_PLATFORM_PLANS;
    }

    const seenNames = new Set<string>();
    const seenCodes = new Set<string>();
    const mapped: AppPlatformPlan[] = [];

    for (const plan of filteredPlans) {
      let parsed: any = {};
      try {
        parsed = JSON.parse(plan.limits);
      } catch {
        parsed = {};
      }

      const planCode = String(
        parsed.planCode ||
          plan.name.replace(/[^0-9a-zA-Z]/g, '').slice(-4).toUpperCase() ||
          'CUSTOM'
      ).toUpperCase();
      const normName = plan.name.trim().toLowerCase();
      if (seenNames.has(normName) || (parsed.planCode && seenCodes.has(planCode))) {
        continue;
      }
      seenNames.add(normName);
      seenCodes.add(planCode);

      const cpuVal = Number(parsed.cpuShares) || parseFloat(parsed.cpu || '1') || 1.0;
      const memMb =
        Number(parsed.memoryMb) ||
        (parsed.ram?.includes('GB') ? parseFloat(parsed.ram) * 1024 : 1024);
      const storageGb =
        Number(parsed.storageGb) ||
        (parsed.storage ? parseInt(parsed.storage, 10) : 10);

      mapped.push({
        id: `app-${planCode.toLowerCase()}`,
        name: plan.name,
        planCode,
        cpuLabel: parsed.cpu || `${cpuVal} CPU`,
        ramLabel: parsed.ram || `${(memMb / 1024).toFixed(1)} GB RAM`,
        diskLabel: `${storageGb} GB SSD`,
        cpuShares: cpuVal,
        memoryMb: memMb,
        storageGb,
        monthlyPrice: plan.price,
        hourlyRate: plan.hourlyPrice || Math.max(1, Math.round(plan.price / 720)),
        popular: Boolean(plan.isPopular),
        badge: plan.isPopular ? 'Popular' : undefined,
        planId: plan.id,
      });
    }

    return mapped.length > 0 ? mapped : OFFICIAL_APP_PLATFORM_PLANS;
  } catch (error) {
    console.error('[AppPlatformPlans] Error fetching dynamic app platform plans:', error);
    return OFFICIAL_APP_PLATFORM_PLANS;
  }
}
