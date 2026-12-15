import { NextRequest, NextResponse } from 'next/server';
import { verify } from 'otplib';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/get-ip';
import { isIpBlocked } from '@/lib/ip-check';
import { logClientActivity } from '@/lib/activity-log';
import { attemptAutoUnsuspendAllForUser } from '@/lib/auto-unsuspend';
import {
  BalanceTransferError,
  executeBalanceTransferTx,
  maskEmailForDisplay,
} from '@/lib/balance-transfer';

async function findRecipientByEmail(rawEmail: unknown) {
  const cleanEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { error: 'Please enter a valid recipient email address.', status: 400 as const };
  }
  const encryptedEmail = encryptDeterministic(cleanEmail);
  const recipient = await prisma.user.findFirst({
    where: {
      OR: [{ email: encryptedEmail }, { email: cleanEmail }],
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isSuspended: true,
    },
  });
  if (!recipient) {
    return { error: 'Recipient account not found.', status: 404 as const };
  }
  if (recipient.role !== 'USER') {
    return { error: 'Cannot transfer balance to an administrator account.', status: 403 as const };
  }
  if (recipient.isSuspended) {
    return { error: 'Recipient account is suspended and cannot receive balance.', status: 403 as const };
  }
  const plainName = decryptDeterministic(recipient.name) || recipient.name || 'Customer';
  const plainEmail = decryptDeterministic(recipient.email) || recipient.email || cleanEmail;
  return { recipient, plainName, plainEmail };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (auth.impersonatedBy) {
      return NextResponse.json({ error: 'Balance transfer is disabled during impersonation.' }, { status: 403 });
    }

    const ip = getClientIp(req);
    if (await isIpBlocked(ip)) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }
    if (!(await checkRateLimit('BALANCE_TRANSFER_LOOKUP', `${auth.user!.id}:${ip}`, 15, 60))) {
      return NextResponse.json({ error: 'Too many recipient lookup attempts. Please wait a minute.' }, { status: 429 });
    }

    const emailParam = req.nextUrl.searchParams.get('email');
    const lookup = await findRecipientByEmail(emailParam);
    if ('error' in lookup) {
      return NextResponse.json({ error: lookup.error }, { status: lookup.status });
    }

    if (lookup.recipient.id === auth.user!.id) {
      return NextResponse.json({ error: 'Cannot transfer balance to your own account.' }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      recipient: {
        name: lookup.plainName,
        maskedEmail: maskEmailForDisplay(lookup.plainEmail),
      },
    });
  } catch (err: any) {
    console.error('[BALANCE_TRANSFER_LOOKUP]', err);
    return NextResponse.json({ error: 'Failed to verify recipient.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (auth.impersonatedBy) {
      return NextResponse.json(
        { error: 'Balance transfer is disabled during admin impersonation.' },
        { status: 403 }
      );
    }

    const senderAuth = auth.user!;
    const ip = getClientIp(req);
    if (await isIpBlocked(ip)) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }
    if (!(await checkRateLimit('BALANCE_TRANSFER', `${senderAuth.id}:${ip}`, 10, 900))) {
      return NextResponse.json(
        { error: 'Too many balance transfer attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const amount = Number(body.amount);
    const note = body.note;
    const totpCode = typeof body.totpCode === 'string' ? body.totpCode.trim() : '';

    const lookup = await findRecipientByEmail(body.recipientEmail);
    if ('error' in lookup) {
      return NextResponse.json({ error: lookup.error }, { status: lookup.status });
    }
    if (lookup.recipient.id === senderAuth.id) {
      return NextResponse.json({ error: 'Cannot transfer balance to your own account.' }, { status: 400 });
    }

    // Enforce 2FA verification if sender has 2FA enabled
    const senderSec = await prisma.user.findUnique({
      where: { id: senderAuth.id },
      select: { twoFactorEnabled: true, twoFactorSecret: true },
    });
    if (senderSec?.twoFactorEnabled && senderSec.twoFactorSecret) {
      if (!totpCode) {
        return NextResponse.json(
          { error: '2FA authentication code is required to transfer balance.', requires2fa: true },
          { status: 403 }
        );
      }
      const plainSecret = decryptDeterministic(senderSec.twoFactorSecret) || senderSec.twoFactorSecret;
      const totpRes = await verify({ token: totpCode, secret: plainSecret }).catch(() => ({ valid: false }));
      if (!totpRes?.valid) {
        return NextResponse.json(
          { error: 'Invalid 2FA authentication code.', requires2fa: true },
          { status: 401 }
        );
      }
    }

    const outcome = await prisma.$transaction((tx) =>
      executeBalanceTransferTx(tx, {
        senderId: senderAuth.id,
        recipientId: lookup.recipient.id,
        amount,
        note,
      })
    );

    // Auto-unsuspend any suspended services on the recipient account if balance is now sufficient
    attemptAutoUnsuspendAllForUser(lookup.recipient.id).catch((e: unknown) =>
      console.error('[BALANCE_TRANSFER] autoUnsuspend error:', e)
    );

    await Promise.allSettled([
      logClientActivity({
        userId: senderAuth.id,
        category: 'payment',
        description: `Transferred Rp ${outcome.amount.toLocaleString('id-ID')} to ${outcome.recipientName} (${maskEmailForDisplay(outcome.recipientEmail)})`,
        ipAddress: ip,
        metadata: {
          event: 'BALANCE_TRANSFER_SENT',
          transferRef: outcome.transferRef,
          invoiceNumber: outcome.outInvoiceNumber,
          amount: outcome.amount,
        },
      }),
      logClientActivity({
        userId: lookup.recipient.id,
        category: 'payment',
        description: `Received Rp ${outcome.amount.toLocaleString('id-ID')} from ${outcome.senderName} (${maskEmailForDisplay(outcome.senderEmail)})`,
        ipAddress: ip,
        metadata: {
          event: 'BALANCE_TRANSFER_RECEIVED',
          transferRef: outcome.transferRef,
          invoiceNumber: outcome.inInvoiceNumber,
          amount: outcome.amount,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        transferRef: outcome.transferRef,
        amount: outcome.amount,
        balanceAfter: outcome.senderBalanceAfter,
        invoiceNumber: outcome.outInvoiceNumber,
        recipientName: outcome.recipientName,
        recipientEmail: maskEmailForDisplay(outcome.recipientEmail),
      },
    });
  } catch (err: any) {
    if (err instanceof BalanceTransferError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error('[BALANCE_TRANSFER_POST]', err);
    return NextResponse.json({ error: 'Failed to process balance transfer.' }, { status: 500 });
  }
}
