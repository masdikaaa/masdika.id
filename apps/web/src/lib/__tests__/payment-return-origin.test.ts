import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildPaymentReturnUrl,
  resolveCanonicalBaseUrl,
  resolveTrustedRequestOrigin,
  sanitizePaymentReturnTarget,
} from '../request-origin';
import { GET as returnGet, POST as returnPost } from '@/app/payment/return/route';

const {
  mockRequireAuth,
  mockCheckRateLimit,
  mockCreateDuitkuTransaction,
  mockPrisma,
} = vi.hoisted(() => ({
  mockRequireAuth: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockCreateDuitkuTransaction: vi.fn(),
  mockPrisma: {
    user: { findUnique: vi.fn() },
    paymentMethod: { findFirst: vi.fn() },
    setting: { findUnique: vi.fn() },
    promoCode: { findUnique: vi.fn(), findMany: vi.fn() },
    promoRedemption: { count: vi.fn() },
    invoice: { create: vi.fn(), update: vi.fn(), count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/auth-middleware', () => ({ requireAuth: mockRequireAuth }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock('@/lib/duitku', () => ({
  createDuitkuTransaction: (...args: any[]) => mockCreateDuitkuTransaction(...args),
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/encryption', () => ({
  decryptDeterministic: (val: string) => val,
}));
vi.mock('@/lib/billing', () => ({
  getTaxRate: vi.fn().mockResolvedValue(0),
}));
vi.mock('@/lib/sync-elasticsearch', () => ({
  syncInvoiceToElastic: vi.fn().mockResolvedValue(undefined),
}));

import { POST as topupPost } from '@/app/api/user/topup/route';

describe('payment return origin preservation and bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.NEXT_PUBLIC_BASE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it('preserves apex masdika.id vs www.masdika.id origin for trusted hosts', () => {
    const apexReq = new NextRequest('https://masdika.id/api/user/topup', {
      headers: { 'x-forwarded-host': 'masdika.id' },
    });
    const wwwReq = new NextRequest('https://www.masdika.id/api/user/topup', {
      headers: { host: 'www.masdika.id' },
    });

    expect(resolveTrustedRequestOrigin(apexReq)).toBe('https://masdika.id');
    expect(resolveTrustedRequestOrigin(wwwReq)).toBe('https://www.masdika.id');
  });

  it('rejects untrusted host headers and falls back to canonical origin', () => {
    const spoofedReq = new NextRequest('https://www.masdika.id/api/user/topup', {
      headers: {
        'x-forwarded-host': 'evil.com',
        host: 'masdika.id.evil.com',
      },
    });
    expect(resolveTrustedRequestOrigin(spoofedReq)).toBe(resolveCanonicalBaseUrl());
  });

  it('sanitizes return targets strictly to /dashboard and /invoice paths', () => {
    expect(sanitizePaymentReturnTarget('/dashboard/billing')).toBe('/dashboard/billing');
    expect(sanitizePaymentReturnTarget('/invoice/TOPUP-123')).toBe('/invoice/TOPUP-123');
    expect(sanitizePaymentReturnTarget('//evil.com/phish')).toBe('/dashboard/billing');
    expect(sanitizePaymentReturnTarget('https://evil.com')).toBe('/dashboard/billing');
    expect(sanitizePaymentReturnTarget('/login')).toBe('/dashboard/billing');
    expect(sanitizePaymentReturnTarget('/dashboard\r\nSet-Cookie: bad=1')).toBe('/dashboard/billing');
  });

  it('handles both GET and cross-site POST on /payment/return without losing origin', async () => {
    const getReq = new NextRequest(
      'https://masdika.id/payment/return?to=%2Fdashboard%2Fbilling&resultCode=00'
    );
    const getRes = await returnGet(getReq);
    const getHtml = await getRes.text();

    expect(getRes.status).toBe(200);
    expect(getHtml).toContain('content="0;url=/dashboard/billing"');
    expect(getHtml).toContain('window.location.replace("/dashboard/billing")');

    const postReq = new NextRequest('https://masdika.id/payment/return?to=%2Finvoice%2FINV-42', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'merchantOrderId=INV-42&resultCode=00',
    });
    const postRes = await returnPost(postReq);
    const postHtml = await postRes.text();

    expect(postRes.status).toBe(200);
    expect(postHtml).toContain('content="0;url=/invoice/INV-42"');
    expect(postHtml).toContain('window.location.replace("/invoice/INV-42")');
  });

  it('topup endpoint routes returnUrl through the active apex origin for Google/masdika.id users', async () => {
    mockRequireAuth.mockResolvedValueOnce({
      userId: 55,
      user: {
        id: 55,
        email: 'customer@example.com',
        name: 'Customer',
        phone: '08123456789',
      },
    });
    mockCheckRateLimit.mockResolvedValueOnce(true);
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 55,
      email: 'customer@example.com',
      name: 'Customer',
      phone: '08123456789',
    });
    mockPrisma.paymentMethod.findFirst.mockResolvedValueOnce({
      id: 1,
      code: 'NQ',
      name: 'Nusapay QRIS',
      fee: 0,
      isActive: true,
    });
    mockPrisma.setting.findUnique.mockResolvedValueOnce({ key: 'ppn_enabled', value: 'false' });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        invoice: {
          create: vi.fn().mockResolvedValueOnce({ id: 901, merchantOrderId: 'TOPUP-TEST' }),
        },
        promoRedemption: { count: vi.fn() },
        promoCode: { findMany: vi.fn().mockResolvedValueOnce([]) },
      })
    );
    mockCreateDuitkuTransaction.mockResolvedValueOnce({
      paymentUrl: 'https://passport.duitku.com/pay/test',
      reference: 'REF-QRIS',
      vaNumber: null,
      qrString: null,
    });
    mockPrisma.invoice.create.mockResolvedValueOnce({
      id: 901,
      merchantOrderId: 'TOPUP-TEST',
      invoiceNumber: 'TOPUP-TEST',
    });
    mockPrisma.invoice.update.mockResolvedValueOnce({});

    const req = new NextRequest('https://masdika.id/api/user/topup', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-host': 'masdika.id',
      },
      body: JSON.stringify({ amount: 10000, paymentMethodCode: 'NQ' }),
    });

    const res = await topupPost(req);
    expect(res.status).toBe(200);
    expect(mockCreateDuitkuTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        callbackUrl: 'https://masdika.id/api/payment/callback',
        returnUrl: buildPaymentReturnUrl('https://masdika.id', '/dashboard/billing'),
      })
    );
  });
});
