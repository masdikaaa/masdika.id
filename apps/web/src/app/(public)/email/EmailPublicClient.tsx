"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Mail,
  Zap,
  ShieldCheck,
  KeyRound,
  Inbox,
  CheckCircle2,
  Copy,
  Check,
  ChevronDown,
  Terminal,
  FileCode2,
  Bot,
  Sliders,
  Send,
  Server,
  ArrowRight,
  Globe,
  Sparkles,
  Lock,
  Layers,
  Clock,
  RefreshCw,
  Cpu,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import { useTheme } from "@/components/ThemeProvider";
import type { OfficialEmailServicePlan } from "@/lib/email-service-plans";

interface EmailPublicClientProps {
  plans: OfficialEmailServicePlan[];
}

export default function EmailPublicClient({ plans }: EmailPublicClientProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [billingCycle, setBillingCycle] = useState<"monthly" | "payg">("payg");
  const [activeSnippetTab, setActiveSnippetTab] = useState<"node" | "python" | "php" | "go" | "laravel">("node");
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val);
  };

  const SNIPPETS = {
    node: `const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  host: "mail.masdika.id",
  port: 587,
  secure: false, // true for 465, false for 587 (STARTTLS)
  auth: {
    user: "noreply@yourdomain.com",
    pass: process.env.SMTP_PASSWORD,
  },
});

async function sendMail() {
  const info = await transporter.sendMail({
    from: '"Masdika Cloud App" <noreply@yourdomain.com>',
    to: "customer@gmail.com",
    subject: "Your OTP Verification Code",
    text: "Your one-time passcode is 492104.",
    html: "<b>Your one-time passcode is 492104.</b>",
  });
  console.log("Message delivered: %s", info.messageId);
}

sendMail();`,

    python: `import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

SMTP_HOST = "mail.masdika.id"
SMTP_PORT = 587
USERNAME = "noreply@yourdomain.com"
PASSWORD = "YOUR_SMTP_PASSWORD"

msg = MIMEMultipart("alternative")
msg["Subject"] = "Welcome to Masdika Cloud"
msg["From"] = f"Masdika Notifications <{USERNAME}>"
msg["To"] = "client@domain.com"

text_content = "Thank you for creating your account with us."
msg.attach(MIMEText(text_content, "plain"))

with smtplib.SMTP(SMTP_HOST, SMTP_PORT) as server:
    server.starttls()
    server.login(USERNAME, PASSWORD)
    server.sendmail(USERNAME, ["client@domain.com"], msg.as_string())
    print("Email sent successfully!")`,

    php: `<?php
use PHPMailer\\PHPMailer\\PHPMailer;
use PHPMailer\\PHPMailer\\Exception;

require 'vendor/autoload.php';

$mail = new PHPMailer(true);

try {
    $mail->isSMTP();
    $mail->Host       = 'mail.masdika.id';
    $mail->SMTPAuth   = true;
    $mail->Username   = 'billing@yourdomain.com';
    $mail->Password   = 'YOUR_SMTP_PASSWORD';
    $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
    $mail->Port       = 587;

    $mail->setFrom('billing@yourdomain.com', 'Billing Team');
    $mail->addAddress('customer@client.com');

    $mail->isHTML(true);
    $mail->Subject = 'Invoice #1042 Paid Successfully';
    $mail->Body    = '<b>Payment Confirmed.</b> Thank you for your business!';

    $mail->send();
    echo 'Invoice email dispatched.';
} catch (Exception $e) {
    echo "Message could not be sent. Mailer Error: {$mail->ErrorInfo}";
}`,

    go: `package main

import (
	"fmt"
	"net/smtp"
)

func main() {
	from := "alerts@yourdomain.com"
	pass := "YOUR_SMTP_PASSWORD"
	to := []string{"ops@company.com"}

	host := "mail.masdika.id"
	port := "587"
	addr := host + ":" + port

	msg := []byte("From: alerts@yourdomain.com\\r\\n" +
		"To: ops@company.com\\r\\n" +
		"Subject: [ALERT] CPU Spike Detected\\r\\n\\r\\n" +
		"Node worker-3 experienced high CPU load.\\r\\n")

	auth := smtp.PlainAuth("", from, pass, host)
	err := smtp.SendMail(addr, auth, from, to, msg)
	if err != nil {
		panic(err)
	}
	fmt.Println("Alert notification dispatched successfully!")
}`,

    laravel: `# In your .env file
MAIL_MAILER=smtp
MAIL_HOST=mail.masdika.id
MAIL_PORT=587
MAIL_USERNAME=noreply@yourdomain.com
MAIL_PASSWORD=your_secure_mailbox_password
MAIL_ENCRYPTION=tls
MAIL_FROM_ADDRESS="noreply@yourdomain.com"
MAIL_FROM_NAME="\${APP_NAME}"

# config/mail.php uses these standard keys out of the box!`,
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(SNIPPETS[activeSnippetTab]);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 2000);
  };

  const FAQS = [
    {
      q: "Can I connect and send from my own custom domain names?",
      a: "Yes! Every plan allows you to add custom domains with guided DNS setup for SPF, 2048-bit DKIM, and DMARC. In addition, you get a free shared domain (@masdikacloud.my.id) ready for instant testing with zero DNS configuration.",
    },
    {
      q: "What is DKIM Selector Rotation and why is it important?",
      a: "DKIM rotation allows you to generate a fresh 2048-bit RSA keypair under a new selector without invalidating previous signatures or causing delivery drops during DNS propagation. Security compliance frameworks (such as ISO 27001 and PCI-DSS) recommend periodic key rotation.",
    },
    {
      q: "How does the DMARC Policy Wizard protect against spoofing?",
      a: "Our wizard lets you effortlessly choose between Relaxed (p=none) for initial monitoring, Quarantine (p=quarantine) to divert unauthorized emails into recipient spam folders, or Strict Reject (p=reject) for enterprise protection where spoofed emails are completely discarded by receiving mail servers.",
    },
    {
      q: "How does the Autoresponder prevent infinite email loops?",
      a: "The autoresponder automatically enforces a 24-hour rate limit per unique sender address. It also parses standard headers like Precedence: bulk, List-Id, and Auto-Submitted to suppress automated replies to newsletters, mailing lists, and system bounces.",
    },
    {
      q: "Which ports should I use for SMTP sending?",
      a: "Use Port 587 with STARTTLS (Submission standard) or Port 465 with implicit SSL/TLS. Plain unencrypted Port 25 is restricted to maintain strict anti-spam reputation across all server IPs.",
    },
    {
      q: "Is there a Webmail client included with the service?",
      a: "Yes! You can view, read, draft, send, search, and categorize emails right inside your Masdika Cloud dashboard, or configure native clients like Microsoft Outlook, Apple Mail, and Thunderbird via standard IMAP/SMTP.",
    },
  ];

  return (
    <div className={cn("min-h-screen text-[var(--text-primary)] transition-colors relative overflow-hidden", isDark ? "bg-[#0a0a0c]" : "bg-slate-50")}>
      {/* Background Glow Orbs */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[550px] bg-gradient-to-b from-cyan-500/10 via-sky-500/5 to-transparent blur-[120px] pointer-events-none -z-10" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-24">
        {/* ── HERO SECTION ──────────────────────────────────────────────── */}
        <section className="py-8 sm:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Column: Headline & Value Prop */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-bold transition-all shadow-2xs bg-cyan-500/10 border-cyan-500/30 text-cyan-400">
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                <span>ENTERPRISE EMAIL &amp; TRANSACTIONAL SMTP RELAY</span>
                <span className="text-zinc-500">•</span>
                <span className="text-emerald-400 font-mono">10/10 Score</span>
              </div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black tracking-tight leading-[1.15]">
                High-Deliverability <br className="hidden sm:inline" />
                <span className="bg-gradient-to-r from-cyan-400 via-sky-300 to-blue-500 bg-clip-text text-transparent">
                  Email &amp; SMTP Relay
                </span>
              </h1>

              <p className={cn("text-base sm:text-lg leading-relaxed max-w-2xl", isDark ? "text-zinc-300" : "text-slate-600")}>
                Deliver transactional alerts, verification OTPs, and enterprise mailboxes straight to customer inboxes.
                Engineered with 2048-bit DKIM selector rotation, 1-click DMARC wizard, autoresponders, built-in Webmail, and transparent Rupiah Pay-As-You-Go billing.
              </p>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link href="/dashboard/email">
                  <Button
                    size="lg"
                    className="bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold shadow-lg shadow-cyan-500/25 cursor-pointer h-12 px-6 rounded-xl text-sm"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    Deploy Email Service
                  </Button>
                </Link>
                <a href="#snippets">
                  <Button
                    variant="secondary"
                    size="lg"
                    className={cn(
                      "cursor-pointer h-12 px-5 rounded-xl text-sm font-bold border",
                      isDark ? "border-white/10 hover:bg-white/5 text-zinc-200" : "border-slate-200 hover:bg-slate-100 text-slate-700"
                    )}
                    leftIcon={<Terminal className="w-4 h-4 text-cyan-400" />}
                  >
                    Integration Snippets
                  </Button>
                </a>
              </div>

              {/* Trust Badges */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/[0.08]">
                {[
                  { label: "TLS 1.3 Security", icon: Lock },
                  { label: "DKIM 2048-Bit", icon: KeyRound },
                  { label: "Webmail Included", icon: Inbox },
                  { label: "Port 587/465", icon: Zap },
                ].map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <div key={idx} className="flex items-center gap-2 text-xs font-semibold text-zinc-400">
                      <Icon className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>{item.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Hero Mascot with 4 Floating Badges */}
            <div className="lg:col-span-5 relative flex items-center justify-center mt-4 lg:mt-0">
              <HeroAvatarFrame
                imageSrc="/images/mascots/email-smtp.webp"
                imageAlt="Masdika – Email & SMTP Relay Service"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  { icon: ShieldCheck, label: "Deliverability", value: "10/10 SpamAssassin Score" },
                  { icon: KeyRound, label: "DKIM Security", value: "2048-bit RSA Rotation" },
                  { icon: Inbox, label: "Webmail Access", value: "Built-in Roundcube / cPanel UI" },
                  { icon: Zap, label: "Global Relay", value: "Low-Latency Port 587 / 465" },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── LIVE DELIVERABILITY SIMULATOR (UNIQUE & COOL INTERACTIVE COMPONENT) ── */}
        <section className="py-10">
          <div className={cn(
            "p-6 sm:p-8 rounded-3xl border relative overflow-hidden",
            isDark ? "bg-[#111116] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-lg"
          )}>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 pb-6 border-b border-white/[0.08]">
              <div>
                <span className="text-xs font-bold text-cyan-400 uppercase tracking-widest block mb-1">
                  LIVE DELIVERABILITY VERIFICATION
                </span>
                <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                  100% Inbox Placement Compliance
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                  Google Workspace &amp; Yahoo Mail strict 2026 authentication standards enforced out of the box.
                </p>
              </div>

              <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 shrink-0">
                <CheckCircle2 className="w-6 h-6 shrink-0" />
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider">Mail Score</div>
                  <div className="text-xl font-black font-mono">10.0 / 10.0</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-6">
              {[
                {
                  protocol: "SPF (Sender Policy Framework)",
                  record: "v=spf1 include:_spf.masdika.id ~all",
                  status: "PASS",
                  desc: "Validates authorized sender IPs with zero DNS lookup overhead.",
                },
                {
                  protocol: "DKIM (DomainKeys Identified Mail)",
                  record: "2048-bit RSA • selector: default._domainkey",
                  status: "PASS",
                  desc: "Tamper-proof cryptographic signatures with rotation support.",
                },
                {
                  protocol: "DMARC (Domain-based Reporting)",
                  record: "v=DMARC1; p=quarantine; pct=100; rua=...",
                  status: "PASS",
                  desc: "Enforces strict quarantine or reject on spoofed emails.",
                },
                {
                  protocol: "PTR & TLS 1.3 Strict Cipher",
                  record: "mail.masdika.id (Reverse DNS matched)",
                  status: "PASS",
                  desc: "Perfect forward secrecy with end-to-end STARTTLS encryption.",
                },
              ].map((item, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "p-4 rounded-2xl border space-y-2 text-xs",
                    isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[11px] truncate">{item.protocol}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      {item.status}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-black/40 font-mono text-[10px] text-cyan-300 break-all select-all border border-white/5">
                    {item.record}
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 4 CORE VALUE PILLARS (FEATURES) ─────────────────────────── */}
        <section className="py-12">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <span className="text-xs font-bold text-cyan-400 uppercase tracking-widest block mb-2">
              POWERFUL ARCHITECTURE
            </span>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">
              Enterprise Control Without Complex DevOps
            </h2>
            <p className={cn("text-sm sm:text-base mt-2", isDark ? "text-zinc-400" : "text-slate-600")}>
              From transactional API triggers to high-security mailbox management, everything is centralized in your dashboard.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[
              {
                icon: KeyRound,
                title: "Zero-Downtime DKIM Selector Rotation",
                desc: "Rotate 2048-bit RSA keys periodically to satisfy enterprise audit compliance. The system introduces fresh selectors without dropping in-transit email signatures or failing antispam caches.",
                bullets: ["2048-bit RSA standard", "Zero delivery drop during transition", "Instant DNS record generator"],
              },
              {
                icon: Sliders,
                title: "Custom DMARC Policy Wizard",
                desc: "Choose between Relaxed (p=none) for telemetry, Quarantine (p=quarantine) for spam folder isolation, or Strict Reject (p=reject) for total phishing defense with automated XML rua destination setup.",
                bullets: ["1-click policy switching", "Gradual enforcement slider (pct=100)", "Relaxed or Strict alignment modes"],
              },
              {
                icon: Bot,
                title: "Autoresponder & Out-of-Office Engine",
                desc: "Configure automated vacation replies and ticket confirmations per mailbox. The zero-loop safety algorithm strictly enforces 1 response per sender every 24 hours and ignores bulk newsletters.",
                bullets: ["{sender} and {subject} variable tags", "Optional date range scheduling", "Suppresses mailing lists and bounces"],
              },
              {
                icon: Inbox,
                title: "Built-in Webmail & Outlook-Style Rules",
                desc: "Access your mailboxes with an integrated browser Webmail client. Create virtual groups, organize categories like Abuse or Invoices, restore from Trash safely, and attach documents up to 10MB.",
                bullets: ["Full folder sync (INBOX, Sent, Drafts, Trash)", "Virtual group rule matching", "Multi-recipient autocomplete & HTML editor"],
              },
            ].map((f, idx) => {
              const Icon = f.icon;
              return (
                <div
                  key={idx}
                  className={cn(
                    "p-6 sm:p-7 rounded-3xl border transition-all hover:border-cyan-500/40 relative group",
                    isDark ? "bg-[#111116] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-sm"
                  )}
                >
                  <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-5 text-cyan-400 group-hover:scale-105 transition-transform">
                    <Icon className="w-6 h-6" />
                  </div>
                  <h3 className="text-xl font-bold mb-2.5">{f.title}</h3>
                  <p className={cn("text-xs sm:text-sm leading-relaxed mb-4", isDark ? "text-zinc-400" : "text-slate-600")}>
                    {f.desc}
                  </p>
                  <ul className="space-y-1.5 text-xs text-zinc-300 font-medium">
                    {f.bullets.map((b, bIdx) => (
                      <li key={bIdx} className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── CODE INTEGRATION SNIPPETS ─────────────────────────────────── */}
        <section id="snippets" className="py-12 scroll-mt-20">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <span className="text-xs font-bold text-cyan-400 uppercase tracking-widest block mb-2">
              DEVELOPER-FIRST INTEGRATION
            </span>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">
              Plug Into Any Stack in 5 Minutes
            </h2>
            <p className={cn("text-sm sm:text-base mt-2", isDark ? "text-zinc-400" : "text-slate-600")}>
              Standard SMTP submission over Port 587 (STARTTLS) and Port 465 (SMTPS) works seamlessly with your favourite libraries.
            </p>
          </div>

          <div className={cn(
            "rounded-3xl border overflow-hidden shadow-2xl",
            isDark ? "bg-[#111116] border-white/[0.08]" : "bg-[#0f172a] border-slate-800 text-white"
          )}>
            {/* Snippet Tabs */}
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3 overflow-x-auto scrollbar-none bg-black/40">
              <div className="flex items-center gap-1.5 min-w-max">
                {[
                  { id: "node", label: "Node.js (Nodemailer)" },
                  { id: "python", label: "Python (smtplib)" },
                  { id: "php", label: "PHP (PHPMailer)" },
                  { id: "go", label: "Go (net/smtp)" },
                  { id: "laravel", label: "Laravel (.env)" },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveSnippetTab(t.id as any)}
                    className={cn(
                      "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                      activeSnippetTab === t.id
                        ? "bg-cyan-400 text-slate-950 shadow-sm"
                        : "text-zinc-400 hover:text-white hover:bg-white/5"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-cyan-400 transition-colors cursor-pointer shrink-0"
              >
                {copiedSnippet ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>
            </div>

            {/* Code Viewport */}
            <div className="p-4 sm:p-6 overflow-x-auto font-mono text-xs text-cyan-200/90 leading-relaxed max-h-[420px] select-all bg-[#0a0a0e]">
              <pre>
                <code>{SNIPPETS[activeSnippetTab]}</code>
              </pre>
            </div>
          </div>
        </section>

        {/* ── PRICING PLANS SECTION ─────────────────────────────────────── */}
        <section className="py-14">
          <div className="text-center max-w-3xl mx-auto mb-8">
            <span className="text-xs font-bold text-cyan-400 uppercase tracking-widest block mb-2">
              TRANSPARENT RUPIAH PRICING
            </span>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">
              Pay As You Go or Predictable Monthly
            </h2>
            <p className={cn("text-sm sm:text-base mt-2", isDark ? "text-zinc-400" : "text-slate-600")}>
              Scale storage and daily email volume seamlessly with zero downtime and zero data loss.
            </p>

            {/* Toggle Button */}
            <div className="inline-flex items-center p-1 rounded-2xl border mt-6 bg-black/20 border-white/[0.08]">
              <button
                type="button"
                onClick={() => setBillingCycle("payg")}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer",
                  billingCycle === "payg"
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : "text-zinc-400 hover:text-white"
                )}
              >
                Pay-As-You-Go (Hourly)
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer",
                  billingCycle === "monthly"
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : "text-zinc-400 hover:text-white"
                )}
              >
                Monthly Commitment
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {plans.map((p) => {
              const priceLabel =
                billingCycle === "payg"
                  ? `${formatRupiah(p.hourlyPrice)}/hr`
                  : `${formatRupiah(p.price)}/mo`;

              return (
                <div
                  key={p.name}
                  className={cn(
                    "p-6 rounded-3xl border transition-all relative flex flex-col justify-between",
                    p.isPopular
                      ? "border-cyan-400/80 shadow-lg shadow-cyan-500/10 ring-1 ring-cyan-400/30"
                      : isDark
                      ? "bg-[#111116] border-white/[0.08] hover:border-white/20"
                      : "bg-white border-slate-200 hover:border-slate-300 shadow-sm"
                  )}
                >
                  {p.isPopular && (
                    <div className="absolute -top-3 right-6 px-3 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-400 text-slate-950 shadow-sm">
                      Most Popular
                    </div>
                  )}

                  <div>
                    <h3 className="text-xl font-bold mb-1">{p.name}</h3>
                    <p className={cn("text-xs leading-relaxed mb-4 min-h-[34px]", isDark ? "text-zinc-400" : "text-slate-600")}>
                      {p.description}
                    </p>

                    <div className="mb-6">
                      <span className="text-3xl font-black text-cyan-400 tracking-tight">
                        {priceLabel}
                      </span>
                      {billingCycle === "payg" && (
                        <span className={cn("text-xs block mt-0.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                          ~ {formatRupiah(p.price)}/month equivalent
                        </span>
                      )}
                    </div>

                    <div className="space-y-2.5 text-xs py-4 border-t border-b border-white/[0.08] mb-6">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">NVMe Mail Storage:</span>
                        <span className="font-bold">{p.limits.storage}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Daily Outbound Quota:</span>
                        <span className="font-bold">{p.limits.dailySendLimit.toLocaleString("en-US")} emails/day</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Custom Domains / Mailboxes:</span>
                        <span className="font-bold">{p.limits.maxDomains} / {p.limits.maxMailboxes}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">DKIM &amp; DMARC Wizard:</span>
                        <span className="font-bold text-emerald-400">Included</span>
                      </div>
                    </div>
                  </div>

                  <Link href={`/dashboard/email?plan=${encodeURIComponent(p.name)}`}>
                    <Button
                      className={cn(
                        "w-full h-11 rounded-xl text-xs font-bold cursor-pointer transition-all",
                        p.isPopular
                          ? "bg-cyan-400 hover:bg-cyan-300 text-slate-950 shadow-md shadow-cyan-500/20"
                          : isDark
                          ? "bg-white/5 hover:bg-white/10 text-white border border-white/10"
                          : "bg-slate-900 hover:bg-slate-800 text-white"
                      )}
                    >
                      Deploy {p.name}
                    </Button>
                  </Link>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── FAQ ACCORDION ─────────────────────────────────────────────── */}
        <section className="py-14">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <span className="text-xs font-bold text-cyan-400 uppercase tracking-widest block mb-2">
              FREQUENTLY ASKED QUESTIONS
            </span>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">
              Everything You Need to Know
            </h2>
          </div>

          <div className="max-w-3xl mx-auto space-y-3">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={idx}
                  className={cn(
                    "rounded-2xl border transition-colors overflow-hidden",
                    isDark ? "bg-[#111116] border-white/[0.08]" : "bg-white border-slate-200"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-sm cursor-pointer select-none"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown
                      className={cn(
                        "w-4 h-4 text-cyan-400 transition-transform shrink-0",
                        isOpen ? "rotate-180" : ""
                      )}
                    />
                  </button>
                  {isOpen && (
                    <div className={cn("px-4 pb-4 sm:px-5 sm:pb-5 text-xs sm:text-sm leading-relaxed border-t", isDark ? "border-white/[0.06] text-zinc-400" : "border-slate-100 text-slate-600")}>
                      <p className="pt-3">{faq.a}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* ── BOTTOM CALL TO ACTION ─────────────────────────────────────── */}
        <section className="py-10">
          <div className="rounded-3xl p-8 sm:p-12 border border-cyan-500/30 bg-gradient-to-r from-cyan-950/40 via-[#111116] to-sky-950/40 text-center relative overflow-hidden">
            <div className="max-w-2xl mx-auto space-y-4">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-cyan-400/10 text-cyan-400 border border-cyan-400/20 inline-block">
                INSTANT PROVISIONING
              </span>
              <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
                Supercharge Your App&apos;s Deliverability Today
              </h2>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Connect your custom domain in under 60 seconds. Start sending with automated DKIM, DMARC, and built-in Webmail.
              </p>
              <div className="pt-2">
                <Link href="/dashboard/email">
                  <Button
                    size="lg"
                    className="bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold px-8 h-12 rounded-xl text-sm shadow-xl shadow-cyan-500/25 cursor-pointer"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    Deploy Email Service Now
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
