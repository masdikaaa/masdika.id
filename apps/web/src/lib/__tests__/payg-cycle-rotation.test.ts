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
  subscription: { findMany: vi.fn() },
  reservedIp: { findMany: vi.fn() },
  databaseService: { findMany: vi.fn(), update: vi.fn() },
  appService: { findMany: vi.fn(), update: vi.fn() },
  appPlatformService: { findMany: vi.fn(), update: vi.fn() },
  objectStorageService: { findMany: vi.fn(), update: vi.fn() },
  emailService: { findMany: vi.fn(), update: vi.fn() },
  whatsAppService: { findMany: vi.fn(), update: vi.fn() },
  natVpsService: { findMany: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { rotateServicePaygCycleInvoices, PAYG_CRON_CYCLE_MS } from '../payg-cycle-heal';
import { reconcileUserPaygInvoices } from '../payg-invoice';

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
});
