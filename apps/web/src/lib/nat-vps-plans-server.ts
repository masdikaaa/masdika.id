import { prisma } from './prisma';
import { NAT_VPS_PLANS, type NatVpsPlan } from './nat-vps-plans';
import { deduplicateServicePlans, filterServicePlanRows, withPlanSeedLock } from './plan-seeder-lock';

function extractNatPlanCode(limitsJson: string): string | null {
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
 * Ensures all default NAT VPS plans exist in DB with service='NAT_VPS'.
 * Serialized with single-flight + PostgreSQL advisory lock to prevent duplicate rows.
 * Never overwrites existing customized plans so admin edits in /admin/plans persist.
 */
export async function ensureNatVpsPlansExist(): Promise<void> {
  await withPlanSeedLock('NAT_VPS', async (db) => {
    await deduplicateServicePlans(db, 'NAT_VPS', (row) => extractNatPlanCode(row.limits));

    const LEGACY_DEFAULT_NAMES = new Set(['Dedicated 12G', 'Performance 16G', 'Ultra 24G']);
    for (const def of NAT_VPS_PLANS) {
      const existing = await db.plan.findFirst({
        where: {
          service: 'NAT_VPS',
          OR: [
            { name: def.name },
            { limits: { contains: def.code } },
          ],
        },
      });

      if (existing && LEGACY_DEFAULT_NAMES.has(existing.name) && existing.name !== def.name) {
        await db.plan.update({
          where: { id: existing.id },
          data: { name: def.name },
        });
      } else if (!existing) {
        const ramLabel = def.memoryMb >= 1024 ? `${(def.memoryMb / 1024).toFixed(1)} GB RAM` : `${def.memoryMb} MB RAM`;
        await db.plan.create({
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
  });
}

/**
 * Fetches active NAT VPS plans dynamically from `Plan` (`service='NAT_VPS'`)
 * so pricing/spec edits or custom plans created in `/admin/plans` apply immediately.
 * Existing customer instances keep their snapshotted pricing safely.
 */
export async function getDynamicNatVpsPlans(): Promise<NatVpsPlan[]> {
  try {
    let dbPlans = await prisma.plan.findMany({
      where: { service: 'NAT_VPS', isActive: true },
      orderBy: { price: 'asc' },
    });

    if (dbPlans.length === 0) {
      await ensureNatVpsPlansExist();
      dbPlans = await prisma.plan.findMany({
        where: { service: 'NAT_VPS', isActive: true },
        orderBy: { price: 'asc' },
      });
    }

    const filteredPlans = filterServicePlanRows(
      dbPlans,
      'NAT_VPS',
      (l) => Boolean(l.planCode || l.cpuShares !== undefined || l.cpu !== undefined)
    );

    if (filteredPlans.length === 0) {
      return NAT_VPS_PLANS;
    }

    const seenCodes = new Set<string>();
    const seenNames = new Set<string>();
    const mapped: NatVpsPlan[] = [];

    for (const row of filteredPlans) {
      let parsed: Record<string, any> = {};
      try {
        parsed = JSON.parse(row.limits || '{}');
      } catch {
        parsed = {};
      }

      const rawCode = String(
        parsed.planCode ||
          `NAT-${row.name.replace(/[^0-9a-zA-Z]/g, '').toUpperCase().slice(0, 10) || row.id}`
      )
        .trim()
        .toUpperCase();

      const fallback = NAT_VPS_PLANS.find(
        (d) =>
          d.code.toUpperCase() === rawCode ||
          d.name.toLowerCase() === row.name.trim().toLowerCase()
      );

      const cpuShares =
        Number(parsed.cpuShares) ||
        parseFloat(String(parsed.cpu || '')) ||
        fallback?.cpuShares ||
        1.0;

      const parsedRamMb = Number(parsed.memoryMb);
      const ramStr = String(parsed.ram || '');
      const ramFromStr = ramStr.toUpperCase().includes('MB')
        ? parseInt(ramStr, 10)
        : ramStr.toUpperCase().includes('GB')
        ? Math.round((parseFloat(ramStr) || 0) * 1024)
        : NaN;
      const memoryMb =
        (Number.isFinite(parsedRamMb) && parsedRamMb > 0 ? parsedRamMb : NaN) ||
        (Number.isFinite(ramFromStr) && ramFromStr > 0 ? ramFromStr : NaN) ||
        fallback?.memoryMb ||
        512;

      const storageGb =
        Number(parsed.storageGb) ||
        parseInt(String(parsed.storage || ''), 10) ||
        fallback?.storageGb ||
        10;

      const bandwidthMbps = Number(parsed.bandwidthMbps) || fallback?.bandwidthMbps || 100;
      const maxPortForwards = Number(parsed.maxPortForwards) || fallback?.maxPortForwards || 20;
      const maxDomains = Number(parsed.maxDomains) || fallback?.maxDomains || 5;
      const monthlyPrice = Math.max(0, Number(row.price) || fallback?.monthlyPrice || 0);
      const hourlyRate =
        Number(row.hourlyPrice) > 0
          ? Number(row.hourlyPrice)
          : fallback?.hourlyRate || Math.max(1, Math.ceil(monthlyPrice / 720));

      const finalCode = (fallback?.code || rawCode).toUpperCase();
      const normName = row.name.trim().toLowerCase();
      if (seenCodes.has(finalCode) || seenNames.has(normName)) {
        continue;
      }
      seenCodes.add(finalCode);
      seenNames.add(normName);

      mapped.push({
        code: finalCode,
        name: row.name,
        description: row.description || fallback?.description || 'Container-based NAT VPS tier.',
        cpuShares,
        memoryMb,
        storageGb,
        storageType: 'HDD' as const,
        bandwidthMbps,
        monthlyPrice,
        hourlyRate,
        maxPortForwards,
        maxDomains,
        popular: Boolean(row.isPopular),
      });
    }

    return mapped.length > 0 ? mapped : NAT_VPS_PLANS;
  } catch (error) {
    console.error('[NatVpsPlans] Error loading dynamic NAT VPS plans:', error);
    return NAT_VPS_PLANS;
  }
}
