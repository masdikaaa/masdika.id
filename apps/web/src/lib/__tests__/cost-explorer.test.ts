import { describe, it, expect } from 'vitest';
import {
  COST_SERVICE_CATALOG,
  classifyInvoiceCategory,
  isValidBudgetCategory,
  validateBudgetGuardInput,
} from '../cost-explorer';
import { resolveIamRequirement } from '../iam';

describe('Cost Explorer & Budget Guard', () => {
  it('includes all 11 billable Masdika Cloud service categories', () => {
    const keys = COST_SERVICE_CATALOG.map((c) => c.key);
    expect(keys).toEqual([
      'vps',
      'nat_vps',
      'database',
      'apps',
      'app_platform',
      'object_storage',
      'file_cdn',
      'email_smtp',
      'whatsapp_otp',
      'network',
      'ai_gateway',
    ]);
    expect(isValidBudgetCategory('ALL')).toBe(true);
    expect(isValidBudgetCategory('ai_gateway')).toBe(true);
    expect(isValidBudgetCategory('unknown_service')).toBe(false);
  });

  it('validates Budget Guard inputs strictly', () => {
    expect(
      validateBudgetGuardInput({
        serviceCategory: 'ai_gateway',
        monthlyLimitRp: 50000,
        alertThresholdPct: 80,
        enforceHardStop: true,
      })
    ).toEqual({
      valid: true,
      data: {
        serviceCategory: 'ai_gateway',
        monthlyLimitRp: 50000,
        alertThresholdPct: 80,
        enforceHardStop: true,
        isEnabled: true,
      },
    });

    expect(
      validateBudgetGuardInput({ serviceCategory: 'invalid', monthlyLimitRp: 50000 }).valid
    ).toBe(false);
    expect(
      validateBudgetGuardInput({ serviceCategory: 'vps', monthlyLimitRp: 500 }).valid
    ).toBe(false);
    expect(
      validateBudgetGuardInput({
        serviceCategory: 'vps',
        monthlyLimitRp: 50000,
        alertThresholdPct: 105,
      }).valid
    ).toBe(false);
  });

  it('classifies service invoices accurately and excludes top-ups/transfers', () => {
    expect(
      classifyInvoiceCategory({
        type: 'TOPUP',
        invoiceNumber: 'TOPUP-123',
        vpsServiceId: null,
        subscriptionId: null,
        details: null,
      })
    ).toBeNull();

    expect(
      classifyInvoiceCategory({
        type: 'PAYG',
        invoiceNumber: 'INV-PAYG-1',
        vpsServiceId: 5,
        subscriptionId: null,
        details: null,
      })
    ).toBe('vps');

    expect(
      classifyInvoiceCategory({
        type: 'PAYG',
        invoiceNumber: 'INV-PAYG-2',
        vpsServiceId: null,
        subscriptionId: null,
        details: JSON.stringify({ natVpsServiceId: 12 }),
      })
    ).toBe('nat_vps');

    expect(
      classifyInvoiceCategory({
        type: 'PAYG',
        invoiceNumber: 'INV-PAYG-3',
        vpsServiceId: null,
        subscriptionId: null,
        details: JSON.stringify({ objectStorageServiceId: 3 }),
      })
    ).toBe('object_storage');

    expect(
      classifyInvoiceCategory({
        type: 'SUBSCRIPTION',
        invoiceNumber: 'INV-ORD-4',
        vpsServiceId: null,
        subscriptionId: 8,
        details: null,
      })
    ).toBe('file_cdn');
  });

  it('enforces Workspace IAM billing permissions on Cost Explorer routes', () => {
    expect(resolveIamRequirement('/api/user/cost-explorer', 'GET')).toEqual({
      service: 'billing',
      requiredLevel: 'READ',
    });
    expect(resolveIamRequirement('/api/user/cost-explorer/budgets', 'POST')).toEqual({
      service: 'billing',
      requiredLevel: 'WRITE',
    });
    expect(resolveIamRequirement('/api/user/cost-explorer/budgets/1', 'DELETE')).toEqual({
      service: 'billing',
      requiredLevel: 'WRITE',
    });
  });
});
