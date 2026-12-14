import { NextRequest, NextResponse } from 'next/server';
import dns from 'node:dns/promises';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailDomainOnNode, getSmtpRuntimeConfig, provisionMailDomainOnNode, rotateMailDomainDkimOnNode } from '@/lib/kumo-mail';

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

const BLOCKED_PUBLIC_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.id',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'yandex.com',
  'aol.com',
  'zoho.com',
  'mail.com',
  'gmx.com',
]);

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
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

  const body = await req.json().catch(() => null);
  const domain = typeof body?.domain === 'string' ? body.domain.trim().toLowerCase() : '';
  if (!domain || !DOMAIN_REGEX.test(domain)) {
    return NextResponse.json({ error: 'Invalid domain name format.' }, { status: 400 });
  }
  if (domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return NextResponse.json({ error: `${DEFAULT_SHARED_MAIL_DOMAIN} is already included as your default shared domain.` }, { status: 400 });
  }
  if (BLOCKED_PUBLIC_DOMAINS.has(domain)) {
    return NextResponse.json({ error: `Public email provider domain '${domain}' cannot be registered.` }, { status: 400 });
  }

  let provisionedOnNode = false;
  try {
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 1000000})`;

      const service = await tx.emailService.findFirst({
        where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
        include: { domains: true },
      });
      if (!service) throw Object.assign(new Error('Email service not found'), { status: 404 });
      if (service.status !== 'RUNNING') {
        throw Object.assign(new Error('Service must be RUNNING to add domains.'), { status: 403 });
      }

      const isUnlimited = service.planName === 'MAIL-UNLIMITED' || (user.role === 'ADMIN' && service.hourlyRate === 0);
      const customDomainsCount = service.domains.filter((d) => d.domain !== DEFAULT_SHARED_MAIL_DOMAIN).length;
      if (!isUnlimited && customDomainsCount >= service.maxDomains) {
        throw Object.assign(
          new Error(`Custom domain limit reached (${service.maxDomains} max for ${service.planName}).`),
          { status: 400 }
        );
      }

      const existing = await tx.emailDomain.findUnique({ where: { domain } });
      if (existing) {
        throw Object.assign(new Error('Domain is already registered on Masdika Mail.'), { status: 409 });
      }

      const provisioned = await provisionMailDomainOnNode(domain);
      provisionedOnNode = true;

      let dnsVerified = false;
      try {
        const mx = await dns.resolveMx(domain);
        dnsVerified = mx.some((r) => r.exchange.toLowerCase().includes('masdikacloud.my.id'));
      } catch {}

      return tx.emailDomain.create({
        data: {
          serviceId,
          userId: user.id,
          domain,
          dkimSelector: provisioned.dkimSelector || 'kumo',
          dkimPublicKey: provisioned.dkimPublicKey,
          spfRecord: provisioned.spfRecord,
          dmarcRecord: provisioned.dmarcRecord,
          mxRecord: provisioned.mxRecord,
          dnsVerified,
          status: 'ACTIVE',
        },
      });
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err: any) {
    if (provisionedOnNode) {
      await deleteMailDomainOnNode(domain).catch(() => {});
    }
    const status = err?.status || 500;
    return NextResponse.json({ error: err?.message || 'Failed to add domain' }, { status });
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  const body = await req.json().catch(() => null);
  const domainId = Number(body?.domainId);
  if (!Number.isFinite(domainId)) return NextResponse.json({ error: 'Invalid domain ID' }, { status: 400 });

  const dom = await prisma.emailDomain.findFirst({
    where: { id: domainId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!dom) return NextResponse.json({ error: 'Domain not found' }, { status: 404 });
  if (dom.domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return NextResponse.json({ error: 'Default shared system domain cannot be modified.' }, { status: 400 });
  }
  if (dom.service.status !== 'RUNNING') {
    return NextResponse.json({ error: `Email service is ${dom.service.status}. It must be RUNNING to modify domain settings.` }, { status: 403 });
  }

  const action = typeof body?.action === 'string' ? body.action : 'verify-dns';

  // Action: Rotate DKIM Key & Selector
  if (action === 'rotate-dkim') {
    const requestedSelector = typeof body?.selector === 'string' ? body.selector.trim() : undefined;
    if (requestedSelector && !/^[a-zA-Z0-9_-]{1,63}$/.test(requestedSelector)) {
      return NextResponse.json({ error: 'Invalid selector name (alphanumeric, max 63 characters)' }, { status: 400 });
    }

    try {
      const rotated = await rotateMailDomainDkimOnNode(dom.domain, requestedSelector);
      const updated = await prisma.emailDomain.update({
        where: { id: dom.id },
        data: {
          dkimSelector: rotated.dkimSelector,
          dkimPublicKey: rotated.dkimPublicKey,
          dnsVerified: false,
        },
      });

      return NextResponse.json({
        success: true,
        message: `DKIM selector rotated to '${rotated.dkimSelector}'. Please update your DNS TXT record.`,
        data: updated,
        dnsRecord: {
          name: rotated.dnsRecordName,
          type: rotated.dnsRecordType,
          value: rotated.dnsRecordValue,
          selector: rotated.dkimSelector,
        },
      });
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Failed to rotate DKIM key' }, { status: 500 });
    }
  }

  // Action: Update Custom DMARC Policy Wizard
  if (action === 'update-dmarc') {
    const policy = typeof body?.policy === 'string' ? body.policy.trim().toLowerCase() : '';
    if (!['none', 'quarantine', 'reject'].includes(policy)) {
      return NextResponse.json({ error: 'Invalid DMARC policy. Must be none, quarantine, or reject.' }, { status: 400 });
    }

    const ruaEmail = typeof body?.rua === 'string' && body.rua.trim() ? body.rua.trim().toLowerCase() : `dmarc@${dom.domain}`;
    const adkim = body?.adkim === 's' ? 's' : 'r';
    const aspf = body?.aspf === 's' ? 's' : 'r';
    const pct = Number.isInteger(Number(body?.pct)) && Number(body.pct) >= 1 && Number(body.pct) <= 100 ? Number(body.pct) : 100;

    let dmarcRecord = `v=DMARC1; p=${policy}; rua=mailto:${ruaEmail}; adkim=${adkim}; aspf=${aspf}`;
    if (pct < 100) {
      dmarcRecord += `; pct=${pct}`;
    }

    const updated = await prisma.emailDomain.update({
      where: { id: dom.id },
      data: { dmarcRecord },
    });

    return NextResponse.json({
      success: true,
      message: `DMARC policy updated to '${policy.toUpperCase()}'.`,
      data: updated,
      dmarcRecord,
    });
  }

  // Default Action: Verify DNS records dynamically against configured SMTP host & public IP
  const smtpCfg = await getSmtpRuntimeConfig().catch(() => null);
  const expectedSmtpHost = (smtpCfg?.smtpHost || `smtp.${DEFAULT_SHARED_MAIL_DOMAIN}`).toLowerCase();
  const expectedPublicIp = (smtpCfg?.publicIp || process.env.KUMO_PUBLIC_IP || '').trim().toLowerCase();

  let mxOk = false;
  let spfOk = false;
  let dkimOk = false;
  let dmarcOk = false;
  try {
    const mx = await dns.resolveMx(dom.domain);
    mxOk = mx.some((r) => {
      const exch = r.exchange.toLowerCase();
      return exch.includes(expectedSmtpHost) || exch.includes(DEFAULT_SHARED_MAIL_DOMAIN);
    });
  } catch {}
  try {
    const txt = await dns.resolveTxt(dom.domain);
    spfOk = txt.flat().some((s) => {
      const lower = s.toLowerCase();
      return (
        lower.includes('v=spf1') &&
        ((Boolean(expectedPublicIp) && lower.includes(expectedPublicIp)) ||
          lower.includes(expectedSmtpHost) ||
          lower.includes(DEFAULT_SHARED_MAIL_DOMAIN))
      );
    });
  } catch {}
  try {
    const dkimTxt = await dns.resolveTxt(`${dom.dkimSelector}._domainkey.${dom.domain}`);
    dkimOk = dkimTxt.flat().some((s) => s.toLowerCase().includes('v=dkim1'));
  } catch {}
  try {
    const dmarcTxt = await dns.resolveTxt(`_dmarc.${dom.domain}`);
    dmarcOk = dmarcTxt.flat().some((s) => s.toLowerCase().includes('v=dmarc1'));
  } catch {}

  const dnsVerified = mxOk && spfOk && dkimOk && dmarcOk;
  const updated = await prisma.emailDomain.update({
    where: { id: dom.id },
    data: { dnsVerified },
  });

  return NextResponse.json({ success: true, data: updated, checks: { mxOk, spfOk, dkimOk, dmarcOk } });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  const domainId = Number(req.nextUrl.searchParams.get('domainId'));
  if (!Number.isFinite(domainId)) return NextResponse.json({ error: 'Invalid domain ID' }, { status: 400 });

  const dom = await prisma.emailDomain.findFirst({
    where: { id: domainId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!dom) return NextResponse.json({ error: 'Domain not found' }, { status: 404 });
  if (dom.domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return NextResponse.json({ error: 'Default system domain cannot be deleted.' }, { status: 400 });
  }
  if (dom.service.status !== 'RUNNING') {
    return NextResponse.json({ error: `Email service is ${dom.service.status}. It must be RUNNING to delete domains.` }, { status: 403 });
  }

  await deleteMailDomainOnNode(dom.domain).catch(() => {});
  await prisma.emailMailbox.deleteMany({ where: { domainId: dom.id } });
  await prisma.emailDomain.delete({ where: { id: dom.id } });

  return NextResponse.json({ success: true });
}
