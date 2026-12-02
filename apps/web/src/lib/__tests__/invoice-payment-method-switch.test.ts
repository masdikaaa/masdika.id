import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockRequireAuth = vi.fn();
const mockCheckRateLimit = vi.fn().mockResolvedValue(true);
const mockCreateDuitkuTransaction = vi.fn();
const mockSyncInvoiceToElastic = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/auth-middleware', () => ({
  requireAuth: (...args: any[]) => mockRequireAuth(...args),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: any[]) => mockCheckRateLimit(...args),
}));
vi.mock('@/lib/duitku', () => ({
  createDuitkuTransaction: (...args: any[]) => mockCreateDuitkuTransaction(...args),
}));
vi.mock('@/lib/sync-elasticsearch', () => ({
  syncInvoiceToElastic: (...args: any[]) => mockSyncInvoiceToElastic(...args),
}));
vi.mock('@/lib/encryption', () => ({
  decryptDeterministic: (v: string) => v,
}));

const mockPrisma = vi.hoisted(() => {
  const obj: any = {
    invoice: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    paymentMethod: {
      findFirst: vi.fn(),
    },
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(async (cb: any) => cb(obj)),
  };
  return obj;
});

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}));

import { POST } from '@/app/api/user/invoices/[id]/payment-method/route';

function makeReq(body: Record<string, any>) {
  return new NextRequest('http://localhost/api/user/invoices/TOPUP-123/payment-method', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/user/invoices/[id]/payment-method Security & Integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      userId: 10,
      user: { id: 10, email: 'user@masdika.id', name: 'Andika' },
    });
    mockCheckRateLimit.mockResolvedValue(true);
  });

  it('rejects unauthenticated requests with 401', async () => {
    mockRequireAuth.mockResolvedValueOnce({ error: 'Unauthorized', status: 401 });
    const res = await POST(makeReq({ paymentMethodCode: 'QRIS' }), {
      params: Promise.resolve({ id: 'TOPUP-123' }),
    });
    expect(res.status).toBe(401);
  });

  it('prevents IDOR by returning 404 when invoice does not belong to user', async () => {
    mockPrisma.invoice.findFirst.mockResolvedValueOnce(null);
    const res = await POST(makeReq({ paymentMethodCode: 'QRIS' }), {
      params: Promise.resolve({ id: 'TOPUP-OTHER' }),
    });
    expect(res.status).toBe(404);
  });

  it('rejects switching payment method on already PAID invoice with 409', async () => {
    mockPrisma.invoice.findFirst.mockResolvedValueOnce({
      id: 1,
      userId: 10,
      status: 'PAID',
      type: 'TOP_UP',
      invoiceNumber: 'TOPUP-123',
      merchantOrderId: 'TOPUP-123',
      amount: 11100,
    });
    const res = await POST(makeReq({ paymentMethodCode: 'BC' }), {
      params: Promise.resolve({ id: 'TOPUP-123' }),
    });
    expect(res.status).toBe(409);
  });

  it('rejects inactive or unknown payment methods with 400', async () => {
    mockPrisma.invoice.findFirst.mockResolvedValueOnce({
      id: 1,
      userId: 10,
      status: 'PENDING',
      type: 'TOP_UP',
      invoiceNumber: 'TOPUP-123',
      merchantOrderId: 'TOPUP-123',
      subtotal: 10000,
      taxAmount: 1100,
      amount: 11100,
    });
    mockPrisma.paymentMethod.findFirst.mockResolvedValueOnce(null);
    const res = await POST(makeReq({ paymentMethodCode: 'FAKE_PM' }), {
      params: Promise.resolve({ id: 'TOPUP-123' }),
    });
    expect(res.status).toBe(400);
  });

  it('recalculates amount server-side with new fee, rotates merchantOrderId, and updates atomically', async () => {
    mockPrisma.invoice.findFirst.mockResolvedValueOnce({
      id: 42,
      userId: 10,
      status: 'PENDING',
      type: 'TOP_UP',
      invoiceNumber: 'TOPUP-123',
      merchantOrderId: 'TOPUP-123',
      paymentMethod: 'QRIS',
      subtotal: 10000,
      taxRate: 11,
      taxAmount: 1100,
      amount: 11100,
      details: null,
    });
    mockPrisma.paymentMethod.findFirst.mockResolvedValueOnce({
      id: 2,
      code: 'BC',
      name: 'BCA Virtual Account',
      fee: 4000,
      isActive: true,
    });
    mockCreateDuitkuTransaction.mockResolvedValueOnce({
      paymentUrl: 'https://duitku.example/pay/new',
      reference: 'REF-NEW',
      vaNumber: '1234567890',
      qrString: null,
    });
    mockPrisma.invoice.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await POST(makeReq({ paymentMethodCode: 'BC' }), {
      params: Promise.resolve({ id: 'TOPUP-123' }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.amount).toBe(15100); // 10000 + 1100 + 4000 fee
    expect(json.data.paymentMethod).toBe('BCA Virtual Account');
    expect(json.data.merchantOrderId).not.toBe('TOPUP-123');
    expect(json.data.invoiceNumber).toBe('TOPUP-123');
    expect(mockCreateDuitkuTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentAmount: 15100,
        paymentMethod: 'BC',
      })
    );
  });

  it('returns 409 if concurrent callback marks invoice PAID before transaction commits', async () => {
    mockPrisma.invoice.findFirst.mockResolvedValueOnce({
      id: 42,
      userId: 10,
      status: 'PENDING',
      type: 'TOP_UP',
      invoiceNumber: 'TOPUP-123',
      merchantOrderId: 'TOPUP-123',
      paymentMethod: 'QRIS',
      subtotal: 10000,
      taxRate: 11,
      taxAmount: 1100,
      amount: 11100,
      details: null,
    });
    mockPrisma.paymentMethod.findFirst.mockResolvedValueOnce({
      id: 2,
      code: 'BC',
      name: 'BCA Virtual Account',
      fee: 4000,
      isActive: true,
    });
    mockCreateDuitkuTransaction.mockResolvedValueOnce({
      paymentUrl: 'https://duitku.example/pay/new',
      reference: 'REF-NEW',
    });
    mockPrisma.invoice.updateMany.mockResolvedValueOnce({ count: 0 });

    const res = await POST(makeReq({ paymentMethodCode: 'BC' }), {
      params: Promise.resolve({ id: 'TOPUP-123' }),
    });
    expect(res.status).toBe(409);
  });
});
