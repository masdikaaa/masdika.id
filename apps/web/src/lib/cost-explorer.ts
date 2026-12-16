import { prisma } from '@/lib/prisma';
import { getEffectiveHourlyRate } from '@/lib/vps-billing-rate';
import { sendBudgetGuardAlertEmail } from '@/lib/email';

export type CostServiceCategory =
  | 'vps'
  | 'nat_vps'
  | 'database'
  | 'apps'
  | 'app_platform'
  | 'object_storage'
  | 'file_cdn'
  | 'email_smtp'
  | 'whatsapp_otp'
  | 'network'
  | 'ai_gateway';

export type BudgetScopeCategory = 'ALL' | CostServiceCategory;

export interface CostServiceCatalogItem {
  key: CostServiceCategory;
  label: string;
  group: string;
  color: string;
  description: string;
}

export const COST_SERVICE_CATALOG: CostServiceCatalogItem[] = [
  {
    key: 'vps',
    label: 'Cloud VPS',
    group: 'Compute & IaaS',
    color: '#06b6d4',
    description: 'Proxmox KVM instances, NVMe storage & compute',
  },
  {
    key: 'nat_vps',
    label: 'NAT VPS',
    group: 'Compute & IaaS',
    color: '#0ea5e9',
    description: 'Shared-IP container VPS & port forwarding',
  },
  {
    key: 'database',
    label: 'Managed Database',
    group: 'Platform (PaaS)',
    color: '#3b82f6',
    description: 'PostgreSQL, MySQL, MariaDB, Redis & MongoDB clusters',
  },
  {
    key: 'apps',
    label: 'Managed Apps',
    group: 'Platform (PaaS)',
    color: '#6366f1',
    description: 'One-click applications (n8n, WordPress, OpenClaw, etc.)',
  },
  {
    key: 'app_platform',
    label: 'App Platform',
    group: 'Platform (PaaS)',
    color: '#8b5cf6',
    description: 'GitHub/Docker PaaS deployments & auto-builds',
  },
  {
    key: 'object_storage',
    label: 'Object Storage (S3)',
    group: 'Storage & CDN',
    color: '#10b981',
    description: 'S3-compatible buckets & persistent object storage',
  },
  {
    key: 'file_cdn',
    label: 'File CDN',
    group: 'Storage & CDN',
    color: '#14b8a6',
    description: 'Encrypted CDN spaces & edge file delivery',
  },
  {
    key: 'email_smtp',
    label: 'Email & SMTP',
    group: 'Messaging',
    color: '#f59e0b',
    description: 'Custom domain mailboxes & transactional SMTP relay',
  },
  {
    key: 'whatsapp_otp',
    label: 'WhatsApp OTP',
    group: 'Messaging',
    color: '#22c55e',
    description: 'WhatsApp gateway sessions, OTP & bulk messaging',
  },
  {
    key: 'network',
    label: 'Elastic Static IPs',
    group: 'Networking',
    color: '#ec4899',
    description: 'Dedicated IPv4 reserved addresses',
  },
  {
    key: 'ai_gateway',
    label: 'AI Token Gateway',
    group: 'AI & Automation',
    color: '#a855f7',
    description: 'Pay-per-token LLM API requests across models',
  },
];

export const VALID_BUDGET_CATEGORIES = new Set<BudgetScopeCategory>([
  'ALL',
  ...COST_SERVICE_CATALOG.map((c) => c.key),
]);

export function isValidBudgetCategory(value: string): value is BudgetScopeCategory {
  return VALID_BUDGET_CATEGORIES.has(value as BudgetScopeCategory);
}

export function validateBudgetGuardInput(input: {
  serviceCategory?: unknown;
  monthlyLimitRp?: unknown;
  alertThresholdPct?: unknown;
  enforceHardStop?: unknown;
  isEnabled?: unknown;
}):
  | {
      valid: true;
      data: {
        serviceCategory: BudgetScopeCategory;
        monthlyLimitRp: number;
        alertThresholdPct: number;
        enforceHardStop: boolean;
        isEnabled: boolean;
      };
    }
  | { valid: false; error: string } {
  const category = String(input.serviceCategory ?? '').trim();
  if (!isValidBudgetCategory(category)) {
    return { valid: false, error: 'Invalid service category' };
  }

  const limitNum = Number(input.monthlyLimitRp);
  if (!Number.isFinite(limitNum) || !Number.isInteger(limitNum) || limitNum < 1000 || limitNum > 1_000_000_000) {
    return {
      valid: false,
      error: 'Monthly limit must be an integer between Rp 1,000 and Rp 1,000,000,000',
    };
  }

  const thresholdRaw = input.alertThresholdPct === undefined ? 80 : Number(input.alertThresholdPct);
  if (!Number.isFinite(thresholdRaw) || !Number.isInteger(thresholdRaw) || thresholdRaw < 10 || thresholdRaw > 100) {
    return { valid: false, error: 'Alert threshold must be between 10% and 100%' };
  }

  return {
    valid: true,
    data: {
      serviceCategory: category,
      monthlyLimitRp: limitNum,
      alertThresholdPct: thresholdRaw,
      enforceHardStop: category === 'ai_gateway' ? Boolean(input.enforceHardStop) : false,
      isEnabled: input.isEnabled === undefined ? true : Boolean(input.isEnabled),
    },
  };
}

export function classifyInvoiceCategory(inv: {
  type: string;
  invoiceNumber: string;
  vpsServiceId: number | null;
  subscriptionId: number | null;
  details: string | null;
}): CostServiceCategory | null {
  const typeUpper = (inv.type || '').toUpperCase();
  const invNumUpper = (inv.invoiceNumber || '').toUpperCase();

  // Exclude wallet top-ups, AI credit top-ups, and balance transfers from realized service spend
  if (
    typeUpper === 'TOPUP' ||
    typeUpper === 'AI_TOPUP' ||
    typeUpper === 'AI_CREDIT' ||
    typeUpper === 'WALLET_TRANSFER' ||
    typeUpper === 'TRANSFER' ||
    invNumUpper.startsWith('TOPUP-') ||
    invNumUpper.startsWith('INV-TOPUP') ||
    invNumUpper.startsWith('INV-TRF')
  ) {
    return null;
  }

  let parsed: Record<string, unknown> = {};
  if (inv.details) {
    try {
      const json = JSON.parse(inv.details);
      if (json && typeof json === 'object') {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      // Ignore invalid JSON
    }
  }

  if (parsed.natVpsServiceId || typeUpper.includes('NAT_VPS')) return 'nat_vps';
  if (parsed.databaseServiceId || typeUpper.includes('DATABASE')) return 'database';
  if (parsed.appPlatformServiceId || typeUpper.includes('APP_PLATFORM')) return 'app_platform';
  if (parsed.appServiceId || typeUpper === 'APP' || typeUpper.includes('MANAGED_APP')) return 'apps';
  if (parsed.objectStorageServiceId || typeUpper.includes('OBJECT_STORAGE') || typeUpper === 'S3') return 'object_storage';
  if (parsed.emailServiceId || typeUpper.includes('EMAIL')) return 'email_smtp';
  if (parsed.whatsAppServiceId || parsed.whatsappServiceId || typeUpper.includes('WHATSAPP')) return 'whatsapp_otp';
  if (parsed.reservedIpId || typeUpper.includes('RESERVED_IP') || typeUpper.includes('STATIC_IP')) return 'network';
  if (inv.vpsServiceId || parsed.vpsServiceId || typeUpper.includes('VPS')) return 'vps';
  if (inv.subscriptionId || typeUpper === 'SUBSCRIPTION' || typeUpper.includes('CDN')) return 'file_cdn';

  return null;
}

export interface ServiceCostBreakdownItem {
  key: CostServiceCategory;
  label: string;
  group: string;
  color: string;
  activeCount: number;
  suspendedCount: number;
  hourlyRateRp: number;
  dailyProjectedRp: number;
  monthlyProjectedRp: number;
  mtdSpendRp: number;
  last7dSpendRp: number;
  sharePct: number;
}

export interface DailyCostPoint {
  date: string;
  label: string;
  totalRp: number;
  infraRp: number;
  aiGatewayRp: number;
}

export interface BudgetGuardStatusItem {
  id: number;
  serviceCategory: BudgetScopeCategory;
  serviceLabel: string;
  monthlyLimitRp: number;
  alertThresholdPct: number;
  enforceHardStop: boolean;
  isEnabled: boolean;
  usedRp: number;
  usagePct: number;
  remainingRp: number;
  status: 'OK' | 'WARNING' | 'EXCEEDED';
  updatedAt: string;
}

export interface CostExplorerPayload {
  summary: {
    balanceRp: number;
    aiBalanceRp: number;
    activeHourlyBurnRp: number;
    activeDailyInfraBurnRp: number;
    avgDailyAiBurn7dRp: number;
    avgDailyTotalBurn7dRp: number;
    monthlyProjectedInfraRp: number;
    mtdTotalSpendRp: number;
    last7dTotalSpendRp: number;
    estimatedDaysRemaining: number | null;
    estimatedRunoutDate: string | null;
  };
  breakdown: ServiceCostBreakdownItem[];
  dailyTrend: DailyCostPoint[];
  budgets: BudgetGuardStatusItem[];
}

function startOfUtcMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

function isoDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function calculateUserCostExplorer(userId: number, days = 30): Promise<CostExplorerPayload> {
  const safeDays = days === 7 || days === 14 || days === 30 ? days : 30;
  const now = new Date();
  const monthStart = startOfUtcMonth(now);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
  const trendStart = new Date(now.getTime() - (safeDays - 1) * 86_400_000);
  trendStart.setUTCHours(0, 0, 0, 0);
  const queryStart = monthStart < trendStart ? monthStart : trendStart;

  const [
    user,
    vpsList,
    natVpsList,
    dbList,
    appsList,
    appPlatformList,
    objectStorageList,
    subscriptionList,
    emailList,
    waList,
    reservedIpList,
    aiLogs,
    paidInvoices,
    budgetGuards,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, balance: true, aiBalance: true },
    }),
    prisma.vpsService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true },
    }),
    prisma.natVpsService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.databaseService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.appService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.appPlatformService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.objectStorageService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.subscription.findMany({
      where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
      include: { plan: { select: { hourlyPrice: true, price: true } } },
    }),
    prisma.emailService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.whatsAppService.findMany({
      where: { userId, status: { not: 'TERMINATED' } },
      select: { id: true, status: true, hourlyRate: true, monthlyPrice: true, billingMode: true },
    }),
    prisma.reservedIp.findMany({
      where: { userId },
      select: { id: true, hourlyRate: true },
    }),
    prisma.aiUsageLog.findMany({
      where: { userId, createdAt: { gte: queryStart } },
      select: { costRp: true, createdAt: true },
    }),
    prisma.invoice.findMany({
      where: {
        userId,
        status: 'PAID',
        createdAt: { gte: queryStart },
      },
      select: {
        amount: true,
        type: true,
        invoiceNumber: true,
        vpsServiceId: true,
        subscriptionId: true,
        details: true,
        paidAt: true,
        createdAt: true,
      },
    }),
    prisma.budgetGuard.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  // Initialize accumulator for all 11 service categories
  const stats = new Map<CostServiceCategory, ServiceCostBreakdownItem>();
  for (const item of COST_SERVICE_CATALOG) {
    stats.set(item.key, {
      key: item.key,
      label: item.label,
      group: item.group,
      color: item.color,
      activeCount: 0,
      suspendedCount: 0,
      hourlyRateRp: 0,
      dailyProjectedRp: 0,
      monthlyProjectedRp: 0,
      mtdSpendRp: 0,
      last7dSpendRp: 0,
      sharePct: 0,
    });
  }

  const addServiceList = (
    key: CostServiceCategory,
    rows: Array<{ status?: string; hourlyRate: number; monthlyPrice?: number; billingMode?: string }>
  ) => {
    const bucket = stats.get(key)!;
    for (const row of rows) {
      const st = (row.status || 'ACTIVE').toUpperCase();
      if (st === 'SUSPENDED') {
        bucket.suspendedCount += 1;
        continue;
      }
      if (st === 'RUNNING' || st === 'STOPPED' || st === 'ACTIVE' || st === 'PROVISIONING') {
        bucket.activeCount += 1;
        const rate =
          key === 'vps'
            ? getEffectiveHourlyRate({ status: st, hourlyRate: row.hourlyRate })
            : Math.max(0, row.hourlyRate || 0);
        const effectiveRate = rate > 0 ? rate : row.monthlyPrice ? Math.round(row.monthlyPrice / 720) : 0;
        bucket.hourlyRateRp += effectiveRate;
      }
    }
  };

  addServiceList('vps', vpsList);
  addServiceList('nat_vps', natVpsList);
  addServiceList('database', dbList);
  addServiceList('apps', appsList);
  addServiceList('app_platform', appPlatformList);
  addServiceList('object_storage', objectStorageList);
  addServiceList(
    'file_cdn',
    subscriptionList.map((s) => ({
      status: s.status,
      hourlyRate: s.plan?.hourlyPrice ?? 0,
      monthlyPrice: s.plan?.price ?? 0,
    }))
  );
  addServiceList('email_smtp', emailList);
  addServiceList('whatsapp_otp', waList);
  addServiceList(
    'network',
    reservedIpList.map((ip) => ({
      status: 'ACTIVE',
      hourlyRate: ip.hourlyRate,
      monthlyPrice: ip.hourlyRate * 720,
    }))
  );

  // Daily trend map
  const dailyMap = new Map<string, DailyCostPoint>();
  for (let i = 0; i < safeDays; i++) {
    const d = new Date(trendStart.getTime() + i * 86_400_000);
    const key = isoDateKey(d);
    dailyMap.set(key, {
      date: key,
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      totalRp: 0,
      infraRp: 0,
      aiGatewayRp: 0,
    });
  }

  // AI Gateway usage logs
  let aiMtdRp = 0;
  let ai7dRp = 0;
  for (const log of aiLogs) {
    const cost = Math.max(0, log.costRp || 0);
    if (log.createdAt >= monthStart) aiMtdRp += cost;
    if (log.createdAt >= sevenDaysAgo) ai7dRp += cost;
    const dKey = isoDateKey(log.createdAt);
    const point = dailyMap.get(dKey);
    if (point) {
      point.aiGatewayRp += cost;
      point.totalRp += cost;
    }
  }
  const aiBucket = stats.get('ai_gateway')!;
  aiBucket.mtdSpendRp = aiMtdRp;
  aiBucket.last7dSpendRp = ai7dRp;
  aiBucket.activeCount = aiMtdRp > 0 || (user?.aiBalance ?? 0) > 0 ? 1 : 0;

  // Paid service invoices
  for (const inv of paidInvoices) {
    const category = classifyInvoiceCategory(inv);
    if (!category) continue;
    const amt = Math.max(0, inv.amount || 0);
    const ts = inv.paidAt ?? inv.createdAt;
    const bucket = stats.get(category)!;
    if (ts >= monthStart) bucket.mtdSpendRp += amt;
    if (ts >= sevenDaysAgo) bucket.last7dSpendRp += amt;

    const dKey = isoDateKey(ts);
    const point = dailyMap.get(dKey);
    if (point) {
      point.infraRp += amt;
      point.totalRp += amt;
    }
  }

  let activeHourlyBurnRp = 0;
  let mtdTotalSpendRp = 0;
  let last7dTotalSpendRp = 0;

  for (const bucket of stats.values()) {
    bucket.dailyProjectedRp = bucket.hourlyRateRp * 24;
    bucket.monthlyProjectedRp = bucket.hourlyRateRp * 720;
    activeHourlyBurnRp += bucket.hourlyRateRp;
    mtdTotalSpendRp += bucket.mtdSpendRp;
    last7dTotalSpendRp += bucket.last7dSpendRp;
  }

  const breakdown: ServiceCostBreakdownItem[] = Array.from(stats.values()).map((bucket) => ({
    ...bucket,
    sharePct:
      mtdTotalSpendRp > 0
        ? Number(((bucket.mtdSpendRp / mtdTotalSpendRp) * 100).toFixed(1))
        : activeHourlyBurnRp > 0
          ? Number(((bucket.hourlyRateRp / activeHourlyBurnRp) * 100).toFixed(1))
          : 0,
  }));

  const balanceRp = Math.max(0, user?.balance ?? 0);
  const aiBalanceRp = Math.max(0, user?.aiBalance ?? 0);
  const activeDailyInfraBurnRp = activeHourlyBurnRp * 24;
  const avgDailyAiBurn7dRp = Math.round(ai7dRp / 7);
  const avgDailyTotalBurn7dRp = activeDailyInfraBurnRp + avgDailyAiBurn7dRp;

  const estimatedDaysRemaining =
    avgDailyTotalBurn7dRp > 0 ? Number((balanceRp / avgDailyTotalBurn7dRp).toFixed(1)) : null;
  const estimatedRunoutDate =
    avgDailyTotalBurn7dRp > 0
      ? new Date(now.getTime() + (balanceRp / avgDailyTotalBurn7dRp) * 86_400_000).toISOString()
      : null;

  // Map Budget Guards
  const labelMap = new Map<string, string>(COST_SERVICE_CATALOG.map((c) => [c.key, c.label]));
  const budgets: BudgetGuardStatusItem[] = budgetGuards.map((g) => {
    const usedRp =
      g.serviceCategory === 'ALL'
        ? mtdTotalSpendRp
        : stats.get(g.serviceCategory as CostServiceCategory)?.mtdSpendRp ?? 0;
    const usagePct = g.monthlyLimitRp > 0 ? Number(((usedRp / g.monthlyLimitRp) * 100).toFixed(1)) : 0;
    const status: 'OK' | 'WARNING' | 'EXCEEDED' =
      usagePct >= 100 ? 'EXCEEDED' : usagePct >= g.alertThresholdPct ? 'WARNING' : 'OK';

    return {
      id: g.id,
      serviceCategory: g.serviceCategory as BudgetScopeCategory,
      serviceLabel: g.serviceCategory === 'ALL' ? 'All Cloud Services (Total)' : labelMap.get(g.serviceCategory) || g.serviceCategory,
      monthlyLimitRp: g.monthlyLimitRp,
      alertThresholdPct: g.alertThresholdPct,
      enforceHardStop: g.enforceHardStop,
      isEnabled: g.isEnabled,
      usedRp,
      usagePct,
      remainingRp: Math.max(0, g.monthlyLimitRp - usedRp),
      status,
      updatedAt: g.updatedAt.toISOString(),
    };
  });

  return {
    summary: {
      balanceRp,
      aiBalanceRp,
      activeHourlyBurnRp,
      activeDailyInfraBurnRp,
      avgDailyAiBurn7dRp,
      avgDailyTotalBurn7dRp,
      monthlyProjectedInfraRp: activeHourlyBurnRp * 720,
      mtdTotalSpendRp,
      last7dTotalSpendRp,
      estimatedDaysRemaining,
      estimatedRunoutDate,
    },
    breakdown,
    dailyTrend: Array.from(dailyMap.values()),
    budgets,
  };
}

/**
 * Enforces BudgetGuard hard-stop rules before executing a chargeable action (e.g. AI Gateway request).
 * Returns { allowed: true } immediately if no enabled hard-stop BudgetGuard exists for the category or ALL.
 */
export async function checkBudgetGuardForAction(
  userId: number,
  serviceCategory: CostServiceCategory
): Promise<{
  allowed: boolean;
  reason?: string;
  limitRp?: number;
  usedRp?: number;
  category?: BudgetScopeCategory;
}> {
  const guards = await prisma.budgetGuard.findMany({
    where: {
      userId,
      isEnabled: true,
      enforceHardStop: true,
      serviceCategory: { in: [serviceCategory, 'ALL'] },
    },
  });

  if (guards.length === 0) {
    return { allowed: true };
  }

  const monthStart = startOfUtcMonth(new Date());

  for (const guard of guards) {
    let usedRp = 0;

    if (guard.serviceCategory === 'ai_gateway') {
      const agg = await prisma.aiUsageLog.aggregate({
        where: { userId, createdAt: { gte: monthStart } },
        _sum: { costRp: true },
      });
      usedRp = agg._sum.costRp ?? 0;
    } else {
      const explorer = await calculateUserCostExplorer(userId, 7);
      if (guard.serviceCategory === 'ALL') {
        usedRp = explorer.summary.mtdTotalSpendRp;
      } else {
        usedRp =
          explorer.breakdown.find((b) => b.key === guard.serviceCategory)?.mtdSpendRp ?? 0;
      }
    }

    if (usedRp >= guard.monthlyLimitRp) {
      return {
        allowed: false,
        category: guard.serviceCategory as BudgetScopeCategory,
        limitRp: guard.monthlyLimitRp,
        usedRp,
        reason: `Monthly Budget Guard exceeded for ${guard.serviceCategory} (used Rp ${usedRp.toLocaleString('id-ID')} / limit Rp ${guard.monthlyLimitRp.toLocaleString('id-ID')}).`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Evaluates all enabled BudgetGuard rules across customers and dispatches email alerts
 * when spend crosses alertThresholdPct (or hits 100%), deduplicated per UTC month.
 */
export async function checkAndSendBudgetGuardAlerts(): Promise<{
  checked: number;
  alertsSent: number;
}> {
  const guards = await prisma.budgetGuard.findMany({
    where: { isEnabled: true },
    include: {
      user: { select: { id: true, name: true, email: true, isSuspended: true } },
    },
  });

  if (guards.length === 0) {
    return { checked: 0, alertsSent: 0 };
  }

  const now = new Date();
  const monthStart = startOfUtcMonth(now);
  const byUser = new Map<number, typeof guards>();
  for (const g of guards) {
    if (g.user.isSuspended) continue;
    const list = byUser.get(g.userId) || [];
    list.push(g);
    byUser.set(g.userId, list);
  }

  let alertsSent = 0;

  for (const [userId, userGuards] of byUser.entries()) {
    try {
      const explorer = await calculateUserCostExplorer(userId, 30);
      const statusMap = new Map(explorer.budgets.map((b) => [b.id, b]));
      const userInfo = userGuards[0].user;

      for (const guard of userGuards) {
        const statusItem = statusMap.get(guard.id);
        if (!statusItem) continue;

        if (statusItem.usagePct < guard.alertThresholdPct) continue;

        const alreadyAlertedThisMonth =
          guard.lastAlertSentAt && guard.lastAlertSentAt >= monthStart;
        const escalatedTo100 =
          statusItem.usagePct >= 100 && (guard.lastAlertPct ?? 0) < 100;

        if (alreadyAlertedThisMonth && !escalatedTo100) {
          continue;
        }

        await sendBudgetGuardAlertEmail({
          userId,
          toEmail: userInfo.email,
          userName: userInfo.name,
          serviceLabel: statusItem.serviceLabel,
          monthlyLimitRp: guard.monthlyLimitRp,
          usedRp: statusItem.usedRp,
          usagePct: statusItem.usagePct,
          alertThresholdPct: guard.alertThresholdPct,
          enforceHardStop: guard.enforceHardStop,
        });

        await prisma.budgetGuard.update({
          where: { id: guard.id },
          data: {
            lastAlertSentAt: now,
            lastAlertPct: Math.round(statusItem.usagePct),
          },
        });

        alertsSent += 1;
      }
    } catch (err) {
      console.error(`[budget-guard-alert] user ${userId} failed:`, err);
    }
  }

  return { checked: guards.length, alertsSent };
}
