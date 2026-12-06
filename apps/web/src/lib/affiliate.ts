import { prisma } from '@/lib/prisma';
import { decryptDeterministic } from '@/lib/encryption';

export const AFFILIATE_TOPUP_MIN_RP = 10_000;
export const AFFILIATE_COMMISSION_RP = 500;

export function calculateAffiliateCommission(netTopupAmount: number): number {
  if (!Number.isFinite(netTopupAmount) || netTopupAmount < AFFILIATE_TOPUP_MIN_RP) {
    return 0;
  }
  return Math.floor(netTopupAmount / AFFILIATE_TOPUP_MIN_RP) * AFFILIATE_COMMISSION_RP;
}

const EXCLUDED_PAYMENT_METHODS = new Set(['REWARD', 'ADMIN_CREDIT', 'ADMIN_DEBIT']);

/**
 * Awards a one-time affiliate commission (Rp 500 per Rp 10.000 top-up) to the
 * referrer when a referred user completes a real paid TOP_UP of at least Rp 10.000.
 */
export async function processAffiliateTopupCommission(params: {
  userId: number;
  netTopupAmount: number;
  paymentMethod?: string | null;
}): Promise<boolean> {
  const { userId, netTopupAmount, paymentMethod } = params;

  const commissionAmount = calculateAffiliateCommission(netTopupAmount);
  if (commissionAmount <= 0) {
    return false;
  }

  if (paymentMethod && EXCLUDED_PAYMENT_METHODS.has(paymentMethod.toUpperCase())) {
    return false;
  }

  const referredUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, referredById: true },
  });

  if (!referredUser?.referredById || referredUser.referredById === referredUser.id) {
    return false;
  }

  const referrerId = referredUser.referredById;
  let displayName = 'referred user';
  try {
    if (referredUser.name) {
      displayName = decryptDeterministic(referredUser.name) || 'referred user';
    }
  } catch {
    displayName = 'referred user';
  }

  try {
    const awarded = await prisma.$transaction(async (tx) => {
      const existing = await tx.affiliateEarning.findUnique({
        where: { referredId: userId },
        select: { id: true },
      });
      if (existing) return false;

      const referrer = await tx.user.findUnique({
        where: { id: referrerId },
        select: { id: true },
      });
      if (!referrer) return false;

      await tx.affiliateEarning.create({
        data: {
          referrerId,
          referredId: userId,
          amount: commissionAmount,
          description: `Commission from Rp ${netTopupAmount.toLocaleString('id-ID')} top-up by ${displayName}`,
        },
      });

      await tx.user.update({
        where: { id: referrerId },
        data: { affiliateBalance: { increment: commissionAmount } },
      });

      return true;
    });

    return awarded;
  } catch (err: any) {
    // P2002 = unique constraint on referredId (concurrent callback/validation already awarded)
    if (err?.code === 'P2002') {
      return false;
    }
    console.error('Failed to process affiliate top-up commission:', err);
    return false;
  }
}
