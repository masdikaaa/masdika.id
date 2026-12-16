import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const budgetId = Number(id);
  if (!Number.isInteger(budgetId) || budgetId <= 0) {
    return NextResponse.json({ error: 'Invalid budget ID' }, { status: 400 });
  }

  const existing = await prisma.budgetGuard.findFirst({
    where: { id: budgetId, userId: auth.user.id },
    select: { id: true },
  });

  if (!existing) {
    return NextResponse.json({ error: 'Budget guard not found' }, { status: 404 });
  }

  await prisma.budgetGuard.delete({ where: { id: budgetId } });
  return NextResponse.json({ ok: true });
}
