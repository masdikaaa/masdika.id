import { prisma } from '@/lib/prisma';
import { DEFAULT_SHARED_MAIL_DOMAIN, getSmtpRuntimeConfig, provisionMailDomainOnNode } from '@/lib/kumo-mail';

export async function ensureSharedDefaultMailDomain(serviceId: number, userId: number) {
  let shared = await prisma.emailDomain.findUnique({
    where: { domain: DEFAULT_SHARED_MAIL_DOMAIN },
  });

  if (!shared) {
    const cfg = await getSmtpRuntimeConfig().catch(() => ({
      smtpHost: (process.env.KUMO_SMTP_HOST || `smtp.${DEFAULT_SHARED_MAIL_DOMAIN}`).trim(),
      publicIp: (process.env.KUMO_PUBLIC_IP || '').trim(),
    }));
    const spfIpPart = cfg.publicIp ? `ip4:${cfg.publicIp} ` : '';
    let provisioned = {
      dkimSelector: 'kumo',
      dkimPublicKey: 'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA',
      spfRecord: `v=spf1 ${spfIpPart}include:${cfg.smtpHost} ~all`,
      dmarcRecord: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${DEFAULT_SHARED_MAIL_DOMAIN}; adkim=r; aspf=r`,
      mxRecord: cfg.smtpHost,
    };
    try {
      const nodeRes = await provisionMailDomainOnNode(DEFAULT_SHARED_MAIL_DOMAIN);
      if (nodeRes?.dkimPublicKey) {
        provisioned = {
          dkimSelector: nodeRes.dkimSelector || 'kumo',
          dkimPublicKey: nodeRes.dkimPublicKey,
          spfRecord: nodeRes.spfRecord || provisioned.spfRecord,
          dmarcRecord: nodeRes.dmarcRecord || provisioned.dmarcRecord,
          mxRecord: nodeRes.mxRecord || provisioned.mxRecord,
        };
      }
    } catch {
      // Shared domain may already be configured on the mail node
    }

    try {
      shared = await prisma.emailDomain.create({
        data: {
          serviceId,
          userId,
          domain: DEFAULT_SHARED_MAIL_DOMAIN,
          dkimSelector: provisioned.dkimSelector,
          dkimPublicKey: provisioned.dkimPublicKey,
          spfRecord: provisioned.spfRecord,
          dmarcRecord: provisioned.dmarcRecord,
          mxRecord: provisioned.mxRecord,
          dnsVerified: true,
          status: 'ACTIVE',
        },
      });
    } catch {
      shared = await prisma.emailDomain.findUnique({
        where: { domain: DEFAULT_SHARED_MAIL_DOMAIN },
      });
    }
  }

  return shared;
}

export function attachSharedDomainToService<T extends { id: number; domains?: any[] }>(
  service: T,
  sharedDomain: any | null
): T {
  const existing = (service.domains || []).map((d) => ({
    ...d,
    isSystemDefault: d.domain === DEFAULT_SHARED_MAIL_DOMAIN,
  }));
  if (!sharedDomain) return { ...service, domains: existing };
  const hasShared = existing.some((d) => d.domain === DEFAULT_SHARED_MAIL_DOMAIN);
  if (hasShared) {
    return { ...service, domains: existing };
  }
  return {
    ...service,
    domains: [
      {
        ...sharedDomain,
        isSystemDefault: true,
      },
      ...existing,
    ],
  };
}

/**
 * Reassigns the shared system domain (`masdikacloud.my.id`) to another EmailService
 * before terminating/deleting a service or user so other customers' mailboxes are never cascade-deleted.
 */
export async function preserveSharedMailDomainBeforeDelete(params: {
  serviceId?: number;
  userId?: number;
}): Promise<void> {
  const shared = await prisma.emailDomain.findUnique({
    where: { domain: DEFAULT_SHARED_MAIL_DOMAIN },
  });
  if (!shared) return;

  const matchesService = params.serviceId !== undefined && shared.serviceId === params.serviceId;
  const matchesUser = params.userId !== undefined && shared.userId === params.userId;
  if (!matchesService && !matchesUser) return;

  const fallbackService = await prisma.emailService.findFirst({
    where: {
      ...(params.serviceId !== undefined ? { id: { not: params.serviceId } } : {}),
      ...(params.userId !== undefined ? { userId: { not: params.userId } } : {}),
    },
    orderBy: [{ status: 'asc' }, { id: 'asc' }],
  });

  if (fallbackService) {
    await prisma.emailDomain.update({
      where: { id: shared.id },
      data: {
        serviceId: fallbackService.id,
        userId: fallbackService.userId,
      },
    });
  }
}
