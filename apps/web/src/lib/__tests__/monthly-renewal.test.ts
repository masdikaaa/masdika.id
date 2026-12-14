import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockPrisma,
  mockTx,
  mockScaleNatVps,
  mockRecordNatVpsLog,
  mockSendPaymentEmail,
  mockSendSuspendEmail,
  mockSendAdminSuspendEmail,
  mockSendReactivatedEmail,
  mockSendAdminReactivatedEmail,
} = vi.hoisted(() => {
  const emptyDelegate = () => ({
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  });

  const tx: any = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    user: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    invoice: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 900 }),
      update: vi.fn().mockResolvedValue({ id: 900 }),
    },
    databaseService: emptyDelegate(),
    appService: emptyDelegate(),
    appPlatformService: emptyDelegate(),
    objectStorageService: emptyDelegate(),
    emailService: emptyDelegate(),
    whatsAppService: emptyDelegate(),
    natVpsService: emptyDelegate(),
  };

  return {
    mockTx: tx,
    mockPrisma: {
      databaseService: emptyDelegate(),
      appService: emptyDelegate(),
      appPlatformService: emptyDelegate(),
      objectStorageService: emptyDelegate(),
      emailService: emptyDelegate(),
      whatsAppService: emptyDelegate(),
      natVpsService: emptyDelegate(),
      emailMailbox: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
      whatsAppSession: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
    mockScaleNatVps: vi.fn().mockResolvedValue(undefined),
    mockRecordNatVpsLog: vi.fn().mockResolvedValue(undefined),
    mockSendPaymentEmail: vi.fn().mockResolvedValue(undefined),
    mockSendSuspendEmail: vi.fn().mockResolvedValue(undefined),
    mockSendAdminSuspendEmail: vi.fn().mockResolvedValue(undefined),
    mockSendReactivatedEmail: vi.fn().mockResolvedValue(undefined),
    mockSendAdminReactivatedEmail: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/encryption', () => ({
  decryptDeterministic: (v: string) => v,
}));
vi.mock('@/lib/k8s-nat-vps', () => ({
  scaleNatVpsDeployment: mockScaleNatVps,
}));
vi.mock('@/lib/nat-vps-log', () => ({
  recordNatVpsLog: mockRecordNatVpsLog,
}));
vi.mock('@/lib/email', () => ({
  sendCustomerPaymentSuccessEmail: mockSendPaymentEmail,
  sendAppSuspendedGracePeriodEmail: mockSendSuspendEmail,
  sendDatabaseSuspendedGracePeriodEmail: vi.fn().mockResolvedValue(undefined),
  sendPaygSuspendedEmail: vi.fn().mockResolvedValue(undefined),
  sendAdminServiceSuspendedEmail: mockSendAdminSuspendEmail,
  sendReactivatedEmail: mockSendReactivatedEmail,
  sendAdminServiceReactivatedEmail: mockSendAdminReactivatedEmail,
}));

import { processMonthlyServiceRenewals, MONTHLY_CYCLE_MS } from '../monthly-service-renewal';
import { attemptAutoUnsuspendNatVps } from '../auto-unsuspend';

describe('30-Day MONTHLY Service Renewal & Auto-Unsuspend Integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.natVpsService.findMany.mockResolvedValue([]);
    mockPrisma.databaseService.findMany.mockResolvedValue([]);
    mockPrisma.appService.findMany.mockResolvedValue([]);
    mockPrisma.appPlatformService.findMany.mockResolvedValue([]);
    mockPrisma.objectStorageService.findMany.mockResolvedValue([]);
    mockPrisma.emailService.findMany.mockResolvedValue([]);
    mockPrisma.whatsAppService.findMany.mockResolvedValue([]);
    mockTx.user.updateMany.mockResolvedValue({ count: 1 });
    mockTx.natVpsService.updateMany.mockResolvedValue({ count: 1 });
  });

  it('skips active MONTHLY services still inside their paid 30-day cycle', async () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const activeNat = {
      id: 10,
      userId: 42,
      name: 'nat-masdika',
      osTemplate: 'ubuntu-24.04',
      planName: 'NAT-1C512M',
      billingMode: 'MONTHLY',
      monthlyPrice: 10_000,
      hourlyRate: 14,
      status: 'RUNNING',
      createdAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      lastBilledAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      terminationDate: new Date(now.getTime() + 25 * 24 * 60 * 60 * 1000),
      user: { email: 'user@example.com', name: 'Customer' },
    };
    mockPrisma.natVpsService.findMany.mockResolvedValueOnce([activeNat]);

    const res = await processMonthlyServiceRenewals(now);
    expect(res).toEqual({ renewed: 0, suspended: 0, invoicesGenerated: 0 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('transitions due legacy MONTHLY service cleanly to PAYG after 30 days, charging only 1x hourlyRate (not monthlyPrice)', async () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const dueNat = {
      id: 11,
      userId: 42,
      name: 'nat-expired',
      osTemplate: 'ubuntu-24.04',
      planName: 'NAT-2C2G',
      cpuShares: 2,
      memoryMb: 2048,
      storageGb: 30,
      bandwidthMbps: 100,
      billingMode: 'MONTHLY',
      monthlyPrice: 40_000,
      hourlyRate: 56,
      status: 'RUNNING',
      createdAt: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000),
      lastBilledAt: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000),
      terminationDate: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
      user: { email: 'user@example.com', name: 'Customer' },
    };
    mockPrisma.natVpsService.findMany.mockResolvedValueOnce([dueNat]);
    mockTx.natVpsService.findUnique.mockResolvedValueOnce(dueNat);

    const res = await processMonthlyServiceRenewals(now);
    expect(res).toEqual({ renewed: 1, suspended: 0, invoicesGenerated: 1 });
    expect(mockTx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 42, balance: { gte: 56 } },
      data: { balance: { decrement: 56 } },
    });
    expect(mockTx.natVpsService.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          billingMode: 'PAYG',
          lastBilledAt: now,
          terminationDate: null,
          accumulatedCost: { increment: 56 },
        },
      })
    );
    expect(mockTx.invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 56,
          status: 'PAID',
          reference: 'PAYG_RUNNING',
          invoiceNumber: expect.stringMatching(/^INV-PAYG-/),
        }),
      })
    );
  });

  it('suspends due legacy MONTHLY service with 3-day grace, switches it to PAYG, and stops pod when balance < hourlyRate', async () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const dueNat = {
      id: 12,
      userId: 42,
      name: 'nat-broke',
      osTemplate: 'debian-12',
      planName: 'NAT-1C1G',
      billingMode: 'MONTHLY',
      monthlyPrice: 20_000,
      hourlyRate: 28,
      status: 'RUNNING',
      createdAt: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000),
      lastBilledAt: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000),
      terminationDate: new Date(now.getTime() - 1000),
      user: { email: 'user@example.com', name: 'Customer' },
    };
    mockPrisma.natVpsService.findMany.mockResolvedValueOnce([dueNat]);
    mockTx.natVpsService.findUnique.mockResolvedValueOnce(dueNat);
    mockTx.user.updateMany.mockResolvedValueOnce({ count: 0 });

    const res = await processMonthlyServiceRenewals(now);
    expect(res).toEqual({ renewed: 0, suspended: 1, invoicesGenerated: 0 });
    expect(mockTx.natVpsService.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: expect.objectContaining({
        billingMode: 'PAYG',
        status: 'SUSPENDED',
        suspendReason: 'Insufficient balance for Pay-As-You-Go hourly billing.',
      }),
    });
    expect(mockScaleNatVps).toHaveBeenCalledWith(dueNat, 0);
  });

  it('requires full monthlyPrice (not hourlyRate) to auto-unsuspend a billing-suspended MONTHLY NAT VPS', async () => {
    const suspendedMonthlyNat = {
      id: 15,
      userId: 42,
      name: 'nat-monthly-susp',
      osTemplate: 'ubuntu-24.04',
      planName: 'NAT-2C2G',
      storageGb: 30,
      billingMode: 'MONTHLY',
      monthlyPrice: 40_000,
      hourlyRate: 56,
      status: 'SUSPENDED',
      suspendReason: 'Insufficient balance for monthly renewal billing.',
      user: { email: 'user@example.com', name: 'Customer', balance: 500 },
    };
    mockPrisma.natVpsService.findUnique.mockResolvedValueOnce(suspendedMonthlyNat);

    // Balance Rp 500 > hourlyRate (56) MUST still fail because monthlyPrice is Rp 40,000!
    const shortRes = await attemptAutoUnsuspendNatVps(15);
    expect(shortRes.unsuspended).toBe(false);
    expect(shortRes.reason).toBe('INSUFFICIENT_BALANCE');

    // When topped up to Rp 50,000, charges Rp 40,000 and sets 30-day terminationDate + INV-REN invoice
    mockPrisma.natVpsService.findUnique.mockResolvedValueOnce({
      ...suspendedMonthlyNat,
      user: { email: 'user@example.com', name: 'Customer', balance: 50_000 },
    });
    const okRes = await attemptAutoUnsuspendNatVps(15);
    expect(okRes.unsuspended).toBe(true);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 42, balance: { gte: 40_000 } },
      data: { balance: { decrement: 40_000 } },
    });
    expect(mockTx.invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 40_000,
          reference: 'MONTHLY_PAID',
          invoiceNumber: expect.stringMatching(/^INV-REN-/),
        }),
      })
    );
  });
});
