import { prisma } from './prisma';
import { NAT_VPS_PLANS } from './nat-vps-plans';

/**
 * Ensures all default NAT VPS plans exist in DB with service='NAT_VPS'.
 * Never overwrites existing plans so admin customizations made in /admin/plans persist.
 */
export async function ensureNatVpsPlansExist(): Promise<void> {
  try {
    for (const def of NAT_VPS_PLANS) {
      const existing = await prisma.plan.findFirst({
        where: {
          service: 'NAT_VPS',
          OR: [
            { name: def.name },
            { limits: { contains: def.code } },
          ],
        },
      });

      const LEGACY_DEFAULT_NAMES = new Set(['Dedicated 12G', 'Performance 16G', 'Ultra 24G']);
      if (existing && LEGACY_DEFAULT_NAMES.has(existing.name) && existing.name !== def.name) {
        await prisma.plan.update({
          where: { id: existing.id },
          data: { name: def.name },
        });
      } else if (!existing) {
        const ramLabel = def.memoryMb >= 1024 ? `${(def.memoryMb / 1024).toFixed(1)} GB RAM` : `${def.memoryMb} MB RAM`;
        await prisma.plan.create({
          data: {
            name: def.name,
            service: 'NAT_VPS',
            description: def.description,
            price: def.monthlyPrice,
            hourlyPrice: def.hourlyRate,
            limits: JSON.stringify({
              cpu: `${def.cpuShares} CPU`,
              ram: ramLabel,
              cpuShares: def.cpuShares,
              memoryMb: def.memoryMb,
              storageGb: def.storageGb,
              storage: `${def.storageGb} GB ${def.storageType}`,
              bandwidthMbps: def.bandwidthMbps,
              maxPortForwards: def.maxPortForwards,
              maxDomains: def.maxDomains,
              region: 'Sidoarjo',
              planCode: def.code,
              shared: true,
            }),
            isActive: true,
            isPopular: Boolean(def.popular),
          },
        });
      }
    }
  } catch (error) {
    console.error('[NatVpsPlans] Failed to ensure NAT VPS plans:', error);
  }
}
