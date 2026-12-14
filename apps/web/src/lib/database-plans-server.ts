import { prisma } from './prisma';
import { OFFICIAL_DATABASE_PLANS } from './database-plans';
import { deduplicateServicePlans, withPlanSeedLock } from './plan-seeder-lock';

/**
 * Ensures all official database plans exist and are active in the database.
 * Also cleans up any obsolete duplicate plans safely under advisory lock.
 */
export async function ensureDatabasePlansExist(): Promise<void> {
  await withPlanSeedLock('DATABASE', async (db) => {
    const seenNames = await deduplicateServicePlans(db, 'DATABASE');

    for (const def of OFFICIAL_DATABASE_PLANS) {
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
      // When existing already exists in DB, do NOT overwrite it:
      // This preserves any dynamic price/limit updates made by the admin in /admin/plans!
    }
  });
}
