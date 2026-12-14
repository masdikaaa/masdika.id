import { NextRequest, NextResponse } from "next/server";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import DOMPurify from "isomorphic-dompurify";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey, emailApiError, parseEmailServiceId } from "@/lib/email-api";
import { decryptDeterministic } from "@/lib/encryption";
import { getSmtpRuntimeConfig, learnSpamOnNode } from "@/lib/kumo-mail";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function getImapClient(email: string, password: string) {
  const cfg = await getSmtpRuntimeConfig();
  let host = cfg.imapHost || cfg.smtpHost || "";
  try {
    const parsedUrl = new URL(cfg.apiUrl);
    if (parsedUrl.hostname) host = parsedUrl.hostname;
  } catch {}
  if (!host) {
    throw new Error("IMAP host is not configured in Admin Settings.");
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

const cleanHdr = (v: string) => v.replace(/[\r\n]+/g, " ").trim();

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_MSG_READ", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  const mailboxId = Number(req.nextUrl.searchParams.get("mailboxId"));
  if (!serviceId || !Number.isFinite(mailboxId)) {
    return emailApiError("Valid service ID and mailboxId query param are required", 400);
  }

  const folder = (req.nextUrl.searchParams.get("folder") || "INBOX").replace(/[\r\n]/g, "").trim() || "INBOX";
  const uidParam = req.nextUrl.searchParams.get("uid");
  const query = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id, isSuspended: false },
    include: { service: { select: { status: true } } },
  });
  if (!mb || mb.service.status !== "RUNNING") {
    return emailApiError("Active mailbox not found or service is not running", 403);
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
          return emailApiError("Message not found", 404);
        }
        const parsed = await simpleParser(msg.source);
        const rawHtml = typeof parsed.html === "string" ? parsed.html : "";
        const safeHtml = rawHtml
          ? DOMPurify.sanitize(rawHtml, {
              ADD_TAGS: ["style"],
              ADD_ATTR: ["target", "style", "class", "bgcolor", "align", "valign", "width", "height"],
            })
          : null;

        return NextResponse.json({
          success: true,
          message: {
            uid,
            messageId: parsed.messageId || null,
            subject: parsed.subject || "(No Subject)",
            from: parsed.from?.text || "",
            to: Array.isArray(parsed.to) ? parsed.to.map((t) => t.text).join(", ") : parsed.to?.text || "",
            cc: Array.isArray(parsed.cc) ? parsed.cc.map((t) => t.text).join(", ") : parsed.cc?.text || "",
            date: parsed.date?.toISOString() || null,
            flagged: msg.flags?.has("\\Flagged") ?? false,
            html: safeHtml,
            text: parsed.text || "",
          },
        });
      }

      const status = await client.status(folder, { messages: true, unseen: true });
      const total = (status && typeof status === "object" ? status.messages : 0) || 0;
      const messages: any[] = [];
      if (total > 0) {
        const start = Math.max(1, total - 99);
        for await (const msg of client.fetch(`${start}:${total}`, {
          envelope: true,
          flags: true,
          uid: true,
          size: true,
        })) {
          const fromObj = msg.envelope?.from?.[0];
          const toObj = msg.envelope?.to?.[0];
          const item = {
            uid: msg.uid,
            subject: msg.envelope?.subject || "(No Subject)",
            fromName: fromObj?.name || "",
            fromAddress: fromObj?.address || "",
            toAddress: toObj?.address || "",
            size: typeof msg.size === "number" ? msg.size : 0,
            date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : null,
            seen: msg.flags?.has("\\Seen") ?? false,
            flagged: msg.flags?.has("\\Flagged") ?? false,
          };
          if (
            !query ||
            item.subject.toLowerCase().includes(query) ||
            item.fromAddress.toLowerCase().includes(query) ||
            item.toAddress.toLowerCase().includes(query)
          ) {
            messages.push(item);
          }
        }
        messages.reverse();
      }

      return NextResponse.json({
        success: true,
        folder,
        folders,
        total,
        unseen: (status && typeof status === "object" ? status.unseen : 0) || 0,
        messages,
      });
    } finally {
      lock.release();
    }
  } catch (err: any) {
    return emailApiError(err?.message || "Failed to load IMAP messages", 500);
  } finally {
    if (client) await client.logout().catch(() => {});
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_MSG_ACTION", max: 60, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const { id } = await props.params;
  const serviceId = parseEmailServiceId(id);
  const body = await req.json().catch(() => null);
  const mailboxId = Number(body?.mailboxId);
  if (!serviceId || !Number.isFinite(mailboxId)) {
    return emailApiError("Valid service ID and mailboxId are required", 400);
  }

  const mb = await prisma.emailMailbox.findFirst({
    where: { id: mailboxId, serviceId, userId: user.id, isSuspended: false },
    include: { service: { select: { status: true } } },
  });
  if (!mb || mb.service.status !== "RUNNING") {
    return emailApiError("Active mailbox not found or service is not running", 403);
  }

  const action = String(body?.action || "");
  const password = decryptDeterministic(mb.passwordEnc) || mb.passwordEnc;

  if (action === "saveDraft") {
    const to = cleanHdr(String(body?.to || ""));
    const subject = cleanHdr(String(body?.subject || "(No Subject)"));
    const text = String(body?.text || "");
    const rawDraft = [
      `From: ${mb.email}`,
      ...(to ? [`To: ${to}`] : []),
      `Subject: ${subject}`,
      `Date: ${new Date().toUTCString()}`,
      `Content-Type: text/plain; charset=utf-8`,
      "",
      text,
    ].join("\r\n");

    let client: ImapFlow | null = null;
    try {
      client = await getImapClient(mb.email, password);
      await client.append("Drafts", Buffer.from(rawDraft, "utf8"), ["\\Draft", "\\Seen"]);
      return NextResponse.json({ success: true, message: "Draft saved to Drafts folder." });
    } catch (err: any) {
      return emailApiError(err?.message || "Failed to save draft", 500);
    } finally {
      if (client) await client.logout().catch(() => {});
    }
  }

  const folder = String(body?.folder || "INBOX").replace(/[\r\n]/g, "").trim() || "INBOX";
  const uids: number[] = Array.isArray(body?.uids)
    ? body.uids.map((u: any) => Number(u)).filter((n: number) => Number.isFinite(n))
    : Number.isFinite(Number(body?.uid))
    ? [Number(body.uid)]
    : [];

  if (uids.length === 0) {
    return emailApiError("Valid uid or uids is required", 400);
  }

  const allowedActions = new Set(["delete", "move", "markRead", "markUnread", "star", "unstar"]);
  if (!allowedActions.has(action)) {
    return emailApiError("Invalid action. Supported: saveDraft, move, delete, markRead, markUnread, star, unstar", 400);
  }

  const uidRange = uids.join(",");
  let client: ImapFlow | null = null;
  try {
    client = await getImapClient(mb.email, password);
    const lock = await client.getMailboxLock(folder);
    try {
      if (action === "delete") {
        await client.messageDelete(uidRange, { uid: true });
      } else if (action === "move") {
        const destination = String(body?.destination || "Trash").replace(/[\r\n]/g, "").trim() || "Trash";
        await client.messageMove(uidRange, destination, { uid: true });
        if (destination.toLowerCase() === "junk") {
          for (const uid of uids.slice(0, 5)) {
            client.fetchOne(String(uid), { source: true }, { uid: true }).then((m) => {
              if (m && typeof m === "object" && m.source) {
                learnSpamOnNode("spam", Buffer.from(m.source).toString("base64")).catch(() => {});
              }
            }).catch(() => {});
          }
        } else if (folder.toLowerCase() === "junk" && destination.toUpperCase() === "INBOX") {
          for (const uid of uids.slice(0, 5)) {
            client.fetchOne(String(uid), { source: true }, { uid: true }).then((m) => {
              if (m && typeof m === "object" && m.source) {
                learnSpamOnNode("ham", Buffer.from(m.source).toString("base64")).catch(() => {});
              }
            }).catch(() => {});
          }
        }
      } else if (action === "markRead") {
        await client.messageFlagsAdd(uidRange, ["\\Seen"], { uid: true });
      } else if (action === "markUnread") {
        await client.messageFlagsRemove(uidRange, ["\\Seen"], { uid: true });
      } else if (action === "star") {
        await client.messageFlagsAdd(uidRange, ["\\Flagged"], { uid: true });
      } else if (action === "unstar") {
        await client.messageFlagsRemove(uidRange, ["\\Flagged"], { uid: true });
      }
      return NextResponse.json({ success: true });
    } finally {
      lock.release();
    }
  } catch (err: any) {
    return emailApiError(err?.message || "Failed to execute message action", 500);
  } finally {
    if (client) await client.logout().catch(() => {});
  }
}
