import { prisma } from './prisma';
import { WA_GATEWAY_PLANS } from './wa-plans';

let ensurePromise: Promise<void> | null = null;

async function runEnsureWhatsAppPlans(): Promise<void> {
  try {
    const officialNames = new Set(WA_GATEWAY_PLANS.map((p) => p.name));
    const existingAll = await prisma.plan.findMany({
      where: { service: 'WHATSAPP_OTP' },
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

    for (const def of WA_GATEWAY_PLANS) {
      if (!seenNames.has(def.name)) {
        await prisma.plan.create({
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
  } catch (err) {
    console.error('Failed to ensure WhatsApp OTP plans:', err);
  }
}

/**
 * Ensures the 8 official WhatsApp OTP Gateway plans exist in `Plan` without duplicates.
 */
export async function ensureWhatsAppPlansExist(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = runEnsureWhatsAppPlans().finally(() => {
      ensurePromise = null;
    });
  }
  return ensurePromise;
}
