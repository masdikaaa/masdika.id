import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authenticateWaApiKey, waApiError } from '@/lib/whatsapp-api';
import { getWaGroupsOnNode } from '@/lib/wa-gateway';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authenticateWaApiKey(req, { name: 'WA_API_GROUPS', max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const serviceIdParam = req.nextUrl.searchParams.get('serviceId');
  const sessionIdParam = req.nextUrl.searchParams.get('sessionId');
  const serviceIdFilter = serviceIdParam ? Number(serviceIdParam) : undefined;
  const sessionIdFilter = sessionIdParam ? Number(sessionIdParam) : undefined;

  const sess = await prisma.whatsAppSession.findFirst({
    where: {
      userId: user.id,
      ...(sessionIdFilter ? { id: sessionIdFilter } : { status: 'CONNECTED' }),
      ...(serviceIdFilter ? { serviceId: serviceIdFilter } : {}),
      service: { status: 'RUNNING' },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (!sess) {
    return waApiError('No active connected WhatsApp device found under your account.', 404);
  }

  try {
    const res = await getWaGroupsOnNode(sess.sessionKey);
    return NextResponse.json({
      success: true,
      data: {
        serviceId: sess.serviceId,
        sessionId: sess.id,
        groups: res.groups || [],
      },
    });
  } catch (err: any) {
    return waApiError(err?.message || 'Failed to fetch WhatsApp groups', 502);
  }
}
