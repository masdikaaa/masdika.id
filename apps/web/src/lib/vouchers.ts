import {
  VoucherServiceType,
  isPlanMatchForService,
  normalizeTargetScopes,
  VOUCHER_SERVICE_CATALOG,
} from './voucher-catalog';

export type VoucherDiscountType = 'PERCENTAGE' | 'FIXED';
export type VoucherDurationMode = 'FIRST_MONTH' | 'RECURRING';

const VOUCHER_DURATION_MODES_KEY = 'voucher_duration_modes';
const VOUCHER_NEW_USERS_ONLY_KEY = 'voucher_new_users_only';
const VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY = 'voucher_first_month_payg_reverts';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizeVoucherDurationMode(mode?: unknown): VoucherDurationMode {
  return String(mode || '').toUpperCase() === 'FIRST_MONTH' ? 'FIRST_MONTH' : 'RECURRING';
}

export interface VoucherRecordLike {
  id: number;
  code: string;
  discountType?: string | null;
  discountPercent: number;
  discountAmount?: number | null;
  appliesTo?: string | null;
  targetScopes?: string | null;
  maxUses: number;
  currentUses: number;
  validUntil: Date | string | null;
  isActive: boolean;
  description?: string | null;
}

export class VoucherValidationError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'VoucherValidationError';
    this.code = code;
    this.status = status;
  }
}

export interface DiscountComputation {
  discountType: VoucherDiscountType;
  discountPercent: number;
  discountAmount: number; // configured fixed Rp amount (or computed value if percentage)
  discountMonthly: number;
  discountHourly: number;
  discountedMonthlyPrice: number;
  discountedHourlyRate: number;
  discountLabel: string;
}

export function normalizeVoucherCode(code: unknown): string {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

export function isVoucherApplicableToTarget(
  voucher: Pick<VoucherRecordLike, 'appliesTo' | 'targetScopes'>,
  serviceType?: VoucherServiceType | null,
  planName?: string | null
): { eligible: boolean; reason?: string } {
  const appliesTo = String(voucher.appliesTo || 'SERVICE').toUpperCase();
  if (appliesTo === 'TOPUP') {
    return { eligible: false, reason: 'This voucher is only valid for wallet top-ups, not service orders.' };
  }
  if (appliesTo === 'AI_CREDIT') {
    return { eligible: false, reason: 'This voucher is only valid for AI Credit Top-Up, not service orders.' };
  }

  const scopes = normalizeTargetScopes(voucher.targetScopes);
  if (scopes.length === 0) {
    // Applies to all services & plans
    return { eligible: true };
  }

  if (!serviceType) {
    return { eligible: false, reason: 'Service type is required to validate this voucher.' };
  }

  const matchedScope = scopes.find((s) => s.service === serviceType);
  if (!matchedScope) {
    const allowedLabels = scopes
      .map((s) => VOUCHER_SERVICE_CATALOG.find((c) => c.service === s.service)?.label || s.service)
      .join(', ');
    return {
      eligible: false,
      reason: `This voucher is only valid for: ${allowedLabels}.`,
    };
  }

  // Cloud VPS KVM uses custom specs and accepts all specs once CLOUD_VPS is selected
  if (serviceType === 'CLOUD_VPS' || matchedScope.plans.length === 0) {
    return { eligible: true };
  }

  if (!isPlanMatchForService(serviceType, matchedScope.plans, planName)) {
    return {
      eligible: false,
      reason: `This voucher only applies to plan(s): ${matchedScope.plans.join(', ')}.`,
    };
  }

  return { eligible: true };
}

export function calculateVoucherDiscount(params: {
  discountType?: string | null;
  discountPercent: number;
  discountAmount?: number | null;
  baseMonthlyPrice: number;
  baseHourlyRate: number;
}): DiscountComputation {
  const type: VoucherDiscountType =
    String(params.discountType || 'PERCENTAGE').toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENTAGE';

  const baseMonthly = Math.max(0, Math.round(Number(params.baseMonthlyPrice) || 0));
  const baseHourly = Math.max(0, Math.round(Number(params.baseHourlyRate) || 0));

  if (type === 'FIXED') {
    const fixedAmt = Math.max(0, Math.floor(Number(params.discountAmount) || 0));
    const discountMonthly = Math.min(baseMonthly, fixedAmt);
    const discountedMonthlyPrice = Math.max(0, baseMonthly - discountMonthly);

    let discountedHourlyRate = baseHourly;
    if (baseHourly > 0 && baseMonthly > 0) {
      if (discountedMonthlyPrice <= 0) {
        discountedHourlyRate = 0;
      } else {
        discountedHourlyRate = Math.max(
          1,
          Math.round((baseHourly * discountedMonthlyPrice) / baseMonthly)
        );
      }
    } else if (baseHourly > 0 && fixedAmt >= baseMonthly) {
      discountedHourlyRate = 0;
    }

    const discountHourly = Math.max(0, baseHourly - discountedHourlyRate);

    return {
      discountType: 'FIXED',
      discountPercent: 0,
      discountAmount: fixedAmt,
      discountMonthly,
      discountHourly,
      discountedMonthlyPrice,
      discountedHourlyRate,
      discountLabel: `Rp ${fixedAmt.toLocaleString('id-ID')}`,
    };
  }

  const pct = Math.min(100, Math.max(0, Math.floor(Number(params.discountPercent) || 0)));
  const discountMonthly = Math.floor((baseMonthly * pct) / 100);
  const discountedMonthlyPrice = Math.max(0, baseMonthly - discountMonthly);
  const discountedHourlyRate =
    pct >= 100 || baseHourly <= 0
      ? 0
      : Math.max(1, Math.round((baseHourly * (100 - pct)) / 100));
  const discountHourly = Math.max(0, baseHourly - discountedHourlyRate);

  return {
    discountType: 'PERCENTAGE',
    discountPercent: pct,
    discountAmount: discountMonthly,
    discountMonthly,
    discountHourly,
    discountedMonthlyPrice,
    discountedHourlyRate,
    discountLabel: `${pct}%`,
  };
}

export async function validateVoucherEligibility(params: {
  voucher: VoucherRecordLike | null;
  userId: number;
  alreadyUsed: boolean;
  serviceType?: VoucherServiceType | null;
  planName?: string | null;
  baseMonthlyPrice: number;
  baseHourlyRate: number;
}): Promise<DiscountComputation> {
  const { voucher, alreadyUsed, serviceType, planName, baseMonthlyPrice, baseHourlyRate } = params;

  if (!voucher) {
    throw new VoucherValidationError('VOUCHER_NOT_FOUND', 'Voucher code not found.', 404);
  }
  if (!voucher.isActive) {
    throw new VoucherValidationError('VOUCHER_INACTIVE', 'Voucher code is currently inactive.', 400);
  }
  if (voucher.validUntil && new Date() > new Date(voucher.validUntil)) {
    throw new VoucherValidationError('VOUCHER_EXPIRED', 'Voucher code has expired.', 400);
  }
  if (voucher.maxUses > 0 && voucher.currentUses >= voucher.maxUses) {
    throw new VoucherValidationError('VOUCHER_EXHAUSTED', 'Voucher usage limit has been reached.', 409);
  }
  if (alreadyUsed) {
    throw new VoucherValidationError('VOUCHER_ALREADY_USED', 'You have already redeemed this voucher code.', 400);
  }

  const scopeCheck = isVoucherApplicableToTarget(voucher, serviceType, planName);
  if (!scopeCheck.eligible) {
    throw new VoucherValidationError(
      'VOUCHER_SCOPE_MISMATCH',
      scopeCheck.reason || 'Voucher is not valid for the selected service or plan.',
      400
    );
  }

  return calculateVoucherDiscount({
    discountType: voucher.discountType,
    discountPercent: voucher.discountPercent,
    discountAmount: voucher.discountAmount,
    baseMonthlyPrice,
    baseHourlyRate,
  });
}

export interface RedeemedVoucherResult extends DiscountComputation {
  voucherId: number;
  voucherCode: string;
  durationMode: VoucherDurationMode;
}

/**
 * Atomically locks, validates, increments usage count, and records per-user redemption
 * inside an active Prisma interactive transaction (`tx`). Prevents race conditions when
 * multiple users simultaneously redeem a 1-use voucher across any number of app replicas.
 */
export async function redeemVoucherAtomicallyTx(
  tx: any,
  params: {
    code: string;
    userId: number;
    serviceType: VoucherServiceType;
    planName?: string | null;
    baseMonthlyPrice: number;
    baseHourlyRate: number;
  }
): Promise<RedeemedVoucherResult> {
  const cleanCode = normalizeVoucherCode(params.code);
  if (!cleanCode) {
    throw new VoucherValidationError('VOUCHER_INVALID', 'Invalid voucher code.', 400);
  }

  // Acquire deterministic PostgreSQL advisory lock on voucher namespace (770077) + code hash
  // so concurrent transactions trying to claim the same voucher serialize cleanly.
  if (typeof tx.$executeRaw === 'function') {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(770077, hashtext(${cleanCode}))`;
  }

  const voucher = await tx.voucher.findUnique({ where: { code: cleanCode } });
  const existingUsage = voucher
    ? await tx.voucherUsage.findUnique({
        where: { userId_voucherId: { userId: params.userId, voucherId: voucher.id } },
      })
    : null;

  const computation = await validateVoucherEligibility({
    voucher,
    userId: params.userId,
    alreadyUsed: Boolean(existingUsage),
    serviceType: params.serviceType,
    planName: params.planName,
    baseMonthlyPrice: params.baseMonthlyPrice,
    baseHourlyRate: params.baseHourlyRate,
  });

  if (voucher) {
    await assertNewUserVoucherEligibility(tx, params.userId, voucher.id);
  }

  const updated = await tx.voucher.updateMany({
    where: {
      id: voucher.id,
      isActive: true,
      ...(voucher.maxUses > 0 ? { currentUses: { lt: voucher.maxUses } } : {}),
    },
    data: { currentUses: { increment: 1 } },
  });

  if (!updated || updated.count !== 1) {
    throw new VoucherValidationError(
      'VOUCHER_EXHAUSTED',
      'Voucher usage limit has been reached.',
      409
    );
  }

  try {
    await tx.voucherUsage.create({
      data: {
        userId: params.userId,
        voucherId: voucher.id,
      },
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      throw new VoucherValidationError(
        'VOUCHER_ALREADY_USED',
        'You have already redeemed this voucher code.',
        400
      );
    }
    throw err;
  }

  let durationMode: VoucherDurationMode = 'RECURRING';
  try {
    const modeRow = await tx.setting?.findUnique?.({ where: { key: VOUCHER_DURATION_MODES_KEY } });
    if (modeRow?.value) {
      const parsed = JSON.parse(modeRow.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        durationMode = normalizeVoucherDurationMode(parsed[String(voucher.id)]);
      }
    }
  } catch {
    durationMode = 'RECURRING';
  }

  return {
    ...computation,
    voucherId: voucher.id,
    voucherCode: voucher.code,
    durationMode,
  };
}

/**
 * Releases a previously redeemed voucher if external infrastructure provisioning fails
 * and the order is rolled back.
 */
export async function releaseRedeemedVoucherTx(
  tx: any,
  userId: number,
  voucherId: number | null | undefined
): Promise<void> {
  if (!voucherId) return;
  const deleted = await tx.voucherUsage
    .deleteMany({ where: { userId, voucherId } })
    .catch(() => ({ count: 0 }));

  if (deleted.count > 0) {
    await tx.voucher
      .updateMany({
        where: { id: voucherId, currentUses: { gt: 0 } },
        data: { currentUses: { decrement: 1 } },
      })
      .catch(() => {});
  }
}

export async function getVoucherDurationModesMap(dbClient?: any): Promise<Record<string, VoucherDurationMode>> {
  const db = dbClient || (await import('./prisma')).prisma;
  const row = await db.setting?.findUnique?.({ where: { key: VOUCHER_DURATION_MODES_KEY } }).catch(() => null);
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, VoucherDurationMode> = {};
    for (const [k, v] of Object.entries(parsed)) {
      out[k] = normalizeVoucherDurationMode(v);
    }
    return out;
  } catch {
    return {};
  }
}

export async function getVoucherDurationMode(voucherId: number, dbClient?: any): Promise<VoucherDurationMode> {
  const map = await getVoucherDurationModesMap(dbClient);
  return normalizeVoucherDurationMode(map[String(voucherId)]);
}

export async function setVoucherDurationMode(
  voucherId: number,
  mode: VoucherDurationMode,
  dbClient?: any
): Promise<VoucherDurationMode> {
  const db = dbClient || (await import('./prisma')).prisma;
  const normalized = normalizeVoucherDurationMode(mode);
  const map = await getVoucherDurationModesMap(db);
  map[String(voucherId)] = normalized;
  await db.setting.upsert({
    where: { key: VOUCHER_DURATION_MODES_KEY },
    update: { value: JSON.stringify(map) },
    create: { key: VOUCHER_DURATION_MODES_KEY, value: JSON.stringify(map) },
  });
  return normalized;
}

export async function deleteVoucherDurationMode(voucherId: number, dbClient?: any): Promise<void> {
  const db = dbClient || (await import('./prisma')).prisma;
  const map = await getVoucherDurationModesMap(db);
  if (map[String(voucherId)]) {
    delete map[String(voucherId)];
    await db.setting.upsert({
      where: { key: VOUCHER_DURATION_MODES_KEY },
      update: { value: JSON.stringify(map) },
      create: { key: VOUCHER_DURATION_MODES_KEY, value: JSON.stringify(map) },
    });
  }
}

export async function getVoucherNewUsersOnlyMap(dbClient?: any): Promise<Record<string, boolean>> {
  const db = dbClient || (await import('./prisma')).prisma;
  const row = await db.setting?.findUnique?.({ where: { key: VOUCHER_NEW_USERS_ONLY_KEY } }).catch(() => null);
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === true) out[k] = true;
    }
    return out;
  } catch {
    return {};
  }
}

export async function getVoucherNewUsersOnly(voucherId: number, dbClient?: any): Promise<boolean> {
  const map = await getVoucherNewUsersOnlyMap(dbClient);
  return Boolean(map[String(voucherId)]);
}

export async function setVoucherNewUsersOnly(
  voucherId: number,
  enabled: boolean,
  dbClient?: any
): Promise<boolean> {
  const db = dbClient || (await import('./prisma')).prisma;
  const map = await getVoucherNewUsersOnlyMap(db);
  if (enabled) {
    map[String(voucherId)] = true;
  } else {
    delete map[String(voucherId)];
  }
  await db.setting.upsert({
    where: { key: VOUCHER_NEW_USERS_ONLY_KEY },
    update: { value: JSON.stringify(map) },
    create: { key: VOUCHER_NEW_USERS_ONLY_KEY, value: JSON.stringify(map) },
  });
  return Boolean(enabled);
}

export async function deleteVoucherNewUsersOnly(voucherId: number, dbClient?: any): Promise<void> {
  const db = dbClient || (await import('./prisma')).prisma;
  const map = await getVoucherNewUsersOnlyMap(db);
  if (map[String(voucherId)]) {
    delete map[String(voucherId)];
    await db.setting.upsert({
      where: { key: VOUCHER_NEW_USERS_ONLY_KEY },
      update: { value: JSON.stringify(map) },
      create: { key: VOUCHER_NEW_USERS_ONLY_KEY, value: JSON.stringify(map) },
    });
  }
}

export async function assertNewUserVoucherEligibility(
  dbClient: any,
  userId: number,
  voucherId: number
): Promise<void> {
  const isNewUsersOnly = await getVoucherNewUsersOnly(voucherId, dbClient);
  if (!isNewUsersOnly) return;

  const [priorUsages, priorPaidInvoices] = await Promise.all([
    dbClient.voucherUsage?.count?.({ where: { userId } }).catch(() => 0) ?? 0,
    dbClient.invoice?.count?.({
      where: { userId, status: { in: ['PAID', 'COMPLETED'] } },
    }).catch(() => 0) ?? 0,
  ]);

  if (priorUsages > 0 || priorPaidInvoices > 0) {
    throw new VoucherValidationError(
      'VOUCHER_NEW_USERS_ONLY',
      'This voucher is exclusively for newly registered accounts with no prior purchases or redemptions.',
      403
    );
  }
}

export type VoucherRevertServiceModel =
  | 'vpsService'
  | 'natVpsService'
  | 'databaseService'
  | 'appService'
  | 'appPlatformService'
  | 'cdnBucket'
  | 'objectStorageService'
  | 'subscription'
  | 'reservedIp'
  | 'emailService'
  | 'whatsappService';

export interface FirstMonthPaygRevertEntry {
  serviceModel: VoucherRevertServiceModel;
  serviceId: number;
  revertAt: number;
  normalMonthlyPrice: number;
  normalHourlyRate: number;
}

/**
 * Resolves the upfront charge vs stored ongoing service pricing for a redeemed voucher:
 * - RECURRING: stores discounted monthlyPrice & hourlyRate on the service for all future cycles.
 * - FIRST_MONTH (MONTHLY): charges discounted upfront for Month 1, but stores normal base pricing so Month 2+ renews at normal price.
 * - FIRST_MONTH (PAYG): stores discounted rate for the first 30 days and flags `shouldSchedulePaygRevert` to revert to normal pricing after 30 days.
 */
export function resolveStoredServicePricing(params: {
  billingMode?: string | null;
  baseMonthlyPrice: number;
  baseHourlyRate: number;
  redeemedVoucher: RedeemedVoucherResult | null;
}): {
  storedMonthlyPrice: number;
  storedHourlyRate: number;
  upfrontMonthlyPrice: number;
  upfrontHourlyRate: number;
  shouldSchedulePaygRevert: boolean;
} {
  const { billingMode, baseMonthlyPrice, baseHourlyRate, redeemedVoucher } = params;
  if (!redeemedVoucher) {
    return {
      storedMonthlyPrice: baseMonthlyPrice,
      storedHourlyRate: baseHourlyRate,
      upfrontMonthlyPrice: baseMonthlyPrice,
      upfrontHourlyRate: baseHourlyRate,
      shouldSchedulePaygRevert: false,
    };
  }

  const upfrontMonthlyPrice = redeemedVoucher.discountedMonthlyPrice;
  const upfrontHourlyRate = redeemedVoucher.discountedHourlyRate;

  if (redeemedVoucher.durationMode === 'FIRST_MONTH') {
    const isPayg = String(billingMode || 'PAYG').toUpperCase() === 'PAYG';
    if (isPayg) {
      return {
        storedMonthlyPrice: upfrontMonthlyPrice,
        storedHourlyRate: upfrontHourlyRate,
        upfrontMonthlyPrice,
        upfrontHourlyRate,
        shouldSchedulePaygRevert: true,
      };
    }
    // MONTHLY: Month 1 paid at upfrontMonthlyPrice; store normal base prices so Month 2 renewal bills at normal price.
    return {
      storedMonthlyPrice: baseMonthlyPrice,
      storedHourlyRate: baseHourlyRate,
      upfrontMonthlyPrice,
      upfrontHourlyRate,
      shouldSchedulePaygRevert: false,
    };
  }

  // RECURRING: discount applies permanently to future cycles as well.
  return {
    storedMonthlyPrice: upfrontMonthlyPrice,
    storedHourlyRate: upfrontHourlyRate,
    upfrontMonthlyPrice,
    upfrontHourlyRate,
    shouldSchedulePaygRevert: false,
  };
}

export async function scheduleFirstMonthPaygVoucherRevertTx(
  tx: any,
  entry: Omit<FirstMonthPaygRevertEntry, 'revertAt'> & { revertAt?: number }
): Promise<void> {
  if (!tx?.setting) return;
  const row = await tx.setting.findUnique({ where: { key: VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY } }).catch(() => null);
  let map: Record<string, FirstMonthPaygRevertEntry> = {};
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) map = parsed;
    } catch {
      map = {};
    }
  }
  const key = `${entry.serviceModel}:${entry.serviceId}`;
  map[key] = {
    serviceModel: entry.serviceModel,
    serviceId: entry.serviceId,
    revertAt: entry.revertAt ?? Date.now() + THIRTY_DAYS_MS,
    normalMonthlyPrice: entry.normalMonthlyPrice,
    normalHourlyRate: entry.normalHourlyRate,
  };
  await tx.setting.upsert({
    where: { key: VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY },
    update: { value: JSON.stringify(map) },
    create: { key: VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY, value: JSON.stringify(map) },
  });
}

/**
 * Called by hourly-billing cron before deducting hourly rates:
 * reverts any PAYG service whose 30-day first-month promo period has elapsed back to normal pricing.
 */
export async function processDueFirstMonthPaygVoucherReverts(
  dbClient?: any,
  nowMs = Date.now()
): Promise<number> {
  const db = dbClient || (await import('./prisma')).prisma;
  const row = await db.setting
    .findUnique({ where: { key: VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY } })
    .catch(() => null);
  if (!row?.value) return 0;

  let map: Record<string, FirstMonthPaygRevertEntry> = {};
  try {
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
    map = parsed;
  } catch {
    return 0;
  }

  let revertedCount = 0;
  let dirty = false;

  for (const [key, item] of Object.entries(map)) {
    if (!item || typeof item !== 'object') {
      delete map[key];
      dirty = true;
      continue;
    }
    if (nowMs < Number(item.revertAt || 0)) continue;

    const modelDelegate = (db as any)[item.serviceModel];
    if (modelDelegate?.updateMany) {
      try {
        if (item.serviceModel === 'vpsService') {
          await modelDelegate.updateMany({
            where: {
              id: item.serviceId,
              status: { not: 'TERMINATED' },
              hourlyRate: { lt: item.normalHourlyRate },
            },
            data: {
              hourlyRate: item.normalHourlyRate,
              stoppedRate: item.normalHourlyRate,
            },
          });
        } else if (item.serviceModel === 'subscription') {
          await modelDelegate.updateMany({
            where: {
              id: item.serviceId,
              status: { not: 'TERMINATED' },
              lockedHourlyPrice: { lt: item.normalHourlyRate },
            },
            data: {
              lockedPrice: item.normalMonthlyPrice,
              lockedHourlyPrice: item.normalHourlyRate,
            },
          });
        } else if (item.serviceModel === 'reservedIp') {
          await modelDelegate.updateMany({
            where: {
              id: item.serviceId,
              hourlyRate: { lt: item.normalHourlyRate },
            },
            data: {
              hourlyRate: item.normalHourlyRate,
            },
          });
        } else {
          await modelDelegate.updateMany({
            where: {
              id: item.serviceId,
              status: { not: 'TERMINATED' },
              hourlyRate: { lt: item.normalHourlyRate },
            },
            data: {
              monthlyPrice: item.normalMonthlyPrice,
              hourlyRate: item.normalHourlyRate,
            },
          });
        }
        revertedCount++;
      } catch (err) {
        console.error(`[Voucher] Failed reverting ${key} after first month:`, err);
        continue; // Retry next hour if DB error
      }
    }
    delete map[key];
    dirty = true;
  }

  if (dirty) {
    await db.setting
      .upsert({
        where: { key: VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY },
        update: { value: JSON.stringify(map) },
        create: { key: VOUCHER_FIRST_MONTH_PAYG_REVERTS_KEY, value: JSON.stringify(map) },
      })
      .catch(() => {});
  }

  return revertedCount;
}

export interface AiVoucherConfig {
  minTopupAmount: number;
  maxBonusAmount: number;
}

export function parseAiVoucherConfig(rawTargetScopes: string | null | undefined): AiVoucherConfig {
  if (!rawTargetScopes) return { minTopupAmount: 0, maxBonusAmount: 0 };
  try {
    const parsed = JSON.parse(rawTargetScopes);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { minTopupAmount: 0, maxBonusAmount: 0 };
    }
    return {
      minTopupAmount: Math.max(0, Math.floor(Number((parsed as any).minTopupAmount) || 0)),
      maxBonusAmount: Math.max(0, Math.floor(Number((parsed as any).maxBonusAmount) || 0)),
    };
  } catch {
    return { minTopupAmount: 0, maxBonusAmount: 0 };
  }
}

export function serializeAiVoucherConfig(config?: Partial<AiVoucherConfig> | null): string | null {
  const minTopupAmount = Math.max(0, Math.floor(Number(config?.minTopupAmount) || 0));
  const maxBonusAmount = Math.max(0, Math.floor(Number(config?.maxBonusAmount) || 0));
  if (minTopupAmount === 0 && maxBonusAmount === 0) return null;
  return JSON.stringify({ minTopupAmount, maxBonusAmount });
}

export interface AiVoucherBonusComputation {
  discountType: VoucherDiscountType;
  discountPercent: number;
  discountAmount: number;
  bonusAmount: number;
  bonusLabel: string;
  minTopupAmount: number;
  maxBonusAmount: number;
}

export interface RedeemedAiVoucherResult extends AiVoucherBonusComputation {
  voucherId: number;
  voucherCode: string;
}

export function calculateAiVoucherBonus(params: {
  discountType?: string | null;
  discountPercent: number;
  discountAmount?: number | null;
  topupAmount: number;
  minTopupAmount?: number;
  maxBonusAmount?: number;
}): AiVoucherBonusComputation {
  const type: VoucherDiscountType =
    String(params.discountType || 'PERCENTAGE').toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  const topupAmount = Math.max(0, Math.floor(Number(params.topupAmount) || 0));
  const minTopupAmount = Math.max(0, Math.floor(Number(params.minTopupAmount) || 0));
  const maxBonusAmount = Math.max(0, Math.floor(Number(params.maxBonusAmount) || 0));

  if (minTopupAmount > 0 && topupAmount < minTopupAmount) {
    throw new VoucherValidationError(
      'AI_VOUCHER_MIN_TOPUP',
      `Minimum AI Credit top-up for this voucher is Rp ${minTopupAmount.toLocaleString('id-ID')}.`,
      400
    );
  }

  if (type === 'FIXED') {
    const fixedAmt = Math.max(0, Math.floor(Number(params.discountAmount) || 0));
    return {
      discountType: 'FIXED',
      discountPercent: 0,
      discountAmount: fixedAmt,
      bonusAmount: fixedAmt,
      bonusLabel: `+Rp ${fixedAmt.toLocaleString('id-ID')}`,
      minTopupAmount,
      maxBonusAmount: 0,
    };
  }

  const pct = Math.min(500, Math.max(1, Math.floor(Number(params.discountPercent) || 0)));
  let bonusAmount = Math.floor((topupAmount * pct) / 100);
  if (maxBonusAmount > 0) {
    bonusAmount = Math.min(bonusAmount, maxBonusAmount);
  }

  return {
    discountType: 'PERCENTAGE',
    discountPercent: pct,
    discountAmount: bonusAmount,
    bonusAmount,
    bonusLabel: `+${pct}%`,
    minTopupAmount,
    maxBonusAmount,
  };
}

export async function validateAiVoucherEligibility(params: {
  voucher: VoucherRecordLike | null;
  alreadyUsed: boolean;
  topupAmount: number;
}): Promise<AiVoucherBonusComputation> {
  const { voucher, alreadyUsed, topupAmount } = params;

  if (!voucher) {
    throw new VoucherValidationError('VOUCHER_NOT_FOUND', 'AI voucher code not found.', 404);
  }
  if (String(voucher.appliesTo || '').toUpperCase() !== 'AI_CREDIT') {
    throw new VoucherValidationError(
      'VOUCHER_SCOPE_MISMATCH',
      'This voucher code is not valid for AI Credit Top-Up.',
      400
    );
  }
  if (!voucher.isActive) {
    throw new VoucherValidationError('VOUCHER_INACTIVE', 'AI voucher code is currently inactive.', 400);
  }
  if (voucher.validUntil && new Date() > new Date(voucher.validUntil)) {
    throw new VoucherValidationError('VOUCHER_EXPIRED', 'AI voucher code has expired.', 400);
  }
  if (voucher.maxUses > 0 && voucher.currentUses >= voucher.maxUses) {
    throw new VoucherValidationError('VOUCHER_EXHAUSTED', 'AI voucher usage limit has been reached.', 409);
  }
  if (alreadyUsed) {
    throw new VoucherValidationError('VOUCHER_ALREADY_USED', 'You have already redeemed this AI voucher code.', 400);
  }

  const cfg = parseAiVoucherConfig(voucher.targetScopes);
  return calculateAiVoucherBonus({
    discountType: voucher.discountType,
    discountPercent: voucher.discountPercent,
    discountAmount: voucher.discountAmount,
    topupAmount,
    minTopupAmount: cfg.minTopupAmount,
    maxBonusAmount: cfg.maxBonusAmount,
  });
}

/**
 * Atomically locks, validates, increments usage count, and records per-user redemption
 * for an AI_CREDIT voucher inside an active Prisma transaction (`tx`).
 * Guarantees strict first-come-first-served enforcement even under concurrent requests.
 */
export async function redeemAiVoucherAtomicallyTx(
  tx: any,
  params: {
    code: string;
    userId: number;
    topupAmount: number;
  }
): Promise<RedeemedAiVoucherResult> {
  const cleanCode = normalizeVoucherCode(params.code);
  if (!cleanCode) {
    throw new VoucherValidationError('VOUCHER_INVALID', 'Invalid AI voucher code.', 400);
  }

  if (typeof tx.$executeRaw === 'function') {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(770077, hashtext(${cleanCode}))`;
  }

  const voucher = await tx.voucher.findUnique({ where: { code: cleanCode } });
  const existingUsage = voucher
    ? await tx.voucherUsage.findUnique({
        where: { userId_voucherId: { userId: params.userId, voucherId: voucher.id } },
      })
    : null;

  const bonus = await validateAiVoucherEligibility({
    voucher,
    alreadyUsed: Boolean(existingUsage),
    topupAmount: params.topupAmount,
  });

  if (voucher) {
    await assertNewUserVoucherEligibility(tx, params.userId, voucher.id);
  }

  const incResult = await tx.voucher.updateMany({
    where: {
      id: voucher.id,
      isActive: true,
      appliesTo: 'AI_CREDIT',
      ...(voucher.maxUses > 0 ? { currentUses: { lt: voucher.maxUses } } : {}),
    },
    data: { currentUses: { increment: 1 } },
  });

  if (incResult.count === 0) {
    throw new VoucherValidationError('VOUCHER_EXHAUSTED', 'AI voucher usage limit has been reached.', 409);
  }

  try {
    await tx.voucherUsage.create({
      data: { userId: params.userId, voucherId: voucher.id },
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      throw new VoucherValidationError('VOUCHER_ALREADY_USED', 'You have already redeemed this AI voucher code.', 400);
    }
    throw err;
  }

  return {
    ...bonus,
    voucherId: voucher.id,
    voucherCode: voucher.code,
  };
}
