import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { COST_SERVICE_CATALOG, calculateUserCostExplorer } from '@/lib/cost-explorer';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const [guards, topAiUsers] = await Promise.all([
    prisma.budgetGuard.findMany({
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    }),
    prisma.aiUsageLog.groupBy({
      by: ['userId'],
      where: {
        createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
      },
      _sum: { costRp: true },
      orderBy: { _sum: { costRp: 'desc' } },
      take: 15,
    }),
  ]);

  const uniqueUserIds = Array.from(
    new Set([...guards.map((g) => g.userId), ...topAiUsers.map((u) => u.userId)])
  );

  // Compute live cost explorer summary for active FinOps users
  const userExplorers = new Map<number, Awaited<ReturnType<typeof calculateUserCostExplorer>>>();
  await Promise.all(
    uniqueUserIds.slice(0, 25).map(async (uid) => {
      try {
        userExplorers.set(uid, await calculateUserCostExplorer(uid, 30));
      } catch {
        // Ignore per-user error
      }
    })
  );

  const labelMap = new Map<string, string>(COST_SERVICE_CATALOG.map((c) => [c.key, c.label]));

  const formattedGuards = guards.map((g) => {
    const exp = userExplorers.get(g.userId);
    const matched = exp?.budgets.find((b) => b.id === g.id);
    return {
      id: g.id,
      userId: g.userId,
      userName: decryptDeterministic(g.user.name) || g.user.name || `User #${g.userId}`,
      userEmail: decryptDeterministic(g.user.email) || g.user.email || '',
      userBalanceRp: g.user.balance,
      serviceCategory: g.serviceCategory,
      serviceLabel:
        g.serviceCategory === 'ALL'
          ? 'All Cloud Services (Total)'
          : labelMap.get(g.serviceCategory) || g.serviceCategory,
      monthlyLimitRp: g.monthlyLimitRp,
      alertThresholdPct: g.alertThresholdPct,
      enforceHardStop: g.enforceHardStop,
      isEnabled: g.isEnabled,
      usedRp: matched?.usedRp ?? 0,
      usagePct: matched?.usagePct ?? 0,
      status: matched?.status ?? 'OK',
      updatedAt: g.updatedAt.toISOString(),
    };
  });

  const usersMetadata = await prisma.user.findMany({
    where: { id: { in: uniqueUserIds } },
    select: { id: true, name: true, email: true, balance: true },
  });
  const userMetaMap = new Map(usersMetadata.map((u) => [u.id, u]));

  const customerSummaries = Array.from(userExplorers.entries())
    .map(([uid, exp]) => {
      const meta = userMetaMap.get(uid);
      return {
        userId: uid,
        name: meta ? decryptDeterministic(meta.name) || meta.name || `User #${uid}` : `User #${uid}`,
        email: meta ? decryptDeterministic(meta.email) || meta.email || '' : '',
        balanceRp: exp.summary.balanceRp,
        activeHourlyBurnRp: exp.summary.activeHourlyBurnRp,
        avgDailyTotalBurn7dRp: exp.summary.avgDailyTotalBurn7dRp,
        mtdTotalSpendRp: exp.summary.mtdTotalSpendRp,
        estimatedDaysRemaining: exp.summary.estimatedDaysRemaining,
      };
    })
    .sort((a, b) => b.mtdTotalSpendRp - a.mtdTotalSpendRp);

  return NextResponse.json({
    guards: formattedGuards,
    customerSummaries,
    stats: {
      totalGuards: formattedGuards.length,
      exceededGuards: formattedGuards.filter((g) => g.status === 'EXCEEDED').length,
      warningGuards: formattedGuards.filter((g) => g.status === 'WARNING').length,
      hardStopEnabled: formattedGuards.filter((g) => g.enforceHardStop && g.isEnabled).length,
    },
  });
}
