import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { getMailLogsFromNode } from '@/lib/kumo-mail';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
    include: { domains: { select: { domain: true } } },
  });
  if (!service) return NextResponse.json({ error: 'Email service not found' }, { status: 404 });

  const requestedDomain = req.nextUrl.searchParams.get('domain')?.trim().toLowerCase() || '';
  const allowedDomains = service.domains.map((d) => d.domain.toLowerCase());
  const targetDomains = requestedDomain && allowedDomains.includes(requestedDomain) ? [requestedDomain] : allowedDomains;

  if (targetDomains.length === 0) {
    return NextResponse.json({ success: true, logs: [] });
  }

  const allLogs: any[] = [];
  for (const dom of targetDomains.slice(0, 5)) {
    const logs = await getMailLogsFromNode(dom, 30).catch(() => []);
    allLogs.push(...logs);
  }
  allLogs.sort((a, b) => String(b.eventTime || '').localeCompare(String(a.eventTime || '')));

  return NextResponse.json({ success: true, logs: allLogs.slice(0, 80) });
}
