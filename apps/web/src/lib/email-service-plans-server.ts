import { prisma } from './prisma';
import { OFFICIAL_EMAIL_SERVICE_PLANS } from './email-service-plans';

let ensurePromise: Promise<void> | null = null;

async function runEnsureEmailServicePlans(): Promise<void> {
  try {
    const officialNames = new Set(OFFICIAL_EMAIL_SERVICE_PLANS.map((p) => p.name));
    const existingAll = await prisma.plan.findMany({
      where: { service: 'EMAIL_SMTP' },
      orderBy: { id: 'asc' },
    });

    const seenNames = new Set<string>();
    for (const row of existingAll) {
      if (!officialNames.has(row.name) || seenNames.has(row.name)) {
        const subCount = await prisma.subscription.count({ where: { planId: row.id } });
        if (subCount === 0) {
          await prisma.plan.delete({ where: { id: row.id } });
        } else {
          await prisma.plan.update({ where: { id: row.id }, data: { isActive: false } });
        }
      } else {
        seenNames.add(row.name);
      }
    }

    for (const def of OFFICIAL_EMAIL_SERVICE_PLANS) {
      if (!seenNames.has(def.name)) {
        await prisma.plan.create({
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
      } else {
        await prisma.plan.updateMany({
          where: { name: def.name, service: 'EMAIL_SMTP' },
          data: {
            isPopular: def.isPopular,
            description: def.description,
            price: def.price,
            hourlyPrice: def.hourlyPrice,
            limits: JSON.stringify(def.limits),
            isActive: def.isActive,
          },
        });
      }
    }
  } catch (err) {
    console.error('Failed to ensure Email & SMTP plans:', err);
  }
}

/**
 * Ensures the 6 official Email & SMTP Relay plans (500 MB - 100 GB) exist without duplicates.
 */
export async function ensureEmailServicePlansExist(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = runEnsureEmailServicePlans().finally(() => {
      ensurePromise = null;
    });
  }
  return ensurePromise;
}
