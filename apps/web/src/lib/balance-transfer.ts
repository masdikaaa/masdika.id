import crypto from 'crypto';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
import { decryptDeterministic } from '@/lib/encryption';

export const BALANCE_TRANSFER_MIN_RP = 1_000;
export const BALANCE_TRANSFER_MAX_RP = 50_000_000;

export class BalanceTransferError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'BalanceTransferError';
    this.code = code;
    this.status = status;
  }
}

export function maskEmailForDisplay(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 1) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function sanitizeTransferNote(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\r\n\t<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 120) : null;
}

export interface ExecuteBalanceTransferParams {
  senderId: number;
  recipientId: number;
  amount: number;
  note?: string | null;
}

export interface ExecuteBalanceTransferResult {
  transferRef: string;
  amount: number;
  senderBalanceAfter: number;
  recipientBalanceAfter: number;
  outInvoiceNumber: string;
  inInvoiceNumber: string;
  senderName: string;
  senderEmail: string;
  recipientName: string;
  recipientEmail: string;
}

/**
 * Executes an atomic, deadlock-free balance transfer between two Masdika accounts.
 * Locks both user rows in ascending ID order, enforces uncommitted balance requirements
 * for active services, and creates immutable sender/recipient audit invoices.
 */
export async function executeBalanceTransferTx(
  tx: any,
  params: ExecuteBalanceTransferParams
): Promise<ExecuteBalanceTransferResult> {
  const { senderId, recipientId, amount, note } = params;

  if (!Number.isSafeInteger(amount) || amount < BALANCE_TRANSFER_MIN_RP) {
    throw new BalanceTransferError(
      'INVALID_AMOUNT',
      `Minimum transfer amount is Rp ${BALANCE_TRANSFER_MIN_RP.toLocaleString('id-ID')}.`,
      400
    );
  }
  if (amount > BALANCE_TRANSFER_MAX_RP) {
    throw new BalanceTransferError(
      'AMOUNT_LIMIT_EXCEEDED',
      `Maximum single transfer amount is Rp ${BALANCE_TRANSFER_MAX_RP.toLocaleString('id-ID')}.`,
      400
    );
  }
  if (!Number.isSafeInteger(senderId) || !Number.isSafeInteger(recipientId) || senderId === recipientId) {
    throw new BalanceTransferError('SELF_TRANSFER', 'Cannot transfer balance to your own account.', 400);
  }

  // Deterministic row-level lock order prevents PostgreSQL deadlocks on concurrent bidirectional transfers
  if (typeof tx.$executeRaw === 'function') {
    const [firstId, secondId] = senderId < recipientId ? [senderId, recipientId] : [recipientId, senderId];
    await tx.$executeRaw`SELECT id FROM "User" WHERE id IN (${firstId}, ${secondId}) ORDER BY id ASC FOR UPDATE`;
  }

  const [sender, recipient] = await Promise.all([
    tx.user.findUnique({
      where: { id: senderId },
      select: { id: true, name: true, email: true, role: true, balance: true, isSuspended: true },
    }),
    tx.user.findUnique({
      where: { id: recipientId },
      select: { id: true, name: true, email: true, role: true, balance: true, isSuspended: true },
    }),
  ]);

  if (!sender) {
    throw new BalanceTransferError('SENDER_NOT_FOUND', 'Sender account not found.', 404);
  }
  if (sender.role !== 'USER') {
    throw new BalanceTransferError('SENDER_NOT_CUSTOMER', 'Only customer accounts can transfer balance.', 403);
  }
  if (sender.isSuspended) {
    throw new BalanceTransferError('SENDER_SUSPENDED', 'Your account is suspended and cannot transfer balance.', 403);
  }
  if (!recipient) {
    throw new BalanceTransferError('RECIPIENT_NOT_FOUND', 'Recipient account not found.', 404);
  }
  if (recipient.role !== 'USER') {
    throw new BalanceTransferError('RECIPIENT_NOT_CUSTOMER', 'Cannot transfer balance to an administrator account.', 403);
  }
  if (recipient.isSuspended) {
    throw new BalanceTransferError('RECIPIENT_SUSPENDED', 'Recipient account is suspended and cannot receive balance.', 403);
  }

  const commitment = await getUserServicesCommitment(senderId, tx);
  const requiredWallet = commitment.totalMonthly + amount;

  const dec = await tx.user.updateMany({
    where: {
      id: senderId,
      isSuspended: false,
      balance: { gte: requiredWallet },
    },
    data: {
      balance: { decrement: amount },
    },
  });

  if (dec.count === 0) {
    const available = Math.max(0, Number(sender.balance || 0) - commitment.totalMonthly);
    const lockMsg =
      commitment.totalMonthly > 0
        ? ` Rp ${commitment.totalMonthly.toLocaleString('id-ID')} is locked for active service commitments; available to transfer: Rp ${available.toLocaleString('id-ID')}.`
        : ` Available balance: Rp ${available.toLocaleString('id-ID')}.`;
    throw new BalanceTransferError(
      'INSUFFICIENT_BALANCE',
      `Insufficient uncommitted wallet balance.${lockMsg}`,
      402
    );
  }

  const updatedRecipient = await tx.user.update({
    where: { id: recipientId },
    data: { balance: { increment: amount } },
    select: { balance: true },
  });

  const updatedSender = await tx.user.findUnique({
    where: { id: senderId },
    select: { balance: true },
  });

  const senderEmail = decryptDeterministic(sender.email) || sender.email;
  const senderName = decryptDeterministic(sender.name) || sender.name || 'Customer';
  const recipientEmail = decryptDeterministic(recipient.email) || recipient.email;
  const recipientName = decryptDeterministic(recipient.name) || recipient.name || 'Customer';

  const now = new Date();
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const transferRef = `TRF-${stamp}-${rand}`;
  const outInvoiceNumber = `INV-TRF-OUT-${stamp}-${rand}`;
  const inInvoiceNumber = `INV-TRF-IN-${stamp}-${rand}`;
  const cleanNote = sanitizeTransferNote(note);

  await tx.invoice.createMany({
    data: [
      {
        invoiceNumber: outInvoiceNumber,
        merchantOrderId: outInvoiceNumber,
        userId: senderId,
        amount,
        status: 'PAID',
        type: 'BALANCE_TRANSFER',
        paymentMethod: 'Account Balance',
        reference: 'TRANSFER_OUT',
        paidAt: now,
        isReadByUser: true,
        details: JSON.stringify({
          transferRef,
          direction: 'OUT',
          counterpartyName: recipientName,
          counterpartyEmail: maskEmailForDisplay(recipientEmail),
          note: cleanNote,
        }),
      },
      {
        invoiceNumber: inInvoiceNumber,
        merchantOrderId: inInvoiceNumber,
        userId: recipientId,
        amount,
        status: 'PAID',
        type: 'BALANCE_TRANSFER',
        paymentMethod: 'Balance Transfer',
        reference: 'TRANSFER_IN',
        paidAt: now,
        details: JSON.stringify({
          transferRef,
          direction: 'IN',
          counterpartyName: senderName,
          counterpartyEmail: maskEmailForDisplay(senderEmail),
          note: cleanNote,
        }),
      },
    ],
  });

  return {
    transferRef,
    amount,
    senderBalanceAfter: updatedSender?.balance ?? Math.max(0, sender.balance - amount),
    recipientBalanceAfter: updatedRecipient.balance,
    outInvoiceNumber,
    inInvoiceNumber,
    senderName,
    senderEmail,
    recipientName,
    recipientEmail,
  };
}
