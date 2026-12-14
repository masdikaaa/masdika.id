import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockRequireAuth,
  mockGetClientIp,
  mockCheckRateLimit,
  mockPrisma,
  mockTx,
  mockCheckAppClusterCapacity,
  mockDeployAppService,
  mockResolveAuthoritativeAppPlan,
  mockCheckAppPlatformCapacity,
  mockApplyAppPlatformResources,
  mockTriggerAppPlatformBuild,
  mockGetEmailClusterCapacity,
  mockIsServiceEnabled,
  mockGetCustomerRustFSConfig,
  mockCheckCustomerRustFSHealth,
  mockGetObjectStorageClusterCapacity,
  mockSetCustomerBucketQuota,
  mockHasActiveSubscription,
  mockCreateCustomerCdnBucket,
  mockEnsureDefaultCdnBucket,
  mockGetWaGatewayRuntimeConfig,
  mockAssertCommitment,
  mockGetUserCommitment,
  mockCreateServiceOrderInvoice,
  mockLogClientActivity,
} = vi.hoisted(() => {
  const tx: any = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    user: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    appService: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    appPlatformService: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    emailService: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    objectStorageService: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    subscription: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    invoice: {
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  };

  return {
    mockRequireAuth: vi.fn(),
    mockGetClientIp: vi.fn().mockReturnValue('203.0.113.50'),
    mockCheckRateLimit: vi.fn().mockResolvedValue(true),
    mockTx: tx,
    mockPrisma: {
      setting: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null) },
      user: { findUnique: vi.fn() },
      plan: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
      subscription: { findUnique: vi.fn(), findFirst: vi.fn() },
      appService: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
      appPlatformService: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
      appPlatformDeployment: { findFirst: vi.fn().mockResolvedValue(null) },
      emailService: { findFirst: vi.fn() },
      emailMailbox: { findMany: vi.fn().mockResolvedValue([]) },
      objectStorageService: { findFirst: vi.fn() },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
    mockCheckAppClusterCapacity: vi.fn(),
    mockDeployAppService: vi.fn(),
    mockResolveAuthoritativeAppPlan: vi.fn(),
    mockCheckAppPlatformCapacity: vi.fn(),
    mockApplyAppPlatformResources: vi.fn().mockResolvedValue(undefined),
    mockTriggerAppPlatformBuild: vi.fn(),
    mockGetEmailClusterCapacity: vi.fn(),
    mockIsServiceEnabled: vi.fn().mockResolvedValue(true),
    mockGetCustomerRustFSConfig: vi.fn(),
    mockCheckCustomerRustFSHealth: vi.fn(),
    mockGetObjectStorageClusterCapacity: vi.fn(),
    mockSetCustomerBucketQuota: vi.fn().mockResolvedValue(undefined),
    mockHasActiveSubscription: vi.fn(),
    mockCreateCustomerCdnBucket: vi.fn(),
    mockEnsureDefaultCdnBucket: vi.fn(),
    mockGetWaGatewayRuntimeConfig: vi.fn(),
    mockAssertCommitment: vi.fn(),
    mockGetUserCommitment: vi.fn(),
    mockCreateServiceOrderInvoice: vi.fn().mockResolvedValue({ id: 888, invoiceNumber: 'INV-ORD-888' }),
    mockLogClientActivity: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/auth-middleware', () => ({ requireAuth: mockRequireAuth }));
vi.mock('@/lib/get-ip', () => ({ getClientIp: mockGetClientIp }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/billing-commitment', () => ({
  assertSufficientCommitmentBalance: mockAssertCommitment,
  getUserServicesCommitment: mockGetUserCommitment,
}));
vi.mock('@/lib/payg-invoice', () => ({
  createServiceOrderInvoice: mockCreateServiceOrderInvoice,
}));
vi.mock('@/lib/activity-log', () => ({
  logClientActivity: mockLogClientActivity,
}));
vi.mock('@/lib/service-availability', () => ({
  isServiceEnabled: mockIsServiceEnabled,
}));
vi.mock('@/lib/k8s-app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/k8s-app')>();
  return {
    ...actual,
    checkAppClusterCapacity: mockCheckAppClusterCapacity,
    deployAppService: mockDeployAppService,
    allocateAppPort: vi.fn().mockResolvedValue(30500),
    releaseReservedAppPort: vi.fn(),
    getAppServiceClusterIp: vi.fn().mockResolvedValue('202.10.40.24'),
  };
});
vi.mock('@/lib/app-catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/app-catalog')>();
  return {
    ...actual,
    resolveAuthoritativeAppPlan: mockResolveAuthoritativeAppPlan,
  };
});
vi.mock('@/lib/k8s-app-platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/k8s-app-platform')>();
  return {
    ...actual,
    checkAppPlatformCapacity: mockCheckAppPlatformCapacity,
    applyAppPlatformResources: mockApplyAppPlatformResources,
    triggerAppPlatformBuild: mockTriggerAppPlatformBuild,
    trackAppPlatformBuildAsync: vi.fn().mockResolvedValue(undefined),
    allocateAppPlatformPort: vi.fn().mockResolvedValue(30600),
    releaseReservedAppPlatformPort: vi.fn(),
  };
});
vi.mock('@/lib/kumo-mail', () => ({
  getEmailClusterCapacity: mockGetEmailClusterCapacity,
  provisionMailboxOnNode: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/customer-rustfs', () => ({
  getCustomerRustFSConfig: mockGetCustomerRustFSConfig,
  checkCustomerRustFSHealth: mockCheckCustomerRustFSHealth,
  getObjectStorageClusterCapacity: mockGetObjectStorageClusterCapacity,
  getCustomerBucketUsage: vi.fn().mockResolvedValue({ bytes: 0, count: 0 }),
  setCustomerBucketQuota: mockSetCustomerBucketQuota,
  terminateObjectStorageInfrastructure: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/subscription', () => ({
  hasActiveSubscription: mockHasActiveSubscription,
  getSubscriptionInfo: vi.fn(),
  getSuspendedSubscription: vi.fn(),
}));
vi.mock('@/lib/cdn-bucket', () => ({
  ensureDefaultCdnBucket: mockEnsureDefaultCdnBucket,
  createCustomerCdnBucket: mockCreateCustomerCdnBucket,
  deleteCustomerCdnBucket: vi.fn(),
  resolveCustomerCdnBucket: vi.fn(),
}));
vi.mock('@/lib/wa-gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wa-gateway')>();
  return {
    ...actual,
    getWaGatewayRuntimeConfig: mockGetWaGatewayRuntimeConfig,
  };
});
vi.mock('@/lib/email', () => ({
  sendCustomerPaymentSuccessEmail: vi.fn().mockResolvedValue(undefined),
  sendAdminNewOrderEmail: vi.fn().mockResolvedValue(undefined),
  sendCustomerInvoiceEmail: vi.fn().mockResolvedValue(undefined),
  sendTerminationEmail: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/vouchers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/vouchers')>();
  return {
    ...actual,
    normalizeVoucherCode: vi.fn(() => ''),
  };
});

import { POST as createManagedApp } from '@/app/api/user/apps/route';
import { POST as upgradeEmail } from '@/app/api/user/email/[id]/upgrade/route';
import { POST as createObjectStorage } from '@/app/api/user/object-storage/route';
import { PATCH as resizeObjectStorage } from '@/app/api/user/object-storage/[id]/route';
import { POST as cdnAction } from '@/app/api/user/cdn/route';
import { POST as checkoutOrder } from '@/app/api/user/checkout/route';
import { POST as createAppPlatform } from '@/app/api/user/app-platform/route';
import { POST as upgradeAppPlatform } from '@/app/api/user/app-platform/[id]/upgrade/route';
import { POST as createWaGateway } from '@/app/api/user/whatsapp/route';

function reqJson(url: string, body: unknown, method: 'POST' | 'PATCH' = 'POST') {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('All Other Services Anti-Tamper & Anti-Manipulation Safeguards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      userId: 42,
      user: { id: 42, name: 'Test User', email: 'user@example.com', role: 'USER', balance: 500_000, isSuspended: false },
    });
    mockCheckRateLimit.mockResolvedValue(true);
    mockIsServiceEnabled.mockResolvedValue(true);
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 42,
      name: 'Test User',
      email: 'user@example.com',
      role: 'USER',
      balance: 500_000,
      isSuspended: false,
    });
    mockTx.user.findUnique.mockResolvedValue({
      id: 42,
      balance: 500_000,
      isSuspended: false,
      role: 'USER',
      email: 'user@example.com',
      name: 'Test User',
    });
    mockTx.user.updateMany.mockResolvedValue({ count: 1 });
    mockTx.invoice.create.mockResolvedValue({ id: 777 });
    mockGetUserCommitment.mockResolvedValue({ totalMonthly: 0 });
    mockAssertCommitment.mockImplementation(async ({ newServiceMonthly }: any) => ({
      requiredBalance: newServiceMonthly,
    }));
  });

  it('Managed Apps POST: rejects MONTHLY billing and deploys PAYG without lump-sum upfront charge', async () => {
    const monthlyRes = await createManagedApp(
      reqJson('http://localhost/api/user/apps', {
        name: 'my-n8n',
        appType: 'n8n',
        planCode: '1C2G',
        billingMode: 'MONTHLY',
      })
    );
    expect(monthlyRes.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();

    mockCheckAppClusterCapacity.mockResolvedValue({ available: true });
    mockResolveAuthoritativeAppPlan.mockResolvedValue({
      planCode: '1C2G',
      cpuShares: 1,
      memoryMb: 2048,
      storageGb: 10,
      monthlyPrice: 120_000,
      hourlyPrice: 167,
    });
    mockTx.appService.findUnique.mockResolvedValue(null);
    mockTx.appPlatformService.findUnique.mockResolvedValue(null);
    mockTx.appService.create.mockImplementation(async ({ data }: any) => ({ id: 15, ...data }));
    mockDeployAppService.mockResolvedValue({ deploymentName: 'app-n8n', serviceName: 'app-n8n', pvcName: 'pvc-n8n', k8sIngress: 'ing' });
    mockPrisma.appService.update.mockImplementation(async ({ data }: any) => ({ id: 15, ...data }));

    const res = await createManagedApp(
      reqJson('http://localhost/api/user/apps', {
        name: 'my-n8n',
        appType: 'n8n',
        planCode: '1C2G',
      })
    );

    expect(res.status).toBe(200);
    expect(mockTx.appService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billingMode: 'PAYG',
        }),
      })
    );
  });

  it('Email Upgrade POST: rejects downgrades and charges MONTHLY difference with INV-UPG invoice', async () => {
    mockPrisma.emailService.findFirst.mockResolvedValue({
      id: 12,
      userId: 42,
      name: 'mail-12',
      planName: 'Mail Starter 5 GB',
      storageGb: 5,
      monthlyPrice: 25_000,
      hourlyRate: 35,
      billingMode: 'MONTHLY',
      status: 'RUNNING',
    });
    mockGetEmailClusterCapacity.mockResolvedValue({ available: true, freeGb: 100 });

    // Downgrade Mail Starter 5 GB (5 GB, Rp 25k) -> Mail Nano 500 MB (1 GB, Rp 7.5k) must fail with 400
    const downRes = await upgradeEmail(
      reqJson('http://localhost/api/user/email/12/upgrade', { planName: 'Mail Nano 500 MB' }),
      { params: Promise.resolve({ id: '12' }) }
    );
    expect(downRes.status).toBe(400);

    // Upgrade Mail Starter 5 GB (Rp 25k) -> Mail Growth 15 GB (Rp 50k) => charges Rp 25k atomically
    mockTx.emailService.findUnique.mockResolvedValue({
      id: 12,
      userId: 42,
      name: 'mail-12',
      planName: 'Mail Starter 5 GB',
      storageGb: 5,
      monthlyPrice: 25_000,
      hourlyRate: 35,
      billingMode: 'MONTHLY',
      status: 'RUNNING',
    });
    mockTx.emailService.update.mockImplementation(async ({ data }: any) => ({ id: 12, ...data }));

    const upgRes = await upgradeEmail(
      reqJson('http://localhost/api/user/email/12/upgrade', { planName: 'Mail Growth 15 GB' }),
      { params: Promise.resolve({ id: '12' }) }
    );
    expect(upgRes.status).toBe(200);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { balance: { decrement: 25_000 } },
      })
    );
    expect(mockTx.invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 25_000,
          status: 'PAID',
          invoiceNumber: expect.stringMatching(/^INV-UPG-/),
        }),
      })
    );
  });

  it('Object Storage POST & PATCH: blocks float/unmatched-plan bypass and debits MONTHLY resize diff', async () => {
    mockGetCustomerRustFSConfig.mockResolvedValue({ objectStorageEnabled: true, ratePerGbMonthly: 2000 });
    mockCheckCustomerRustFSHealth.mockResolvedValue({ available: true });
    mockGetObjectStorageClusterCapacity.mockResolvedValue({ available: true, freeGb: 500 });
    mockPrisma.plan.findMany.mockResolvedValue([
      { id: 1, name: 'S3 10 GB', price: 20_000, hourlyPrice: 28, limits: JSON.stringify({ storageGb: 10 }) },
      { id: 2, name: 'S3 50 GB', price: 80_000, hourlyPrice: 110, limits: JSON.stringify({ storageGb: 50 }) },
    ]);

    // Float bypass blocked
    const floatRes = await createObjectStorage(
      reqJson('http://localhost/api/user/object-storage', {
        name: 's3-box',
        storageGb: '10.9',
        billingMode: 'PAYG',
      })
    );
    expect(floatRes.status).toBe(400);

    // Unmatched size arbitrage blocked when DB plans exist
    const arbRes = await createObjectStorage(
      reqJson('http://localhost/api/user/object-storage', {
        name: 's3-box',
        storageGb: 2,
        billingMode: 'PAYG',
      })
    );
    expect(arbRes.status).toBe(400);

    // PATCH MONTHLY resize 10 GB (Rp 20k) -> 50 GB (Rp 80k) charges Rp 60k + INV-UPG
    const svc = {
      id: 9,
      userId: 42,
      name: 's3-box',
      planName: 'S3 10 GB',
      storageGb: 10,
      monthlyPrice: 20_000,
      hourlyRate: 28,
      billingMode: 'MONTHLY',
      status: 'RUNNING',
      buckets: [],
      _count: { buckets: 1, accessKeys: 1 },
    };
    mockPrisma.objectStorageService.findFirst.mockResolvedValue(svc);
    mockTx.objectStorageService.findFirst.mockResolvedValue(svc);
    mockTx.objectStorageService.update.mockImplementation(async ({ data }: any) => ({ ...svc, ...data }));

    const resizeRes = await resizeObjectStorage(
      reqJson('http://localhost/api/user/object-storage/9', { storageGb: 50 }, 'PATCH'),
      { params: Promise.resolve({ id: '9' }) }
    );
    expect(resizeRes.status).toBe(200);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { balance: { decrement: 60_000 } },
      })
    );
    expect(mockTx.invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 60_000,
          status: 'PAID',
          invoiceNumber: expect.stringMatching(/^INV-UPG-/),
        }),
      })
    );
  });

  it('File CDN POST: blocks cross-tenant IDOR when subscriptionId does not belong to user', async () => {
    mockHasActiveSubscription.mockResolvedValue(true);
    mockPrisma.subscription.findFirst.mockResolvedValue(null); // foreign subscriptionId

    const res = await cdnAction(
      reqJson('http://localhost/api/user/cdn', {
        action: 'createBucket',
        bucketName: 'attacker-bucket',
        subscriptionId: 9999,
      })
    );

    expect(res.status).toBe(403);
    expect(mockEnsureDefaultCdnBucket).not.toHaveBeenCalled();
    expect(mockCreateCustomerCdnBucket).not.toHaveBeenCalled();
  });

  it('Checkout POST: rejects identical-plan reset and cross-service upgrade tricks', async () => {
    mockPrisma.plan.findUnique.mockResolvedValue({
      id: 10,
      service: 'CDN',
      name: 'CDN 10GB',
      price: 25_000,
      hourlyPrice: 35,
      isActive: true,
      limits: '{}',
    });
    mockPrisma.subscription.findUnique.mockResolvedValue({
      id: 50,
      userId: 42,
      planId: 10,
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 86400_000),
      plan: { id: 10, service: 'CDN', name: 'CDN 10GB', price: 25_000 },
    });

    const samePlanRes = await checkoutOrder(
      reqJson('http://localhost/api/user/checkout', {
        planId: 10,
        paymentMethodCode: 'BALANCE',
        upgradeSubscriptionId: 50,
      })
    );
    expect(samePlanRes.status).toBe(400);

    // Cross-service swap (DATABASE -> CDN) blocked
    mockPrisma.subscription.findUnique.mockResolvedValueOnce({
      id: 51,
      userId: 42,
      planId: 99,
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 86400_000),
      plan: { id: 99, service: 'DATABASE', name: 'Database Basic', price: 10_000 },
    });
    const crossRes = await checkoutOrder(
      reqJson('http://localhost/api/user/checkout', {
        planId: 10,
        paymentMethodCode: 'BALANCE',
        upgradeSubscriptionId: 51,
      })
    );
    expect(crossRes.status).toBe(400);
  });

  it('App Platform POST & Upgrade POST: rejects unknown planCode, blocks downgrade, and charges MONTHLY upgrade diff', async () => {
    const unknownRes = await createAppPlatform(
      reqJson('http://localhost/api/user/app-platform', {
        name: 'my-node-app',
        gitUrl: 'https://github.com/masdikaaa/demo.git',
        planCode: 'FAKE-FREE-PLAN',
        buildType: 'DOCKERFILE',
      })
    );
    expect(unknownRes.status).toBe(400);

    const appSvc = {
      id: 33,
      userId: 42,
      name: 'my-node-app',
      subdomain: 'my-node-app',
      planName: '1C2G',
      cpuShares: 1.0,
      memoryMb: 2048,
      storageGb: 10,
      monthlyPrice: 65_000,
      hourlyRate: 91,
      billingMode: 'MONTHLY',
      status: 'RUNNING',
    };
    mockPrisma.appPlatformService.findFirst.mockResolvedValue(appSvc);
    mockTx.appPlatformService.findUnique.mockResolvedValue(appSvc);
    mockTx.appPlatformService.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.appPlatformService.update.mockImplementation(async ({ data }: any) => ({ ...appSvc, ...data }));
    mockCheckAppPlatformCapacity.mockResolvedValue({ available: true });

    // Downgrade 1C2G -> 1C1G rejected
    const downRes = await upgradeAppPlatform(
      reqJson('http://localhost/api/user/app-platform/33/upgrade', { planCode: '1C1G' }),
      { params: Promise.resolve({ id: '33' }) }
    );
    expect(downRes.status).toBe(400);

    // Upgrade 1C2G (Rp 65k) -> 2C4G (Rp 75k) => charges Rp 10k atomically
    const upgRes = await upgradeAppPlatform(
      reqJson('http://localhost/api/user/app-platform/33/upgrade', { planCode: '2C4G' }),
      { params: Promise.resolve({ id: '33' }) }
    );
    expect(upgRes.status).toBe(200);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { balance: { decrement: 10_000 } },
      })
    );
    expect(mockTx.invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 10_000,
          status: 'PAID',
          invoiceNumber: expect.stringMatching(/^INV-UPG-/),
        }),
      })
    );
  });

  it('WhatsApp Gateway POST: rejects unknown plan instead of falling back to wa-nano', async () => {
    mockGetWaGatewayRuntimeConfig.mockResolvedValue({ enabled: true, configured: true });

    const res = await createWaGateway(
      reqJson('http://localhost/api/user/whatsapp', {
        name: 'wa-bot',
        planId: 'wa-unlimited-hacked',
        billingMode: 'PAYG',
      })
    );

    expect(res.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});
