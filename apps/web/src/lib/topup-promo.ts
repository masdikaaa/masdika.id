import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

const MAX_WALLET_BALANCE = 2_000_000_000;
const EXCLUDED_PAYMENT_METHODS = new Set(['REWARD', 'ADMIN_CREDIT', 'ADMIN_DEBIT']);

export interface AppliedTopupBonus {
  promoId: number;
  title: string;
  rewardAmount: number;
  creditedAmount: number;
}

/**
 * Automatically grants the highest eligible, unclaimed TOPUP_BONUS promo
 * when a real user TOP_UP invoice is settled (`netTopupAmount >= minTopupAmount`).
 *
 * Security invariants:
 * - Excludes internal/reward/admin credits (`REWARD`, `ADMIN_CREDIT`, `ADMIN_DEBIT`).
 * - Enforces `netTopupAmount >= minTopupAmount` (based on net wallet top-up, excluding gateway fees/PPN).
 * - Enforces 1 claim per user per promo via `promoId_userId` unique key + pre-check.
 * - Enforces global `maxClaims` quota atomically inside `prisma.$transaction`.
 * - Caps wallet balance at `MAX_WALLET_BALANCE` to prevent 32-bit integer overflow.
 */
export async function applyTopupBonusPromos(params: {
  userId: number;
  netTopupAmount: number;
  paymentMethod?: string | null;
  now?: Date;
}): Promise<AppliedTopupBonus | null> {
  const { userId, netTopupAmount, paymentMethod } = params;
  const now = params.now ?? new Date();

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return null;
  }

  if (!Number.isFinite(netTopupAmount) || netTopupAmount <= 0) {
    return null;
  }

  if (paymentMethod && EXCLUDED_PAYMENT_METHODS.has(paymentMethod.toUpperCase())) {
    return null;
  }

  const eligibleAmount = Math.floor(netTopupAmount);

  const candidates = await prisma.promo.findMany({
    where: {
      isActive: true,
      promoType: 'TOPUP_BONUS',
      rewardAmount: { gt: 0 },
      minTopupAmount: { gt: 0, lte: eligibleAmount },
      OR: [{ validUntil: null }, { validUntil: { gte: now } }],
    },
    orderBy: [{ rewardAmount: 'desc' }, { id: 'asc' }],
  });

  if (candidates.length === 0) {
    return null;
  }

  const existingClaims = await prisma.promoClaim.findMany({
    where: {
      userId,
      promoId: { in: candidates.map((p) => p.id) },
    },
    select: { promoId: true },
  });
  const claimedIds = new Set(existingClaims.map((c) => c.promoId));

  for (const candidate of candidates) {
    if (claimedIds.has(candidate.id)) continue;
    if (candidate.maxClaims > 0 && candidate.currentClaims >= candidate.maxClaims) continue;

    try {
      const result = await prisma.$transaction(async (tx) => {
        const freshPromo = await tx.promo.findUnique({
          where: { id: candidate.id },
        });
        if (!freshPromo || !freshPromo.isActive || freshPromo.promoType !== 'TOPUP_BONUS') {
          return null;
        }
        if (freshPromo.rewardAmount <= 0 || freshPromo.minTopupAmount <= 0 || eligibleAmount < freshPromo.minTopupAmount) {
          return null;
        }
        if (freshPromo.validUntil && new Date(freshPromo.validUntil).getTime() < now.getTime()) {
          return null;
        }

        const alreadyClaimed = await tx.promoClaim.findUnique({
          where: {
            promoId_userId: {
              promoId: freshPromo.id,
              userId,
            },
          },
          select: { id: true },
        });
        if (alreadyClaimed) {
          return null;
        }

        const slotUpdate = await tx.promo.updateMany({
          where: {
            id: freshPromo.id,
            isActive: true,
            promoType: 'TOPUP_BONUS',
            ...(freshPromo.maxClaims > 0 ? { currentClaims: { lt: freshPromo.maxClaims } } : {}),
          },
          data: {
            currentClaims: { increment: 1 },
          },
        });
        if (slotUpdate.count === 0) {
          return null;
        }

        await tx.promoClaim.create({
          data: {
            promoId: freshPromo.id,
            userId,
            amount: freshPromo.rewardAmount,
          },
        });

        const currentUser = await tx.user.findUnique({
          where: { id: userId },
          select: { balance: true },
        });
        if (!currentUser) {
          throw new Error('User not found during top-up bonus credit');
        }

        const safeIncrement = Math.max(
          0,
          Math.min(freshPromo.rewardAmount, MAX_WALLET_BALANCE - (currentUser.balance || 0))
        );

        if (safeIncrement > 0) {
          await tx.user.update({
            where: { id: userId },
            data: {
              balance: { increment: safeIncrement },
            },
          });

          const rewardInvoiceId = `RWD-${Date.now()}-${userId}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          await tx.invoice.create({
            data: {
              invoiceNumber: rewardInvoiceId,
              userId,
              amount: safeIncrement,
              subtotal: safeIncrement,
              status: 'PAID',
              type: 'TOP_UP',
              paymentMethod: 'REWARD',
              merchantOrderId: rewardInvoiceId,
              paidAt: now,
              details: JSON.stringify({
                description: `Top-up bonus promo: ${freshPromo.title}`,
                promoId: freshPromo.id,
                minTopupAmount: freshPromo.minTopupAmount,
              }),
            },
          });
        }

        return {
          promoId: freshPromo.id,
          title: freshPromo.title,
          rewardAmount: freshPromo.rewardAmount,
          creditedAmount: safeIncrement,
        };
      });

      if (result) {
        return result;
      }
    } catch (err: any) {
      // P2002 = unique constraint on (promoId, userId) from concurrent webhook/validation
      if (err?.code === 'P2002') {
        continue;
      }
      console.error('Error applying top-up bonus promo:', err);
    }
  }

  return null;
}
