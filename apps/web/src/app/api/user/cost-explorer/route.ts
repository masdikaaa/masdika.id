import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { calculateUserCostExplorer } from '@/lib/cost-explorer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const daysParam = Number(req.nextUrl.searchParams.get('days') || '30');
  const days = daysParam === 7 || daysParam === 14 || daysParam === 30 ? daysParam : 30;

  try {
    const data = await calculateUserCostExplorer(auth.user.id, days);
    return NextResponse.json(data);
  } catch (error) {
    console.error('[cost-explorer GET]', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to calculate Cost Explorer' },
      { status: 500 }
    );
  }
}
