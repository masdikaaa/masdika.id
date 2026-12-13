import {
  VoucherServiceType,
  isPlanMatchForService,
  normalizeTargetScopes,
  VOUCHER_SERVICE_CATALOG,
} from './voucher-catalog';

export type VoucherDiscountType = 'PERCENTAGE' | 'FIXED';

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

  return {
    ...computation,
    voucherId: voucher.id,
    voucherCode: voucher.code,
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
