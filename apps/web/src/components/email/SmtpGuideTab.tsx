"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  Globe,
  Inbox,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  Users,
  Zap,
} from "lucide-react";
import {
  SiLaravel,
  SiNodedotjs,
  SiPython,
  SiPhp,
  SiGo,
} from "react-icons/si";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { toast } from "sonner";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

interface SmtpGuideTabProps {
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  publicIp?: string;
  sampleEmail: string;
  dailySendLimit: number;
  planName: string;
  isDark: boolean;
  onGoMailboxes: () => void;
}

type GuideSection = "snippets" | "rest_api" | "dns_auth" | "features" | "deliverability" | "clients";
type LangTab = "env" | "nodejs" | "python" | "php" | "go" | "curl";
type RestLangTab = "curl" | "nodejs" | "python" | "php";

export function SmtpGuideTab({
  smtpHost,
  smtpPort,
  imapHost,
  imapPort,
  publicIp,
  sampleEmail,
  dailySendLimit,
  planName,
  isDark,
  onGoMailboxes,
}: SmtpGuideTabProps) {
  const [section, setSection] = useState<GuideSection>("snippets");
  const [lang, setLang] = useState<LangTab>("env");
  const [restLang, setRestLang] = useState<RestLangTab>("curl");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [emailKeys, setEmailKeys] = useState<any[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<any | null>(null);
  const [revokingKeyId, setRevokingKeyId] = useState<number | null>(null);
  const [revealedKeyIds, setRevealedKeyIds] = useState<Record<number, boolean>>({});
  const [newKeyName, setNewKeyName] = useState("");

  const baseUrl =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
      ? window.location.origin
      : "https://www.masdika.id";

  const fetchEmailKeys = async () => {
    setLoadingKeys(true);
    try {
      const res = await fetch("/api/user/api-keys");
      const json = await res.json();
      if (res.ok && Array.isArray(json.apiKeys)) {
        setEmailKeys(json.apiKeys.filter((k: any) => k.service === "EMAIL" || k.service === "ALL"));
      }
    } catch {
    } finally {
      setLoadingKeys(false);
    }
  };

  useEffect(() => {
    if (section === "rest_api") {
      fetchEmailKeys();
    }
  }, [section]);

  const handleGenerateEmailKey = async () => {
    setGeneratingKey(true);
    try {
      const res = await fetch("/api/user/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newKeyName.trim() || "Email & SMTP API Key",
          service: "EMAIL",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to generate API key");
      toast.success("Email & SMTP API Key generated!");
      setNewKeyName("");
      if (json.apiKey) {
        setEmailKeys((prev) => [json.apiKey, ...prev]);
        setRevealedKeyIds((prev) => ({ ...prev, [json.apiKey.id]: true }));
      } else {
        fetchEmailKeys();
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate API key");
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleRevokeEmailKey = async () => {
    if (!revokeTarget) return;
    const id = revokeTarget.id;
    setRevokingKeyId(id);
    try {
      const res = await fetch("/api/user/api-keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to revoke key");
      toast.success("API key revoked");
      setEmailKeys((prev) => prev.filter((k) => k.id !== id));
      setRevokeTarget(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to revoke key");
    } finally {
      setRevokingKeyId(null);
    }
  };

  const userExample = sampleEmail || "noreply@masdikacloud.my.id";

  const copyBlock = (value: string, id: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(id);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const snippets: Record<LangTab, { title: string; code: string }> = {
    env: {
      title: "Laravel / .env Configuration",
      code: `MAIL_MAILER=smtp
MAIL_HOST=${smtpHost}
MAIL_PORT=${smtpPort}
MAIL_USERNAME=${userExample}
MAIL_PASSWORD=YOUR_MAILBOX_PASSWORD
MAIL_ENCRYPTION=tls
MAIL_FROM_ADDRESS=${userExample}
MAIL_FROM_NAME="Masdika App"`,
    },
    nodejs: {
      title: "Node.js (Nodemailer)",
      code: `import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: "${smtpHost}",
  port: ${smtpPort},
  secure: false, // true for port 465, false for port 587 (STARTTLS)
  auth: {
    user: "${userExample}",
    pass: process.env.SMTP_PASSWORD,
  },
});

await transporter.sendMail({
  from: '"Masdika App" <${userExample}>',
  to: "recipient@example.com",
  subject: "Welcome to Masdika Cloud",
  text: "Hello! This email was sent via Masdika Cloud SMTP Relay.",
  html: "<h2>Welcome!</h2><p>This email was sent via Masdika Cloud SMTP Relay.</p>",
});`,
    },
    python: {
      title: "Python (smtplib + STARTTLS)",
      code: `import smtplib
from email.message import EmailMessage

msg = EmailMessage()
msg["From"] = "${userExample}"
msg["To"] = "recipient@example.com"
msg["Subject"] = "Welcome from Masdika Cloud"
msg.set_content("This email was securely delivered via Masdika Cloud SMTP Relay.")

with smtplib.SMTP("${smtpHost}", ${smtpPort}) as server:
    server.starttls()
    server.login("${userExample}", "YOUR_MAILBOX_PASSWORD")
    server.send_message(msg)`,
    },
    php: {
      title: "WordPress / PHPMailer Settings",
      code: `// WordPress WP Mail SMTP -> Other SMTP or custom PHPMailer
$mail->isSMTP();
$mail->Host       = '${smtpHost}';
$mail->SMTPAuth   = true;
$mail->Username   = '${userExample}';
$mail->Password   = 'YOUR_MAILBOX_PASSWORD';
$mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
$mail->Port       = ${smtpPort};
$mail->setFrom('${userExample}', 'Masdika App');`,
    },
    go: {
      title: "Go (net/smtp)",
      code: `package main

import (
	"net/smtp"
)

func main() {
	from := "${userExample}"
	password := "YOUR_MAILBOX_PASSWORD"
	to := []string{"recipient@example.com"}
	smtpHost := "${smtpHost}"
	smtpPort := "587"

	message := []byte("Subject: Transactional Notification\\r\\n\\r\\nSent via Masdika Cloud.")
	auth := smtp.PlainAuth("", from, password, smtpHost)

	err := smtp.SendMail(smtpHost+":"+smtpPort, auth, from, to, message)
	if err != nil {
		panic(err)
	}
}`,
    },
    curl: {
      title: "cURL / SMTP CLI Direct Test",
      code: `curl --url 'smtp://${smtpHost}:587' \\
  --ssl-reqd \\
  --mail-from '${userExample}' \\
  --mail-rcpt 'recipient@example.com' \\
  --user '${userExample}:YOUR_MAILBOX_PASSWORD' \\
  -T <(echo -e "From: ${userExample}\\nTo: recipient@example.com\\nSubject: SMTP Test\\n\\nSent from Masdika Cloud CLI.")`,
    },
  };

  return (
    <div className="space-y-6">
      {/* Credentials Summary Card */}
      <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className={cn("text-sm sm:text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <KeyRound className="w-4 h-4 text-cyan-400" />
              SMTP &amp; IMAP Relay Credentials
            </h3>
            <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
              Authenticate using any active mailbox created under <span className="font-semibold text-cyan-400">Mailboxes &amp; SMTP</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoMailboxes}
            className={cn(
              "h-9 px-3.5 rounded-xl text-xs font-bold border transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-auto",
              isDark ? "bg-white/[0.04] border-white/[0.08] text-cyan-400 hover:bg-white/[0.08]" : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
            )}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Manage Mailboxes
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            { label: "SMTP Host", value: smtpHost, copyKey: "host", icon: Server },
            { label: "SMTP Port / TLS", value: `${smtpPort} (STARTTLS) / 465 (SSL)`, copyKey: "port", copyVal: String(smtpPort), icon: Lock },
            { label: "SMTP Username", value: userExample, copyKey: "user", icon: KeyRound },
            { label: "IMAP Inbound", value: `${imapHost}:${imapPort} (SSL/TLS)`, copyKey: "imap", copyVal: imapHost, icon: BookOpen },
          ].map((item) => (
            <div
              key={item.label}
              className={cn(
                "p-3.5 rounded-xl border flex flex-col justify-between gap-2",
                isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  <item.icon className="w-3 h-3 text-cyan-400" />
                  {item.label}
                </span>
                <button
                  type="button"
                  onClick={() => copyBlock(item.copyVal || item.value, item.copyKey, item.label)}
                  className={cn(
                    "h-7 px-2 rounded-lg border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors",
                    isDark ? "border-cyan-500/20 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20" : "border-cyan-200 bg-cyan-50 text-cyan-700 hover:bg-cyan-100"
                  )}
                >
                  {copiedId === item.copyKey ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>
              <div className={cn("font-mono font-semibold text-xs truncate", isDark ? "text-white" : "text-slate-900")} title={item.value}>
                {item.value}
              </div>
            </div>
          ))}
        </div>

        <div className={cn("p-3 rounded-xl border text-xs flex items-start gap-2.5", isDark ? "bg-white/[0.02] border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
          <Lock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Sender Address Rule:</span> For anti-spoofing and security compliance, your outgoing <span className="font-mono text-cyan-400">From</span> header must match the authenticated SMTP mailbox address.
          </div>
        </div>
      </div>

      {/* 2-Column Documentation Hub (No cramped nested horizontal tabs) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Navigation Sidebar (Desktop) / Clean Grid Selector (Mobile/Tablet) */}
        <aside className="lg:col-span-3 space-y-3 lg:sticky lg:top-4">
          {/* Mobile & Tablet Grid Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 lg:hidden">
            {[
              { id: "snippets", label: "SMTP Snippets", icon: Terminal },
              { id: "rest_api", label: "REST API & Keys", icon: Code2 },
              { id: "clients", label: "Email Clients", icon: Smartphone },
              { id: "dns_auth", label: "DNS & Security", icon: Globe },
              { id: "deliverability", label: "10/10 Score", icon: ShieldCheck },
              { id: "features", label: "All Features", icon: Sparkles },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id as GuideSection)}
                  className={cn(
                    "flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer text-left",
                    active
                      ? "bg-cyan-400 text-slate-950 border-cyan-400 shadow-sm"
                      : isDark
                      ? "bg-[#09090b] border-white/[0.08] text-zinc-300 hover:bg-white/[0.04]"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  )}
                >
                  <Icon className={cn("w-3.5 h-3.5 shrink-0", active ? "text-slate-950" : "text-cyan-400")} />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Desktop Categorized Sidebar */}
          <div
            className={cn(
              "hidden lg:block p-3 rounded-2xl border space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
            )}
          >
            {[
              {
                group: "Integration",
                items: [
                  { id: "snippets", label: "SMTP Snippets", desc: "Laravel, Node, Python, Go", icon: Terminal },
                  { id: "rest_api", label: "REST API & Keys", desc: "API keys & HTTPS send", icon: Code2 },
                  { id: "clients", label: "Email Clients", desc: "Outlook, Mail, Thunderbird", icon: Smartphone },
                ],
              },
              {
                group: "DNS & Deliverability",
                items: [
                  { id: "dns_auth", label: "DNS & Security", desc: "MX, SPF, DKIM, DMARC", icon: Globe },
                  { id: "deliverability", label: "10/10 Score Guide", desc: "Inbox placement tips", icon: ShieldCheck },
                  { id: "features", label: "Platform Features", desc: "Included capabilities", icon: Sparkles },
                ],
              },
            ].map((grp) => (
              <div key={grp.group} className="space-y-1.5">
                <div className={cn("px-2.5 text-[10px] font-bold uppercase tracking-wider", isDark ? "text-zinc-500" : "text-slate-400")}>
                  {grp.group}
                </div>
                <div className="space-y-1">
                  {grp.items.map((tab) => {
                    const Icon = tab.icon;
                    const active = section === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSection(tab.id as GuideSection)}
                        className={cn(
                          "w-full flex items-start gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer",
                          active
                            ? isDark
                              ? "bg-cyan-500/12 border-cyan-500/35 text-white"
                              : "bg-cyan-50 border-cyan-300 text-slate-900"
                            : isDark
                            ? "border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                            : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        )}
                      >
                        <Icon className={cn("w-4 h-4 shrink-0 mt-0.5", active ? "text-cyan-400" : isDark ? "text-zinc-500" : "text-slate-400")} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold leading-tight truncate">{tab.label}</div>
                          <div className={cn("text-[10px] mt-0.5 truncate", active ? (isDark ? "text-cyan-300/80" : "text-cyan-700") : "text-zinc-500")}>
                            {tab.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className={cn("pt-3 border-t", isDark ? "border-white/[0.06]" : "border-slate-200")}>
              <Link
                href="/dashboard/email/docs"
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors",
                  isDark
                    ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-400 hover:bg-cyan-500/20"
                    : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
                )}
              >
                <span className="flex items-center gap-2 truncate">
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Full API Reference</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </Link>
            </div>
          </div>

          {/* Mobile Quick Link to Full API Reference */}
          <Link
            href="/dashboard/email/docs"
            className={cn(
              "lg:hidden w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors",
              isDark
                ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-400 hover:bg-cyan-500/20"
                : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
            )}
          >
            <span className="flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Open Full REST API Documentation (15 Endpoints)</span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </Link>
        </aside>

        {/* Right Documentation Content Area */}
        <div className="lg:col-span-9 min-w-0 space-y-4">

      {/* SECTION 1: CODE INTEGRATION SNIPPETS */}
      {section === "snippets" && (
        <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                Integration Code Snippets
              </h3>
            </div>
            <span className={cn("text-[11px] font-mono", isDark ? "text-zinc-500" : "text-slate-400")}>
              Plug &amp; play SMTP configs
            </span>
          </div>

          <div className={cn(
            "rounded-2xl border overflow-hidden shadow-xl",
            isDark ? "border-white/[0.1] bg-[#0b0d12]" : "border-slate-200 bg-white"
          )}>
            {/* macOS Traffic Lights Header Bar */}
            <div className={cn(
              "flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b",
              isDark ? "bg-[#12151e] border-white/[0.07]" : "bg-slate-100 border-slate-200"
            )}>
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] shrink-0" />
                  <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] shrink-0" />
                  <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] shrink-0" />
                </div>

                <HorizontalScrollRow isDark={isDark} className="flex-1 min-w-0" innerClassName="gap-1">
                  {[
                    { id: "env", label: "Laravel / .env", icon: SiLaravel },
                    { id: "nodejs", label: "Node.js", icon: SiNodedotjs },
                    { id: "python", label: "Python", icon: SiPython },
                    { id: "php", label: "WordPress / PHP", icon: SiPhp },
                    { id: "go", label: "Go", icon: SiGo },
                    { id: "curl", label: "cURL / CLI", icon: Terminal },
                  ].map((item) => {
                    const active = lang === item.id;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setLang(item.id as LangTab)}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                          active
                            ? "bg-cyan-400 text-slate-950 font-bold shadow-2xs"
                            : isDark
                            ? "text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                            : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/70"
                        )}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </HorizontalScrollRow>
              </div>

              <button
                type="button"
                onClick={() => copyBlock(snippets[lang].code, `code-${lang}`, snippets[lang].title)}
                className={cn(
                  "inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0",
                  isDark ? "text-cyan-400 hover:text-cyan-300" : "text-cyan-600 hover:text-cyan-700"
                )}
                title="Copy code snippet"
              >
                {copiedId === `code-${lang}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === `code-${lang}` ? "Copied" : "Copy Code"}</span>
              </button>
            </div>

            <pre className={cn(
              "p-4 text-[11px] sm:text-xs font-mono overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden leading-relaxed",
              isDark ? "bg-[#0b0d12] text-zinc-100 selection:bg-cyan-500/30" : "bg-slate-50 text-slate-900 selection:bg-cyan-500/20"
            )}>
              <code className={cn("font-mono block whitespace-pre", isDark ? "text-zinc-100" : "text-slate-900")}>
                {snippets[lang].code}
              </code>
            </pre>
          </div>
        </div>
      )}

      {/* SECTION: DNS & AUTHENTICATION GUIDE (DKIM, DMARC, SPF, MX) */}
      {section === "dns_auth" && (
        <div className="space-y-4">
          {/* Header Overview Card */}
          <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                  DNS Records &amp; Cryptographic Email Authentication Guide
                </h3>
                <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Understand how MX, SPF, DKIM Rotation, and DMARC Wizard cooperate to guarantee 100% inbox deliverability and prevent email spoofing.
                </p>
              </div>
            </div>
            <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
              Modern receiving mail servers (such as Google Gmail, Microsoft 365, Yahoo, and corporate spam filters) enforce strict cryptographic checks on incoming messages. If any of these four records are missing or misconfigured, emails may land in spam or be rejected entirely.
            </p>
          </div>

          {/* Core 4 Records Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Record 1: MX */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-2.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                  MX (Priority 10)
                </span>
                <span className={cn("text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-500")}>Mail Exchanger</span>
              </div>
              <h4 className="font-bold text-sm">Inbound Mail Routing</h4>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                The MX record tells the global internet where to deliver incoming emails addressed to your domain (e.g. <span className="font-mono text-cyan-400">@yourdomain.com</span>). Pointing priority 10 to our cluster routes inbound mail straight into your webmail and IMAP inboxes.
              </p>
              <div className={cn("p-2.5 rounded-xl border text-[11px] font-mono", isDark ? "bg-black/20 border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                Host: <span className="text-cyan-400 font-bold">@</span> | Value: <span className="text-cyan-400 font-bold">10 {smtpHost}</span>
              </div>
            </div>

            {/* Record 2: SPF */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-2.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                  TXT (SPF)
                </span>
                <span className={cn("text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-500")}>Sender Policy Framework</span>
              </div>
              <h4 className="font-bold text-sm">Authorized Outbound IPs</h4>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                SPF acts as a public whitelist in DNS. It explicitly permits Masdika Cloud IP addresses to transmit email for your domain name, blocking unauthorized servers that try to forge your sender address.
              </p>
              <div className={cn("p-2.5 rounded-xl border text-[11px] font-mono", isDark ? "bg-black/20 border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                Value: <span className="text-cyan-400 font-bold">v=spf1 {publicIp ? `ip4:${publicIp} ` : ""}a:{smtpHost} ~all</span>
              </div>
            </div>

            {/* Record 3: DKIM */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-2.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                  TXT (DKIM)
                </span>
                <span className={cn("text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-500")}>DomainKeys Identified Mail</span>
              </div>
              <h4 className="font-bold text-sm">2048-bit Cryptographic Signature</h4>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                Every outgoing email is digitally stamped with a private key. The receiver uses your public DNS key to verify that the message content was not tampered with in transit.
              </p>
              <div className={cn("p-2.5 rounded-xl border text-[11px] font-mono", isDark ? "bg-black/20 border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                Host: <span className="text-cyan-400 font-bold">&lt;selector&gt;._domainkey</span> | Standard: <span className="text-cyan-400 font-bold">RSA 2048-bit</span>
              </div>
            </div>

            {/* Record 4: DMARC */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-2.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                  TXT (DMARC)
                </span>
                <span className={cn("text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-500")}>Policy &amp; Reporting</span>
              </div>
              <h4 className="font-bold text-sm">Enforcement Rules &amp; Anti-Spoofing</h4>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                DMARC is the overarching rulebook that tells Gmail and Outlook what to do when an email claiming to be from your domain fails SPF or DKIM checks.
              </p>
              <div className={cn("p-2.5 rounded-xl border text-[11px] font-mono", isDark ? "bg-black/20 border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                Host: <span className="text-cyan-400 font-bold">_dmarc</span> | Policy: <span className="text-cyan-400 font-bold">p=none | p=quarantine | p=reject</span>
              </div>
            </div>
          </div>

          {/* Deep-Dive 1: DKIM Rotation */}
          <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <RefreshCw className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h4 className="font-bold text-sm sm:text-base">DKIM Key Rotation Deep-Dive</h4>
                <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Why security standards mandate periodic selector rotation and how zero-downtime works
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs leading-relaxed">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className={cn("p-3 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                  <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Why Rotate Every 6 Months?
                  </div>
                  <p className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                    According to NIST SP 800-57 guidelines, long-lived cryptographic keys accumulate risk over time. Rotating keys regularly ensures that even if an old private key were theoretically leaked, it cannot be abused to forge new messages.
                  </p>
                </div>

                <div className={cn("p-3 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                  <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5" />
                    Dual-Selector Architecture
                  </div>
                  <p className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                    DKIM uses selectors (e.g. <span className="font-mono text-cyan-400">kumo</span>, <span className="font-mono text-cyan-400">kumo2</span>). During rotation, a new selector is generated and immediately begins signing outgoing mail. Older sent emails continue validating seamlessly against the old selector.
                  </p>
                </div>

                <div className={cn("p-3 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                  <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    The 7-Day Overlap Rule
                  </div>
                  <p className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                    After creating your new DKIM DNS record, leave the previous selector active in your DNS provider for 7 days. This allows queued or delayed emails already in transit to verify without bounce errors before cleaning up old records.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Deep-Dive 2: DMARC Policy Wizard */}
          <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <h4 className="font-bold text-sm sm:text-base">DMARC Policy Wizard &amp; Protection Levels</h4>
                <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Choose the right enforcement level for your organization&apos;s security posture
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className={cn("p-3.5 rounded-xl border space-y-2", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-400">Relaxed / Monitoring</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30">p=none</span>
                </div>
                <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                  <strong>Safe Evaluation Mode:</strong> Mailbox providers deliver all messages normally. You receive daily aggregate XML reports at your designated RUA inbox detailing which IPs send mail on your behalf.
                </p>
                <div className={cn("text-[11px] pt-1 border-t", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                  Best for: New domain setup and auditing legacy sending services.
                </div>
              </div>

              <div className={cn("p-3.5 rounded-xl border space-y-2 border-amber-500/30 bg-amber-500/[0.03]")}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-400">Quarantine</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">p=quarantine</span>
                </div>
                <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                  <strong>Recommended Protection:</strong> Legitimate mail arrives in the inbox. Unauthorized spoofed mail failing SPF/DKIM is automatically diverted into the recipient&apos;s Spam/Junk folder.
                </p>
                <div className={cn("text-[11px] pt-1 border-t", isDark ? "border-white/[0.06] text-amber-400/80" : "border-slate-200 text-amber-700")}>
                  Best for: Standard production domains and business transactional apps.
                </div>
              </div>

              <div className={cn("p-3.5 rounded-xl border space-y-2", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-400">Strict Reject</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">p=reject</span>
                </div>
                <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                  <strong>Zero-Trust Security:</strong> Any unauthenticated email claiming to originate from your domain is hard-rejected at SMTP connection time. It is completely dropped and never delivered.
                </p>
                <div className={cn("text-[11px] pt-1 border-t", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                  Best for: Financial portals, e-commerce stores, and high-value brands.
                </div>
              </div>
            </div>

            {/* Alignment and Percentage options */}
            <div className={cn("p-3.5 rounded-xl border space-y-2 text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
              <h5 className="font-bold text-cyan-400">Advanced DMARC Settings</h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] leading-relaxed">
                <div>
                  <span className="font-bold block mb-0.5">DKIM &amp; SPF Alignment (adkim / aspf):</span>
                  <span className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                    <strong>Relaxed (r)</strong> allows organizational subdomains (e.g. <span className="font-mono">app.domain.com</span>) to align with parent domain. <strong>Strict (s)</strong> mandates an exact host match. Relaxed is recommended for almost all applications.
                  </span>
                </div>
                <div>
                  <span className="font-bold block mb-0.5">Gradual Rollout (pct):</span>
                  <span className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                    The percentage tag tells mail servers what fraction of unverified messages to subject to the policy (e.g. <span className="font-mono">pct=25</span> tests quarantine on 25% of mail before ramping up to 100%).
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Registrar Instructions (Cloudflare, Namecheap, etc.) */}
          <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-cyan-400" />
              <h4 className="font-bold text-sm">Important DNS Registrar Guidelines</h4>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
              <div className={cn("p-3 rounded-xl border space-y-1", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <span className="font-bold text-cyan-400 block">Cloudflare Users: Disable Proxy</span>
                <p className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                  Ensure all MX and mail-related TXT records have the Cloudflare Proxy status set to <strong>DNS Only (Grey Cloud)</strong>. Proxying email hostnames through Cloudflare HTTP CDN will prevent mail servers from connecting.
                </p>
              </div>
              <div className={cn("p-3 rounded-xl border space-y-1", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <span className="font-bold text-cyan-400 block">Host Name Syntax</span>
                <p className={cn(isDark ? "text-zinc-400" : "text-slate-600")}>
                  When entering records into Namecheap, GoDaddy, or cPanel, enter <span className="font-mono font-bold text-cyan-400">@</span> for root domain records (MX &amp; SPF). For DKIM, enter <span className="font-mono font-bold text-cyan-400">&lt;selector&gt;._domainkey</span> without re-typing your domain at the end.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: ALL PLATFORM FEATURES DEEP-DIVE */}
      {section === "features" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Feature 1: Autoresponder / Out of Office */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">Autoresponder / Out of Office</h4>
                  <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>Vacation auto-replies &amp; ticket confirmations</p>
                </div>
              </div>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                Configure automatic replies per mailbox. The engine automatically filters out infinite loops by restricting replies to <strong>1 response per sender every 24 hours</strong>, and automatically skips automated messages, bounces, and newsletters.
              </p>
              <div className={cn("text-[11px] font-mono space-y-1 p-2.5 rounded-xl border", isDark ? "bg-black/20 border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                <div>• Supported tags: <span className="text-cyan-400">&#123;sender&#125;</span>, <span className="text-cyan-400">&#123;subject&#125;</span></div>
                <div>• Optional vacation schedule: Start &amp; End Date range</div>
                <div>• Zero-loop safety: Auto-Suppresses mailing lists</div>
              </div>
            </div>

            {/* Feature 2: DKIM Selector Rotation */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                  <RefreshCw className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">DKIM Selector Rotation</h4>
                  <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>Zero-downtime cryptographic key rotation</p>
                </div>
              </div>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                Rotate 2048-bit RSA signing keys seamlessly. The system generates fresh keypairs under new selectors (e.g. <span className="font-mono text-cyan-400">kumo2</span>, <span className="font-mono text-cyan-400">kumo3</span>), updating outgoing signatures instantly without dropping deliveries.
              </p>
              <div className={cn("text-[11px] font-mono space-y-1 p-2.5 rounded-xl border", isDark ? "bg-black/20 border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                <div>• Standard: 2048-bit RSA (industry gold standard)</div>
                <div>• DNS Key: <span className="text-cyan-400">&lt;selector&gt;._domainkey.yourdomain.com</span></div>
                <div>• Zero downtime transition for receiving mailboxes</div>
              </div>
            </div>

            {/* Feature 3: DMARC Policy Wizard */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">Custom DMARC Policy Wizard</h4>
                  <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>1-Click anti-spoofing security levels</p>
                </div>
              </div>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                Choose between <strong>Relaxed (p=none)</strong> for monitoring, <strong>Quarantine (p=quarantine)</strong> for sending spoofed emails to Spam, or <strong>Strict Reject (p=reject)</strong> for enterprise anti-phishing defense.
              </p>
              <div className={cn("text-[11px] font-mono space-y-1 p-2.5 rounded-xl border", isDark ? "bg-black/20 border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                <div>• Automated XML report destination (<span className="text-cyan-400">rua=mailto:...</span>)</div>
                <div>• Alignment modes: Relaxed (r) or Strict (s)</div>
                <div>• Gradual percentage enforcement slider (<span className="text-cyan-400">pct=100</span>)</div>
              </div>
            </div>

            {/* Feature 4: Webmail, Groups & Filters */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">Webmail Groups &amp; Filter Rules</h4>
                  <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>Outlook-style organization &amp; categories</p>
                </div>
              </div>
              <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
                Organize incoming mail into virtual categories like <strong>Abuse</strong>, <strong>Billing</strong>, or <strong>Notifications</strong> based on pattern matching. Move to Trash with confirmation, restore back to Inbox, and attach files up to 25 MB (Google standard).
              </p>
              <div className={cn("text-[11px] font-mono space-y-1 p-2.5 rounded-xl border", isDark ? "bg-black/20 border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                <div>• Full folder sync: INBOX, Sent, Drafts, Junk, Trash</div>
                <div>• Safe restore from Trash back to Inbox</div>
                <div>• Multi-recipient autocomplete &amp; rich HTML editor</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: DELIVERABILITY & 10/10 SCORE CHECKLIST */}
      {section === "deliverability" && (
        <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
              Deliverability Engine &amp; 10/10 Mail-Tester Checklist
            </h3>
          </div>
          <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
            Masdika Cloud SMTP Relay is pre-tuned for maximum inbox placement across Gmail, Yahoo, Microsoft 365, and corporate firewalls. Follow this checklist to guarantee a perfect 10/10 mail-tester score:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className={cn("p-3.5 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
              <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-cyan-400" />
                1. FQDN EHLO Banner
              </div>
              <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                Our gateway greets remote MTA servers with the fully qualified domain <span className="font-mono text-cyan-400">smtp.masdikacloud.my.id</span>, matching reverse DNS (rDNS PTR).
              </p>
            </div>

            <div className={cn("p-3.5 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
              <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-cyan-400" />
                2. RFC List-Unsubscribe
              </div>
              <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                Every outgoing email automatically carries compliant <span className="font-mono text-cyan-400">List-Unsubscribe: mailto + https</span> headers, fulfilling Gmail and Yahoo 2024+ bulk sender requirements.
              </p>
            </div>

            <div className={cn("p-3.5 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
              <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-cyan-400" />
                3. Multipart Text Fallback
              </div>
              <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                HTML emails are automatically packaged with a clean plain-text alternative part, eliminating SpamAssassin <span className="font-mono text-cyan-400">MIME_HTML_ONLY</span> penalties.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: EMAIL CLIENT CONFIGURATION (OUTLOOK, THUNDERBIRD, APPLE MAIL) */}
      {section === "clients" && (
        <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-cyan-400" />
            <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
              Desktop &amp; Mobile Client Configuration
            </h3>
          </div>
          <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
            Connect your mailbox to desktop and mobile email apps using standard IMAP and SMTP settings:
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className={cn("border-b", isDark ? "border-white/[0.08] text-zinc-400" : "border-slate-200 text-slate-500")}>
                  <th className="py-2.5 px-3 font-bold">Protocol</th>
                  <th className="py-2.5 px-3 font-bold">Server Hostname</th>
                  <th className="py-2.5 px-3 font-bold">Port</th>
                  <th className="py-2.5 px-3 font-bold">Security / Encryption</th>
                  <th className="py-2.5 px-3 font-bold">Authentication</th>
                </tr>
              </thead>
              <tbody className={cn("divide-y font-mono", isDark ? "divide-white/[0.06] text-zinc-200" : "divide-slate-200 text-slate-800")}>
                <tr>
                  <td className="py-2.5 px-3 font-bold text-cyan-400 font-sans">Incoming (IMAP)</td>
                  <td className="py-2.5 px-3">{imapHost}</td>
                  <td className="py-2.5 px-3">{imapPort}</td>
                  <td className="py-2.5 px-3 font-sans">SSL / TLS</td>
                  <td className="py-2.5 px-3 font-sans">Full Email &amp; Password</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-bold text-cyan-400 font-sans">Outgoing (SMTP)</td>
                  <td className="py-2.5 px-3">{smtpHost}</td>
                  <td className="py-2.5 px-3">{smtpPort} (or 465)</td>
                  <td className="py-2.5 px-3 font-sans">STARTTLS (or SSL on 465)</td>
                  <td className="py-2.5 px-3 font-sans">Full Email &amp; Password</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className={cn("p-4 rounded-xl border text-xs space-y-2", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
            <span className={cn("font-bold text-xs", isDark ? "text-zinc-200" : "text-slate-900")}>Supported Email Clients:</span>
            <div className="flex flex-wrap gap-2 text-[11px] pt-1">
              {["Microsoft Outlook", "Mozilla Thunderbird", "Apple Mail (macOS / iOS)", "Gmail Mobile App (IMAP)", "Samsung Mail", "Spark"].map((c) => (
                <span
                  key={c}
                  className={cn(
                    "px-2.5 py-1 rounded-lg border font-medium",
                    isDark ? "border-white/10 bg-white/5 text-zinc-300" : "border-slate-200 bg-white text-slate-800 shadow-2xs"
                  )}
                >
                  {c}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION: REST API & API KEYS */}
      {section === "rest_api" && (() => {
        const activeApiKey = emailKeys.find((k) => k.status === "ACTIVE")?.key || "masdika_your_api_key_here";
        const restSnippets: Record<RestLangTab, { filename: string; code: string }> = {
          curl: {
            filename: "send-email.sh (macOS / Linux)",
            code: `curl -X POST "${baseUrl}/api/v1/email/send" \\
  -H "Authorization: Bearer ${activeApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "${userExample}",
    "fromName": "Masdika Notification",
    "to": ["recipient@example.com"],
    "subject": "Welcome to Masdika Cloud",
    "html": "<h2>Hello!</h2><p>Sent via Masdika Email REST API.</p>",
    "text": "Hello! Sent via Masdika Email REST API."
  }'`,
          },
          nodejs: {
            filename: "send-email.ts (Node.js / Next.js)",
            code: `const res = await fetch("${baseUrl}/api/v1/email/send", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ${activeApiKey}",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    from: "${userExample}",
    fromName: "Masdika Notification",
    to: ["recipient@example.com"],
    subject: "Welcome to Masdika Cloud",
    html: "<h2>Hello!</h2><p>Sent via Masdika Email REST API.</p>",
    text: "Hello! Sent via Masdika Email REST API.",
  }),
});

const data = await res.json();
console.log(data);`,
          },
          python: {
            filename: "send_email.py (Python)",
            code: `import requests

res = requests.post(
    "${baseUrl}/api/v1/email/send",
    headers={
        "Authorization": "Bearer ${activeApiKey}",
        "Content-Type": "application/json",
    },
    json={
        "from": "${userExample}",
        "fromName": "Masdika Notification",
        "to": ["recipient@example.com"],
        "subject": "Welcome to Masdika Cloud",
        "html": "<h2>Hello!</h2><p>Sent via Masdika Email REST API.</p>",
        "text": "Hello! Sent via Masdika Email REST API.",
    },
    timeout=30,
)
print(res.json())`,
          },
          php: {
            filename: "send-email.php (PHP / Laravel)",
            code: `$ch = curl_init("${baseUrl}/api/v1/email/send");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer ${activeApiKey}",
        "Content-Type: application/json",
    ],
    CURLOPT_POSTFIELDS => json_encode([
        "from" => "${userExample}",
        "fromName" => "Masdika Notification",
        "to" => ["recipient@example.com"],
        "subject" => "Welcome to Masdika Cloud",
        "html" => "<h2>Hello!</h2><p>Sent via Masdika Email REST API.</p>",
    ]),
]);
$response = curl_exec($ch);
curl_close($ch);`,
          },
        };
        const activeRestSnippet = restSnippets[restLang];

        return (
          <div className="space-y-4">
            {/* API Key Generator Card */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                      Email &amp; SMTP REST API Keys
                    </h3>
                    <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>
                      Generate a scoped API key to send transactional emails via HTTPS REST API without SMTP credentials.
                    </p>
                  </div>
                </div>
                <Link
                  href="/dashboard/email/docs"
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors shrink-0 self-start sm:self-auto",
                    isDark ? "border-white/10 bg-white/5 text-cyan-400 hover:bg-white/10" : "border-slate-200 bg-slate-50 text-cyan-700 hover:bg-slate-100"
                  )}
                >
                  <BookOpen className="w-3.5 h-3.5" /> Full API Reference
                </Link>
              </div>

              {emailKeys.some((k) => k.service === "EMAIL") ? (
                <div className={cn("p-3 rounded-xl border text-xs flex items-center justify-between gap-2", isDark ? "bg-[#09090b] border-cyan-500/20 text-zinc-300" : "bg-cyan-50/70 border-cyan-200 text-slate-700")}>
                  <span>Maximum <strong>1 Email &amp; SMTP API key</strong> per account is active. Revoke your existing key below if you need to rotate it.</span>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="text"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder="Key label (e.g. Production Backend)"
                    maxLength={64}
                    className={cn(
                      "w-full sm:flex-1 min-w-0 h-10 min-h-[40px] rounded-xl px-3.5 text-xs border focus:outline-none focus:border-cyan-400",
                      isDark ? "bg-[#111115] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                  <button
                    type="button"
                    disabled={generatingKey}
                    onClick={handleGenerateEmailKey}
                    className="w-full sm:w-auto h-10 min-h-[40px] px-4 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {generatingKey ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    {generatingKey ? "Generating..." : "Generate Email API Key"}
                  </button>
                </div>
              )}

              {loadingKeys ? (
                <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" /> Loading API keys...
                </div>
              ) : emailKeys.length === 0 ? (
                <div className={cn("p-3.5 rounded-xl border border-dashed text-xs text-center", isDark ? "border-white/10 text-zinc-500" : "border-slate-200 text-slate-500")}>
                  No Email API keys generated yet. Click &ldquo;Generate Email API Key&rdquo; above to start sending via REST API.
                </div>
              ) : (
                <div className="space-y-2">
                  {emailKeys.map((k) => {
                    const isRev = Boolean(revealedKeyIds[k.id]);
                    const masked = `${String(k.key).slice(0, 14)}••••••••••••••••${String(k.key).slice(-6)}`;
                    return (
                      <div
                        key={k.id}
                        className={cn(
                          "p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
                          isDark ? "bg-[#09090b] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={cn("text-xs font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{k.name}</span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/20">
                              {k.service}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-zinc-400 mt-1 truncate">
                            {isRev ? k.key : masked}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRevealedKeyIds((p) => ({ ...p, [k.id]: !p[k.id] }))}
                            className={cn("h-8 px-2.5 rounded-lg text-xs border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 bg-white text-slate-700")}
                            title={isRev ? "Hide key" : "Reveal key"}
                          >
                            {isRev ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyBlock(k.key, `key-${k.id}`, "API Key")}
                            className={cn("h-8 px-2.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer", isDark ? "border-white/10 text-cyan-400 hover:bg-white/5" : "border-slate-200 bg-white text-cyan-700")}
                          >
                            {copiedId === `key-${k.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            Copy
                          </button>
                          <button
                            type="button"
                            disabled={revokingKeyId === k.id}
                            onClick={() => setRevokeTarget(k)}
                            className="h-8 px-2.5 rounded-lg text-xs border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Revoke
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* macOS-style REST API Code Snippet Window */}
            <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-cyan-400" />
                  <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                    Send Email via REST API
                  </h3>
                </div>
                <span className={cn("text-[11px] font-mono", isDark ? "text-zinc-500" : "text-slate-400")}>
                  POST /api/v1/email/send
                </span>
              </div>

              <div className={cn("rounded-2xl border overflow-hidden shadow-xl", isDark ? "border-white/[0.1] bg-[#0b0d12]" : "border-slate-200 bg-white")}>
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
                          { id: "nodejs", label: "Node.js" },
                          { id: "python", label: "Python" },
                          { id: "php", label: "PHP" },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setRestLang(l.id)}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0",
                            restLang === l.id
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
                    onClick={() => copyBlock(activeRestSnippet.code, "rest-snippet", "REST API snippet")}
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0",
                      isDark ? "text-cyan-400 hover:text-cyan-300" : "text-cyan-600 hover:text-cyan-700"
                    )}
                    title="Copy code snippet"
                  >
                    {copiedId === "rest-snippet" ? <Check className="w-3.5 h-3.5 text-cyan-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === "rest-snippet" ? "Copied" : "Copy Code"}</span>
                  </button>
                </div>
                <pre className={cn("p-4 text-[11px] sm:text-xs font-mono overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden leading-relaxed", isDark ? "bg-[#0b0d12] text-zinc-100" : "bg-slate-50 text-slate-900")}>
                  <code>{activeRestSnippet.code}</code>
                </pre>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {[
                  { method: "GET", path: "/api/v1/email", desc: "List services, domains & mailboxes" },
                  { method: "POST", path: "/api/v1/email/send", desc: "Send transactional email (max 25 MB)" },
                  { method: "GET/POST", path: "/api/v1/email/{id}/messages", desc: "INBOX, Sent, Drafts, Junk, Trash & Move/Star" },
                  { method: "CRUD/PATCH", path: "/api/v1/email/{id}/domains", desc: "Custom domains, Verify DNS, Rotate DKIM & DMARC" },
                  { method: "CRUD/PUT", path: "/api/v1/email/{id}/mailboxes", desc: "Mailboxes, Password & Auto-reply config" },
                  { method: "GET", path: "/api/v1/email/{id}/logs", desc: "Fetch delivery, bounce & deferral logs" },
                ].map((ep) => (
                  <div
                    key={ep.path}
                    className={cn("p-3 rounded-xl border space-y-1", isDark ? "bg-[#09090b] border-white/[0.06]" : "bg-slate-50 border-slate-200")}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-500/15 text-cyan-400">{ep.method}</span>
                      <span className={cn("font-mono text-[11px] font-semibold truncate", isDark ? "text-white" : "text-slate-900")}>{ep.path}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400">{ep.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            <ConfirmModal
              isOpen={Boolean(revokeTarget)}
              onClose={() => !revokingKeyId && setRevokeTarget(null)}
              onConfirm={handleRevokeEmailKey}
              title="Revoke Email & SMTP API Key?"
              description={
                revokeTarget
                  ? `Are you sure you want to revoke "${revokeTarget.name}"? Any applications using this key will immediately lose access to the Email & SMTP REST API.`
                  : ""
              }
              confirmText={revokingKeyId ? "Revoking..." : "Yes, Revoke Key"}
              cancelText="Cancel"
              variant="danger"
              isLoading={Boolean(revokingKeyId)}
            />
          </div>
        );
      })()}
        </div>
      </div>
    </div>
  );
}
