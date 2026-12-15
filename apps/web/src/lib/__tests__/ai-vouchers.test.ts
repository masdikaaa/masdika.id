import { describe, it, expect, vi } from "vitest";
import {
  isVoucherApplicableToTarget,
  calculateAiVoucherBonus,
  validateAiVoucherEligibility,
  redeemAiVoucherAtomicallyTx,
  VoucherValidationError,
} from "../vouchers";

describe("AI Credit Vouchers (Isolation, Bonus & First-Come-First-Served)", () => {
  it("blocks AI_CREDIT vouchers from being used on regular service orders", () => {
    const res = isVoucherApplicableToTarget(
      { appliesTo: "AI_CREDIT", targetScopes: null },
      "CLOUD_VPS",
      null
    );
    expect(res.eligible).toBe(false);
    expect(res.reason).toContain("AI Credit Top-Up");
  });

  it("blocks regular SERVICE/ALL/TOPUP vouchers from being used on AI Credit Top-Up", async () => {
    for (const appliesTo of ["SERVICE", "ALL", "TOPUP"]) {
      await expect(
        validateAiVoucherEligibility({
          voucher: {
            id: 1,
            code: "SERV10",
            discountType: "PERCENTAGE",
            discountPercent: 10,
            discountAmount: 0,
            appliesTo,
            targetScopes: null,
            maxUses: 0,
            currentUses: 0,
            validUntil: null,
            isActive: true,
          },
          alreadyUsed: false,
          topupAmount: 100000,
        })
      ).rejects.toMatchObject({ code: "VOUCHER_SCOPE_MISMATCH", status: 400 });
    }
  });

  it("calculates fixed and capped percentage AI bonuses and enforces minTopupAmount", () => {
    const fixed = calculateAiVoucherBonus({
      discountType: "FIXED",
      discountPercent: 0,
      discountAmount: 25000,
      topupAmount: 100000,
      minTopupAmount: 50000,
    });
    expect(fixed.bonusAmount).toBe(25000);

    const pctCapped = calculateAiVoucherBonus({
      discountType: "PERCENTAGE",
      discountPercent: 50,
      discountAmount: 0,
      topupAmount: 200000,
      minTopupAmount: 50000,
      maxBonusAmount: 60000,
    });
    expect(pctCapped.bonusAmount).toBe(60000);

    expect(() =>
      calculateAiVoucherBonus({
        discountType: "FIXED",
        discountPercent: 0,
        discountAmount: 25000,
        topupAmount: 20000,
        minTopupAmount: 50000,
      })
    ).toThrowError(VoucherValidationError);
  });

  it("enforces strict first-come-first-served (maxUses = 1) atomically", async () => {
    let currentUses = 0;
    const usages = new Set<string>();
    const voucherRow = {
      id: 99,
      code: "AI1ONLY",
      discountType: "FIXED",
      discountPercent: 0,
      discountAmount: 50000,
      appliesTo: "AI_CREDIT",
      targetScopes: null,
      maxUses: 1,
      currentUses: 0,
      validUntil: null,
      isActive: true,
    };

    const makeMockTx = () => ({
      $executeRaw: vi.fn().mockResolvedValue(1),
      voucher: {
        findUnique: vi.fn(async () => ({ ...voucherRow, currentUses })),
        updateMany: vi.fn(async ({ where }: any) => {
          if (where.currentUses?.lt !== undefined && currentUses >= where.currentUses.lt) {
            return { count: 0 };
          }
          currentUses += 1;
          return { count: 1 };
        }),
      },
      voucherUsage: {
        findUnique: vi.fn(async ({ where }: any) => {
          const k = `${where.userId_voucherId.userId}:${where.userId_voucherId.voucherId}`;
          return usages.has(k) ? { id: 1 } : null;
        }),
        create: vi.fn(async ({ data }: any) => {
          const k = `${data.userId}:${data.voucherId}`;
          if (usages.has(k)) {
            const err: any = new Error("Unique constraint");
            err.code = "P2002";
            throw err;
          }
          usages.add(k);
          return { id: usages.size };
        }),
      },
    });

    // User 1 claims first -> succeeds
    const first = await redeemAiVoucherAtomicallyTx(makeMockTx(), {
      code: "ai1only",
      userId: 101,
      topupAmount: 100000,
    });
    expect(first.bonusAmount).toBe(50000);
    expect(currentUses).toBe(1);

    // User 2 tries next -> rejected with VOUCHER_EXHAUSTED (409)
    await expect(
      redeemAiVoucherAtomicallyTx(makeMockTx(), {
        code: "AI1ONLY",
        userId: 202,
        topupAmount: 100000,
      })
    ).rejects.toMatchObject({ code: "VOUCHER_EXHAUSTED", status: 409 });
  });
});
