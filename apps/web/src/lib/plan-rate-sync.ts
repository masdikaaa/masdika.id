import { prisma } from '@/lib/prisma';
import {
  DATABASE_DEDICATED_STORAGE_RATE_PER_GB,
  DATABASE_SHARED_DEFAULT_RATE_PER_GB,
  DATABASE_SHARED_EXTENSION_RATE_PER_GB,
  DATABASE_SHARED_FULL_EXTENSIONS_RATE_PER_GB,
} from '@/lib/database-plans';
import { calculateNatVpsPrice, type NatVpsPlan } from '@/lib/nat-vps-plans';
import { calculateMinimumBaseVpsRate } from '@/lib/vps-billing-rate';
import { bandwidthHourlyCost } from '@/lib/vps-bandwidth';

export type SyncableServiceModelKey =
  | 'databaseService'
  | 'appService'
  | 'appPlatformService'
  | 'objectStorageService'
  | 'emailService'
  | 'whatsAppService'
  | 'natVpsService';

export interface PlanCatalogSnapshot {
  byService: Map<string, any[]>;
  sharedDbRatePerGb: number;
}

function safeParseJson(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Loads active DB plans + Shared DB rate setting once for batch billing cycle rotation.
 * Returns null cleanly if DB/mock does not provide `prisma.plan.findMany`.
 */
export async function loadActivePlanCatalogSnapshot(): Promise<PlanCatalogSnapshot | null> {
  try {
    const planDelegate = (prisma as any)?.plan;
    if (typeof planDelegate?.findMany !== 'function') {
      return null;
    }

    const settingDelegate = (prisma as any)?.setting;
    const [plans, rateSetting] = await Promise.all([
      planDelegate.findMany({ where: { isActive: true } }),
      typeof settingDelegate?.findUnique === 'function'
        ? settingDelegate.findUnique({ where: { key: 'database_shared_rate_per_gb' } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!Array.isArray(plans)) {
      return null;
    }

    const byService = new Map<string, any[]>();
    for (const plan of plans) {
      const list = byService.get(plan.service) || [];
      list.push(plan);
      byService.set(plan.service, list);
    }

    const dbPlans = byService.get('DATABASE') || [];
    const sharedPlan = dbPlans.find((p) => {
      if (String(p.name || '').trim().toLowerCase() === 'shared database') return true;
      const limits = safeParseJson(p.limits);
      return Boolean(limits.shared);
    });

    const settingRate = rateSetting?.value ? parseInt(String(rateSetting.value), 10) : NaN;
    const sharedDbRatePerGb =
      sharedPlan && Number(sharedPlan.price) > 0 && Number(sharedPlan.price) !== DATABASE_SHARED_DEFAULT_RATE_PER_GB
        ? Number(sharedPlan.price)
        : Number.isFinite(settingRate) && settingRate > 0
          ? settingRate
          : sharedPlan && Number(sharedPlan.price) > 0
            ? Number(sharedPlan.price)
            : DATABASE_SHARED_DEFAULT_RATE_PER_GB;

    return { byService, sharedDbRatePerGb };
  } catch (err) {
    console.warn('[PlanRateSync] Failed to load active Plan catalog:', err);
    return null;
  }
}

function buildNatVpsPlanFromRow(row: any): NatVpsPlan {
  const limits = safeParseJson(row.limits);
  const code = String(
    limits.planCode ||
      `NAT-${String(row.name || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase().slice(0, 10) || row.id}`
  )
    .trim()
    .toUpperCase();

  const cpuShares = Number(limits.cpuShares) || parseFloat(String(limits.cpu || '')) || 1.0;
  const parsedRamMb = Number(limits.memoryMb);
  const ramStr = String(limits.ram || '');
  const ramFromStr = ramStr.toUpperCase().includes('MB')
    ? parseInt(ramStr, 10)
    : ramStr.toUpperCase().includes('GB')
      ? Math.round((parseFloat(ramStr) || 0) * 1024)
      : NaN;
  const memoryMb =
    (Number.isFinite(parsedRamMb) && parsedRamMb > 0 ? parsedRamMb : NaN) ||
    (Number.isFinite(ramFromStr) && ramFromStr > 0 ? ramFromStr : NaN) ||
    512;
  const storageGb = Number(limits.storageGb) || parseInt(String(limits.storage || ''), 10) || 10;
  const bandwidthMbps = Number(limits.bandwidthMbps) || 100;
  const maxPortForwards = Number(limits.maxPortForwards) || 20;
  const maxDomains = Number(limits.maxDomains) || 5;
  const monthlyPrice = Math.max(0, Number(row.price) || 0);
  const hourlyRate =
    Number(row.hourlyPrice) > 0 ? Number(row.hourlyPrice) : Math.max(1, Math.ceil(monthlyPrice / 720));

  return {
    code,
    name: row.name,
    description: row.description || '',
    cpuShares,
    memoryMb,
    storageGb,
    storageType: 'HDD',
    bandwidthMbps,
    monthlyPrice,
    hourlyRate,
    maxPortForwards,
    maxDomains,
    popular: Boolean(row.isPopular),
  };
}

/**
 * Resolves the latest authoritative monthlyPrice & hourlyRate from active DB Plan rows
 * when an existing PAYG service rolls over to its NEXT monthly billing cycle.
 * Returns `null` if no exact matching active plan exists so legacy/custom instances stay untouched.
 */
export function resolveNextCycleRates(
  catalog: PlanCatalogSnapshot | null,
  modelKey: SyncableServiceModelKey,
  svc: any
): { monthlyPrice: number; hourlyRate: number } | null {
  if (!catalog) return null;

  const planName = String(svc?.planName || '').trim();
  const planLower = planName.toLowerCase();
  const planUpper = planName.toUpperCase();

  switch (modelKey) {
    case 'databaseService': {
      const storageGb = Math.max(1, Math.round(Number(svc?.storageGb) || 1));
      if (planLower.startsWith('shared ')) {
        let ratePerGb = catalog.sharedDbRatePerGb;
        if (planLower.includes('postgis') && planLower.includes('pgvector')) {
          ratePerGb = Math.max(ratePerGb, DATABASE_SHARED_FULL_EXTENSIONS_RATE_PER_GB);
        } else if (planLower.includes('postgis') || planLower.includes('pgvector') || planLower.includes('gis') || planLower.includes('vector')) {
          ratePerGb = Math.max(ratePerGb, DATABASE_SHARED_EXTENSION_RATE_PER_GB);
        }
        if (ratePerGb <= 0) return null;
        const monthlyPrice = storageGb * ratePerGb;
        return {
          monthlyPrice,
          hourlyRate: Math.max(1, Math.ceil(monthlyPrice / 720)),
        };
      }

      const baseNameLower = planName.replace(/\s*\(\s*\d+\s*GB\s*\)\s*$/i, '').trim().toLowerCase();
      if (!baseNameLower) return null;
      const dbPlans = catalog.byService.get('DATABASE') || [];
      const matched = dbPlans.find((p) => String(p.name || '').trim().toLowerCase() === baseNameLower);
      if (!matched || Number(matched.price) <= 0) return null;
      const limits = safeParseJson(matched.limits);
      const perGb = Number(limits.pricePerGb) > 0 ? Number(limits.pricePerGb) : DATABASE_DEDICATED_STORAGE_RATE_PER_GB;
      const monthlyPrice = Number(matched.price) + storageGb * perGb;
      return {
        monthlyPrice,
        hourlyRate: Math.max(1, Math.ceil(monthlyPrice / 720)),
      };
    }

    case 'appService': {
      const appPlans = catalog.byService.get('APP') || [];
      const matched = appPlans.find((p) => {
        const limits = safeParseJson(p.limits);
        return (
          String(limits.planCode || '').trim().toUpperCase() === planUpper ||
          String(p.name || '').trim().toUpperCase() === planUpper
        );
      });
      if (!matched || Number(matched.price) <= 0) return null;
      const monthlyPrice = Number(matched.price);
      return {
        monthlyPrice,
        hourlyRate: Number(matched.hourlyPrice) > 0 ? Number(matched.hourlyPrice) : Math.max(1, Math.ceil(monthlyPrice / 720)),
      };
    }

    case 'appPlatformService': {
      const platformPlans = catalog.byService.get('APP_PLATFORM') || [];
      const matched = platformPlans.find((p) => {
        const limits = safeParseJson(p.limits);
        return (
          String(limits.planCode || '').trim().toUpperCase() === planUpper ||
          String(p.name || '').trim().toUpperCase() === planUpper
        );
      });
      if (!matched || Number(matched.price) <= 0) return null;
      const monthlyPrice = Number(matched.price);
      return {
        monthlyPrice,
        hourlyRate: Number(matched.hourlyPrice) > 0 ? Number(matched.hourlyPrice) : Math.max(1, Math.ceil(monthlyPrice / 720)),
      };
    }

    case 'objectStorageService': {
      const s3Plans = catalog.byService.get('OBJECT_STORAGE') || [];
      const svcGb = Number(svc?.storageGb || 0);
      const matched = s3Plans.find((p) => {
        const limits = safeParseJson(p.limits);
        const planGb = Number(limits.storageGb) || parseInt(String(limits.storage || '0'), 10);
        return (
          String(p.name || '').trim().toLowerCase() === planLower ||
          (svcGb > 0 && planGb === svcGb)
        );
      });
      if (!matched || Number(matched.price) <= 0) return null;
      const monthlyPrice = Number(matched.price);
      return {
        monthlyPrice,
        hourlyRate: Number(matched.hourlyPrice) > 0 ? Number(matched.hourlyPrice) : Math.max(1, Math.ceil(monthlyPrice / 720)),
      };
    }

    case 'emailService': {
      const emailPlans = catalog.byService.get('EMAIL_SMTP') || [];
      const matched = emailPlans.find((p) => String(p.name || '').trim().toLowerCase() === planLower);
      if (!matched || Number(matched.price) <= 0) return null;
      const monthlyPrice = Number(matched.price);
      return {
        monthlyPrice,
        hourlyRate: Number(matched.hourlyPrice) > 0 ? Number(matched.hourlyPrice) : Math.max(1, Math.ceil(monthlyPrice / 720)),
      };
    }

    case 'whatsAppService': {
      const waPlans = catalog.byService.get('WHATSAPP_OTP') || [];
      const matched = waPlans.find((p) => {
        const limits = safeParseJson(p.limits);
        return (
          String(p.name || '').trim().toLowerCase() === planLower ||
          (limits.planId && String(limits.planId).trim().toLowerCase() === planLower)
        );
      });
      if (!matched || Number(matched.price) <= 0) return null;
      const monthlyPrice = Number(matched.price);
      return {
        monthlyPrice,
        hourlyRate: Number(matched.hourlyPrice) > 0 ? Number(matched.hourlyPrice) : Math.max(1, Math.ceil(monthlyPrice / 720)),
      };
    }

    case 'natVpsService': {
      const natPlans = catalog.byService.get('NAT_VPS') || [];
      const matched = natPlans.find((p) => {
        const limits = safeParseJson(p.limits);
        return (
          String(limits.planCode || '').trim().toUpperCase() === planUpper ||
          String(p.name || '').trim().toLowerCase() === planLower
        );
      });
      if (!matched || Number(matched.price) <= 0) return null;
      const natPlan = buildNatVpsPlanFromRow(matched);
      const effectiveStorage = Math.max(natPlan.storageGb, Math.ceil(Number(svc?.storageGb) || natPlan.storageGb));
      const effectiveBw = Math.max(natPlan.bandwidthMbps, Number(svc?.bandwidthMbps) || natPlan.bandwidthMbps);
      const priced = calculateNatVpsPrice(natPlan.code, effectiveStorage, effectiveBw, [natPlan]);
      if (priced.monthlyPrice <= 0 || priced.hourlyRate <= 0) return null;
      return {
        monthlyPrice: priced.monthlyPrice,
        hourlyRate: priced.hourlyRate,
      };
    }
  }
}

const SERVICE_TO_MODEL_KEY: Record<string, SyncableServiceModelKey> = {
  DATABASE: 'databaseService',
  APP: 'appService',
  APP_PLATFORM: 'appPlatformService',
  OBJECT_STORAGE: 'objectStorageService',
  EMAIL_SMTP: 'emailService',
  WHATSAPP_OTP: 'whatsAppService',
  NAT_VPS: 'natVpsService',
};

function serviceInstanceMatchesPlan(
  updatedPlan: { name: string; limits: string },
  modelKey: SyncableServiceModelKey,
  svc: any
): boolean {
  const limits = safeParseJson(updatedPlan.limits);
  const updatedNameLower = String(updatedPlan.name || '').trim().toLowerCase();
  const svcPlanName = String(svc?.planName || '').trim();
  const svcLower = svcPlanName.toLowerCase();
  const svcUpper = svcPlanName.toUpperCase();

  switch (modelKey) {
    case 'databaseService': {
      const isPlanShared = updatedNameLower === 'shared database' || Boolean(limits.shared);
      if (isPlanShared) {
        return svcLower.startsWith('shared ');
      }
      const svcBaseLower = svcPlanName.replace(/\s*\(\s*\d+\s*GB\s*\)\s*$/i, '').trim().toLowerCase();
      return svcBaseLower === updatedNameLower;
    }
    case 'appService':
    case 'appPlatformService':
    case 'natVpsService': {
      const code = String(limits.planCode || '').trim().toUpperCase();
      return (Boolean(code) && svcUpper === code) || svcLower === updatedNameLower;
    }
    case 'objectStorageService': {
      const planGb = Number(limits.storageGb) || parseInt(String(limits.storage || '0'), 10);
      return svcLower === updatedNameLower || (planGb > 0 && Number(svc?.storageGb) === planGb);
    }
    case 'emailService':
      return svcLower === updatedNameLower;
    case 'whatsAppService': {
      const planIdLower = String(limits.planId || '').trim().toLowerCase();
      return svcLower === updatedNameLower || (Boolean(planIdLower) && svcLower === planIdLower);
    }
  }
}

/**
 * Immediately synchronizes billing rates (`monthlyPrice` & `hourlyRate`, or `lockedPrice` / `lockedHourlyPrice`
 * for HOURLY Subscriptions) for all currently active PAYG customer instances matching an updated admin Plan.
 * Preserves prepaid `MONTHLY` instances until expiry, skips disabled plans, and keeps past invoices intact.
 */
export async function syncActiveServicesForUpdatedPlan(updatedPlan: {
  id: number;
  service: string;
  name: string;
  price: number;
  hourlyPrice: number;
  limits: string;
  isActive: boolean;
}): Promise<{ updatedCount: number }> {
  if (!updatedPlan.isActive || Number(updatedPlan.price) <= 0) {
    return { updatedCount: 0 };
  }

  let updatedCount = 0;

  try {
    if (updatedPlan.service === 'CDN') {
      const subDelegate = (prisma as any)?.subscription;
      if (typeof subDelegate?.updateMany !== 'function') {
        return { updatedCount: 0 };
      }
      const nextHourly =
        Number(updatedPlan.hourlyPrice) > 0
          ? Number(updatedPlan.hourlyPrice)
          : Math.max(1, Math.ceil(Number(updatedPlan.price) / 730));
      const res = await subDelegate.updateMany({
        where: {
          planId: updatedPlan.id,
          cycle: 'HOURLY',
          status: { in: ['ACTIVE', 'PENDING', 'SUSPENDED'] },
          OR: [
            { lockedPrice: { not: Number(updatedPlan.price) } },
            { lockedHourlyPrice: { not: nextHourly } },
          ],
        },
        data: {
          lockedPrice: Number(updatedPlan.price),
          lockedHourlyPrice: nextHourly,
        },
      });
      return { updatedCount: Number(res?.count || 0) };
    }

    const modelKey = SERVICE_TO_MODEL_KEY[updatedPlan.service];
    if (!modelKey) {
      return { updatedCount: 0 };
    }

    const delegate = (prisma as any)?.[modelKey];
    if (typeof delegate?.findMany !== 'function' || typeof delegate?.update !== 'function') {
      return { updatedCount: 0 };
    }

    const catalog = await loadActivePlanCatalogSnapshot();
    if (!catalog) {
      return { updatedCount: 0 };
    }

    const activeInstances: any[] = await delegate.findMany({
      where: {
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED', 'PROVISIONING', 'BUILDING', 'SUSPENDED'] },
      },
    });

    for (const svc of activeInstances) {
      if (!serviceInstanceMatchesPlan(updatedPlan, modelKey, svc)) {
        continue;
      }
      const synced = resolveNextCycleRates(catalog, modelKey, svc);
      if (!synced) continue;
      if (
        Number(svc.monthlyPrice) === synced.monthlyPrice &&
        Number(svc.hourlyRate) === synced.hourlyRate
      ) {
        continue;
      }

      try {
        await delegate.update({
          where: { id: svc.id },
          data: {
            monthlyPrice: synced.monthlyPrice,
            hourlyRate: synced.hourlyRate,
          },
        });
        updatedCount += 1;
      } catch (err) {
        console.warn(`[PlanRateSync] Failed immediate sync for ${modelKey}#${svc.id}:`, err);
      }
    }
  } catch (err) {
    console.warn(`[PlanRateSync] Failed syncing active services for plan #${updatedPlan.id}:`, err);
  }

  return { updatedCount };
}

function calcVpsKnownHourlyRate(
  vps: {
    cpuCores: number;
    ramGb: number;
    diskGb: number;
    diskType?: string | null;
    backupGb?: number | null;
    bandwidthMbps?: number | null;
    assignedIps?: Array<{ ipPool?: { version?: number | null } | null }>;
  },
  pricing: Record<string, number>
): number {
  const baseComputeStorageBackup = calculateMinimumBaseVpsRate(vps, pricing);
  const bwCost = bandwidthHourlyCost(Number(vps.bandwidthMbps || 100), pricing);
  let ipCost = 0;
  for (const assigned of vps.assignedIps || []) {
    const version = Number(assigned?.ipPool?.version || 4);
    ipCost += version === 6 ? Math.max(0, pricing.ipv6 || 0) : Math.max(0, pricing.ipv4 || 0);
  }
  return baseComputeStorageBackup + bwCost + ipCost;
}

/**
 * Immediately synchronizes `VpsService.hourlyRate` (and `stoppedRate`) and `ReservedIp.hourlyRate`
 * across all active Cloud VPS KVM VMs and Reserved IPs whenever admin updates `VpsPricing` unit rates.
 * Preserves add-on disk billing deltas accurately and never touches terminated VMs or past invoices.
 */
export async function syncActiveVpsAndReservedIpsToPricing(
  oldPricing: Record<string, number>,
  newPricing: Record<string, number>
): Promise<{ syncedVpsCount: number; syncedReservedIpCount: number }> {
  let syncedVpsCount = 0;
  let syncedReservedIpCount = 0;

  try {
    const vpsDelegate = (prisma as any)?.vpsService;
    if (typeof vpsDelegate?.findMany === 'function' && typeof vpsDelegate?.update === 'function') {
      const activeVpsList: any[] = await vpsDelegate.findMany({
        where: {
          status: { in: ['RUNNING', 'STOPPED', 'PENDING', 'PROVISIONING', 'SUSPENDED'] },
        },
        include: {
          assignedIps: {
            include: { ipPool: { select: { version: true } } },
          },
        },
      });

      for (const vps of activeVpsList) {
        const oldKnown = calcVpsKnownHourlyRate(vps, oldPricing);
        const newKnown = calcVpsKnownHourlyRate(vps, newPricing);
        if (newKnown <= 0) continue;

        const currentRate = Math.max(0, Number(vps.hourlyRate || 0));
        let nextRate: number;

        if (oldKnown > 0 && currentRate >= oldKnown) {
          const extraAboveKnown = currentRate - oldKnown;
          const oldAddonUnit = Math.max(0, Number(oldPricing.addon_disk || 0));
          const newAddonUnit = Math.max(0, Number(newPricing.addon_disk || oldAddonUnit));
          if (extraAboveKnown > 0 && oldAddonUnit > 0) {
            const addonGb = Math.floor(extraAboveKnown / oldAddonUnit);
            const remainder = extraAboveKnown % oldAddonUnit;
            nextRate = newKnown + addonGb * newAddonUnit + remainder;
          } else {
            nextRate = newKnown + extraAboveKnown;
          }
        } else {
          const delta = newKnown - oldKnown;
          nextRate = currentRate > 0 ? Math.max(1, currentRate + delta) : newKnown;
        }

        if (nextRate <= 0) continue;
        if (nextRate === currentRate && Number(vps.stoppedRate || 0) === nextRate) {
          continue;
        }

        try {
          await vpsDelegate.update({
            where: { id: vps.id },
            data: {
              hourlyRate: nextRate,
              stoppedRate: nextRate,
            },
          });
          syncedVpsCount += 1;
        } catch (err) {
          console.warn(`[VpsPricingSync] Failed updating VPS #${vps.id}:`, err);
        }
      }
    }

    const reservedIpDelegate = (prisma as any)?.reservedIp;
    if (typeof reservedIpDelegate?.updateMany === 'function') {
      const ipv4Rate = Math.round(Number(newPricing.ipv4 || 0));
      if (ipv4Rate > 0) {
        const res4 = await reservedIpDelegate.updateMany({
          where: {
            ipPool: { version: 4 },
            hourlyRate: { not: ipv4Rate },
          },
          data: { hourlyRate: ipv4Rate },
        });
        syncedReservedIpCount += Number(res4?.count || 0);
      }

      const ipv6Rate = Math.round(Number(newPricing.ipv6 || 0));
      if (ipv6Rate > 0) {
        const res6 = await reservedIpDelegate.updateMany({
          where: {
            ipPool: { version: 6 },
            hourlyRate: { not: ipv6Rate },
          },
          data: { hourlyRate: ipv6Rate },
        });
        syncedReservedIpCount += Number(res6?.count || 0);
      }
    }
  } catch (err) {
    console.warn('[VpsPricingSync] Failed syncing active VPS / Reserved IP rates:', err);
  }

  return { syncedVpsCount, syncedReservedIpCount };
}
