"use client";

import { useState } from "react";
import { BookOpen, Check, Copy, KeyRound, Lock, Server, ShieldCheck, Terminal } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface SmtpGuideTabProps {
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  sampleEmail: string;
  dailySendLimit: number;
  planName: string;
  isDark: boolean;
  onGoMailboxes: () => void;
}

type LangTab = "env" | "nodejs" | "python" | "php";

export function SmtpGuideTab({
  smtpHost,
  smtpPort,
  imapHost,
  imapPort,
  sampleEmail,
  dailySendLimit,
  planName,
  isDark,
  onGoMailboxes,
}: SmtpGuideTabProps) {
  const [lang, setLang] = useState<LangTab>("env");
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
  secure: false, // STARTTLS on port 587 (set true for port 465)
  auth: {
    user: "${userExample}",
    pass: process.env.SMTP_PASSWORD,
  },
});

await transporter.sendMail({
  from: '"Your App" <${userExample}>',
  to: "customer@example.com",
  subject: "Welcome to Masdika Cloud",
  html: "<p>Hello from Masdika Cloud SMTP Relay!</p>",
});`,
    },
    python: {
      title: "Python (smtplib + STARTTLS)",
      code: `import smtplib
from email.message import EmailMessage

msg = EmailMessage()
msg["From"] = "${userExample}"
msg["To"] = "customer@example.com"
msg["Subject"] = "Transactional Alert"
msg.set_content("Sent via Masdika Cloud SMTP Relay.")

with smtplib.SMTP("${smtpHost}", ${smtpPort}) as server:
    server.starttls()
    server.login("${userExample}", "YOUR_MAILBOX_PASSWORD")
    server.send_message(msg)`,
    },
    php: {
      title: "WordPress / PHPMailer Settings",
      code: `// WordPress WP Mail SMTP -> Other SMTP / PHPMailer
$mail->isSMTP();
$mail->Host       = '${smtpHost}';
$mail->SMTPAuth   = true;
$mail->Username   = '${userExample}';
$mail->Password   = 'YOUR_MAILBOX_PASSWORD';
$mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
$mail->Port       = ${smtpPort};
$mail->setFrom('${userExample}', 'Masdika App');`,
    },
  };

  return (
    <div className="space-y-5">
      {/* Credentials Summary Card */}
      <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className={cn("text-sm sm:text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <KeyRound className="w-4 h-4 text-cyan-400" />
              SMTP &amp; IMAP Relay Credentials
            </h3>
            <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
              Use any mailbox you created in <span className="font-semibold text-cyan-400">Mailboxes &amp; SMTP</span> as your SMTP username and password.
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
            <span className="font-bold">SMTP Password &amp; Sender Rule:</span> Password is the exact mailbox password you set when creating the mailbox (click the eye icon in <span className="font-semibold text-cyan-400">Mailboxes &amp; SMTP</span> to reveal/copy). For security, your <span className="font-mono">From</span> address must match your authenticated SMTP username.
          </div>
        </div>
      </div>

      {/* Code Snippets Card */}
      <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-cyan-400" />
          <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
            Quick Integration Snippets
          </h3>
        </div>

        <div className={cn(
          "rounded-2xl border overflow-hidden shadow-lg",
          isDark ? "border-white/[0.1] bg-[#0b0d12]" : "border-slate-800 bg-slate-950 text-slate-100"
        )}>
          {/* macOS Traffic Lights + Tabs Header Bar (Aligned with AI Gateway Playground) */}
          <div className={cn(
            "flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b",
            isDark ? "bg-[#12151e] border-white/[0.07]" : "bg-slate-900 border-slate-800"
          )}>
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {/* macOS traffic lights */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] shrink-0" />
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] shrink-0" />
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] shrink-0" />
              </div>

              {/* Language Pills in Header Bar */}
              <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {[
                  { id: "env", label: "Laravel / .env" },
                  { id: "nodejs", label: "Node.js" },
                  { id: "python", label: "Python" },
                  { id: "php", label: "WordPress / PHP" },
                ].map((item) => {
                  const active = lang === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLang(item.id as LangTab)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer outline-none focus:outline-none",
                        active
                          ? "bg-cyan-400 text-slate-950 font-bold shadow-2xs"
                          : "text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => copyBlock(snippets[lang].code, `code-${lang}`, snippets[lang].title)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0 text-cyan-400 hover:text-cyan-300 outline-none focus:outline-none"
              title="Copy snippet"
            >
              {copiedId === `code-${lang}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === `code-${lang}` ? "Copied" : "Copy Code"}</span>
            </button>
          </div>

          <pre className="p-4 text-[11px] sm:text-xs font-mono overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden leading-relaxed bg-[#0b0d12] text-zinc-100 selection:bg-cyan-500/30">
            <code className="text-zinc-100 font-mono block whitespace-pre" style={{ color: "#f8fafc" }}>
              {snippets[lang].code}
            </code>
          </pre>
        </div>
      </div>

      {/* Broadcast Pacing & Anti-Blacklist Protection Guide */}
      <div className={cn("p-4 sm:p-5 rounded-2xl border space-y-3", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
            Broadcast Safety &amp; Anti-Blacklist Engine
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className={cn("p-3.5 rounded-xl border space-y-1", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
            <div className="font-bold text-cyan-400">1. Smart Queue Pacing</div>
            <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
              Large broadcasts are queued in Masdika Mail Relay and paced automatically (Gmail 30/min, Yahoo 20/min, Outlook 25/min, global 60/min) with automatic rate-limit backoff so our IP stays clean.
            </p>
          </div>
          <div className={cn("p-3.5 rounded-xl border space-y-1", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
            <div className="font-bold text-cyan-400">2. Plan Quota ({planName})</div>
            <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
              Your service allows up to <span className="font-bold text-cyan-400">{dailySendLimit.toLocaleString()} emails/day</span> with authenticated DKIM + SPF + DMARC alignment on every outbound message.
            </p>
          </div>
          <div className={cn("p-3.5 rounded-xl border space-y-1", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
            <div className="font-bold text-cyan-400">3. Deliverability Best Practices</div>
            <p className={cn("leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
              For high-volume campaigns, use your own verified custom domain (with MX + SPF + DKIM + DMARC), send only to opt-in recipients, and keep bounce rates under 2%.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
