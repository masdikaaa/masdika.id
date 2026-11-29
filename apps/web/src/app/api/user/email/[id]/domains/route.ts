import { NextRequest, NextResponse } from 'next/server';
import dns from 'node:dns/promises';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailDomainOnNode, provisionMailDomainOnNode } from '@/lib/kumo-mail';

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: 'TERMINATED' } },
    include: { domains: true },
  });
  if (!service) return NextResponse.json({ error: 'Email service not found' }, { status: 404 });
  if (service.status === 'SUSPENDED') {
    return NextResponse.json({ error: 'Service is suspended. Please top up your balance first.' }, { status: 403 });
  }
  const customDomainsCount = service.domains.filter((d) => d.domain !== DEFAULT_SHARED_MAIL_DOMAIN).length;
  if (customDomainsCount >= service.maxDomains) {
    return NextResponse.json({ error: `Custom domain limit reached (${service.maxDomains} max for ${service.planName}).` }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const domain = typeof body?.domain === 'string' ? body.domain.trim().toLowerCase() : '';
  if (!domain || !DOMAIN_REGEX.test(domain)) {
    return NextResponse.json({ error: 'Invalid domain name format.' }, { status: 400 });
  }
  if (domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return NextResponse.json({ error: `${DEFAULT_SHARED_MAIL_DOMAIN} is already included as your default shared domain.` }, { status: 400 });
  }

  const existing = await prisma.emailDomain.findUnique({ where: { domain } });
  if (existing) {
    return NextResponse.json({ error: 'Domain is already registered on Masdika Mail.' }, { status: 409 });
  }

  const provisioned = await provisionMailDomainOnNode(domain);

  let dnsVerified = false;
  try {
    const mx = await dns.resolveMx(domain);
    dnsVerified = mx.some((r) => r.exchange.toLowerCase().includes('masdikacloud.my.id'));
  } catch {}

  const created = await prisma.emailDomain.create({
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

  return NextResponse.json({ success: true, data: created }, { status: 201 });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const body = await req.json().catch(() => null);
  const domainId = Number(body?.domainId);

  const dom = await prisma.emailDomain.findFirst({
    where: { id: domainId, serviceId, userId: user.id },
  });
  if (!dom) return NextResponse.json({ error: 'Domain not found' }, { status: 404 });
  if (dom.domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return NextResponse.json({ error: 'Default system domain cannot be deleted.' }, { status: 400 });
  }

  let mxOk = false;
  let spfOk = false;
  let dkimOk = false;
  try {
    const mx = await dns.resolveMx(dom.domain);
    mxOk = mx.some((r) => r.exchange.toLowerCase().includes('masdikacloud.my.id'));
  } catch {}
  try {
    const txt = await dns.resolveTxt(dom.domain);
    spfOk = txt.flat().some((s) => s.includes('103.247.10.61') || s.includes('smtp.masdikacloud.my.id'));
  } catch {}
  try {
    const dkimTxt = await dns.resolveTxt(`${dom.dkimSelector}._domainkey.${dom.domain}`);
    dkimOk = dkimTxt.flat().some((s) => s.includes('v=DKIM1'));
  } catch {}

  const dnsVerified = mxOk && spfOk && dkimOk;
  const updated = await prisma.emailDomain.update({
    where: { id: dom.id },
    data: { dnsVerified },
  });

  return NextResponse.json({ success: true, data: updated, checks: { mxOk, spfOk, dkimOk } });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const domainId = Number(req.nextUrl.searchParams.get('domainId'));

  const dom = await prisma.emailDomain.findFirst({
    where: { id: domainId, serviceId, userId: user.id },
  });
  if (!dom) return NextResponse.json({ error: 'Domain not found' }, { status: 404 });
  if (dom.domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return NextResponse.json({ error: 'Default system domain cannot be deleted.' }, { status: 400 });
  }

  await deleteMailDomainOnNode(dom.domain).catch(() => {});
  await prisma.emailMailbox.deleteMany({ where: { domainId: dom.id } });
  await prisma.emailDomain.delete({ where: { id: dom.id } });

  return NextResponse.json({ success: true });
}
