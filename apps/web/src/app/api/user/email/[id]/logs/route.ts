import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { DEFAULT_SHARED_MAIL_DOMAIN, getMailLogsFromNode } from '@/lib/kumo-mail';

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
    include: {
      domains: { select: { domain: true } },
      mailboxes: { select: { email: true } },
    },
  });
  if (!service) return NextResponse.json({ error: 'Email service not found' }, { status: 404 });

  const requestedDomain = req.nextUrl.searchParams.get('domain')?.trim().toLowerCase() || '';
  const customDomains = service.domains
    .map((d) => d.domain.toLowerCase())
    .filter((d) => d !== DEFAULT_SHARED_MAIL_DOMAIN);
  const ownAddresses = new Set(service.mailboxes.map((m) => m.email.toLowerCase()));
  const hasSharedMailboxes = service.mailboxes.some((m) =>
    m.email.toLowerCase().endsWith(`@${DEFAULT_SHARED_MAIL_DOMAIN}`)
  );

  const allLogs: any[] = [];
  const targetCustomDomains = requestedDomain
    ? customDomains.filter((d) => d === requestedDomain)
    : customDomains;

  for (const dom of targetCustomDomains.slice(0, 5)) {
    const logs = await getMailLogsFromNode(dom, 30).catch(() => []);
    allLogs.push(...logs);
  }

  // Only show shared domain logs strictly matching this customer's own mailboxes (prevent cross-tenant leak)
  if (
    hasSharedMailboxes &&
    (!requestedDomain || requestedDomain === DEFAULT_SHARED_MAIL_DOMAIN)
  ) {
    const sharedLogs = await getMailLogsFromNode(DEFAULT_SHARED_MAIL_DOMAIN, 120).catch(() => []);
    for (const log of sharedLogs) {
      const s = String(log.sender || '').toLowerCase();
      const r = String(log.recipient || '').toLowerCase();
      if (ownAddresses.has(s) || ownAddresses.has(r)) {
        allLogs.push(log);
      }
    }
  }

  allLogs.sort((a, b) => String(b.eventTime || '').localeCompare(String(a.eventTime || '')));

  return NextResponse.json({ success: true, logs: allLogs.slice(0, 80) });
}
