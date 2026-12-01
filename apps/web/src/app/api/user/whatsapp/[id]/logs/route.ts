import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.whatsAppService.findFirst({
    where: { id: serviceId, userId: user.id },
    select: { id: true },
  });
  if (!service) return NextResponse.json({ error: 'Service not found' }, { status: 404 });

  const limit = Math.min(200, Math.max(10, Number(req.nextUrl.searchParams.get('limit')) || 100));

  const logs = await prisma.whatsAppDeliveryLog.findMany({
    where: { serviceId },
    include: { session: { select: { label: true, phone: true } } },
    orderBy: { eventTime: 'desc' },
    take: limit,
  });

  return NextResponse.json({ success: true, logs });
}
