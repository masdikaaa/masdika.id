import { describe, expect, it } from 'vitest';
import {
  calculateVoucherDiscount,
  isVoucherApplicableToTarget,
  redeemVoucherAtomicallyTx,
  validateVoucherEligibility,
  VoucherValidationError,
} from '../vouchers';
import {
  formatVoucherScopesSummary,
  normalizeTargetScopes,
} from '../voucher-catalog';

describe('Voucher Catalog & Targeting', () => {
  it('strips plans from CLOUD_VPS custom specs while keeping fixed plans on other services', () => {
    const normalized = normalizeTargetScopes([
      { service: 'CLOUD_VPS', plans: ['1C1G', 'ignored'] },
      { service: 'NAT_VPS', plans: ['NAT-1C512M', 'NAT-1C1G'] },
      { service: 'INVALID_SERVICE', plans: ['foo'] },
    ]);

    expect(normalized).toEqual([
      { service: 'CLOUD_VPS', plans: [] },
      { service: 'NAT_VPS', plans: ['NAT-1C512M', 'NAT-1C1G'] },
    ]);

    expect(formatVoucherScopesSummary(normalized)).toContain('Cloud VPS (KVM)');
    expect(formatVoucherScopesSummary(normalized)).toContain('NAT VPS (NAT-1C512M, NAT-1C1G)');
  });

  it('applies All-Service vouchers to Cloud VPS KVM and any service plan', () => {
    const allVoucher = { appliesTo: 'SERVICE', targetScopes: null };
    expect(isVoucherApplicableToTarget(allVoucher, 'CLOUD_VPS', null).eligible).toBe(true);
    expect(isVoucherApplicableToTarget(allVoucher, 'NAT_VPS', 'NAT-1C512M').eligible).toBe(true);
  });

  it('restricts vouchers scoped to specific service plans cleanly (excluding non-matching plans)', () => {
    const natMicroOnly = {
      appliesTo: 'SERVICE',
      targetScopes: JSON.stringify([{ service: 'NAT_VPS', plans: ['NAT-1C512M'] }]),
    };

    expect(isVoucherApplicableToTarget(natMicroOnly, 'NAT_VPS', 'NAT-1C512M').eligible).toBe(true);
    expect(isVoucherApplicableToTarget(natMicroOnly, 'NAT_VPS', 'NAT-2C4G').eligible).toBe(false);
    expect(isVoucherApplicableToTarget(natMicroOnly, 'CLOUD_VPS', null).eligible).toBe(false);
    expect(isVoucherApplicableToTarget(natMicroOnly, 'DATABASE', 'Shared Database').eligible).toBe(false);
  });

  it('allows CLOUD_VPS vouchers regardless of custom CPU/RAM/Disk configuration', () => {
    const kvmVoucher = {
      appliesTo: 'SERVICE',
      targetScopes: JSON.stringify([{ service: 'CLOUD_VPS', plans: [] }]),
    };

    expect(isVoucherApplicableToTarget(kvmVoucher, 'CLOUD_VPS', null).eligible).toBe(true);
    expect(isVoucherApplicableToTarget(kvmVoucher, 'CLOUD_VPS', 'custom-8c16g').eligible).toBe(true);
    expect(isVoucherApplicableToTarget(kvmVoucher, 'NAT_VPS', 'NAT-1C512M').eligible).toBe(false);
  });

  it('matches Shared Database variants and Object Storage size naming variants', () => {
    const dbShared = {
      appliesTo: 'SERVICE',
      targetScopes: JSON.stringify([{ service: 'DATABASE', plans: ['Shared Database'] }]),
    };
    expect(isVoucherApplicableToTarget(dbShared, 'DATABASE', 'Shared MySQL 8.0').eligible).toBe(true);
    expect(isVoucherApplicableToTarget(dbShared, 'DATABASE', 'Dedicated 2 vCPU / 4 GB').eligible).toBe(false);

    const s3Voucher = {
      appliesTo: 'SERVICE',
      targetScopes: JSON.stringify([{ service: 'OBJECT_STORAGE', plans: ['S3 Micro 1 GB'] }]),
    };
    expect(isVoucherApplicableToTarget(s3Voucher, 'OBJECT_STORAGE', 'S3 1 GB').eligible).toBe(true);
    expect(isVoucherApplicableToTarget(s3Voucher, 'OBJECT_STORAGE', 'S3 10 GB').eligible).toBe(false);
  });
});

describe('Voucher Discount Calculations', () => {
  it('computes percentage discount accurately on PAYG monthly and hourly rates', () => {
    const res = calculateVoucherDiscount({
      discountType: 'PERCENTAGE',
      discountPercent: 20,
      discountAmount: 0,
      baseMonthlyPrice: 51830,
      baseHourlyRate: 71,
    });

    expect(res.discountMonthly).toBe(10366);
    expect(res.discountedMonthlyPrice).toBe(41464);
    expect(res.discountedHourlyRate).toBe(57);
  });

  it('computes fixed Rp discount accurately (e.g. Cloud VPS KVM Rp 10.000 off) and clamps at 0', () => {
    const res = calculateVoucherDiscount({
      discountType: 'FIXED',
      discountPercent: 0,
      discountAmount: 10000,
      baseMonthlyPrice: 51830,
      baseHourlyRate: 71,
    });

    expect(res.discountMonthly).toBe(10000);
    expect(res.discountedMonthlyPrice).toBe(41830);
    expect(res.discountedHourlyRate).toBe(57);

    const capped = calculateVoucherDiscount({
      discountType: 'FIXED',
      discountPercent: 0,
      discountAmount: 100000,
      baseMonthlyPrice: 51830,
      baseHourlyRate: 71,
    });

    expect(capped.discountMonthly).toBe(51830);
    expect(capped.discountedMonthlyPrice).toBe(0);
    expect(capped.discountedHourlyRate).toBe(0);
  });
});

describe('Atomic Voucher Redemption & Concurrency Protection', () => {
  it('prevents two concurrent users from claiming a single-use voucher (maxUses = 1)', async () => {
    // Shared transactional state guarded by async mutex simulating pg_advisory_xact_lock
    const state = {
      voucher: {
        id: 42,
        code: 'ONLYONE',
        discountType: 'FIXED',
        discountPercent: 0,
        discountAmount: 15000,
        appliesTo: 'SERVICE',
        targetScopes: JSON.stringify([{ service: 'CLOUD_VPS', plans: [] }]),
        maxUses: 1,
        currentUses: 0,
        validUntil: null,
        isActive: true,
        description: 'Limited 1 user',
      },
      usages: new Set<string>(),
      lockQueue: Promise.resolve(),
    };

    const runSerializedTx = async (userId: number) => {
      let release!: () => void;
      const prev = state.lockQueue;
      state.lockQueue = new Promise<void>((res) => {
        release = res;
      });

      const mockTx = {
        $executeRaw: async () => {
          // Simulates pg_advisory_xact_lock blocking until prior holder commits
          await prev;
          return 1;
        },
        voucher: {
          findUnique: async () => ({ ...state.voucher }),
          updateMany: async ({ where, data }: any) => {
            if (
              where.id === state.voucher.id &&
              where.isActive === state.voucher.isActive &&
              (where.currentUses === undefined || state.voucher.currentUses < where.currentUses.lt)
            ) {
              state.voucher.currentUses += data.currentUses.increment;
              return { count: 1 };
            }
            return { count: 0 };
          },
        },
        voucherUsage: {
          findUnique: async ({ where }: any) => {
            const key = `${where.userId_voucherId.userId}:${where.userId_voucherId.voucherId}`;
            return state.usages.has(key) ? { id: 1 } : null;
          },
          create: async ({ data }: any) => {
            const key = `${data.userId}:${data.voucherId}`;
            if (state.usages.has(key)) {
              const err: any = new Error('Unique constraint');
              err.code = 'P2002';
              throw err;
            }
            state.usages.add(key);
            return { id: state.usages.size };
          },
        },
      };

      try {
        return await redeemVoucherAtomicallyTx(mockTx, {
          code: 'onlyone',
          userId,
          serviceType: 'CLOUD_VPS',
          planName: null,
          baseMonthlyPrice: 51830,
          baseHourlyRate: 71,
        });
      } finally {
        release();
      }
    };

    const [r1, r2] = await Promise.allSettled([runSerializedTx(101), runSerializedTx(202)]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(VoucherValidationError);
    expect(rejected[0].reason.code).toBe('VOUCHER_EXHAUSTED');
    expect(state.voucher.currentUses).toBe(1);
    expect(state.usages.size).toBe(1);
  });

  it('rejects duplicate redemption by the same user even on unlimited vouchers', async () => {
    await expect(
      validateVoucherEligibility({
        voucher: {
          id: 5,
          code: 'WELCOME20',
          discountType: 'PERCENTAGE',
          discountPercent: 20,
          discountAmount: 0,
          appliesTo: 'SERVICE',
          targetScopes: null,
          maxUses: 0,
          currentUses: 3,
          validUntil: null,
          isActive: true,
        },
        userId: 9,
        alreadyUsed: true,
        serviceType: 'NAT_VPS',
        planName: 'NAT-1C512M',
        baseMonthlyPrice: 10000,
        baseHourlyRate: 14,
      })
    ).rejects.toMatchObject({ code: 'VOUCHER_ALREADY_USED' });
  });
});
