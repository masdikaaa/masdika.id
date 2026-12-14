import { NextRequest, NextResponse } from "next/server";
import dns from "node:dns/promises";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey, emailApiError, parseEmailServiceId } from "@/lib/email-api";
import {
  DEFAULT_SHARED_MAIL_DOMAIN,
  deleteMailDomainOnNode,
  getSmtpRuntimeConfig,
  provisionMailDomainOnNode,
  rotateMailDomainDkimOnNode,
} from "@/lib/kumo-mail";

export const dynamic = "force-dynamic";

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_DOMAINS_LIST", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const service = await prisma.emailService.findFirst({
    where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
    include: { domains: { orderBy: { createdAt: "desc" } } },
  });
  if (!service) return emailApiError("Email service not found", 404);

  return NextResponse.json({ success: true, data: service.domains });
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_DOMAINS_ADD", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const body = await req.json().catch(() => null);
  const domain = typeof body?.domain === "string" ? body.domain.trim().toLowerCase() : "";
  if (!domain || !DOMAIN_REGEX.test(domain)) {
    return emailApiError("Invalid domain name format.", 400);
  }
  if (domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return emailApiError(`${DEFAULT_SHARED_MAIL_DOMAIN} is already included as your default shared domain.`, 400);
  }

  let provisionedOnNode = false;
  try {
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 1000000})`;

      const service = await tx.emailService.findFirst({
        where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
        include: { domains: true },
      });
      if (!service) throw Object.assign(new Error("Email service not found"), { status: 404 });
      if (service.status !== "RUNNING") {
        throw Object.assign(new Error("Service must be RUNNING to add domains."), { status: 403 });
      }

      const customDomainsCount = service.domains.filter((d) => d.domain !== DEFAULT_SHARED_MAIL_DOMAIN).length;
      if (customDomainsCount >= service.maxDomains) {
        throw Object.assign(
          new Error(`Custom domain limit reached (${service.maxDomains} max for ${service.planName}).`),
          { status: 400 }
        );
      }

      const existing = await tx.emailDomain.findUnique({ where: { domain } });
      if (existing) {
        throw Object.assign(new Error("Domain is already registered on Masdika Mail."), { status: 409 });
      }

      const provisioned = await provisionMailDomainOnNode(domain);
      provisionedOnNode = true;

      let dnsVerified = false;
      try {
        const mx = await dns.resolveMx(domain);
        dnsVerified = mx.some((r) => r.exchange.toLowerCase().includes("masdikacloud.my.id"));
      } catch {}

      return tx.emailDomain.create({
        data: {
          serviceId,
          userId: user.id,
          domain,
          dkimSelector: provisioned.dkimSelector || "kumo",
          dkimPublicKey: provisioned.dkimPublicKey,
          spfRecord: provisioned.spfRecord,
          dmarcRecord: provisioned.dmarcRecord,
          mxRecord: provisioned.mxRecord,
          dnsVerified,
          status: "ACTIVE",
        },
      });
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err: any) {
    if (provisionedOnNode) {
      await deleteMailDomainOnNode(domain).catch(() => {});
    }
    return emailApiError(err?.message || "Failed to add domain", err?.status || 500);
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_DOMAINS_PATCH", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const body = await req.json().catch(() => null);
  const domainId = Number(body?.domainId);
  if (!Number.isFinite(domainId)) return emailApiError("Valid domainId is required", 400);

  const dom = await prisma.emailDomain.findFirst({
    where: { id: domainId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!dom) return emailApiError("Domain not found", 404);
  if (dom.domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return emailApiError("Default shared system domain cannot be modified.", 400);
  }
  if (dom.service.status !== "RUNNING") {
    return emailApiError(`Email service is ${dom.service.status}. Must be RUNNING.`, 403);
  }

  const action = typeof body?.action === "string" ? body.action : "verify-dns";

  if (action === "rotate-dkim") {
    const requestedSelector = typeof body?.selector === "string" ? body.selector.trim() : undefined;
    if (requestedSelector && !/^[a-zA-Z0-9_-]{1,63}$/.test(requestedSelector)) {
      return emailApiError("Invalid selector name (alphanumeric, max 63 characters)", 400);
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
        message: `DKIM selector rotated to '${rotated.dkimSelector}'.`,
        data: updated,
        dnsRecord: {
          name: rotated.dnsRecordName,
          type: rotated.dnsRecordType,
          value: rotated.dnsRecordValue,
          selector: rotated.dkimSelector,
        },
      });
    } catch (err: any) {
      return emailApiError(err?.message || "Failed to rotate DKIM key", 500);
    }
  }

  if (action === "update-dmarc") {
    const policy = typeof body?.policy === "string" ? body.policy.trim().toLowerCase() : "";
    if (!["none", "quarantine", "reject"].includes(policy)) {
      return emailApiError("Invalid DMARC policy. Must be none, quarantine, or reject.", 400);
    }
    const ruaEmail = typeof body?.rua === "string" && body.rua.trim() ? body.rua.trim().toLowerCase() : `dmarc@${dom.domain}`;
    const adkim = body?.adkim === "s" ? "s" : "r";
    const aspf = body?.aspf === "s" ? "s" : "r";
    const pct = Number.isInteger(Number(body?.pct)) && Number(body.pct) >= 1 && Number(body.pct) <= 100 ? Number(body.pct) : 100;

    let dmarcRecord = `v=DMARC1; p=${policy}; rua=mailto:${ruaEmail}; adkim=${adkim}; aspf=${aspf}`;
    if (pct < 100) dmarcRecord += `; pct=${pct}`;

    const updated = await prisma.emailDomain.update({
      where: { id: dom.id },
      data: { dmarcRecord },
    });
    return NextResponse.json({ success: true, data: updated, dmarcRecord });
  }

  const smtpCfg = await getSmtpRuntimeConfig().catch(() => null);
  const expectedSmtpHost = (smtpCfg?.smtpHost || `smtp.${DEFAULT_SHARED_MAIL_DOMAIN}`).toLowerCase();
  const expectedPublicIp = (smtpCfg?.publicIp || process.env.KUMO_PUBLIC_IP || "").trim().toLowerCase();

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
        lower.includes("v=spf1") &&
        ((Boolean(expectedPublicIp) && lower.includes(expectedPublicIp)) ||
          lower.includes(expectedSmtpHost) ||
          lower.includes(DEFAULT_SHARED_MAIL_DOMAIN))
      );
    });
  } catch {}
  try {
    const dkimTxt = await dns.resolveTxt(`${dom.dkimSelector}._domainkey.${dom.domain}`);
    dkimOk = dkimTxt.flat().some((s) => s.includes("v=DKIM1"));
  } catch {}
  try {
    const dmarcTxt = await dns.resolveTxt(`_dmarc.${dom.domain}`);
    dmarcOk = dmarcTxt.flat().some((s) => s.includes("v=DMARC1"));
  } catch {}

  const dnsVerified = mxOk && spfOk && dkimOk;
  const updated = await prisma.emailDomain.update({
    where: { id: dom.id },
    data: { dnsVerified },
  });

  return NextResponse.json({ success: true, data: updated, checks: { mxOk, spfOk, dkimOk, dmarcOk } });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_DOMAINS_DEL", max: 30, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  if (!serviceId) return emailApiError("Invalid email service ID", 400);

  const body = await req.json().catch(() => null);
  const domainId = Number(req.nextUrl.searchParams.get("domainId") ?? body?.domainId);
  if (!Number.isFinite(domainId)) return emailApiError("Valid domainId is required", 400);

  const dom = await prisma.emailDomain.findFirst({
    where: { id: domainId, serviceId, userId: user.id },
    include: { service: { select: { status: true } } },
  });
  if (!dom) return emailApiError("Domain not found", 404);
  if (dom.domain === DEFAULT_SHARED_MAIL_DOMAIN) {
    return emailApiError("Default system domain cannot be deleted.", 400);
  }
  if (dom.service.status !== "RUNNING") {
    return emailApiError(`Email service is ${dom.service.status}. Must be RUNNING.`, 403);
  }

  await deleteMailDomainOnNode(dom.domain).catch(() => {});
  await prisma.emailMailbox.deleteMany({ where: { domainId: dom.id } });
  await prisma.emailDomain.delete({ where: { id: dom.id } });

  return NextResponse.json({ success: true, message: `Domain '${dom.domain}' deleted.` });
}
