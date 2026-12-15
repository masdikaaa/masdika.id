import * as crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearAiInsufficientBalanceNotice, getAiGatewayConfig } from '@/lib/ai-gateway';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
import {
  AI_MGMT_CORS_HEADERS,
  AI_MGMT_MIN_TOPUP,
  AI_TOPUP_PACKS,
  aiMgmtError,
  aiMgmtOptionsResponse,
  aiMgmtSuccess,
  authenticateAiManagementKey,
  beginIdempotentOperation,
  validateIdempotencyKeyHeader,
} from '@/lib/ai-management-auth';
import {
  normalizeVoucherCode,
  redeemAiVoucherAtomicallyTx,
  VoucherValidationError,
  type RedeemedAiVoucherResult,
} from '@/lib/vouchers';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return aiMgmtOptionsResponse();
}

export async function POST(req: NextRequest) {
  const auth = await authenticateAiManagementKey(req, { requireWholeAccount: true });
  if ('error' in auth) return auth.error;

  const { user } = auth.ctx;
  const dryRun = req.nextUrl.searchParams.get('dryRun') === 'true';

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return aiMgmtError('VALIDATION_ERROR', 'Request body must be a JSON object.', 422);
  }

  const hasPack = body.packId !== undefined && body.packId !== null && body.packId !== '';
  const hasAmount = body.amount !== undefined && body.amount !== null;

  if ((hasPack && hasAmount) || (!hasPack && !hasAmount)) {
    return aiMgmtError('INVALID_TOPUP', 'Send exactly one of "packId" or "amount".', 400);
  }

  let amount = 0;
  let packBonus = 0;
  let packId: string | null = null;

  if (hasPack) {
    if (typeof body.packId !== 'string') {
      return aiMgmtError('VALIDATION_ERROR', '"packId" must be a string.', 422);
    }
    const pack = AI_TOPUP_PACKS.find((p) => p.id === body.packId.trim());
    if (!pack) {
      return aiMgmtError('PACK_NOT_FOUND', `Top-up pack '${body.packId}' was not found.`, 404);
    }
    packId = pack.id;
    amount = pack.amount;
    packBonus = pack.bonus;
  } else {
    const num = Number(body.amount);
    if (!Number.isSafeInteger(num) || num <= 0) {
      return aiMgmtError('VALIDATION_ERROR', '"amount" must be a positive integer.', 422);
    }
    if (num < AI_MGMT_MIN_TOPUP) {
      return aiMgmtError(
        'AMOUNT_TOO_SMALL',
        `Minimum AI balance top-up is Rp ${AI_MGMT_MIN_TOPUP.toLocaleString('id-ID')}.`,
        400,
      );
    }
    amount = num;
  }

  const config = await getAiGatewayConfig();
  const topupFeeRp = config.topupFeeRp;
  const totalWalletDeduction = amount + topupFeeRp;
  const cleanVoucherCode = normalizeVoucherCode(body.voucherCode);

  if (dryRun) {
    const commitment = await getUserServicesCommitment(user.id);
    const availableWalletBalance = Math.max(0, user.balance - commitment.totalMonthly);
    const enoughBalance = availableWalletBalance >= totalWalletDeduction;
    return aiMgmtSuccess({
      dryRun: true,
      currency: 'IDR',
      amount,
      topupFeeRp,
      totalWalletDeduction,
      packId,
      bonus: packBonus,
      packBonus,
      campaignBonus: 0,
      walletBalance: user.balance,
      lockedCommitment: commitment.totalMonthly,
      availableWalletBalance,
      walletBalanceAfter: user.balance - totalWalletDeduction,
      enoughBalance,
      aiBalance: user.aiBalance,
      aiBalanceAfter: user.aiBalance + amount + packBonus,
    });
  }

  const idemHeader = validateIdempotencyKeyHeader(req);
  if ('error' in idemHeader) return idemHeader.error;

  const idem = await beginIdempotentOperation(user.id, 'topup', idemHeader.key);
  if (idem.mode === 'in_progress') {
    return aiMgmtError(
      'REQUEST_IN_PROGRESS',
      'A top-up with this Idempotency-Key is already in progress.',
      409,
    );
  }
  if (idem.mode === 'replay') {
    return NextResponse.json(idem.body, { status: idem.status, headers: AI_MGMT_CORS_HEADERS });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
      const commitment = await getUserServicesCommitment(user.id, tx);
      const requiredWallet = commitment.totalMonthly + totalWalletDeduction;

      const res = await tx.user.updateMany({
        where: { id: user.id, balance: { gte: requiredWallet } },
        data: {
          balance: { decrement: totalWalletDeduction },
        },
      });

      if (res.count === 0) {
        const fresh = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true } });
        return {
          insufficient: true as const,
          lockedCommitment: commitment.totalMonthly,
          available: Math.max(0, (fresh?.balance ?? 0) - commitment.totalMonthly),
        };
      }

      let redeemedAiVoucher: RedeemedAiVoucherResult | null = null;
      if (cleanVoucherCode) {
        redeemedAiVoucher = await redeemAiVoucherAtomicallyTx(tx, {
          code: cleanVoucherCode,
          userId: user.id,
          topupAmount: amount,
        });
      }

      const voucherBonus = redeemedAiVoucher?.bonusAmount ?? 0;
      await tx.user.update({
        where: { id: user.id },
        data: {
          aiBalance: { increment: amount + packBonus + voucherBonus },
        },
      });

      const invoiceNumber = `INV-AI-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          merchantOrderId: invoiceNumber,
          userId: user.id,
          amount: totalWalletDeduction,
          status: 'PAID',
          type: 'AI_CREDIT',
          paymentMethod: 'Account Balance',
          reference: 'AI_CREDIT_TOPUP',
          paidAt: new Date(),
          details: JSON.stringify({
            service: 'AI_GATEWAY',
            aiCreditAmount: amount,
            aiVoucherCode: redeemedAiVoucher?.voucherCode || null,
            aiVoucherBonus: voucherBonus,
            totalAiCredited: amount + packBonus + voucherBonus,
            adminFeeRp: topupFeeRp,
            totalPaidRp: totalWalletDeduction,
            mode: 'MANAGEMENT_API',
          }),
        },
        select: { invoiceNumber: true },
      });

      const updatedUser = await tx.user.findUnique({
        where: { id: user.id },
        select: { balance: true, aiBalance: true },
      });

      return { insufficient: false as const, updatedUser, invoice, voucherBonus };
    });

    if (result.insufficient) {
      const lockNote =
        result.lockedCommitment > 0
          ? ` Rp ${result.lockedCommitment.toLocaleString('id-ID')} is locked for active service commitments; available balance: Rp ${result.available.toLocaleString('id-ID')}.`
          : '';
      const errBody = {
        success: false,
        error: {
          code: 'INSUFFICIENT_WALLET',
          message: `Insufficient uncommitted Masdika wallet balance. Required Rp ${totalWalletDeduction.toLocaleString('id-ID')} (incl. Rp ${topupFeeRp.toLocaleString('id-ID')} platform fee).${lockNote}`,
        },
      };
      await idem.complete(402, errBody);
      return NextResponse.json(errBody, { status: 402, headers: AI_MGMT_CORS_HEADERS });
    }

    const voucherBonus = result.voucherBonus ?? 0;
    const okBody = {
      success: true,
      data: {
        dryRun: false,
        currency: 'IDR',
        amount,
        topupFeeRp,
        bonus: packBonus + voucherBonus,
        voucherBonus,
        campaignBonus: 0,
        aiBalance: result.updatedUser?.aiBalance ?? user.aiBalance + amount + packBonus + voucherBonus,
        walletBalance: result.updatedUser?.balance ?? user.balance - totalWalletDeduction,
        invoiceNumber: result.invoice.invoiceNumber,
      },
    };
    await clearAiInsufficientBalanceNotice(user.id).catch(() => {});
    const { emitAiUsageEvent } = await import('@/lib/realtime-events');
    emitAiUsageEvent(user.id);
    await idem.complete(200, okBody);
    return NextResponse.json(okBody, { status: 200, headers: AI_MGMT_CORS_HEADERS });
  } catch (err) {
    await idem.abort();
    if (err instanceof VoucherValidationError) {
      return aiMgmtError(err.code, err.message, err.status);
    }
    throw err;
  }
}
