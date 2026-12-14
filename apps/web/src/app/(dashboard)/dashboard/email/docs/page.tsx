"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Bot,
  Check,
  ChevronLeft,
  Copy,
  Globe,
  Inbox,
  KeyRound,
  Layers,
  Mail,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { useTheme } from "@/components/ThemeProvider";

type Lang = "curl" | "node" | "python";
type Category = "ALL" | "SERVICES" | "SEND" | "MESSAGES" | "DOMAINS" | "MAILBOXES" | "LOGS";

interface EndpointSpec {
  id: string;
  category: Exclude<Category, "ALL">;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  title: string;
  description: string;
  body?: Record<string, any>;
  responseStatus: string;
  response: Record<string, any>;
}

const ENDPOINTS: EndpointSpec[] = [
  {
    id: "list-email-services",
    category: "SERVICES",
    method: "GET",
    path: "/api/v1/email",
    title: "List Email & SMTP Services",
    description:
      "Returns all active Email & SMTP Relay services, configured domains, mailboxes, and SMTP/IMAP connection hosts. Requires an EMAIL or ALL API key.",
    responseStatus: "200 OK",
    response: {
      success: true,
      smtp: {
        host: "smtp.masdikacloud.my.id",
        port: 587,
        imapHost: "smtp.masdikacloud.my.id",
        imapPort: 993,
      },
      data: [
        {
          id: 12,
          name: "MASDIKA",
          planName: "Mail Nano 500 MB",
          status: "RUNNING",
          dailySendLimit: 300,
          mailboxes: [
            {
              id: 5,
              email: "noreply@masdikacloud.my.id",
              quotaMb: 500,
              isSuspended: false,
            },
          ],
        },
      ],
    },
  },
  {
    id: "send-email",
    category: "SEND",
    method: "POST",
    path: "/api/v1/email/send",
    title: "Send Transactional Email",
    description:
      "Sends an email via Masdika Email & SMTP Relay from one of your active mailboxes. Enforces service status, daily send limit, and attachment limits (max 25 MB).",
    body: {
      from: "noreply@masdikacloud.my.id",
      fromName: "Masdika App",
      to: ["customer@example.com"],
      subject: "Your Verification Code",
      html: "<h2>Hello!</h2><p>Your OTP code is <strong>482910</strong>.</p>",
      text: "Hello! Your OTP code is 482910.",
    },
    responseStatus: "200 OK",
    response: {
      success: true,
      data: {
        serviceId: 12,
        from: "noreply@masdikacloud.my.id",
        status: "queued",
        messageId: "<abc123@masdikacloud.my.id>",
      },
    },
  },
  {
    id: "list-email-messages",
    category: "MESSAGES",
    method: "GET",
    path: "/api/v1/email/12/messages?mailboxId=5&folder=INBOX",
    title: "List Folders & Messages (INBOX / Sent / Drafts / Junk / Trash)",
    description:
      "Lists IMAP folders with unread counts and messages in any folder (INBOX, Sent, Drafts, Junk, Trash). Add &uid=42 to read full message body/HTML, or &q=keyword to search.",
    responseStatus: "200 OK",
    response: {
      success: true,
      folder: "INBOX",
      folders: [
        { path: "INBOX", unseen: 1, messages: 7 },
        { path: "Sent", unseen: 0, messages: 12 },
        { path: "Drafts", unseen: 0, messages: 2 },
        { path: "Junk", unseen: 0, messages: 3 },
        { path: "Trash", unseen: 0, messages: 0 },
      ],
      messages: [
        { uid: 42, subject: "Welcome", fromAddress: "user@example.com", seen: false, flagged: false },
      ],
    },
  },
  {
    id: "manage-email-messages",
    category: "MESSAGES",
    method: "POST",
    path: "/api/v1/email/12/messages",
    title: "Message Actions & Save Draft (Move / Junk / Trash / Star / Draft)",
    description:
      "Performs IMAP actions: saveDraft (saves to Drafts), move (e.g. destination: 'Junk', 'Trash', 'INBOX' with auto spam/ham learning), delete, markRead, markUnread, star, or unstar.",
    body: {
      mailboxId: 5,
      action: "move",
      folder: "INBOX",
      uids: [42],
      destination: "Junk",
    },
    responseStatus: "200 OK",
    response: { success: true },
  },
  {
    id: "save-email-draft",
    category: "MESSAGES",
    method: "POST",
    path: "/api/v1/email/12/messages",
    title: "Save Email Draft",
    description: "Appends a draft email directly into the mailbox's IMAP Drafts folder.",
    body: {
      mailboxId: 5,
      action: "saveDraft",
      to: "client@example.com",
      subject: "Draft Proposal",
      text: "Hi, here is the draft...",
    },
    responseStatus: "200 OK",
    response: { success: true, message: "Draft saved to Drafts folder." },
  },
  {
    id: "list-email-domains",
    category: "DOMAINS",
    method: "GET",
    path: "/api/v1/email/12/domains",
    title: "List Domains & DNS Records",
    description: "Lists all configured domains and their MX, SPF, DKIM, and DMARC records.",
    responseStatus: "200 OK",
    response: {
      success: true,
      data: [{ id: 1, domain: "masdikacloud.my.id", dkimSelector: "kumo", dnsVerified: true }],
    },
  },
  {
    id: "add-email-domain",
    category: "DOMAINS",
    method: "POST",
    path: "/api/v1/email/12/domains",
    title: "Add Custom Domain",
    description: "Adds a custom domain and provisions cryptographic DKIM keys on the mail node.",
    body: { domain: "mail.yourdomain.com" },
    responseStatus: "201 Created",
    response: { success: true, data: { id: 9, domain: "mail.yourdomain.com", dkimSelector: "kumo" } },
  },
  {
    id: "patch-email-domain",
    category: "DOMAINS",
    method: "PATCH",
    path: "/api/v1/email/12/domains",
    title: "Verify DNS / Rotate DKIM / Update DMARC Policy",
    description:
      "Supports action: 'verify-dns', 'rotate-dkim' (optional selector), or 'update-dmarc' (policy: 'none' | 'quarantine' | 'reject', rua, adkim, aspf, pct).",
    body: { domainId: 9, action: "rotate-dkim", selector: "kumo2026" },
    responseStatus: "200 OK",
    response: { success: true, message: "DKIM selector rotated to 'kumo2026'." },
  },
  {
    id: "delete-email-domain",
    category: "DOMAINS",
    method: "DELETE",
    path: "/api/v1/email/12/domains?domainId=9",
    title: "Delete Custom Domain",
    description: "Deletes a custom domain and its DKIM keys from the mail node.",
    responseStatus: "200 OK",
    response: { success: true, message: "Domain 'mail.yourdomain.com' deleted." },
  },
  {
    id: "list-email-mailboxes",
    category: "MAILBOXES",
    method: "GET",
    path: "/api/v1/email/12/mailboxes",
    title: "List Service Mailboxes",
    description:
      "Lists all mailboxes and their server-allocated storage quota (MB) for an Email & SMTP service.",
    responseStatus: "200 OK",
    response: {
      success: true,
      data: [
        {
          id: 5,
          domainId: 1,
          localPart: "noreply",
          email: "noreply@masdikacloud.my.id",
          quotaMb: 500,
          isSuspended: false,
        },
      ],
    },
  },
  {
    id: "create-email-mailbox",
    category: "MAILBOXES",
    method: "POST",
    path: "/api/v1/email/12/mailboxes",
    title: "Create Mailbox",
    description:
      "Provisions a new mailbox on your Email & SMTP service. Storage quota is automatically allocated by the server based on your plan.",
    body: {
      domainId: 1,
      localPart: "support",
      password: "StrongPassword123!",
    },
    responseStatus: "201 Created",
    response: {
      success: true,
      data: {
        id: 6,
        domainId: 1,
        localPart: "support",
        email: "support@masdikacloud.my.id",
        quotaMb: 250,
      },
    },
  },
  {
    id: "update-mailbox-password",
    category: "MAILBOXES",
    method: "PATCH",
    path: "/api/v1/email/12/mailboxes",
    title: "Change Mailbox Password",
    description: "Updates a mailbox password on both KumoMTA/Dovecot and the database.",
    body: { mailboxId: 5, password: "NewStrongPassword123!" },
    responseStatus: "200 OK",
    response: { success: true, message: "Password for noreply@masdikacloud.my.id updated." },
  },
  {
    id: "delete-mailbox",
    category: "MAILBOXES",
    method: "DELETE",
    path: "/api/v1/email/12/mailboxes?mailboxId=6",
    title: "Delete Mailbox",
    description: "Permanently deletes a mailbox and its stored messages from the mail node.",
    responseStatus: "200 OK",
    response: { success: true, message: "Mailbox 'support@masdikacloud.my.id' deleted." },
  },
  {
    id: "autoresponder-config",
    category: "MAILBOXES",
    method: "PUT",
    path: "/api/v1/email/12/mailboxes/5/autoresponder",
    title: "Configure Auto-Reply / Out-of-Office",
    description: "Enables, updates, or disables automatic Out-of-Office replies for a mailbox (also supports GET).",
    body: {
      enabled: true,
      subject: "Out of Office",
      body: "Thank you for your email. We will reply within 24 hours.",
    },
    responseStatus: "200 OK",
    response: { success: true, autoresponder: { enabled: true, subject: "Out of Office" } },
  },
  {
    id: "email-delivery-logs",
    category: "LOGS",
    method: "GET",
    path: "/api/v1/email/12/logs?limit=25",
    title: "Get Email Delivery Logs",
    description:
      "Fetches recent SMTP delivery, bounce, and deferral telemetry logs for an Email & SMTP service.",
    responseStatus: "200 OK",
    response: {
      success: true,
      data: [
        {
          id: 901,
          type: "DELIVERY",
          sender: "noreply@masdikacloud.my.id",
          recipient: "customer@example.com",
          code: 250,
          message: "250 2.0.0 OK",
          eventTime: "2026-12-01T00:15:00.000Z",
        },
      ],
    },
  },
];

const CATEGORIES: { key: Category; label: string; icon: any }[] = [
  { key: "ALL", label: "All Endpoints", icon: Layers },
  { key: "SERVICES", label: "Services", icon: Mail },
  { key: "SEND", label: "Send Email", icon: Send },
  { key: "MESSAGES", label: "Folders & Messages", icon: Inbox },
  { key: "DOMAINS", label: "Domains & DKIM", icon: Globe },
  { key: "MAILBOXES", label: "Mailboxes & Auto-reply", icon: Bot },
  { key: "LOGS", label: "Delivery Logs", icon: Activity },
];

function buildSnippet(lang: Lang, baseUrl: string, ep: EndpointSpec): string {
  const url = `${baseUrl}${ep.path}`;
  const bodyJson = ep.body ? JSON.stringify(ep.body, null, 2) : null;

  if (lang === "curl") {
    if (ep.method === "GET") {
      return `curl -X GET "${url}" \\\n  -H "Authorization: Bearer YOUR_EMAIL_API_KEY"`;
    }
    return `curl -X ${ep.method} "${url}" \\\n  -H "Authorization: Bearer YOUR_EMAIL_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${bodyJson}'`;
  }

  if (lang === "node") {
    if (ep.method === "GET") {
      return `const res = await fetch("${url}", {\n  method: "GET",\n  headers: { "Authorization": "Bearer YOUR_EMAIL_API_KEY" },\n});\nconst data = await res.json();\nconsole.log(data);`;
    }
    return `const res = await fetch("${url}", {\n  method: "${ep.method}",\n  headers: {\n    "Authorization": "Bearer YOUR_EMAIL_API_KEY",\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify(${bodyJson}),\n});\nconst data = await res.json();\nconsole.log(data);`;
  }

  if (ep.method === "GET") {
    return `import requests\n\nres = requests.get(\n    "${url}",\n    headers={"Authorization": "Bearer YOUR_EMAIL_API_KEY"},\n    timeout=30,\n)\nprint(res.json())`;
  }
  return `import requests\n\nres = requests.${ep.method.toLowerCase()}(\n    "${url}",\n    headers={\n        "Authorization": "Bearer YOUR_EMAIL_API_KEY",\n        "Content-Type": "application/json",\n    },\n    json=${bodyJson},\n    timeout=30,\n)\nprint(res.json())`;
}

export default function EmailApiDocsPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [baseUrl, setBaseUrl] = useState("https://www.masdika.id");
  const [category, setCategory] = useState<Category>("ALL");
  const [lang, setLang] = useState<Lang>("curl");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const host = window.location.hostname;
      if (host === "localhost" || host === "127.0.0.1") {
        setBaseUrl(window.location.origin);
      } else {
        setBaseUrl("https://www.masdika.id");
      }
    }
  }, []);

  const filteredEndpoints = useMemo(
    () => (category === "ALL" ? ENDPOINTS : ENDPOINTS.filter((e) => e.category === category)),
    [category]
  );

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back();
            } else {
              router.push("/dashboard/email");
            }
          }}
          className={cn(
            "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-xl transition-all border w-fit cursor-pointer",
            isDark
              ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
              : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
          Back to Email &amp; SMTP
        </button>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <h1 className={cn("text-xl sm:text-2xl font-extrabold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            Email &amp; SMTP API Documentation
          </h1>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/25">
            v1 • {ENDPOINTS.length} Endpoints • REST + SMTP
          </span>
        </div>
        <p className={cn("text-xs sm:text-sm max-w-3xl", isDark ? "text-zinc-400" : "text-slate-600")}>
          Complete REST API reference for listing Email &amp; SMTP services, sending transactional emails, provisioning mailboxes, and querying delivery telemetry.
        </p>
      </div>

      {/* Authentication & Rate Limits Card */}
      <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-2.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <div className="flex items-center gap-2 text-sm font-bold">
          <KeyRound className="w-4 h-4 text-cyan-400" />
          <span className={isDark ? "text-white" : "text-slate-900"}>Authentication &amp; Rate Limits</span>
        </div>
        <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
          Generate your 1 Email &amp; SMTP API Key inside your Email service&apos;s{" "}
          <span className="font-semibold text-cyan-400">SMTP Docs → REST API &amp; Keys</span> tab. Include it in every request using{" "}
          <code className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 font-mono">Authorization: Bearer &lt;API_KEY&gt;</code> or{" "}
          <code className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 font-mono">x-api-key: &lt;API_KEY&gt;</code>.
        </p>
        <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-semibold">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>Rate limit: 120 GET/min, 60 sends/min • Enforces plan dailySendLimit &amp; server-controlled quota</span>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className={cn("inline-flex items-center gap-1.5 p-1 rounded-xl border min-w-max", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = category === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategory(cat.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                  active
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : isDark
                    ? "text-zinc-400 hover:text-white hover:bg-white/5"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Endpoints List */}
      <div className="space-y-5">
        {filteredEndpoints.map((ep) => {
          const code = buildSnippet(lang, baseUrl, ep);
          const respJson = JSON.stringify(ep.response, null, 2);
          return (
            <div
              key={ep.id}
              className={cn(
                "rounded-2xl border p-4 sm:p-6 space-y-4",
                isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-md text-[11px] font-bold font-mono border",
                      ep.method === "GET"
                        ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                        : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                    )}
                  >
                    {ep.method}
                  </span>
                  <code className={cn("text-xs sm:text-sm font-mono font-bold break-all", isDark ? "text-white" : "text-slate-900")}>
                    {ep.path}
                  </code>
                </div>
                <span className="text-[11px] font-mono text-emerald-400 font-semibold">{ep.responseStatus}</span>
              </div>

              <div>
                <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>{ep.title}</h2>
                <p className={cn("text-xs mt-1 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>{ep.description}</p>
              </div>

              {/* macOS-style Code Window */}
              <div className={cn("rounded-2xl border overflow-hidden", isDark ? "border-white/[0.1] bg-[#0b0d12]" : "border-slate-200 bg-slate-50")}>
                <div className={cn("flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b", isDark ? "bg-[#12151e] border-white/[0.07]" : "bg-slate-100 border-slate-200")}>
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] shrink-0" />
                      <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] shrink-0" />
                      <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] shrink-0" />
                    </div>
                    <HorizontalScrollRow isDark={isDark} className="flex-1 min-w-0" innerClassName="gap-1">
                      {(
                        [
                          { id: "curl", label: "cURL" },
                          { id: "node", label: "Node.js" },
                          { id: "python", label: "Python" },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setLang(l.id)}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0",
                            lang === l.id
                              ? "bg-cyan-400 text-slate-950"
                              : isDark
                              ? "text-zinc-400 hover:text-white hover:bg-white/5"
                              : "text-slate-600 hover:bg-slate-200"
                          )}
                        >
                          {l.label}
                        </button>
                      ))}
                    </HorizontalScrollRow>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(code, `req-${ep.id}`)}
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0",
                      isDark ? "text-cyan-400 hover:text-cyan-300" : "text-cyan-600 hover:text-cyan-700"
                    )}
                    title="Copy code snippet"
                  >
                    {copiedId === `req-${ep.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === `req-${ep.id}` ? "Copied" : "Copy Code"}</span>
                  </button>
                </div>
                <pre className={cn("p-4 text-[11px] sm:text-xs font-mono overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden leading-relaxed", isDark ? "text-zinc-200" : "text-slate-800")}>
                  <code>{code}</code>
                </pre>
              </div>

              {/* Response Preview */}
              <div className={cn("rounded-xl border overflow-hidden", isDark ? "border-white/[0.06] bg-[#111115]" : "border-slate-200 bg-slate-50")}>
                <div className={cn("flex items-center justify-between px-3.5 py-2 border-b text-[11px] font-mono", isDark ? "border-white/[0.06] text-zinc-400" : "border-slate-200 text-slate-600")}>
                  <span>Response ({ep.responseStatus})</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(respJson, `res-${ep.id}`)}
                    className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    {copiedId === `res-${ep.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    Copy JSON
                  </button>
                </div>
                <pre className={cn("p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed", isDark ? "text-zinc-300" : "text-slate-700")}>
                  <code>{respJson}</code>
                </pre>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
