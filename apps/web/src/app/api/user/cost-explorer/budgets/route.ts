import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { calculateUserCostExplorer, validateBudgetGuardInput } from '@/lib/cost-explorer';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = validateBudgetGuardInput((body && typeof body === 'object' ? body : {}) as Record<string, unknown>);
  if (!parsed.valid) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { serviceCategory, monthlyLimitRp, alertThresholdPct, enforceHardStop, isEnabled } = parsed.data;

  await prisma.budgetGuard.upsert({
    where: {
      userId_serviceCategory: {
        userId: auth.user.id,
        serviceCategory,
      },
    },
    create: {
      userId: auth.user.id,
      serviceCategory,
      monthlyLimitRp,
      alertThresholdPct,
      enforceHardStop,
      isEnabled,
    },
    update: {
      monthlyLimitRp,
      alertThresholdPct,
      enforceHardStop,
      isEnabled,
      lastAlertSentAt: null,
      lastAlertPct: null,
    },
  });

  const updated = await calculateUserCostExplorer(auth.user.id, 30);
  return NextResponse.json({ ok: true, budgets: updated.budgets });
}
