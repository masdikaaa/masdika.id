import { prisma } from './prisma';
import { OFFICIAL_CDN_PLANS } from './cdn-plans';
import { deduplicateServicePlans, withPlanSeedLock } from './plan-seeder-lock';

const OFFICIAL_CDN_NAMES = new Set(OFFICIAL_CDN_PLANS.map((p) => p.name));

/**
 * Ensures all official File CDN plans (1 GB - 100 GB) exist in the database,
 * and cleans up deprecated legacy CDN tiers if unused.
 * Preserves existing official records if already customized by an administrator.
 */
export async function ensureCdnPlansExist(): Promise<void> {
  await withPlanSeedLock('CDN', async (db) => {
    const existingCdnPlans = await db.plan.findMany({
      where: { service: 'CDN' },
    });

    for (const oldPlan of existingCdnPlans) {
      if (!OFFICIAL_CDN_NAMES.has(oldPlan.name)) {
        const subCount = await db.subscription.count({ where: { planId: oldPlan.id } });
        if (subCount === 0) {
          await db.plan.delete({ where: { id: oldPlan.id } });
        } else if (oldPlan.isActive) {
          await db.plan.update({ where: { id: oldPlan.id }, data: { isActive: false } });
        }
      }
    }

    const seenNames = await deduplicateServicePlans(db, 'CDN');

    for (const def of OFFICIAL_CDN_PLANS) {
      if (!seenNames.has(def.name.trim().toLowerCase())) {
        await db.plan.create({
          data: {
            name: def.name,
            service: def.service,
            description: def.description,
            price: def.price,
            hourlyPrice: def.hourlyPrice,
            limits: JSON.stringify(def.limits),
            isActive: def.isActive,
            isPopular: def.isPopular,
          },
        });
      }
    }
  });
}
