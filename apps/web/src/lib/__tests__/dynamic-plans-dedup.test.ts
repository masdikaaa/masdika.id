import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => {
  const planModel = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const subscriptionModel = {
    count: vi.fn(),
  };
  const prismaObj: any = {
    plan: planModel,
    subscription: subscriptionModel,
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => cb(prismaObj)),
  };
  return { mockPrisma: prismaObj };
});

vi.mock('../prisma', () => ({
  prisma: mockPrisma,
}));

import { ensureNatVpsPlansExist, getDynamicNatVpsPlans } from '../nat-vps-plans-server';
import { ensureWhatsAppPlansExist, findStrictDynamicWaPlan, getDynamicWaPlans } from '../wa-plans-server';
import { NAT_VPS_PLANS } from '../nat-vps-plans';
import { WA_GATEWAY_PLANS } from '../wa-plans';

describe('Dynamic DB Plan Loading, Custom Admin Plan Preservation & Anti-Duplicate Lock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.subscription.count.mockResolvedValue(0);
    mockPrisma.plan.delete.mockResolvedValue({});
    mockPrisma.plan.update.mockResolvedValue({});
    mockPrisma.plan.create.mockResolvedValue({ id: 999 });
  });

  it('ensureNatVpsPlansExist deduplicates duplicate DB rows and preserves customized DB plans', async () => {
    mockPrisma.plan.findMany.mockResolvedValue([
      {
        id: 145,
        service: 'NAT_VPS',
        name: 'Starter NAT',
        price: 15000,
        hourlyPrice: 21,
        isActive: true,
        isPopular: false,
        limits: JSON.stringify({ planCode: 'NAT-1C512M', cpuShares: 1, memoryMb: 512, storageGb: 10 }),
      },
      {
        id: 146,
        service: 'NAT_VPS',
        name: 'Starter NAT',
        price: 10000,
        hourlyPrice: 14,
        isActive: true,
        isPopular: false,
        limits: JSON.stringify({ planCode: 'NAT-1C512M', cpuShares: 1, memoryMb: 512, storageGb: 10 }),
      },
      {
        id: 200,
        service: 'NAT_VPS',
        name: 'Custom Promo NAT',
        price: 25000,
        hourlyPrice: 35,
        isActive: true,
        isPopular: true,
        limits: JSON.stringify({ cpuShares: 2, memoryMb: 2048, storageGb: 25 }),
      },
    ]);
    mockPrisma.plan.findFirst.mockResolvedValue({ id: 145, name: 'Starter NAT' });

    await ensureNatVpsPlansExist();

    // Duplicate unused ID 146 must be removed, keeping customized ID 145 and custom ID 200 untouched
    expect(mockPrisma.plan.delete).toHaveBeenCalledTimes(1);
    expect(mockPrisma.plan.delete).toHaveBeenCalledWith({ where: { id: 146 } });
  });

  it('ensureNatVpsPlansExist deactivates duplicate DB rows if still referenced by subscriptions', async () => {
    mockPrisma.plan.findMany.mockResolvedValue([
      {
        id: 10,
        service: 'NAT_VPS',
        name: 'Basic NAT',
        price: 20000,
        hourlyPrice: 28,
        isActive: true,
        isPopular: true,
        limits: JSON.stringify({ planCode: 'NAT-1C1G' }),
      },
      {
        id: 11,
        service: 'NAT_VPS',
        name: 'Basic NAT',
        price: 20000,
        hourlyPrice: 28,
        isActive: true,
        isPopular: true,
        limits: JSON.stringify({ planCode: 'NAT-1C1G' }),
      },
    ]);
    mockPrisma.subscription.count.mockResolvedValue(2);
    mockPrisma.plan.findFirst.mockResolvedValue({ id: 10, name: 'Basic NAT' });

    await ensureNatVpsPlansExist();

    expect(mockPrisma.plan.delete).not.toHaveBeenCalled();
    expect(mockPrisma.plan.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: { isActive: false },
    });
  });

  it('getDynamicNatVpsPlans reflects admin DB pricing edits and deduplicates duplicate active rows', async () => {
    mockPrisma.plan.findMany.mockResolvedValue([
      {
        id: 1,
        service: 'NAT_VPS',
        name: 'Starter NAT',
        description: 'Custom admin price',
        price: 18000,
        hourlyPrice: 25,
        isActive: true,
        isPopular: false,
        limits: JSON.stringify({
          planCode: 'NAT-1C512M',
          cpuShares: 1,
          memoryMb: 512,
          storageGb: 15,
          bandwidthMbps: 100,
          maxPortForwards: 20,
          maxDomains: 5,
        }),
      },
      {
        id: 2,
        service: 'NAT_VPS',
        name: 'Starter NAT',
        description: 'Duplicate row',
        price: 10000,
        hourlyPrice: 14,
        isActive: true,
        isPopular: false,
        limits: JSON.stringify({ planCode: 'NAT-1C512M' }),
      },
    ]);

    const plans = await getDynamicNatVpsPlans();
    expect(plans).toHaveLength(1);
    expect(plans[0].code).toBe('NAT-1C512M');
    expect(plans[0].monthlyPrice).toBe(18000);
    expect(plans[0].hourlyRate).toBe(25);
    expect(plans[0].storageGb).toBe(15);
  });

  it('getDynamicNatVpsPlans falls back to static NAT_VPS_PLANS on DB failure', async () => {
    mockPrisma.plan.findMany.mockRejectedValue(new Error('DB connection error'));
    const plans = await getDynamicNatVpsPlans();
    expect(plans).toHaveLength(NAT_VPS_PLANS.length);
  });

  it('ensureWhatsAppPlansExist keeps custom admin plans while deduplicating duplicate names', async () => {
    mockPrisma.plan.findMany.mockResolvedValue([
      {
        id: 51,
        service: 'WHATSAPP_OTP',
        name: 'Starter',
        limits: JSON.stringify({ planId: 'starter', maxDevices: 1, dailySendLimit: 300 }),
        isActive: true,
      },
      {
        id: 52,
        service: 'WHATSAPP_OTP',
        name: 'Starter',
        limits: JSON.stringify({ planId: 'starter', maxDevices: 1, dailySendLimit: 300 }),
        isActive: true,
      },
      {
        id: 53,
        service: 'WHATSAPP_OTP',
        name: 'Enterprise VIP',
        limits: JSON.stringify({ maxDevices: 50, dailySendLimit: 250000 }),
        isActive: true,
      },
    ]);

    await ensureWhatsAppPlansExist();

    // Only duplicate 'Starter' (id 52) deleted; custom 'Enterprise VIP' (id 53) preserved!
    expect(mockPrisma.plan.delete).toHaveBeenCalledTimes(1);
    expect(mockPrisma.plan.delete).toHaveBeenCalledWith({ where: { id: 52 } });
  });

  it('getDynamicWaPlans returns admin-customized prices and findStrictDynamicWaPlan matches custom tiers', async () => {
    mockPrisma.plan.findMany.mockResolvedValue([
      {
        id: 61,
        service: 'WHATSAPP_OTP',
        name: 'Starter',
        description: 'Edited Starter',
        price: 9000,
        hourlyPrice: 13,
        isActive: true,
        isPopular: false,
        limits: JSON.stringify({ planId: 'starter', maxDevices: 2, dailySendLimit: 500 }),
      },
      {
        id: 62,
        service: 'WHATSAPP_OTP',
        name: 'Starter',
        description: 'Dup',
        price: 5000,
        hourlyPrice: 7,
        isActive: true,
        isPopular: false,
        limits: JSON.stringify({ planId: 'starter', maxDevices: 1, dailySendLimit: 300 }),
      },
      {
        id: 63,
        service: 'WHATSAPP_OTP',
        name: 'Enterprise VIP',
        description: 'Custom enterprise tier',
        price: 250000,
        hourlyPrice: 343,
        isActive: true,
        isPopular: true,
        limits: JSON.stringify({ maxDevices: 50, dailySendLimit: 250000 }),
      },
    ]);

    const plans = await getDynamicWaPlans();
    expect(plans).toHaveLength(2);
    expect(plans[0].monthlyPrice).toBe(9000);
    expect(plans[0].maxDevices).toBe(2);
    expect(plans[1].id).toBe('enterprise-vip');
    expect(plans[1].maxDevices).toBe(50);

    const matched = await findStrictDynamicWaPlan('enterprise-vip');
    expect(matched?.name).toBe('Enterprise VIP');
    expect(matched?.monthlyPrice).toBe(250000);
  });

  it('getDynamicWaPlans falls back cleanly to 8 canonical WA_GATEWAY_PLANS on error', async () => {
    mockPrisma.plan.findMany.mockRejectedValue(new Error('DB offline'));
    const plans = await getDynamicWaPlans();
    expect(plans).toHaveLength(WA_GATEWAY_PLANS.length);
  });
});
