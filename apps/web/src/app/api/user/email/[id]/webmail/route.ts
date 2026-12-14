import { NextRequest, NextResponse } from 'next/server';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import DOMPurify from 'isomorphic-dompurify';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { DEFAULT_SHARED_MAIL_DOMAIN, getMailboxUsageFromNode, getSmtpRuntimeConfig, learnSpamOnNode, sendMailViaNode } from '@/lib/kumo-mail';
import { resolveEmailPlanStorageMb } from '@/lib/email-service-plans';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/get-ip';

// Allow larger JSON body for email send with multiple attachments (up to 25 MB base64-encoded)
export const maxDuration = 60;

async function getImapClient(email: string, password: string) {
  const cfg = await getSmtpRuntimeConfig();
  let host = cfg.imapHost || cfg.smtpHost || '';
  try {
    const parsedUrl = new URL(cfg.apiUrl);
    if (parsedUrl.hostname) host = parsedUrl.hostname;
  } catch {}
  if (!host) {
    throw new Error('IMAP host is not configured in Admin Settings.');
  }

  const client = new ImapFlow({
    host,
    port: cfg.imapPort || 993,
    secure: (cfg.imapPort || 993) === 993,
    auth: { user: email, pass: password },
    tls: { rejectUnauthorized: false },
    logger: false,
  });
  await client.connect();
  return client;
}

async function resolveSpecialFolder(client: ImapFlow, specialUse: string, fallback: string): Promise<string> {
  try {
    const list = await client.list();
    const match = list.find(
      (f) => f.specialUse === specialUse || f.path.toLowerCase() === fallback.toLowerCase()
    );
    return match?.path || fallback;
  } catch {
    return fallback;
  }
}

function hasAttachmentInStructure(node: any): boolean {
  if (!node) return false;
  if (node.disposition === 'attachment') return true;
  if (Array.isArray(node.childNodes)) {
    return node.childNodes.some((child: any) => hasAttachmentInStructure(child));
  }
  return false;
}

function inlineCidImages(html: string, attachments: any[]): string {
  let out = html;
  for (const att of attachments) {
    if (att.cid && att.content) {
      const cleanCid = String(att.cid).replace(/^<|>$/g, '');
      const dataUri = `data:${att.contentType || 'application/octet-stream'};base64,${Buffer.from(att.content).toString('base64')}`;
      out = out.split(`cid:${cleanCid}`).join(dataUri);
    }
  }
  return out;
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  const mailboxId = Number(req.nextUrl.searchParams.get('mailboxId'));
  if (!Number.isFinite(serviceId) || !Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Invalid service or mailbox ID' }, { status: 400 });
  }
  const folder = (req.nextUrl.searchParams.get('folder') || 'INBOX').replace(/[\r\n]/g, '').trim() || 'INBOX';
  const uidParam = req.nextUrl.searchParams.get('uid');
  const attachmentIndexParam = req.nextUrl.searchParams.get('attachmentIndex');
  const query = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();

  const mb = await prisma.emailMailbox.findFirst({
    where: {
      id: mailboxId,
      serviceId,
      ...(user.role === 'ADMIN' ? {} : { userId: user.id }),
      isSuspended: false,
    },
    include: { service: { select: { status: true, planName: true, storageGb: true } } },
  });
  if (!mb || mb.service.status !== 'RUNNING') {
    return NextResponse.json({ error: 'Active mailbox not found or service is not running' }, { status: 403 });
  }

  const password = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;
  let client: ImapFlow | null = null;
  try {
    client = await getImapClient(mb.email, password);
    const list = await client.list({ statusQuery: { unseen: true, messages: true } });
    const folders = list.map((f) => ({
      path: f.path,
      name: f.name,
      specialUse: f.specialUse || null,
      unseen: f.status?.unseen || 0,
      messages: f.status?.messages || 0,
    }));

    const lock = await client.getMailboxLock(folder);
    try {
      if (uidParam) {
        const uid = Number(uidParam);
        const msg = await client.fetchOne(String(uid), { source: true, flags: true, envelope: true }, { uid: true });
        if (!msg || !msg.source) {
          return NextResponse.json({ error: 'Message not found' }, { status: 404 });
        }

        const parsed = await simpleParser(msg.source);

        if (attachmentIndexParam !== null) {
          const idx = Number(attachmentIndexParam);
          const att = (parsed.attachments || [])[idx];
          if (!att) {
            return NextResponse.json({ error: 'Attachment not found' }, { status: 404 });
          }
          const filename = (att.filename || `attachment-${idx}`).replace(/"/g, '');
          return new NextResponse(new Uint8Array(att.content), {
            status: 200,
            headers: {
              'Content-Type': att.contentType || 'application/octet-stream',
              'Content-Disposition': `attachment; filename="${filename}"`,
            },
          });
        }

        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {});

        const rawHtml = typeof parsed.html === 'string' ? parsed.html : '';
        const withCid = rawHtml ? inlineCidImages(rawHtml, parsed.attachments || []) : '';
        const safeHtml = withCid
          ? DOMPurify.sanitize(withCid, {
              ADD_TAGS: ['style'],
              ADD_ATTR: ['target', 'style', 'class', 'bgcolor', 'align', 'valign', 'width', 'height', 'cellpadding', 'cellspacing', 'border'],
            })
          : null;

        return NextResponse.json({
          success: true,
          message: {
            uid,
            messageId: parsed.messageId || null,
            subject: parsed.subject || '(No Subject)',
            from: parsed.from?.text || '',
            fromAddress: parsed.from?.value?.[0]?.address || '',
            to: Array.isArray(parsed.to) ? parsed.to.map((t) => t.text).join(', ') : parsed.to?.text || '',
            cc: Array.isArray(parsed.cc) ? parsed.cc.map((t) => t.text).join(', ') : parsed.cc?.text || '',
            bcc: Array.isArray(parsed.bcc) ? parsed.bcc.map((t) => t.text).join(', ') : parsed.bcc?.text || '',
            date: parsed.date?.toISOString() || null,
            flagged: msg.flags?.has('\\Flagged') ?? false,
            html: safeHtml,
            text: parsed.text || '',
            attachments: (parsed.attachments || []).map((a, index) => ({
              index,
              filename: a.filename || `attachment-${index + 1}`,
              contentType: a.contentType || 'application/octet-stream',
              size: a.size,
            })),
          },
        });
      }

      const status = await client.status(folder, { messages: true, unseen: true });
      const total = (status && typeof status === 'object' ? status.messages : 0) || 0;
      let messages: any[] = [];
      if (total > 0) {
        const start = Math.max(1, total - 199);
        for await (const msg of client.fetch(`${start}:${total}`, {
          envelope: true,
          flags: true,
          uid: true,
          bodyStructure: true,
          size: true,
        })) {
          const fromObj = msg.envelope?.from?.[0];
          const toObj = msg.envelope?.to?.[0];
          const item = {
            uid: msg.uid,
            subject: msg.envelope?.subject || '(No Subject)',
            fromName: fromObj?.name || '',
            fromAddress: fromObj?.address || '',
            toName: toObj?.name || '',
            toAddress: toObj?.address || '',
            recipientCount: Array.isArray(msg.envelope?.to) ? msg.envelope.to.length : 0,
            size: typeof msg.size === 'number' ? msg.size : 0,
            date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : null,
            seen: msg.flags?.has('\\Seen') ?? false,
            flagged: msg.flags?.has('\\Flagged') ?? false,
            hasAttachments: hasAttachmentInStructure(msg.bodyStructure),
          };
          if (
            !query ||
            item.subject.toLowerCase().includes(query) ||
            item.fromName.toLowerCase().includes(query) ||
            item.fromAddress.toLowerCase().includes(query) ||
            item.toName.toLowerCase().includes(query) ||
            item.toAddress.toLowerCase().includes(query)
          ) {
            messages.push(item);
          }
        }
        messages.reverse();
      }

      const planStorageMb = resolveEmailPlanStorageMb(mb.service.planName, null, mb.service.storageGb);
      const serviceMailboxes = await prisma.emailMailbox.findMany({
        where: { serviceId },
        select: { email: true },
      });
      const allEmails = serviceMailboxes.length > 0 ? serviceMailboxes.map((m) => m.email) : [mb.email];
      const usageList = await getMailboxUsageFromNode(allEmails).catch(() => []);
      const mbUsage = usageList.find((u) => u.email === mb.email) || null;
      const totalServiceUsedBytes = usageList.reduce((sum, u) => sum + (u?.usedBytes || 0), 0);
      const quotaBytes = planStorageMb * 1024 * 1024;
      const usedBytes = mbUsage?.usedBytes || 0;
      const usagePercent = quotaBytes > 0 ? Math.min(100, Math.round((totalServiceUsedBytes / quotaBytes) * 1000) / 10) : 0;

      return NextResponse.json({
        success: true,
        folders,
        unseen: (status && typeof status === 'object' ? status.unseen : 0) || 0,
        total,
        messages,
        identity: {
          displayName: mb.displayName ?? null,
          organization: mb.organization ?? null,
          replyTo: mb.replyTo ?? null,
          signature: mb.signature ?? null,
        },
        usage: {
          usedBytes,
          totalServiceUsedBytes,
          quotaBytes,
          quotaMb: planStorageMb,
          percent: usagePercent,
          messageCount: mbUsage?.messageCount || total,
          folders: mbUsage?.folders || {},
        },
      });
    } finally {
      lock.release();
    }
  } catch (err: any) {
    console.error('Webmail GET error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to load mailbox' }, { status: 500 });
  } finally {
    if (client) await client.logout().catch(() => {});
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const mailboxId = Number(body?.mailboxId);
  if (!Number.isFinite(mailboxId)) {
    return NextResponse.json({ error: 'Valid mailboxId is required' }, { status: 400 });
  }
  const action = String(body?.action || 'send');

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id, isSuspended: false },
    include: { service: true, domain: true },
  });
  if (!mb || mb.service.status !== 'RUNNING') {
    return NextResponse.json({ error: 'Active mailbox not found or service is not running' }, { status: 403 });
  }

  const password = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;

  if (action === 'saveIdentity') {
    const cleanField = (v: any, max = 120) =>
      String(v ?? '')
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, max);
    const displayName = cleanField(body?.displayName, 100) || null;
    const organization = cleanField(body?.organization, 120) || null;
    const replyTo = cleanField(body?.replyTo, 160) || null;
    const signature = typeof body?.signature === 'string' ? body.signature.trim().slice(0, 5000) || null : null;

    await prisma.emailMailbox.update({
      where: { id: mb.id },
      data: { displayName, organization, replyTo, signature },
    });

    return NextResponse.json({
      success: true,
      identity: {
        displayName: displayName || '',
        organization: organization || '',
        replyTo: replyTo || '',
        signature: signature || '',
      },
    });
  }

  if (action === 'send') {
    const clientIp = getClientIp(req);
    const allowed = await checkRateLimit('WEBMAIL_SEND', `${user.id}:${clientIp}`, 30, 60);
    if (!allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded. Please wait before sending more emails.' }, { status: 429 });
    }

    // Enforce shared storage pool quota across all mailboxes in the service
    const isUnlimited = mb.service.planName === 'MAIL-UNLIMITED' || (user.role === 'ADMIN' && mb.service.hourlyRate === 0);
    if (!isUnlimited) {
      const planStorageMb = resolveEmailPlanStorageMb(mb.service.planName, null, mb.service.storageGb);
      const serviceMailboxes = await prisma.emailMailbox.findMany({
        where: { serviceId },
        select: { email: true },
      });
      const usageList = await getMailboxUsageFromNode(serviceMailboxes.map((m) => m.email)).catch(() => []);
      const totalUsedBytes = usageList.reduce((sum, u) => sum + (u?.usedBytes || 0), 0);
      if (totalUsedBytes >= planStorageMb * 1024 * 1024) {
        return NextResponse.json(
          { error: `Shared storage pool quota (${planStorageMb} MB) exceeded. Please delete old emails or upgrade your plan.` },
          { status: 403 }
        );
      }
    }

    const cleanHeader = (v: string) => v.replace(/[\r\n]+/g, ' ').trim();
    const parseAddrList = (v: any) =>
      Array.isArray(v)
        ? v.map((x: any) => cleanHeader(String(x))).filter(Boolean)
        : String(v || '')
            .split(',')
            .map((x) => cleanHeader(x))
            .filter(Boolean);

    if (mb.domain.domain !== DEFAULT_SHARED_MAIL_DOMAIN && !mb.domain.dnsVerified) {
      return NextResponse.json(
        {
          error: `Domain '${mb.domain.domain}' DNS (MX, SPF, DKIM, DMARC) is not verified yet. Please verify your DNS records before sending emails.`,
        },
        { status: 403 }
      );
    }

    const to = parseAddrList(body?.to);
    const cc = parseAddrList(body?.cc);
    const bcc = parseAddrList(body?.bcc);
    const fromName = body?.fromName ? cleanHeader(String(body.fromName)).slice(0, 100) : undefined;
    const organization = body?.organization ? cleanHeader(String(body.organization)).slice(0, 100) : undefined;
    const replyTo = body?.replyTo ? cleanHeader(String(body.replyTo)) : undefined;
    const subject = cleanHeader(String(body?.subject || '(No Subject)'));
    const text = body?.text ? String(body.text) : undefined;
    const html = body?.html ? String(body.html) : undefined;
    const inReplyTo = body?.inReplyTo ? cleanHeader(String(body.inReplyTo)) : undefined;
    const rawAttachments = Array.isArray(body?.attachments) ? body.attachments : [];

    const totalRecipients = to.length + cc.length + bcc.length;
    if (totalRecipients === 0) {
      return NextResponse.json({ error: 'At least one recipient is required.' }, { status: 400 });
    }
    if (totalRecipients > 50) {
      return NextResponse.json({ error: 'Maximum 50 recipients per email.' }, { status: 400 });
    }
    if (rawAttachments.length > 10) {
      return NextResponse.json({ error: 'Maximum 10 attachments per email.' }, { status: 400 });
    }

    let totalAttBytes = 0;
    const attachments = rawAttachments.map((a: any) => {
      const b64 = String(a?.contentBase64 || '');
      totalAttBytes += Math.floor((b64.length * 3) / 4);
      return {
        filename: cleanHeader(String(a?.filename || 'attachment.bin')).slice(0, 180),
        contentType: cleanHeader(String(a?.contentType || 'application/octet-stream')).slice(0, 120),
        contentBase64: b64,
      };
    });
    if (totalAttBytes > 25 * 1024 * 1024) {
      return NextResponse.json({ error: 'Total attachments exceed 25 MB limit.' }, { status: 400 });
    }

    // Enforce plan dailySendLimit per service (24h sliding window)
    const dailyLimit = Math.max(1, Number(mb.service.dailySendLimit) || 300);
    const withinDailyLimit = await checkRateLimit('EMAIL_DAILY_SEND', `svc:${serviceId}`, dailyLimit, 86400);
    if (!withinDailyLimit) {
      return NextResponse.json(
        { error: `Daily send limit (${dailyLimit}/day for ${mb.service.planName}) reached.` },
        { status: 429 }
      );
    }

    const res = await sendMailViaNode({
      from: mb.email,
      fromName,
      organization,
      to,
      cc,
      bcc,
      subject,
      text,
      html,
      replyTo,
      inReplyTo,
      attachments,
      authUser: mb.email,
    });

    // Append sent copy to IMAP Sent folder & remove draft if sent from a draft
    const draftUid = Number(body?.draftUid);
    if (res.rawBase64 || (Number.isFinite(draftUid) && draftUid > 0)) {
      let client: ImapFlow | null = null;
      try {
        client = await getImapClient(mb.email, password);
        if (res.rawBase64) {
          const sentFolder = await resolveSpecialFolder(client, '\\Sent', 'Sent');
          await client.append(sentFolder, Buffer.from(res.rawBase64, 'base64'), ['\\Seen']).catch(() => {});
        }
        if (Number.isFinite(draftUid) && draftUid > 0) {
          const draftsFolder = await resolveSpecialFolder(client, '\\Drafts', 'Drafts');
          const lock = await client.getMailboxLock(draftsFolder);
          try {
            await client.messageDelete(String(draftUid), { uid: true }).catch(() => {});
          } finally {
            lock.release();
          }
        }
      } catch {
      } finally {
        if (client) await client.logout().catch(() => {});
      }
    }

    return NextResponse.json({ success: true, data: { status: res.status, messageId: res.messageId } });
  }

  if (action === 'saveDraft') {
    const cleanHeader = (v: string) => v.replace(/[\r\n]+/g, ' ').trim();
    const parseAddrList = (v: any) =>
      Array.isArray(v)
        ? v.map((x: any) => cleanHeader(String(x))).filter(Boolean)
        : String(v || '')
            .split(',')
            .map((x) => cleanHeader(x))
            .filter(Boolean);

    if (mb.domain.domain !== DEFAULT_SHARED_MAIL_DOMAIN && !mb.domain.dnsVerified) {
      return NextResponse.json(
        {
          error: `Domain '${mb.domain.domain}' DNS (MX, SPF, DKIM, DMARC) is not verified yet. Please verify your DNS records before sending emails.`,
        },
        { status: 403 }
      );
    }

    const to = parseAddrList(body?.to);
    const cc = parseAddrList(body?.cc);
    const bcc = parseAddrList(body?.bcc);
    const fromName = body?.fromName ? cleanHeader(String(body.fromName)).slice(0, 100) : undefined;
    const replyTo = body?.replyTo ? cleanHeader(String(body.replyTo)) : undefined;
    const subject = cleanHeader(String(body?.subject || '(No Subject)'));
    const text = body?.text ? String(body.text) : undefined;
    const html = body?.html ? String(body.html) : undefined;
    const inReplyTo = body?.inReplyTo ? cleanHeader(String(body.inReplyTo)) : undefined;
    const rawAttachments = Array.isArray(body?.attachments) ? body.attachments : [];
    const oldDraftUid = Number(body?.draftUid);

    if (rawAttachments.length > 10) {
      return NextResponse.json({ error: 'Maximum 10 attachments per draft.' }, { status: 400 });
    }

    let totalAttBytes = 0;
    const attachments = rawAttachments.map((a: any) => {
      const b64 = String(a?.contentBase64 || '');
      totalAttBytes += Math.floor((b64.length * 3) / 4);
      return {
        filename: cleanHeader(String(a?.filename || 'attachment.bin')).slice(0, 180),
        contentType: cleanHeader(String(a?.contentType || 'application/octet-stream')).slice(0, 120),
        content: Buffer.from(b64, 'base64'),
      };
    });
    if (totalAttBytes > 25 * 1024 * 1024) {
      return NextResponse.json({ error: 'Total attachments exceed 25 MB limit.' }, { status: 400 });
    }

    const streamTransporter = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const compiled = await streamTransporter.sendMail({
      from: fromName ? `"${fromName.replace(/"/g, '')}" <${mb.email}>` : mb.email,
      to: to.length ? to : undefined,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      replyTo,
      inReplyTo,
      subject,
      text,
      html,
      attachments,
    });

    const rawBuffer = compiled.message as Buffer;
    let client: ImapFlow | null = null;
    try {
      client = await getImapClient(mb.email, password);
      const draftsFolder = await resolveSpecialFolder(client, '\\Drafts', 'Drafts');
      if (Number.isFinite(oldDraftUid) && oldDraftUid > 0) {
        const lock = await client.getMailboxLock(draftsFolder);
        try {
          await client.messageDelete(String(oldDraftUid), { uid: true }).catch(() => {});
        } finally {
          lock.release();
        }
      }
      const appendRes = await client.append(draftsFolder, rawBuffer, ['\\Seen', '\\Draft']);
      const newUid = appendRes && typeof appendRes === 'object' ? (appendRes as any).uid ?? null : null;
      return NextResponse.json({ success: true, draftUid: newUid, folder: draftsFolder });
    } catch (err: any) {
      console.error('Webmail saveDraft error:', err);
      return NextResponse.json({ error: err?.message || 'Failed to save draft' }, { status: 500 });
    } finally {
      if (client) await client.logout().catch(() => {});
    }
  }

  const folder = String(body?.folder || 'INBOX');
  const uids: number[] = Array.isArray(body?.uids)
    ? body.uids.map((u: any) => Number(u)).filter((n: number) => Number.isFinite(n))
    : Number.isFinite(Number(body?.uid))
    ? [Number(body.uid)]
    : [];

  if (uids.length === 0) {
    return NextResponse.json({ error: 'Valid uid or uids is required' }, { status: 400 });
  }

  const uidRange = uids.join(',');
  let client: ImapFlow | null = null;
  try {
    client = await getImapClient(mb.email, password);
    const lock = await client.getMailboxLock(folder);
    try {
      if (action === 'delete') {
        await client.messageDelete(uidRange, { uid: true });
      } else if (action === 'move') {
        const destination = String(body?.destination || 'Trash');
        await client.messageMove(uidRange, destination, { uid: true });
        if (destination.toLowerCase() === 'junk') {
          for (const uid of uids.slice(0, 5)) {
            client.fetchOne(String(uid), { source: true }, { uid: true }).then((m) => {
              if (m && typeof m === 'object' && m.source) {
                learnSpamOnNode('spam', Buffer.from(m.source).toString('base64')).catch(() => {});
              }
            }).catch(() => {});
          }
        } else if (folder.toLowerCase() === 'junk' && destination.toUpperCase() === 'INBOX') {
          for (const uid of uids.slice(0, 5)) {
            client.fetchOne(String(uid), { source: true }, { uid: true }).then((m) => {
              if (m && typeof m === 'object' && m.source) {
                learnSpamOnNode('ham', Buffer.from(m.source).toString('base64')).catch(() => {});
              }
            }).catch(() => {});
          }
        }
      } else if (action === 'markRead') {
        await client.messageFlagsAdd(uidRange, ['\\Seen'], { uid: true });
      } else if (action === 'markUnread') {
        await client.messageFlagsRemove(uidRange, ['\\Seen'], { uid: true });
      } else if (action === 'star') {
        await client.messageFlagsAdd(uidRange, ['\\Flagged'], { uid: true });
      } else if (action === 'unstar') {
        await client.messageFlagsRemove(uidRange, ['\\Flagged'], { uid: true });
      }
      return NextResponse.json({ success: true });
    } finally {
      lock.release();
    }
  } finally {
    if (client) await client.logout().catch(() => {});
  }
}
