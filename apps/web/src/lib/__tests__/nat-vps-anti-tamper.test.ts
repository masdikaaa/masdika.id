import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockRequireAuth,
  mockGetClientIp,
  mockCheckRateLimit,
  mockPrisma,
  mockTx,
  mockGetNatVpsClusterConfig,
  mockGetNatVpsLiveClusterCapacity,
  mockCheckNatVpsCapacity,
  mockGetNatVpsUsedK8sNodePorts,
  mockAllocateNatVpsNodePortTx,
  mockDeployNatVps,
  mockApplyNatVpsResources,
  mockGetUserServicesCommitment,
  mockCreateServiceOrderInvoice,
  mockNormalizeVoucherCode,
  mockRedeemVoucherAtomicallyTx,
  mockRecordNatVpsLog,
} = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    user: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    natVpsService: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    natVpsPortForward: {
      create: vi.fn(),
    },
    invoice: {
      create: vi.fn(),
      update: vi.fn(),
    },
    voucherRedemption: {
      create: vi.fn(),
    },
  };

  return {
    mockRequireAuth: vi.fn(),
    mockGetClientIp: vi.fn().mockReturnValue('203.0.113.10'),
    mockCheckRateLimit: vi.fn(),
    mockTx: tx,
    mockPrisma: {
      setting: { findMany: vi.fn() },
      user: { findUnique: vi.fn() },
      natVpsService: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      natVpsSshKey: { findMany: vi.fn() },
      invoice: { update: vi.fn() },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
    mockGetNatVpsClusterConfig: vi.fn(),
    mockGetNatVpsLiveClusterCapacity: vi.fn(),
    mockCheckNatVpsCapacity: vi.fn(),
    mockGetNatVpsUsedK8sNodePorts: vi.fn(),
    mockAllocateNatVpsNodePortTx: vi.fn(),
    mockDeployNatVps: vi.fn(),
    mockApplyNatVpsResources: vi.fn(),
    mockGetUserServicesCommitment: vi.fn(),
    mockCreateServiceOrderInvoice: vi.fn(),
    mockNormalizeVoucherCode: vi.fn((code: unknown) =>
      typeof code === 'string' && code.trim() ? code.trim().toUpperCase() : ''
    ),
    mockRedeemVoucherAtomicallyTx: vi.fn(),
    mockRecordNatVpsLog: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/auth-middleware', () => ({ requireAuth: mockRequireAuth }));
vi.mock('@/lib/get-ip', () => ({ getClientIp: mockGetClientIp }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/billing-commitment', () => ({
  getUserServicesCommitment: mockGetUserServicesCommitment,
}));
vi.mock('@/lib/payg-invoice', () => ({
  createServiceOrderInvoice: mockCreateServiceOrderInvoice,
}));
vi.mock('@/lib/vouchers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/vouchers')>();
  return {
    ...actual,
    normalizeVoucherCode: mockNormalizeVoucherCode,
    redeemVoucherAtomicallyTx: mockRedeemVoucherAtomicallyTx,
  };
});
vi.mock('@/lib/nat-vps-log', () => ({
  recordNatVpsLog: mockRecordNatVpsLog,
}));
vi.mock('@/lib/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/email')>();
  return {
    ...actual,
    sendCustomerPaymentSuccessEmail: vi.fn().mockResolvedValue(undefined),
    sendAdminNewOrderEmail: vi.fn().mockResolvedValue(undefined),
    sendNatVpsCreatedEmail: vi.fn().mockResolvedValue(undefined),
  };
});
vi.mock('@/lib/k8s-nat-vps', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/k8s-nat-vps')>();
  return {
    ...actual,
    getNatVpsClusterConfig: mockGetNatVpsClusterConfig,
    getNatVpsLiveClusterCapacity: mockGetNatVpsLiveClusterCapacity,
    checkNatVpsCapacity: mockCheckNatVpsCapacity,
    getNatVpsUsedK8sNodePorts: mockGetNatVpsUsedK8sNodePorts,
    allocateNatVpsNodePortTx: mockAllocateNatVpsNodePortTx,
    deployNatVps: mockDeployNatVps,
    applyNatVpsResources: mockApplyNatVpsResources,
  };
});

import { POST as createNatVps } from '@/app/api/user/nat-vps/route';
import { POST as mutateNatVps } from '@/app/api/user/nat-vps/[id]/route';

function makeJsonReq(url: string, body: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('NAT VPS Anti-Tamper & Anti-Manipulation Safeguards', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockRequireAuth.mockResolvedValue({
      userId: 42,
      user: {
        id: 42,
        name: 'Test Customer',
        email: 'user@example.com',
        role: 'CUSTOMER',
        balance: 500_000,
        isSuspended: false,
      },
    });
    mockCheckRateLimit.mockResolvedValue(true);

    mockPrisma.setting.findMany.mockResolvedValue([]);
    mockGetNatVpsClusterConfig.mockResolvedValue({
      authMode: 'TOKEN',
      apiServer: 'https://192.168.79.24:6443',
      serviceToken: 'test-token',
      skipTlsVerify: true,
      publicDomain: 'nat.masdika.id',
      publicIp: '202.10.40.24',
      localIp: '192.168.79.24',
      namespace: 'nat-vps',
      storageClass: 'nat-vps-xfs',
      autoCapacity: true,
      maxInstances: 100,
      maxCpu: 32,
      maxRamGb: 64,
      maxDiskGb: 500,
      maxBandwidthMbps: 10000,
    });
    mockGetNatVpsLiveClusterCapacity.mockResolvedValue({
      available: true,
      maxInstances: 100,
      maxCpu: 32,
      maxRamGb: 64,
      maxDiskGb: 500,
      maxAllocatableDiskGb: 400,
      freeDiskGb: 400,
    });
    mockCheckNatVpsCapacity.mockResolvedValue({
      available: true,
      reason: '',
      autoCapacity: true,
      activeInstances: 0,
      maxInstances: 100,
      allocatedCpu: 0,
      maxCpu: 32,
      allocatedRamMb: 0,
      maxRamMb: 65536,
      allocatedDiskGb: 0,
      maxDiskGb: 500,
      availablePorts: 2768,
    });
    mockGetNatVpsUsedK8sNodePorts.mockResolvedValue(new Set());
    mockAllocateNatVpsNodePortTx.mockResolvedValue(30123);
    mockDeployNatVps.mockResolvedValue({
      deploymentName: 'nat-test-1234',
      serviceName: 'nat-test-1234-svc',
      pvcName: 'nat-test-1234-pvc',
      sshPort: 30123,
    });
    mockApplyNatVpsResources.mockResolvedValue(undefined);
    mockCreateServiceOrderInvoice.mockResolvedValue({ id: 999, invoiceNo: 'INV-ORD-999' });

    mockPrisma.user.findUnique.mockResolvedValue({
      id: 42,
      name: 'Test Customer',
      email: 'user@example.com',
      balance: 500_000,
      isSuspended: false,
      role: 'CUSTOMER',
    });
    mockTx.user.findUnique.mockResolvedValue({
      id: 42,
      name: 'Test Customer',
      email: 'user@example.com',
      balance: 500_000,
      isSuspended: false,
    });
    mockTx.user.updateMany.mockResolvedValue({ count: 1 });
    mockTx.natVpsService.create.mockImplementation(async ({ data }: any) => ({
      id: 101,
      ...data,
      publicHost: '202.10.40.24',
      createdAt: new Date(),
    }));
    mockGetUserServicesCommitment.mockResolvedValue({ totalMonthly: 0 });
    mockPrisma.natVpsSshKey.findMany.mockResolvedValue([]);
  });

  describe('POST /api/user/nat-vps (Order Creation)', () => {
    it('rejects unknown or forged planCode with 400 instead of silently falling back', async () => {
      const res = await createNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps', {
          planCode: 'NAT-FREE-HACKED',
          hostname: 'tamper-test',
          osTemplate: 'ubuntu-24.04',
        })
      );

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/invalid.*plan/i);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([-10, -0.5, 100_001, '100001'])(
      'rejects negative or overflow storageGb (%s) with 400',
      async (badStorage) => {
        const res = await createNatVps(
          makeJsonReq('http://localhost/api/user/nat-vps', {
            planCode: 'NAT-1C512M',
            hostname: 'disk-tamper',
            osTemplate: 'ubuntu-24.04',
            storageGb: badStorage,
          })
        );

        expect(res.status).toBe(400);
        expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      }
    );

    it('falls back safely to plan base storageGb when storageGb is 0 or omitted', async () => {
      const res = await createNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps', {
          planCode: 'NAT-1C512M',
          hostname: 'zero-disk-check',
          osTemplate: 'ubuntu-24.04',
          billingMode: 'PAYG',
          storageGb: 0,
        })
      );

      expect(res.status).toBe(200);
      const createdData = mockTx.natVpsService.create.mock.calls[0][0].data;
      expect(createdData.storageGb).toBe(10);
      expect(createdData.monthlyPrice).toBe(10_000);
    });

    it('rejects suspended account orders with 403', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 42,
        name: 'Suspended User',
        email: 'user@example.com',
        balance: 500_000,
        isSuspended: true,
      });

      const res = await createNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps', {
          planCode: 'NAT-1C512M',
          hostname: 'susp-box',
          osTemplate: 'ubuntu-24.04',
        })
      );

      expect(res.status).toBe(403);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('enforces rate limit with 429 on rapid bursts', async () => {
      mockCheckRateLimit.mockResolvedValueOnce(false);

      const res = await createNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps', {
          planCode: 'NAT-1C512M',
          hostname: 'burst-box',
          osTemplate: 'ubuntu-24.04',
        })
      );

      expect(res.status).toBe(429);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('rounds fractional storage up, snaps unaligned bandwidth up, and ignores client price fields', async () => {
      mockTx.natVpsService.create.mockImplementation(async ({ data }: any) => ({
        id: 101,
        ...data,
        publicHost: '202.10.40.24',
        createdAt: new Date(),
      }));

      const monthlyRejected = await createNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps', {
          planCode: 'NAT-1C512M',
          hostname: 'math-check',
          osTemplate: 'ubuntu-24.04',
          billingMode: 'MONTHLY',
        })
      );
      expect(monthlyRejected.status).toBe(400);

      const res = await createNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps', {
          planCode: 'NAT-1C512M',
          hostname: 'math-check',
          osTemplate: 'ubuntu-24.04',
          billingMode: 'PAYG',
          storageGb: 10.1,
          bandwidthMbps: 101,
          monthlyPrice: 1,
          hourlyRate: 1,
          cpuShares: 99,
          memoryMb: 999999,
        })
      );

      expect(res.status).toBe(200);
      expect(mockTx.natVpsService.create).toHaveBeenCalledTimes(1);
      const createdData = mockTx.natVpsService.create.mock.calls[0][0].data;
      // NAT-1C512M base is 10GB @ Rp10,000; 10.1GB -> 11GB (+1GB = +4,000);
      // 101 Mbps -> snaps to 150 Mbps (+50 Mbps = +50,000). Total = Rp 64,000.
      expect(createdData.storageGb).toBe(11);
      expect(createdData.bandwidthMbps).toBe(150);
      expect(createdData.cpuShares).toBe(1);
      expect(createdData.memoryMb).toBe(512);
      expect(createdData.monthlyPrice).toBe(64_000);
    });
  });

  describe('POST /api/user/nat-vps/[id] (Scale / Upgrade Manipulation)', () => {
    const baseRunningVps = {
      id: 77,
      userId: 42,
      name: 'my-nat-77',
      planCode: 'NAT-1C1G',
      planName: 'Basic NAT',
      cpuShares: 1,
      memoryMb: 1024,
      storageGb: 20,
      bandwidthLimitMbps: 100,
      billingMode: 'MONTHLY',
      monthlyPrice: 20_000,
      hourlyRate: 28,
      status: 'RUNNING',
      k8sDeployment: 'nat-my-nat-77',
      k8sService: 'nat-my-nat-77-svc',
      k8sPvc: 'nat-my-nat-77-pvc',
      sshPort: 30222,
      portForwards: [],
      user: { name: 'Test Customer', email: 'user@example.com' },
    };

    beforeEach(() => {
      mockPrisma.natVpsService.findUnique.mockResolvedValue(baseRunningVps);
      mockTx.natVpsService.findUnique.mockResolvedValue(baseRunningVps);
      mockTx.natVpsService.update.mockImplementation(async ({ data }: any) => ({
        ...baseRunningVps,
        ...data,
      }));
    });

    it('rejects downgrades on plan/storage/bandwidth with 400 INVALID_DOWNGRADE', async () => {
      const res = await mutateNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps/77', {
          action: 'scale',
          planCode: 'NAT-1C512M',
          storageGb: 20,
          bandwidthLimitMbps: 100,
        }),
        { params: Promise.resolve({ id: '77' }) }
      );

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/downgrade/i);
      expect(mockTx.natVpsService.update).not.toHaveBeenCalled();
      expect(mockApplyNatVpsResources).not.toHaveBeenCalled();
    });

    it('rejects scale action when account is suspended with 403', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 42,
        isSuspended: true,
        role: 'CUSTOMER',
      });

      const res = await mutateNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps/77', {
          action: 'scale',
          planCode: 'NAT-2C2G',
          storageGb: 30,
          bandwidthLimitMbps: 100,
        }),
        { params: Promise.resolve({ id: '77' }) }
      );

      expect(res.status).toBe(403);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('charges prorated MONTHLY upgrade fee atomically and creates INV-UPG PAID invoice', async () => {
      mockTx.invoice.create.mockResolvedValueOnce({ id: 501, invoiceNo: 'INV-UPG-501' });

      // Upgrade from NAT-1C1G (Rp 20,000) to NAT-2C2G / 30GB (Rp 40,000) => diff Rp 20,000
      const res = await mutateNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps/77', {
          action: 'scale',
          planCode: 'NAT-2C2G',
          storageGb: 30,
          bandwidthLimitMbps: 100,
        }),
        { params: Promise.resolve({ id: '77' }) }
      );

      expect(res.status).toBe(200);
      expect(mockTx.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 42,
            isSuspended: false,
            balance: { gte: 20_000 },
          }),
          data: { balance: { decrement: 20_000 } },
        })
      );
      expect(mockTx.invoice.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: 20_000,
            status: 'PAID',
            invoiceNumber: expect.stringMatching(/^INV-UPG-/),
          }),
        })
      );
      expect(mockApplyNatVpsResources).toHaveBeenCalledTimes(1);
    });

    it('blocks MONTHLY upgrade with 402 when balance cannot cover upgrade price difference', async () => {
      mockTx.user.findUnique.mockResolvedValueOnce({
        id: 42,
        balance: 5_000, // less than Rp 20,000 price difference
        isSuspended: false,
      });

      const res = await mutateNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps/77', {
          action: 'scale',
          planCode: 'NAT-2C2G',
          storageGb: 30,
          bandwidthLimitMbps: 100,
        }),
        { params: Promise.resolve({ id: '77' }) }
      );

      expect(res.status).toBe(402);
      expect(mockTx.natVpsService.update).not.toHaveBeenCalled();
      expect(mockApplyNatVpsResources).not.toHaveBeenCalled();
    });

    it('auto-unsuspends resource-suspended NAT VPS on spec upgrade and applies new specs with zero data loss', async () => {
      const suspendedVps = {
        id: 77,
        userId: 42,
        name: 'mipwn',
        subdomain: 'masdika-mipwn',
        planName: 'NAT-1C512M',
        billingMode: 'PAYG',
        status: 'SUSPENDED',
        suspendReason: 'Auto-suspended (Resource Limit): RAM usage 96.7% (limit 95% for 5+ min). Please upgrade to a higher plan.',
        terminationDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        cpuShares: 1.0,
        memoryMb: 512,
        storageGb: 10,
        bandwidthMbps: 100,
        maxPortForwards: 5,
        maxDomains: 5,
        monthlyPrice: 10_000,
        hourlyRate: 14,
      };
      mockPrisma.natVpsService.findUnique.mockResolvedValueOnce(suspendedVps);
      mockTx.natVpsService.findUnique.mockResolvedValueOnce(suspendedVps);

      const res = await mutateNatVps(
        makeJsonReq('http://localhost/api/user/nat-vps/77', {
          action: 'scale',
          planCode: 'NAT-1C1G',
          storageGb: 20,
          bandwidthLimitMbps: 100,
        }),
        { params: Promise.resolve({ id: '77' }) }
      );

      expect(res.status).toBe(200);
      expect(mockTx.natVpsService.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 77 },
          data: expect.objectContaining({
            planName: 'NAT-1C1G',
            cpuShares: 1.0,
            memoryMb: 1024,
            storageGb: 20,
            suspendReason: null,
            terminationDate: null,
            status: 'PROVISIONING',
          }),
        })
      );
      expect(mockApplyNatVpsResources).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 77,
          cpuShares: 1.0,
          memoryMb: 1024,
          storageGb: 20,
          status: 'RUNNING',
        }),
        expect.anything()
      );
    });
  });
});
