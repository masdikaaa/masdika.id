import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OFFICIAL_EMAIL_SERVICE_PLANS, formatEmailStorageLabel } from '../email-service-plans';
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

  it('keeps plan storageMb, maxMailboxes, maxDomains, and dailySendLimit strictly bounded per tier', () => {
    const nano = OFFICIAL_EMAIL_SERVICE_PLANS.find((p) => p.name.includes('Nano'));
    expect(nano).toBeDefined();
    expect(nano!.limits.storageMb).toBe(500);
    expect(nano!.limits.maxDomains).toBe(1);
    expect(nano!.limits.maxMailboxes).toBe(3);
    expect(nano!.limits.dailySendLimit).toBe(300);

    // Total default mailbox allocation across all maxMailboxes slots must never exceed plan storageMb
    for (const plan of OFFICIAL_EMAIL_SERVICE_PLANS) {
      const perMailboxShare = Math.max(50, Math.floor(plan.limits.storageMb / plan.limits.maxMailboxes));
      expect(perMailboxShare * plan.limits.maxMailboxes).toBeLessThanOrEqual(plan.limits.storageMb);
    }
  });

  it('formatEmailStorageLabel handles Mail Nano 500 MB without misreporting as 1 GB', () => {
    expect(formatEmailStorageLabel('Mail Nano 500 MB', 1)).toBe('500 MB');
    expect(formatEmailStorageLabel('Mail Nano 500 MB', 1, 500)).toBe('500 MB');
    expect(formatEmailStorageLabel('Mail Starter 5 GB', 5)).toBe('5 GB');
    expect(formatEmailStorageLabel('Mail Growth 30 GB', 30)).toBe('30 GB');
  });
});
