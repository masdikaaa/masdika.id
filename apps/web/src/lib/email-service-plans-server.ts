import { OFFICIAL_EMAIL_SERVICE_PLANS } from './email-service-plans';
import { deduplicateServicePlans, withPlanSeedLock } from './plan-seeder-lock';

/**
 * Ensures the 6 official Email & SMTP Relay plans (500 MB - 100 GB) exist without duplicates.
 */
export async function ensureEmailServicePlansExist(): Promise<void> {
  await withPlanSeedLock('EMAIL_SMTP', async (db) => {
    const officialNames = new Set(OFFICIAL_EMAIL_SERVICE_PLANS.map((p) => p.name));
    const existingAll = await db.plan.findMany({
      where: { service: 'EMAIL_SMTP' },
      orderBy: { id: 'asc' },
    });

    for (const row of existingAll) {
      if (!officialNames.has(row.name)) {
        const subCount = await db.subscription.count({ where: { planId: row.id } });
        if (subCount === 0) {
          await db.plan.delete({ where: { id: row.id } });
        } else {
          await db.plan.update({ where: { id: row.id }, data: { isActive: false } });
        }
      }
    }

    const seenNames = await deduplicateServicePlans(db, 'EMAIL_SMTP');

    for (const def of OFFICIAL_EMAIL_SERVICE_PLANS) {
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
      // This preserves any dynamic price/limit/isPopular/isActive updates made by the admin in /admin/plans!
    }
  });
}
