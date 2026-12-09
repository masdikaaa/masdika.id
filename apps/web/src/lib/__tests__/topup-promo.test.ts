import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
  const tx = {
    promo: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    promoClaim: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    invoice: {
      create: vi.fn(),
    },
  };
  return {
    tx,
    prisma: {
      promo: {
        findMany: vi.fn(),
      },
      promoClaim: {
        findMany: vi.fn(),
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<any>) => fn(tx)),
    },
  };
});

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }));

import { applyTopupBonusPromos } from '../topup-promo';

describe('applyTopupBonusPromos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ignores excluded payment methods such as REWARD and ADMIN_CREDIT', async () => {
    expect(await applyTopupBonusPromos({ userId: 1, netTopupAmount: 50000, paymentMethod: 'REWARD' })).toBeNull();
    expect(await applyTopupBonusPromos({ userId: 1, netTopupAmount: 50000, paymentMethod: 'ADMIN_CREDIT' })).toBeNull();
    expect(mocks.prisma.promo.findMany).not.toHaveBeenCalled();
  });

  it('ignores non-positive or invalid amounts', async () => {
    expect(await applyTopupBonusPromos({ userId: 1, netTopupAmount: 0, paymentMethod: 'QRIS' })).toBeNull();
    expect(await applyTopupBonusPromos({ userId: 1, netTopupAmount: -10000, paymentMethod: 'QRIS' })).toBeNull();
    expect(mocks.prisma.promo.findMany).not.toHaveBeenCalled();
  });

  it('awards the highest eligible unclaimed TOPUP_BONUS promo atomically', async () => {
    const promo = {
      id: 7,
      title: 'Top Up 50rb Bonus 10rb',
      isActive: true,
      promoType: 'TOPUP_BONUS',
      minTopupAmount: 50000,
      rewardAmount: 10000,
      maxClaims: 100,
      currentClaims: 5,
      validUntil: null,
    };
    mocks.prisma.promo.findMany.mockResolvedValue([promo]);
    mocks.prisma.promoClaim.findMany.mockResolvedValue([]);
    mocks.tx.promo.findUnique.mockResolvedValue(promo);
    mocks.tx.promoClaim.findUnique.mockResolvedValue(null);
    mocks.tx.promo.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.promoClaim.create.mockResolvedValue({ id: 1 });
    mocks.tx.user.findUnique.mockResolvedValue({ balance: 20000 });
    mocks.tx.user.update.mockResolvedValue({ id: 1, balance: 80000 });
    mocks.tx.invoice.create.mockResolvedValue({ id: 99 });

    const res = await applyTopupBonusPromos({
      userId: 1,
      netTopupAmount: 50000,
      paymentMethod: 'QRIS',
    });

    expect(res).toEqual({
      promoId: 7,
      title: 'Top Up 50rb Bonus 10rb',
      rewardAmount: 10000,
      creditedAmount: 10000,
    });
    expect(mocks.tx.promo.updateMany).toHaveBeenCalledWith({
      where: {
        id: 7,
        isActive: true,
        promoType: 'TOPUP_BONUS',
        currentClaims: { lt: 100 },
      },
      data: {
        currentClaims: { increment: 1 },
      },
    });
    expect(mocks.tx.promoClaim.create).toHaveBeenCalledWith({
      data: { promoId: 7, userId: 1, amount: 10000 },
    });
    expect(mocks.tx.user.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { balance: { increment: 10000 } },
    });
    expect(mocks.tx.invoice.create).toHaveBeenCalledTimes(1);
  });

  it('skips promo when user already claimed it or quota is exhausted concurrently', async () => {
    const promo = {
      id: 7,
      title: 'Top Up 50rb Bonus 10rb',
      isActive: true,
      promoType: 'TOPUP_BONUS',
      minTopupAmount: 50000,
      rewardAmount: 10000,
      maxClaims: 10,
      currentClaims: 9,
      validUntil: null,
    };
    mocks.prisma.promo.findMany.mockResolvedValue([promo]);
    mocks.prisma.promoClaim.findMany.mockResolvedValue([]);
    mocks.tx.promo.findUnique.mockResolvedValue(promo);
    mocks.tx.promoClaim.findUnique.mockResolvedValue(null);
    mocks.tx.promo.updateMany.mockResolvedValue({ count: 0 });

    const res = await applyTopupBonusPromos({
      userId: 1,
      netTopupAmount: 50000,
      paymentMethod: 'QRIS',
    });

    expect(res).toBeNull();
    expect(mocks.tx.promoClaim.create).not.toHaveBeenCalled();
    expect(mocks.tx.user.update).not.toHaveBeenCalled();
  });

  it('handles P2002 duplicate claim race gracefully and falls back to next eligible promo', async () => {
    const promo1 = {
      id: 7,
      title: 'Top Up 100rb Bonus 25rb',
      isActive: true,
      promoType: 'TOPUP_BONUS',
      minTopupAmount: 100000,
      rewardAmount: 25000,
      maxClaims: 0,
      currentClaims: 0,
      validUntil: null,
    };
    const promo2 = {
      id: 8,
      title: 'Top Up 50rb Bonus 10rb',
      isActive: true,
      promoType: 'TOPUP_BONUS',
      minTopupAmount: 50000,
      rewardAmount: 10000,
      maxClaims: 0,
      currentClaims: 0,
      validUntil: null,
    };

    mocks.prisma.promo.findMany.mockResolvedValue([promo1, promo2]);
    mocks.prisma.promoClaim.findMany.mockResolvedValue([]);
    mocks.tx.promo.findUnique
      .mockResolvedValueOnce(promo1)
      .mockResolvedValueOnce(promo2);
    mocks.tx.promoClaim.findUnique.mockResolvedValue(null);
    mocks.tx.promo.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.promoClaim.create
      .mockRejectedValueOnce({ code: 'P2002' })
      .mockResolvedValueOnce({ id: 2 });
    mocks.tx.user.findUnique.mockResolvedValue({ balance: 0 });
    mocks.tx.user.update.mockResolvedValue({ id: 1, balance: 10000 });
    mocks.tx.invoice.create.mockResolvedValue({ id: 100 });

    const res = await applyTopupBonusPromos({
      userId: 1,
      netTopupAmount: 100000,
      paymentMethod: 'VA',
    });

    expect(res?.promoId).toBe(8);
    expect(res?.creditedAmount).toBe(10000);
  });
});
