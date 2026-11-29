import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OFFICIAL_EMAIL_SERVICE_PLANS } from '../email-service-plans';
import { getInvoiceDisplayInfo } from '../invoice-display';

describe('Email & SMTP Relay Plans, Billing & Security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defines exactly 6 official Email & SMTP plans with positive pricing and limits', () => {
    expect(OFFICIAL_EMAIL_SERVICE_PLANS).toHaveLength(6);
    for (const plan of OFFICIAL_EMAIL_SERVICE_PLANS) {
      expect(plan.service).toBe('EMAIL_SMTP');
      expect(plan.price).toBeGreaterThan(0);
      expect(plan.hourlyPrice).toBeGreaterThan(0);
      expect(plan.limits.storageGb).toBeGreaterThan(0);
      expect(plan.limits.maxDomains).toBeGreaterThan(0);
      expect(plan.limits.maxMailboxes).toBeGreaterThan(0);
      expect(plan.limits.dailySendLimit).toBeGreaterThan(0);
    }
  });

  it('formats EMAIL_SMTP PAYG and MONTHLY invoices consistently in invoice-display', () => {
    const paygInfo = getInvoiceDisplayInfo({
      invoiceNumber: 'INV-PAYG-123456',
      type: 'EMAIL_SMTP',
      reference: 'PAYG_RUNNING',
      details: JSON.stringify({
        emailServiceId: 7,
        name: 'Prod Mail',
        planName: 'Mail Growth 30 GB',
        storageGb: 30,
        billingMode: 'PAYG',
      }),
    });
    expect(paygInfo.category).toBe('EMAIL_SMTP');
    expect(paygInfo.title).toContain('Email & SMTP Relay');
    expect(paygInfo.title).toContain('Mail Growth 30 GB');
    expect(paygInfo.subtitle).toBe('Pay-As-You-Go');
    expect(paygInfo.specs.some((s) => s.label.includes('30 GB'))).toBe(true);

    const monthlyInfo = getInvoiceDisplayInfo({
      invoiceNumber: 'INV-ORD-654321',
      type: 'EMAIL_SMTP',
      reference: 'MONTHLY_PAID',
      details: JSON.stringify({
        emailServiceId: 8,
        name: 'Team Mail',
        planName: 'Mail Pro 50 GB',
        storageGb: 50,
        billingMode: 'MONTHLY',
      }),
    });
    expect(monthlyInfo.subtitle).toBe('Monthly Plan');
    expect(monthlyInfo.billingTypeLabel).toBe('Monthly Cycle');
  });
});
