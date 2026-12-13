import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { createDuitkuTransaction } from '@/lib/duitku';
import { buildPaymentReturnUrl, resolveTrustedRequestOrigin } from '@/lib/request-origin';
import { checkRateLimit } from '@/lib/rate-limit';
import { syncInvoiceToElastic } from '@/lib/sync-elasticsearch';

const MAX_INVOICE_AMOUNT = 2_000_000_000;
const SWITCHABLE_INVOICE_TYPES = new Set([
  'TOP_UP',
  'AI_CREDIT',
  'SUBSCRIPTION',
  'VPS',
  'IP_RESERVATION',
  'VPS_UPGRADE',
]);

function buildNewMerchantOrderId(invoiceType: string, invoiceId: number): string {
  const prefix = invoiceType === 'TOP_UP' ? 'TOPUP' : 'INV';
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${invoiceId}-${Date.now()}-${rand}`;
}

export async function POST(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const userId = auth.userId!;
    const { id } = await props.params;
    const rawId = decodeURIComponent(String(id || '')).trim();
    if (!rawId || rawId.length > 120) {
      return NextResponse.json({ error: 'Invalid invoice identifier' }, { status: 400 });
    }

    const allowed = await checkRateLimit('INVOICE_SWITCH_PM', `${userId}:${rawId}`, 10, 60);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Too many payment method changes. Please wait a moment.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const paymentMethodCode =
      typeof body?.paymentMethodCode === 'string' ? body.paymentMethodCode.trim() : '';
    if (!paymentMethodCode || paymentMethodCode.length > 50) {
      return NextResponse.json({ error: 'Valid paymentMethodCode is required' }, { status: 400 });
    }

    const numericId = /^\d+$/.test(rawId) ? Number(rawId) : null;
    const invoice = await prisma.invoice.findFirst({
      where: {
        userId,
        OR: [
          ...(numericId && Number.isSafeInteger(numericId) ? [{ id: numericId }] : []),
          { invoiceNumber: rawId },
          { merchantOrderId: rawId },
        ],
      },
      include: {
        subscription: { include: { plan: true } },
      },
    });

    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    if (invoice.status !== 'PENDING') {
      return NextResponse.json(
        { error: `Only PENDING invoices can change payment method (current status: ${invoice.status}).` },
        { status: 409 }
      );
    }

    if (!SWITCHABLE_INVOICE_TYPES.has((invoice.type || '').toUpperCase())) {
      return NextResponse.json(
        { error: 'This invoice type does not support gateway payment method switching.' },
        { status: 400 }
      );
    }

    const paymentMethod = await prisma.paymentMethod.findFirst({
      where: {
        code: { equals: paymentMethodCode, mode: 'insensitive' },
        isActive: true,
      },
    });
    if (!paymentMethod) {
      return NextResponse.json(
        { error: 'Selected payment method is invalid or currently inactive.' },
        { status: 400 }
      );
    }

    // If selecting the exact same active payment method and link already exists, return as-is
    if (
      invoice.paymentMethod &&
      invoice.paymentMethod.toLowerCase() === paymentMethod.name.toLowerCase() &&
      invoice.paymentUrl
    ) {
      return NextResponse.json({
        success: true,
        unchanged: true,
        data: {
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          merchantOrderId: invoice.merchantOrderId,
          paymentMethod: invoice.paymentMethod,
          amount: invoice.amount,
          paymentUrl: invoice.paymentUrl,
          vaNumber: invoice.vaNumber,
          qrString: invoice.qrString,
        },
      });
    }

    let parsedDiscount = 0;
    if (invoice.details) {
      try {
        const parsed = JSON.parse(invoice.details);
        if (typeof parsed?.discountAmount === 'number' && parsed.discountAmount > 0) {
          parsedDiscount = Math.floor(parsed.discountAmount);
        }
      } catch {
        // ignore malformed details
      }
    }

    let baseAfterDiscount = 0;
    if (invoice.subtotal && invoice.subtotal > 0) {
      baseAfterDiscount = Math.max(0, invoice.subtotal - parsedDiscount);
    } else {
      let oldFee = 0;
      if (invoice.paymentMethod) {
        const oldPm = await prisma.paymentMethod.findFirst({
          where: { name: invoice.paymentMethod },
          select: { fee: true },
        });
        if (oldPm) oldFee = Math.max(0, oldPm.fee || 0);
      }
      baseAfterDiscount = Math.max(0, invoice.amount - (invoice.taxAmount || 0) - oldFee);
    }

    const taxAmount = Math.max(0, invoice.taxAmount || 0);
    const newFee = Math.max(0, paymentMethod.fee || 0);
    const newTotalAmount = baseAfterDiscount + taxAmount + newFee;

    if (!Number.isSafeInteger(newTotalAmount) || newTotalAmount <= 0 || newTotalAmount > MAX_INVOICE_AMOUNT) {
      return NextResponse.json(
        { error: 'Calculated invoice total is out of valid range.' },
        { status: 400 }
      );
    }

    const rawEmail = auth.user!.email || '';
    const decryptedEmailVal = decryptDeterministic(rawEmail);
    const userEmail =
      decryptedEmailVal && decryptedEmailVal.includes('@')
        ? decryptedEmailVal
        : rawEmail.includes('@')
          ? rawEmail
          : 'customer@masdika.id';
    const rawName = auth.user!.name || '';
    const userName = decryptDeterministic(rawName) || rawName || 'Customer';

    const baseUrl = resolveTrustedRequestOrigin(req);
    const newMerchantOrderId = buildNewMerchantOrderId(invoice.type, invoice.id);
    const productDetails =
      invoice.type === 'TOP_UP'
        ? 'Account Balance Top Up'
        : invoice.subscription?.plan?.name
          ? `${invoice.subscription.plan.name}`
          : `Masdika Invoice ${invoice.invoiceNumber || invoice.merchantOrderId}`;

    let transaction;
    try {
      transaction = await createDuitkuTransaction({
        paymentAmount: newTotalAmount,
        merchantOrderId: newMerchantOrderId,
        productDetails,
        email: userEmail,
        phoneNumber: '08123456789',
        customerVaName: userName,
        callbackUrl: `${baseUrl}/api/payment/callback`,
        returnUrl: buildPaymentReturnUrl(
          baseUrl,
          `/invoice/${encodeURIComponent(invoice.invoiceNumber || newMerchantOrderId)}`
        ),
        paymentMethod: paymentMethod.code,
        itemDetails: [
          {
            name: productDetails,
            price: baseAfterDiscount,
            quantity: 1,
          },
          ...(taxAmount > 0
            ? [{ name: `PPN (${invoice.taxRate || 0}%)`, price: taxAmount, quantity: 1 }]
            : []),
          ...(newFee > 0
            ? [{ name: 'Payment Gateway Fee', price: newFee, quantity: 1 }]
            : []),
        ],
      });
    } catch (gwErr) {
      console.error('[INVOICE_SWITCH_PM] Duitku transaction failed:', gwErr);
      return NextResponse.json(
        { error: 'Failed to generate new payment link from gateway. Please try another method.' },
        { status: 502 }
      );
    }

    if (!transaction || !transaction.paymentUrl) {
      return NextResponse.json(
        { error: 'Payment gateway did not return a valid payment URL.' },
        { status: 502 }
      );
    }

    // Atomic conditional update guarded by advisory lock so a concurrent PAID callback is never overwritten
    const updatedCount = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${invoice.id + 8800000})`;
      const res = await tx.invoice.updateMany({
        where: {
          id: invoice.id,
          userId,
          status: 'PENDING',
          merchantOrderId: invoice.merchantOrderId,
        },
        data: {
          paymentMethod: paymentMethod.name,
          merchantOrderId: newMerchantOrderId,
          amount: newTotalAmount,
          paymentUrl: transaction.paymentUrl,
          reference: transaction.reference || null,
          vaNumber: transaction.vaNumber || null,
          qrString: transaction.qrString || null,
        },
      });
      return res.count;
    });

    if (updatedCount === 0) {
      return NextResponse.json(
        { error: 'Invoice was already paid or modified concurrently. Please refresh the page.' },
        { status: 409 }
      );
    }

    syncInvoiceToElastic(invoice.id).catch(() => {});

    return NextResponse.json({
      success: true,
      data: {
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        merchantOrderId: newMerchantOrderId,
        paymentMethod: paymentMethod.name,
        amount: newTotalAmount,
        paymentUrl: transaction.paymentUrl,
        vaNumber: transaction.vaNumber || null,
        qrString: transaction.qrString || null,
      },
    });
  } catch (error: any) {
    console.error('Switch invoice payment method error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
