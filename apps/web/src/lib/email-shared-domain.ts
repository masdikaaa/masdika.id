import { prisma } from '@/lib/prisma';
import { DEFAULT_SHARED_MAIL_DOMAIN, getSmtpRuntimeConfig, provisionMailDomainOnNode } from '@/lib/kumo-mail';

export async function ensureSharedDefaultMailDomain(serviceId: number, userId: number) {
  let shared = await prisma.emailDomain.findUnique({
    where: { domain: DEFAULT_SHARED_MAIL_DOMAIN },
  });

  if (!shared) {
    const cfg = await getSmtpRuntimeConfig().catch(() => ({
      smtpHost: `smtp.${DEFAULT_SHARED_MAIL_DOMAIN}`,
      publicIp: '103.247.10.61',
    }));
    let provisioned = {
      dkimSelector: 'kumo',
      dkimPublicKey: 'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA',
      spfRecord: `v=spf1 ip4:${cfg.publicIp} include:${cfg.smtpHost} ~all`,
      dmarcRecord: 'v=DMARC1; p=none;',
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
