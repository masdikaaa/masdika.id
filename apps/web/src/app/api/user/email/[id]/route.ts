import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, deleteMailDomainOnNode, getSmtpRuntimeConfig } from '@/lib/kumo-mail';
import { attachSharedDomainToService, ensureSharedDefaultMailDomain } from '@/lib/email-shared-domain';
import { settleServicePaygInvoices } from '@/lib/payg-invoice';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const [service, cfg] = await Promise.all([
    prisma.emailService.findFirst({
      where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
      include: {
        domains: { orderBy: { createdAt: 'desc' } },
        mailboxes: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            domainId: true,
            localPart: true,
            email: true,
            quotaMb: true,
            isActive: true,
            isSuspended: true,
            lastLoginAt: true,
            createdAt: true,
          },
        },
      },
    }),
    getSmtpRuntimeConfig(),
  ]);

  if (!service) {
    return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  }

  const sharedDomain = await ensureSharedDefaultMailDomain(service.id, user.id).catch(() => null);
  const enrichedService = attachSharedDomainToService(service, sharedDomain);

  return NextResponse.json({
    success: true,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    imapHost: cfg.imapHost,
    imapPort: cfg.imapPort,
    publicIp: cfg.publicIp,
    data: enrichedService,
  });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
    include: {
      mailboxes: { select: { email: true } },
      domains: { select: { domain: true } },
    },
  });

  if (!service) {
    return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  }

  for (const mb of service.mailboxes) {
    await deleteMailboxOnNode(mb.email).catch(() => {});
  }
  for (const dom of service.domains) {
    await deleteMailDomainOnNode(dom.domain).catch(() => {});
  }

  await prisma.emailMailbox.deleteMany({ where: { serviceId } });
  await prisma.emailDomain.deleteMany({
    where: { serviceId, domain: { not: DEFAULT_SHARED_MAIL_DOMAIN } },
  });
  await prisma.emailService.update({
    where: { id: serviceId },
    data: { status: 'TERMINATED', terminationDate: new Date() },
  });

  await settleServicePaygInvoices(prisma, {
    userId: user.id,
    serviceIdField: 'emailServiceId',
    serviceId,
    serviceName: service.name,
    type: 'EMAIL_SMTP',
  });

  return NextResponse.json({ success: true });
}
