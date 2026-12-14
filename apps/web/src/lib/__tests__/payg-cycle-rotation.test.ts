import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  invoice: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  vpsService: { findMany: vi.fn(), update: vi.fn() },
  subscription: { findMany: vi.fn(), updateMany: vi.fn() },
  reservedIp: { findMany: vi.fn(), updateMany: vi.fn() },
  databaseService: { findMany: vi.fn(), update: vi.fn() },
  appService: { findMany: vi.fn(), update: vi.fn() },
  appPlatformService: { findMany: vi.fn(), update: vi.fn() },
  objectStorageService: { findMany: vi.fn(), update: vi.fn() },
  emailService: { findMany: vi.fn(), update: vi.fn() },
  whatsAppService: { findMany: vi.fn(), update: vi.fn() },
  natVpsService: { findMany: vi.fn(), update: vi.fn() },
  plan: { findMany: vi.fn() },
  setting: { findUnique: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { rotateServicePaygCycleInvoices, PAYG_CRON_CYCLE_MS } from '../payg-cycle-heal';
import { reconcileUserPaygInvoices } from '../payg-invoice';
import {
  syncActiveServicesForUpdatedPlan,
  syncActiveVpsAndReservedIpsToPricing,
} from '../plan-rate-sync';

describe('PAYG 30-day cycle rotation & reconciliation safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (cb: any) => cb(mockPrisma));
    mockPrisma.databaseService.findMany.mockResolvedValue([]);
    mockPrisma.appService.findMany.mockResolvedValue([]);
    mockPrisma.appPlatformService.findMany.mockResolvedValue([]);
    mockPrisma.objectStorageService.findMany.mockResolvedValue([]);
    mockPrisma.emailService.findMany.mockResolvedValue([]);
    mockPrisma.whatsAppService.findMany.mockResolvedValue([]);
    mockPrisma.natVpsService.findMany.mockResolvedValue([]);
    mockPrisma.vpsService.findMany.mockResolvedValue([]);
    mockPrisma.subscription.findMany.mockResolvedValue([]);
    mockPrisma.reservedIp.findMany.mockResolvedValue([]);
    mockPrisma.plan.findMany.mockResolvedValue([]);
    mockPrisma.setting.findUnique.mockResolvedValue(null);
  });

  it('rotates PAYG_RUNNING invoice >= 30 days old, resets accumulatedCost, and creates new PAYG_RUNNING invoice at 0', async () => {
    const now = new Date('2026-12-10T14:00:00.000Z');
    const thirtyOneDaysAgo = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);

    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: 101,
        userId: 7,
        type: 'NAT_VPS',
        invoiceNumber: 'INV-PAYG-OLD',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 20160,
        createdAt: thirtyOneDaysAgo,
        details: JSON.stringify({ natVpsServiceId: 55, name: 'nat-node-1' }),
      },
    ]);

    mockPrisma.natVpsService.findMany.mockResolvedValue([
      {
        id: 55,
        userId: 7,
        name: 'nat-node-1',
        planName: 'NAT-1C512M',
        osTemplate: 'ubuntu-24.04',
        cpuShares: 1,
        memoryMb: 512,
        storageGb: 10,
        billingMode: 'PAYG',
        status: 'RUNNING',
        hourlyRate: 28,
        accumulatedCost: 20160,
      },
    ]);

    mockPrisma.invoice.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.natVpsService.update.mockResolvedValue({});
    mockPrisma.invoice.create.mockResolvedValue({});

    const result = await rotateServicePaygCycleInvoices({
      cycleMs: PAYG_CRON_CYCLE_MS,
      now,
    });

    expect(result.rotated).toBe(1);
    expect(mockPrisma.invoice.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: [101] },
        userId: 7,
        OR: [{ reference: 'PAYG_RUNNING' }, { status: 'PAYG_RUNNING' }],
      },
      data: {
        status: 'PAID',
        reference: 'PAYG_COMPLETED',
        paymentMethod: 'Account Balance',
      },
    });
    expect(mockPrisma.natVpsService.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: { accumulatedCost: 0 },
    });
    expect(mockPrisma.invoice.create).toHaveBeenCalledTimes(1);
    const created = mockPrisma.invoice.create.mock.calls[0][0].data;
    expect(created.invoiceNumber).toMatch(/^INV-PAYG-/);
    expect(created.amount).toBe(0);
    expect(created.status).toBe('PAID');
    expect(created.reference).toBe('PAYG_RUNNING');
    expect(created.type).toBe('NAT_VPS');
    const details = JSON.parse(created.details);
    expect(details.natVpsServiceId).toBe(55);
    expect(details.planName).toBe('NAT-1C512M');
    expect(details.type).toBe('PAYG_MONTHLY_CYCLE');
  });

  it('does NOT rotate invoices younger than 30 days', async () => {
    const now = new Date('2026-12-10T14:00:00.000Z');
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: 102,
        userId: 7,
        type: 'MANAGED_DATABASE',
        invoiceNumber: 'INV-PAYG-NEW',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 5000,
        createdAt: tenDaysAgo,
        details: JSON.stringify({ databaseServiceId: 12, name: 'db-main' }),
      },
    ]);

    mockPrisma.databaseService.findMany.mockResolvedValue([
      {
        id: 12,
        userId: 7,
        name: 'db-main',
        type: 'MARIADB',
        version: '11',
        planName: 'DB-1C1G',
        cpuShares: 1,
        memoryMb: 1024,
        storageGb: 10,
        billingMode: 'PAYG',
        status: 'RUNNING',
        hourlyRate: 28,
        accumulatedCost: 5000,
      },
    ]);

    const result = await rotateServicePaygCycleInvoices({
      cycleMs: PAYG_CRON_CYCLE_MS,
      now,
    });

    expect(result.rotated).toBe(0);
    expect(mockPrisma.invoice.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.databaseService.update).not.toHaveBeenCalled();
    expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
  });

  it('aborts reset and invoice creation if concurrent worker already rotated (updateMany count === 0)', async () => {
    const now = new Date('2026-12-10T14:00:00.000Z');
    const thirtyOneDaysAgo = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);

    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: 103,
        userId: 7,
        type: 'OBJECT_STORAGE',
        invoiceNumber: 'INV-PAYG-RACE',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 10000,
        createdAt: thirtyOneDaysAgo,
        details: JSON.stringify({ objectStorageServiceId: 9, name: 'bucket-1' }),
      },
    ]);

    mockPrisma.objectStorageService.findMany.mockResolvedValue([
      {
        id: 9,
        userId: 7,
        name: 'bucket-1',
        planName: '10GB',
        storageGb: 10,
        billingMode: 'PAYG',
        status: 'RUNNING',
        hourlyRate: 14,
        accumulatedCost: 10000,
      },
    ]);

    mockPrisma.invoice.updateMany.mockResolvedValue({ count: 0 });

    const result = await rotateServicePaygCycleInvoices({
      cycleMs: PAYG_CRON_CYCLE_MS,
      now,
    });

    expect(result.rotated).toBe(0);
    expect(mockPrisma.objectStorageService.update).not.toHaveBeenCalled();
    expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
  });

  it('reconcileUserPaygInvoices preserves rotated PAYG_COMPLETED invoices and never overwrites or deletes them', async () => {
    mockPrisma.databaseService.findMany.mockResolvedValue([
      {
        id: 12,
        userId: 7,
        name: 'db-main',
        type: 'MARIADB',
        version: '11',
        planName: 'DB-1C1G',
        cpuShares: 1,
        memoryMb: 1024,
        storageGb: 10,
        billingMode: 'PAYG',
        status: 'RUNNING',
        accumulatedCost: 56,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
        lastBilledAt: new Date('2026-12-10T14:00:00.000Z'),
      },
    ]);

    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: 202,
        userId: 7,
        type: 'MANAGED_DATABASE',
        invoiceNumber: 'INV-PAYG-MONTH2',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        paymentMethod: 'Account Balance',
        amount: 56,
        createdAt: new Date('2026-12-10T00:00:00.000Z'),
        details: JSON.stringify({ databaseServiceId: 12, name: 'db-main' }),
      },
      {
        id: 201,
        userId: 7,
        type: 'MANAGED_DATABASE',
        invoiceNumber: 'INV-PAYG-MONTH1',
        reference: 'PAYG_COMPLETED',
        status: 'PAID',
        paymentMethod: 'Account Balance',
        amount: 20160,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
        details: JSON.stringify({ databaseServiceId: 12, name: 'db-main' }),
      },
    ]);

    await reconcileUserPaygInvoices(7);

    expect(mockPrisma.invoice.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
    expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
  });

  it('syncs existing PAYG service hourlyRate & monthlyPrice to latest admin Plan prices upon 30-day cycle rotation (including extra storage/bandwidth)', async () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const thirtyOneDaysAgo = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);

    mockPrisma.plan.findMany.mockResolvedValue([
      {
        id: 1,
        service: 'NAT_VPS',
        name: 'Starter NAT',
        price: 15000, // raised from 10.000
        hourlyPrice: 21,
        isActive: true,
        limits: JSON.stringify({
          planCode: 'NAT-1C512M',
          cpuShares: 1,
          memoryMb: 512,
          storageGb: 10,
          bandwidthMbps: 100,
        }),
      },
      {
        id: 2,
        service: 'WHATSAPP_OTP',
        name: 'Starter',
        price: 9000, // raised from 5.000
        hourlyPrice: 13,
        isActive: true,
        limits: JSON.stringify({ planId: 'starter', maxDevices: 1, dailySendLimit: 300 }),
      },
      {
        id: 3,
        service: 'DATABASE',
        name: 'Dedicated 1 vCPU / 1 GB',
        price: 45000, // raised from 30.000
        hourlyPrice: 63,
        isActive: true,
        limits: JSON.stringify({ cpu: '1 vCPU', ram: '1 GB', shared: false, pricePerGb: 5000 }),
      },
    ]);

    mockPrisma.natVpsService.findMany.mockResolvedValue([
      {
        id: 55,
        userId: 7,
        name: 'nat-node-1',
        planName: 'NAT-1C512M',
        osTemplate: 'ubuntu-24.04',
        cpuShares: 1,
        memoryMb: 512,
        storageGb: 15, // +5 GB extra HDD (+20.000)
        bandwidthMbps: 150, // +50 Mbps extra BW (+50.000)
        billingMode: 'PAYG',
        status: 'RUNNING',
        monthlyPrice: 80000,
        hourlyRate: 112,
        accumulatedCost: 80000,
      },
    ]);
    mockPrisma.whatsAppService.findMany.mockResolvedValue([
      {
        id: 88,
        userId: 7,
        name: 'wa-starter',
        planName: 'Starter',
        maxDevices: 1,
        dailySendLimit: 300,
        billingMode: 'PAYG',
        status: 'RUNNING',
        monthlyPrice: 5000,
        hourlyRate: 7,
        accumulatedCost: 5000,
      },
    ]);
    mockPrisma.databaseService.findMany.mockResolvedValue([
      {
        id: 99,
        userId: 7,
        name: 'db-ded',
        type: 'POSTGRES',
        version: '16',
        planName: 'Dedicated 1 vCPU / 1 GB (2 GB)',
        cpuShares: 1,
        memoryMb: 1024,
        storageGb: 2,
        billingMode: 'PAYG',
        status: 'RUNNING',
        monthlyPrice: 40000,
        hourlyRate: 56,
        accumulatedCost: 40000,
      },
      {
        id: 100,
        userId: 7,
        name: 'db-legacy',
        type: 'MYSQL',
        version: '8.0',
        planName: 'Legacy Custom Tier Deleted',
        cpuShares: 2,
        memoryMb: 4096,
        storageGb: 10,
        billingMode: 'PAYG',
        status: 'RUNNING',
        monthlyPrice: 99000,
        hourlyRate: 138,
        accumulatedCost: 99000,
      },
    ]);

    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: 301,
        userId: 7,
        type: 'NAT_VPS',
        invoiceNumber: 'INV-PAYG-NAT',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 80000,
        createdAt: thirtyOneDaysAgo,
        details: JSON.stringify({ natVpsServiceId: 55, name: 'nat-node-1' }),
      },
      {
        id: 302,
        userId: 7,
        type: 'WHATSAPP_OTP',
        invoiceNumber: 'INV-PAYG-WA',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 5000,
        createdAt: thirtyOneDaysAgo,
        details: JSON.stringify({ whatsappServiceId: 88, name: 'wa-starter' }),
      },
      {
        id: 303,
        userId: 7,
        type: 'MANAGED_DATABASE',
        invoiceNumber: 'INV-PAYG-DB-DED',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 40000,
        createdAt: thirtyOneDaysAgo,
        details: JSON.stringify({ databaseServiceId: 99, name: 'db-ded' }),
      },
      {
        id: 304,
        userId: 7,
        type: 'MANAGED_DATABASE',
        invoiceNumber: 'INV-PAYG-DB-LEG',
        reference: 'PAYG_RUNNING',
        status: 'PAID',
        amount: 99000,
        createdAt: thirtyOneDaysAgo,
        details: JSON.stringify({ databaseServiceId: 100, name: 'db-legacy' }),
      },
    ]);

    mockPrisma.invoice.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.natVpsService.update.mockResolvedValue({});
    mockPrisma.whatsAppService.update.mockResolvedValue({});
    mockPrisma.databaseService.update.mockResolvedValue({});
    mockPrisma.invoice.create.mockResolvedValue({});

    const result = await rotateServicePaygCycleInvoices({
      cycleMs: PAYG_CRON_CYCLE_MS,
      now,
    });

    expect(result.rotated).toBe(4);
    // NAT VPS: new base 15.000 + 5*4.000 storage (20.000) + 50Mbps BW (50.000) = 85.000/mo -> ceil(85000/720)=119/hr
    expect(mockPrisma.natVpsService.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: {
        accumulatedCost: 0,
        monthlyPrice: 85000,
        hourlyRate: Math.ceil(85000 / 720),
      },
    });
    // WhatsApp: new Starter 9.000/mo, 13/hr
    expect(mockPrisma.whatsAppService.update).toHaveBeenCalledWith({
      where: { id: 88 },
      data: {
        accumulatedCost: 0,
        monthlyPrice: 9000,
        hourlyRate: 13,
      },
    });
    // Dedicated DB: new 45.000 + 2*5.000 = 55.000/mo -> ceil(55000/720)=77/hr
    expect(mockPrisma.databaseService.update).toHaveBeenCalledWith({
      where: { id: 99 },
      data: {
        accumulatedCost: 0,
        monthlyPrice: 55000,
        hourlyRate: Math.ceil(55000 / 720),
      },
    });
    // Legacy/deleted plan stays completely untouched on rate (only accumulatedCost reset to 0)
    expect(mockPrisma.databaseService.update).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { accumulatedCost: 0 },
    });
  });

  it('syncActiveServicesForUpdatedPlan immediately updates active PAYG services matching edited plan while preserving add-ons & other plans', async () => {
    const updatedNatPlan = {
      id: 1,
      service: 'NAT_VPS',
      name: 'Starter NAT',
      price: 15000,
      hourlyPrice: 21,
      isActive: true,
      limits: JSON.stringify({
        planCode: 'NAT-1C512M',
        cpuShares: 1,
        memoryMb: 512,
        storageGb: 10,
        bandwidthMbps: 100,
      }),
    };

    mockPrisma.plan.findMany.mockResolvedValue([
      updatedNatPlan,
      {
        id: 2,
        service: 'NAT_VPS',
        name: 'Basic NAT',
        price: 20000,
        hourlyPrice: 28,
        isActive: true,
        limits: JSON.stringify({ planCode: 'NAT-1C1G', cpuShares: 1, memoryMb: 1024, storageGb: 20, bandwidthMbps: 100 }),
      },
    ]);

    mockPrisma.natVpsService.findMany.mockResolvedValue([
      {
        id: 55,
        planName: 'NAT-1C512M',
        storageGb: 15, // +5 GB (+20.000)
        bandwidthMbps: 150, // +50 Mbps (+50.000)
        monthlyPrice: 80000,
        hourlyRate: 112,
        billingMode: 'PAYG',
        status: 'RUNNING',
      },
      {
        id: 56,
        planName: 'NAT-1C1G', // different plan — must not be touched when Starter NAT is edited
        storageGb: 20,
        bandwidthMbps: 100,
        monthlyPrice: 20000,
        hourlyRate: 28,
        billingMode: 'PAYG',
        status: 'RUNNING',
      },
    ]);
    mockPrisma.natVpsService.update.mockResolvedValue({});

    const res = await syncActiveServicesForUpdatedPlan(updatedNatPlan);
    expect(res.updatedCount).toBe(1);
    expect(mockPrisma.natVpsService.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.natVpsService.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: {
        monthlyPrice: 85000,
        hourlyRate: Math.ceil(85000 / 720),
      },
    });
  });

  it('syncActiveServicesForUpdatedPlan updates HOURLY CDN subscriptions and skips disabled plans', async () => {
    mockPrisma.subscription.updateMany.mockResolvedValue({ count: 3 });

    const cdnRes = await syncActiveServicesForUpdatedPlan({
      id: 95,
      service: 'CDN',
      name: 'CDN Micro 1 GB',
      price: 8000,
      hourlyPrice: 12,
      limits: JSON.stringify({ storageGB: 1 }),
      isActive: true,
    });
    expect(cdnRes.updatedCount).toBe(3);
    expect(mockPrisma.subscription.updateMany).toHaveBeenCalledWith({
      where: {
        planId: 95,
        cycle: 'HOURLY',
        status: { in: ['ACTIVE', 'PENDING', 'SUSPENDED'] },
        OR: [
          { lockedPrice: { not: 8000 } },
          { lockedHourlyPrice: { not: 12 } },
        ],
      },
      data: {
        lockedPrice: 8000,
        lockedHourlyPrice: 12,
      },
    });

    const inactiveRes = await syncActiveServicesForUpdatedPlan({
      id: 96,
      service: 'NAT_VPS',
      name: 'Archived Plan',
      price: 10000,
      hourlyPrice: 14,
      limits: '{}',
      isActive: false,
    });
    expect(inactiveRes.updatedCount).toBe(0);
  });

  it('syncActiveVpsAndReservedIpsToPricing immediately updates active Cloud VPS KVM (including add-on disks) & Reserved IPs', async () => {
    const oldPricing = {
      vcpu: 100,
      ram: 50,
      disk: 10,
      diskSsd: 20,
      backup: 5,
      addon_disk: 10,
      ipv4: 20,
      ipv6: 5,
      bandwidth: 50,
    };
    const newPricing = {
      vcpu: 120,
      ram: 60,
      disk: 15,
      diskSsd: 25,
      backup: 5,
      addon_disk: 15,
      ipv4: 30,
      ipv6: 8,
      bandwidth: 70,
    };

    // VM: 2 vCPU, 4 GB RAM, 20 GB SSD, 10 GB backup, 150 Mbps BW (1 step), 1 IPv4 assigned + 10 GB addon_disk
    // Old known = 2*100 + 4*50 + 20*20 + 10*5 + 1*50 + 1*20 = 200+200+400+50+50+20 = 920
    // With 10 GB add-on disk @ 10 = 1020
    // New known = 2*120 + 4*60 + 20*25 + 10*5 + 1*70 + 1*30 = 240+240+500+50+70+30 = 1130
    // With 10 GB add-on disk @ 15 = 1130 + 150 = 1280
    mockPrisma.vpsService.findMany.mockResolvedValue([
      {
        id: 11,
        cpuCores: 2,
        ramGb: 4,
        diskGb: 20,
        diskType: 'SSD',
        backupGb: 10,
        bandwidthMbps: 150,
        hourlyRate: 1020,
        stoppedRate: 1020,
        status: 'RUNNING',
        assignedIps: [{ ipPool: { version: 4 } }],
      },
    ]);
    mockPrisma.vpsService.update.mockResolvedValue({});
    mockPrisma.reservedIp.updateMany
      .mockResolvedValueOnce({ count: 4 })
      .mockResolvedValueOnce({ count: 2 });

    const res = await syncActiveVpsAndReservedIpsToPricing(oldPricing, newPricing);
    expect(res.syncedVpsCount).toBe(1);
    expect(res.syncedReservedIpCount).toBe(6);
    expect(mockPrisma.vpsService.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: {
        hourlyRate: 1280,
        stoppedRate: 1280,
      },
    });
  });
});
