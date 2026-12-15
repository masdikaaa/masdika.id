import { describe, it, expect, vi } from "vitest";
import {
  normalizeVoucherDurationMode,
  resolveStoredServicePricing,
  scheduleFirstMonthPaygVoucherRevertTx,
  processDueFirstMonthPaygVoucherReverts,
  type RedeemedVoucherResult,
} from "../vouchers";

function makeRedeemed(durationMode: "FIRST_MONTH" | "RECURRING"): RedeemedVoucherResult {
  return {
    voucherId: 10,
    discountType: "FIXED",
    discountPercent: 0,
    discountMonthly: 15000,
    discountHourly: 21,
    discountAmount: 15000,
    discountedMonthlyPrice: 85000,
    discountedHourlyRate: 116,
    discountLabel: "Rp 15.000",
    voucherCode: "PROMO1MO",
    durationMode,
  };
}

describe("Voucher Duration Mode (FIRST_MONTH vs RECURRING)", () => {
  it("normalizes duration modes safely with RECURRING as default", () => {
    expect(normalizeVoucherDurationMode("FIRST_MONTH")).toBe("FIRST_MONTH");
    expect(normalizeVoucherDurationMode("first_month")).toBe("FIRST_MONTH");
    expect(normalizeVoucherDurationMode("RECURRING")).toBe("RECURRING");
    expect(normalizeVoucherDurationMode(undefined)).toBe("RECURRING");
    expect(normalizeVoucherDurationMode("INVALID")).toBe("RECURRING");
  });

  it("FIRST_MONTH + MONTHLY charges discounted upfront and stores normal base prices for Month 2+ renewals", () => {
    const res = resolveStoredServicePricing({
      billingMode: "MONTHLY",
      baseMonthlyPrice: 100000,
      baseHourlyRate: 137,
      redeemedVoucher: makeRedeemed("FIRST_MONTH"),
    });

    expect(res.upfrontMonthlyPrice).toBe(85000);
    expect(res.storedMonthlyPrice).toBe(100000);
    expect(res.storedHourlyRate).toBe(137);
    expect(res.shouldSchedulePaygRevert).toBe(false);
  });

  it("FIRST_MONTH + PAYG stores discounted rate for 30 days and schedules automatic revert", () => {
    const res = resolveStoredServicePricing({
      billingMode: "PAYG",
      baseMonthlyPrice: 100000,
      baseHourlyRate: 137,
      redeemedVoucher: makeRedeemed("FIRST_MONTH"),
    });

    expect(res.upfrontHourlyRate).toBe(116);
    expect(res.storedMonthlyPrice).toBe(85000);
    expect(res.storedHourlyRate).toBe(116);
    expect(res.shouldSchedulePaygRevert).toBe(true);
  });

  it("RECURRING stores discounted rates permanently without scheduling revert", () => {
    const resPayg = resolveStoredServicePricing({
      billingMode: "PAYG",
      baseMonthlyPrice: 100000,
      baseHourlyRate: 137,
      redeemedVoucher: makeRedeemed("RECURRING"),
    });
    expect(resPayg.storedMonthlyPrice).toBe(85000);
    expect(resPayg.storedHourlyRate).toBe(116);
    expect(resPayg.shouldSchedulePaygRevert).toBe(false);

    const resMonthly = resolveStoredServicePricing({
      billingMode: "MONTHLY",
      baseMonthlyPrice: 100000,
      baseHourlyRate: 137,
      redeemedVoucher: makeRedeemed("RECURRING"),
    });
    expect(resMonthly.storedMonthlyPrice).toBe(85000);
    expect(resMonthly.upfrontMonthlyPrice).toBe(85000);
    expect(resMonthly.shouldSchedulePaygRevert).toBe(false);
  });

  it("schedules and reverts PAYG services back to normal pricing after 30 days", async () => {
    const settingsStore: Record<string, string> = {};
    const natUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const vpsUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const subUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const ipUpdateMany = vi.fn().mockResolvedValue({ count: 1 });

    const mockDb: any = {
      setting: {
        findUnique: vi.fn(async ({ where }: any) =>
          settingsStore[where.key] ? { key: where.key, value: settingsStore[where.key] } : null
        ),
        upsert: vi.fn(async ({ where, update, create }: any) => {
          settingsStore[where.key] = settingsStore[where.key] ? update.value : create.value;
          return { key: where.key, value: settingsStore[where.key] };
        }),
      },
      natVpsService: { updateMany: natUpdateMany },
      vpsService: { updateMany: vpsUpdateMany },
      subscription: { updateMany: subUpdateMany },
      reservedIp: { updateMany: ipUpdateMany },
    };

    const t0 = 1_700_000_000_000;
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;

    await scheduleFirstMonthPaygVoucherRevertTx(mockDb, {
      serviceModel: "natVpsService",
      serviceId: 101,
      normalMonthlyPrice: 100000,
      normalHourlyRate: 137,
      revertAt: t0 + thirtyDays,
    });
    await scheduleFirstMonthPaygVoucherRevertTx(mockDb, {
      serviceModel: "vpsService",
      serviceId: 202,
      normalMonthlyPrice: 200000,
      normalHourlyRate: 274,
      revertAt: t0 + thirtyDays,
    });
    await scheduleFirstMonthPaygVoucherRevertTx(mockDb, {
      serviceModel: "subscription",
      serviceId: 303,
      normalMonthlyPrice: 50000,
      normalHourlyRate: 68,
      revertAt: t0 + thirtyDays,
    });
    await scheduleFirstMonthPaygVoucherRevertTx(mockDb, {
      serviceModel: "reservedIp",
      serviceId: 404,
      normalMonthlyPrice: 30000,
      normalHourlyRate: 41,
      revertAt: t0 + thirtyDays + 10_000,
    });

    // Before 30 days: nothing reverts
    const beforeCount = await processDueFirstMonthPaygVoucherReverts(mockDb, t0 + thirtyDays - 1);
    expect(beforeCount).toBe(0);
    expect(natUpdateMany).not.toHaveBeenCalled();

    // At 30 days: first 3 revert, reservedIp stays queued
    const dueCount = await processDueFirstMonthPaygVoucherReverts(mockDb, t0 + thirtyDays);
    expect(dueCount).toBe(3);

    expect(natUpdateMany).toHaveBeenCalledWith({
      where: { id: 101, status: { not: "TERMINATED" }, hourlyRate: { lt: 137 } },
      data: { monthlyPrice: 100000, hourlyRate: 137 },
    });
    expect(vpsUpdateMany).toHaveBeenCalledWith({
      where: { id: 202, status: { not: "TERMINATED" }, hourlyRate: { lt: 274 } },
      data: { hourlyRate: 274, stoppedRate: 274 },
    });
    expect(subUpdateMany).toHaveBeenCalledWith({
      where: { id: 303, status: { not: "TERMINATED" }, lockedHourlyPrice: { lt: 68 } },
      data: { lockedPrice: 50000, lockedHourlyPrice: 68 },
    });
    expect(ipUpdateMany).not.toHaveBeenCalled();

    // After reservedIp revertAt: reservedIp reverts and map becomes empty
    const secondCount = await processDueFirstMonthPaygVoucherReverts(mockDb, t0 + thirtyDays + 10_000);
    expect(secondCount).toBe(1);
    expect(ipUpdateMany).toHaveBeenCalledWith({
      where: { id: 404, hourlyRate: { lt: 41 } },
      data: { hourlyRate: 41 },
    });
    expect(JSON.parse(settingsStore["voucher_first_month_payg_reverts"])).toEqual({});
  });
});
