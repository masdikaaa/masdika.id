import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { getPersistedEmailLogs } from '@/lib/email-delivery-sync';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
    select: { id: true, userId: true },
  });
  if (!service) return NextResponse.json({ error: 'Email service not found' }, { status: 404 });

  const searchParams = req.nextUrl.searchParams;
  const filter = searchParams.get('filter') || 'all';
  const search = searchParams.get('search') || '';
  const limit = Math.min(Number(searchParams.get('limit')) || 100, 200);
  const page = Math.max(Number(searchParams.get('page')) || 1, 1);
  const offset = (page - 1) * limit;

  const result = await getPersistedEmailLogs({
    serviceId: service.id,
    userId: service.userId,
    filter,
    search,
    limit,
    offset,
  });

  return NextResponse.json(result);
}
