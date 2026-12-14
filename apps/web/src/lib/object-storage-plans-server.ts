import { prisma } from './prisma';
import { OFFICIAL_OBJECT_STORAGE_PLANS } from './object-storage-plans';
import { deduplicateServicePlans, withPlanSeedLock } from './plan-seeder-lock';

const LEGACY_OBJECT_STORAGE_PLAN_NAMES = [
  'S3 Starter 50 GB',
  'S3 Standard 100 GB',
  'S3 Pro 250 GB',
  'S3 Business 500 GB',
  'S3 Enterprise 1 TB',
];

/**
 * Ensures all official Object Storage (S3) plans (1 GB - 100 GB) exist in the database,
 * and cleans up deprecated oversized tiers if unused.
 * Preserves existing official records if already customized by an administrator.
 */
export async function ensureObjectStoragePlansExist(): Promise<void> {
  await withPlanSeedLock('OBJECT_STORAGE', async (db) => {
    for (const oldName of LEGACY_OBJECT_STORAGE_PLAN_NAMES) {
      const legacy = await db.plan.findFirst({
        where: { service: 'OBJECT_STORAGE', name: oldName },
      });
      if (legacy) {
        const subCount = await db.subscription.count({ where: { planId: legacy.id } });
        if (subCount === 0) {
          await db.plan.delete({ where: { id: legacy.id } });
        } else {
          await db.plan.update({ where: { id: legacy.id }, data: { isActive: false } });
        }
      }
    }

    await deduplicateServicePlans(db, 'OBJECT_STORAGE');

    for (const def of OFFICIAL_OBJECT_STORAGE_PLANS) {
      const existing = await db.plan.findFirst({
        where: { service: 'OBJECT_STORAGE', name: def.name },
      });

      if (!existing) {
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
      } else if (def.name === 'S3 Business 100 GB' && existing.price === 180000) {
        await db.plan.update({
          where: { id: existing.id },
          data: {
            description: def.description,
            price: def.price,
            hourlyPrice: def.hourlyPrice,
            limits: JSON.stringify(def.limits),
          },
        });
      }
    }
  });
}
