"use client";

import { useState } from "react";
import Image from "next/image";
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
  Activity,
  HardDrive,
  Info,
  Workflow,
  CheckCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import { FadeIn } from "@/components/animations/FadeIn";
import { AnimatedBeam, OrbitalRings } from "@/components/animations/DeploymentAnimations";
import { ProvisioningSection } from "@/components/ui/ProvisioningSection";
import { FaqSection } from "@/components/ui/FaqSection";
import { GlowCtaCard } from "@/components/ui/GlowCtaCard";
import { cn } from "@/lib/utils";
import type { OfficialEmailServicePlan } from "@/lib/email-service-plans";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import vscDarkPlus from "react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus";

const EMAIL_TERMINAL_LOGS = [
  { time: "00:01", module: "DNS", message: "Verifying forward and reverse DNS records (mail.masdika.id)..." },
  { time: "00:02", module: "SECURITY", message: "Generating 2048-bit RSA DKIM keypair and rotating selector..." },
  { time: "00:03", module: "AUTH", message: "Validating SPF include:_spf.masdika.id & DMARC p=quarantine..." },
  { time: "00:04", module: "STORAGE", message: "Allocating NVMe Maildir volume and quota limits..." },
  { time: "00:05", module: "POSTFIX", message: "Binding TLS 1.3 submission daemon on Port 587 & SMTPS Port 465..." },
  { time: "00:06", module: "DOVECOT", message: "Initializing IMAP/Webmail authentication engine..." },
  { time: "00:07", module: "HEALTHY", message: "Mail relay operational. 10.0/10.0 deliverability score achieved.", isCommand: true },
];

const EMAIL_TERMINAL_STATS = [
  { value: "10.0 / 10", label: "DELIVERABILITY" },
  { value: "2048-Bit", label: "RSA DKIM KEYS" },
  { value: "TLS 1.3", label: "STRICT CIPHERS" },
  { value: "<100ms", label: "RELAY LATENCY" },
];

const EMAIL_FAQS = [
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
  {
    q: "How does billing work for Email & SMTP Relay?",
    a: "Billing is completely transparent. You can choose flexible Monthly plans starting at Rp 7.500/month or hourly Pay-As-You-Go rates (starting at Rp 11/hour) deducted from your balance. There are no lock-in contracts or setup fees.",
  },
];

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

interface EmailPublicClientProps {
  plans: OfficialEmailServicePlan[];
}

export default function EmailPublicClient({ plans }: EmailPublicClientProps) {
  // Plan Configurator State
  const [selectedPlanName, setSelectedPlanName] = useState<string>(
    plans.find((p) => p.isPopular)?.name || plans[0]?.name || "Mail Growth 15 GB"
  );
  const [activeSnippetTab, setActiveSnippetTab] = useState<"node" | "python" | "php" | "go" | "laravel">("node");
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const activePlan = plans.find((p) => p.name === selectedPlanName) || plans[0];

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(SNIPPETS[activeSnippetTab]);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 2000);
  };

  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 overflow-x-hidden">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">

        {/* ── 0. HERO (Identical to Managed Apps & DB Pattern) ───────────── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-8 items-start w-full">
            
            {/* Left – Text & Actions */}
            <div className="max-w-2xl relative z-30 lg:pt-20">
              <div className="mb-8">
                <Badge variant="brand" dot dotColor="bg-cyan-400" size="md" className="font-mono uppercase whitespace-nowrap">
                  ENTERPRISE EMAIL &amp; TRANSACTIONAL SMTP
                </Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[70px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                High-Deliverability <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  Email &amp; SMTP Relay.
                </span>
              </h1>

              <p className="text-lg md:text-xl mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Deliver transactional OTPs, password resets, alert notifications, and enterprise mailboxes straight to customer inboxes. Engineered with 2048-bit DKIM selector rotation, 1-click DMARC wizard, autoresponders, built-in Webmail, and transparent Rupiah Pay-As-You-Go billing.
              </p>

              <div className="flex flex-wrap items-center gap-4">
                <Button
                  variant="primary"
                  size="lg"
                  href="#pricing"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Configure &amp; Deploy
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="#snippets"
                  leftIcon={<Terminal className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Integration Snippets
                </Button>
              </div>
            </div>

            {/* Right – Hero Mascot with 4 Floating Badges */}
            <div className="relative flex items-center justify-center mt-6 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/email-smtp.webp"
                imageAlt="Masdika – Enterprise Email & SMTP Relay Service"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  { icon: ShieldCheck, label: "Deliverability", value: "10/10 Inbox Placement Score" },
                  { icon: KeyRound, label: "DKIM Security", value: "2048-Bit RSA Key Rotation" },
                  { icon: Inbox, label: "Built-In Webmail", value: "Browser & Standard IMAP/SMTP" },
                  { icon: Zap, label: "Transaction Speed", value: "<100ms Low-Latency Relay" },
                ]}
              />
            </div>

          </div>
        </section>

        {/* ── 1. VALUE PILLARS (4 Trust Highlights) ─────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              CORE ADVANTAGES
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-[var(--text-primary)] leading-tight mb-3">
              Zero-Downtime Deliverability &amp; Strict Compliance
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-secondary)]">
              Built-in DKIM rotation, SPF/DMARC alignment, autoresponder loop protection, and full webmail access.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
            {[
              {
                icon: KeyRound,
                title: "DKIM Selector Rotation",
                desc: "Rotate 2048-bit RSA cryptographic signing keys seamlessly without dropping in-flight deliveries.",
              },
              {
                icon: ShieldCheck,
                title: "Custom DMARC Wizard",
                desc: "1-Click anti-spoofing policy enforcement with automated XML aggregate reporting to safeguard domains.",
              },
              {
                icon: Bot,
                title: "Loop-Safe Autoresponder",
                desc: "Smart 24h per-sender rate limiting with automated suppression of bulk newsletters and bounce loops.",
              },
              {
                icon: Inbox,
                title: "Webmail & Native Sync",
                desc: "Full browser webmail client plus standard IMAP/SMTP sync with Outlook, Apple Mail, and Thunderbird.",
              },
            ].map((pillar, i) => (
              <FadeIn key={i} delay={i * 0.1} direction="up" className="h-full">
                <div className="p-6 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] flex items-start gap-4 h-full shadow-sm hover:border-cyan-500/40 transition-colors">
                  <div className="w-11 h-11 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
                    <pillar.icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold text-[var(--text-primary)] mb-1">
                      {pillar.title}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {pillar.desc}
                    </p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 2. LIVE DELIVERABILITY & COMPLIANCE SHOWCASE ──────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="relative rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-8 sm:p-12 shadow-xl overflow-hidden">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 pb-6 border-b border-[var(--border-primary)]">
              <div>
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-2 block">
                  LIVE DELIVERABILITY VERIFICATION
                </span>
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[var(--text-primary)] tracking-tight">
                  100% Inbox Placement Compliance
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5 max-w-xl">
                  Google Workspace &amp; Yahoo Mail strict 2026 authentication standards enforced out of the box with zero complex configuration.
                </p>
              </div>

              <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 shrink-0">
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
                  className="p-4 rounded-xl border border-[var(--border-primary)] bg-[var(--surface-secondary)] space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[11px] truncate text-[var(--text-primary)]">{item.protocol}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 font-mono">
                      {item.status}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-black/40 font-mono text-[10px] text-cyan-500 dark:text-cyan-300 break-all select-all border border-white/5">
                    {item.record}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 3. INTERACTIVE CODE SNIPPETS SECTION (macOS Authentic Window) ──────── */}
        <section id="snippets" className="scroll-mt-24 py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              DEVELOPER-FIRST SMTP
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
              Send in Seconds with Any Language or Framework
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-secondary)]">
              Plug directly into your existing backend stack or microservice with standard SMTP credentials and zero code refactoring.
            </p>
          </div>

          {/* macOS-style Code Snippet Window */}
          <div className="w-full rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#0d0e15] text-slate-800 dark:text-slate-100 shadow-xl dark:shadow-2xl overflow-hidden ring-1 ring-black/5 dark:ring-white/5">
            {/* macOS Window Titlebar */}
            <div className="flex items-center justify-between px-3 sm:px-4 py-2.5 sm:py-3 border-b border-slate-200/90 dark:border-white/[0.08] bg-slate-100/90 dark:bg-[#14151f] gap-2 sm:gap-3 select-none">
              {/* macOS Traffic Light Buttons (Close, Minimize, Expand) */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] border border-[#e0443e]/80 shadow-xs inline-block" />
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] border border-[#dea123]/80 shadow-xs inline-block" />
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] border border-[#1aab29]/80 shadow-xs inline-block" />
              </div>

              {/* Tabs / Switcher */}
              <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden flex-1 min-w-0 px-1">
                {(["node", "python", "php", "go", "laravel"] as const).map((tab) => {
                  const labels = {
                    node: "Node.js (nodemailer)",
                    python: "Python (smtplib)",
                    php: "PHP (PHPMailer)",
                    go: "Go (net/smtp)",
                    laravel: "Laravel (.env)",
                  };
                  const isActive = activeSnippetTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveSnippetTab(tab)}
                      className={cn(
                        "px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0",
                        isActive
                          ? "bg-white dark:bg-cyan-500/20 text-slate-900 dark:text-cyan-300 border border-slate-300/80 dark:border-cyan-500/40 shadow-xs font-bold"
                          : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-slate-200/50 dark:hover:bg-white/5"
                      )}
                    >
                      {labels[tab]}
                    </button>
                  );
                })}
              </div>

              {/* Copy Button */}
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-medium text-slate-700 dark:text-zinc-300 hover:text-cyan-600 dark:hover:text-cyan-300 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 shadow-xs transition-colors cursor-pointer shrink-0"
                title="Copy code snippet"
              >
                {copiedSnippet ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                    <span className="hidden xs:inline sm:inline">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden xs:inline sm:inline">Copy Snippet</span>
                  </>
                )}
              </button>
            </div>

            {/* Code Area with Authentic VS Code Syntax Highlighting & Line Numbers */}
            <div className="overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden bg-[#0d0e15] dark:bg-[#0a0b10] text-[11px] sm:text-xs">
              <SyntaxHighlighter
                language={
                  activeSnippetTab === "node"
                    ? "javascript"
                    : activeSnippetTab === "python"
                    ? "python"
                    : activeSnippetTab === "php"
                    ? "php"
                    : activeSnippetTab === "go"
                    ? "go"
                    : "bash"
                }
                style={vscDarkPlus}
                showLineNumbers
                lineNumberStyle={{
                  minWidth: "2.4rem",
                  paddingRight: "0.75rem",
                  paddingLeft: "0.75rem",
                  textAlign: "right",
                  userSelect: "none",
                  color: "#6e7681",
                  borderRight: "1px solid rgba(255, 255, 255, 0.1)",
                  marginRight: "0.75rem",
                  fontSize: "0.75rem",
                }}
                customStyle={{
                  margin: 0,
                  padding: "1rem 0",
                  background: "transparent",
                  fontSize: "0.75rem",
                  lineHeight: "1.65",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                }}
                codeTagProps={{
                  style: {
                    fontFamily: "inherit",
                  },
                }}
              >
                {SNIPPETS[activeSnippetTab]}
              </SyntaxHighlighter>
            </div>
          </div>
        </section>

        {/* ── 4. INTERACTIVE PRICING & SPEC CONFIGURATOR ────────────────── */}
        <section id="pricing" className="scroll-mt-24 py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-4 block">
              FLEXIBLE EMAIL HOSTING
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-4">
              Pay-As-You-Go Mailbox &amp; SMTP Configurator
            </h2>
            <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed mb-6">
              Select your storage capacity and mailbox requirements. Transparent pricing with zero setup fees or long-term lock-in contracts.
            </p>

            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] shadow-sm">
              <Info className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
              <span>
                <strong>All Features Included:</strong> 2048-bit DKIM rotation, DMARC wizard, loop-safe autoresponder, and Webmail are available on every plan.
              </span>
            </div>
          </div>

          {/* Configurator Box - Full Space Container */}
          <div className="relative rounded-2xl sm:rounded-3xl border border-[var(--border-primary)] bg-[var(--surface)] p-4 sm:p-8 md:p-12 shadow-xl overflow-hidden w-full">
            
            {/* Step 1: Select Mail Storage & Quotas (Prices Shown Directly on Cards) */}
            <div className="mb-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 mb-4">
                <label className="text-xs font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-[10px] shrink-0">1</span>
                  <span>Select Storage &amp; Mailbox Tier</span>
                </label>
                <span className="text-xs text-[var(--text-muted)] font-medium pl-7 sm:pl-0">
                  Custom domains, high-speed queue, and 10.0 score deliverability included
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-4">
                {plans.map((p) => {
                  const isSelected = selectedPlanName === p.name;
                  return (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => setSelectedPlanName(p.name)}
                      className={cn(
                        "rounded-xl border text-left transition-all relative group cursor-pointer p-4 sm:p-5 flex flex-col justify-between min-h-[175px]",
                        isSelected
                          ? "border-cyan-500 bg-cyan-500/10 shadow-sm ring-1 ring-cyan-500/30"
                          : "border-[var(--border-primary)] bg-[var(--surface-secondary)] hover:border-cyan-500/40"
                      )}
                    >
                      {p.isPopular && (
                        <span className="absolute -top-2.5 right-3 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-400 text-slate-950 shadow-md flex items-center gap-1 border border-cyan-300/50">
                          <span>POPULAR</span>
                        </span>
                      )}

                      <div className="flex items-start justify-between w-full gap-2.5">
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
                            <Mail className="w-4 h-4 sm:w-5 sm:h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate" title={p.name}>
                              {p.name}
                            </div>
                            <div className="text-xs text-cyan-600 dark:text-cyan-400 font-semibold mt-0.5 truncate">
                              {p.limits.storage} NVMe Storage
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-1.5 self-start pt-0.5">
                          {isSelected ? (
                            <div className="w-5 h-5 rounded-full bg-cyan-400 text-slate-950 flex items-center justify-center shadow-xs">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-full border border-[var(--border-primary)] shrink-0" />
                          )}
                        </div>
                      </div>

                      {/* Direct Pricing Display on Card */}
                      <div className="mt-4 pt-3 border-t border-[var(--border-primary)] flex items-baseline justify-between w-full">
                        <div>
                          <span className="text-xl sm:text-2xl font-black text-cyan-600 dark:text-cyan-400">
                            {formatCurrency(p.price)}
                          </span>
                          <span className="text-xs text-[var(--text-muted)] font-medium"> /month</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[11px] font-mono font-bold text-cyan-700 dark:text-cyan-300 px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/20">
                            ~{formatCurrency(p.hourlyPrice)}/hr
                          </span>
                          <div className="text-[10px] text-[var(--text-muted)] font-medium mt-0.5">Pay-As-You-Go</div>
                        </div>
                      </div>

                      {/* Quotas */}
                      <div className="mt-3 pt-2.5 border-t border-[var(--border-primary)] space-y-1.5 text-xs text-[var(--text-secondary)]">
                        <div className="flex items-center justify-between">
                          <span>Mailbox Accounts:</span>
                          <span className="font-bold text-[var(--text-primary)]">{p.limits.maxMailboxes} Mailboxes</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Custom Domains:</span>
                          <span className="font-bold text-[var(--text-primary)]">{p.limits.maxDomains} Domains</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Daily Send Limit:</span>
                          <span className="font-bold text-[var(--text-primary)]">{p.limits.dailySendLimit.toLocaleString()} emails/day</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Price Summary & Direct Deployment Card */}
            <div className="p-4 sm:p-6 rounded-xl border border-[var(--border-primary)] bg-[var(--surface-secondary)] flex flex-col md:flex-row items-start md:items-center justify-between gap-5 sm:gap-6 mt-6">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="text-xs uppercase tracking-wider font-bold text-[var(--text-muted)]">
                    SELECTED PLAN SUMMARY
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 whitespace-nowrap shrink-0">
                    PAYG &amp; MONTHLY
                  </span>
                </div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-3xl sm:text-4xl font-black text-[var(--text-primary)]">
                    {formatCurrency(activePlan.price)}
                  </span>
                  <span className="text-xs sm:text-sm text-[var(--text-muted)] font-medium">
                    /month (~{formatCurrency(activePlan.hourlyPrice)}/hour PAYG)
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1.5">
                  Includes {activePlan.name}, {activePlan.limits.storage} NVMe Storage, {activePlan.limits.maxDomains} Domains, {activePlan.limits.maxMailboxes} Mailboxes, and 2048-bit DKIM Key Rotation.
                </p>
              </div>

              <div className="w-full md:w-auto">
                <Button
                  variant="primary"
                  size="lg"
                  href={`/dashboard/email/new?plan=${encodeURIComponent(activePlan.name)}`}
                  className="w-full md:w-auto justify-center font-bold px-7 sm:px-8 py-3.5 sm:py-4 text-sm sm:text-base rounded-xl shadow-lg shadow-cyan-400/10 hover:shadow-cyan-400/25 active:scale-[0.98] transition-all"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Deploy {activePlan.name}
                </Button>
              </div>
            </div>

            {/* 4 Feature Badges Under Configurator */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
              {[
                { icon: ShieldCheck, title: "Anti-Spam Reputation Engine", desc: "Strict anti-abuse monitoring ensures high IP reputation and deliverability." },
                { icon: Lock, title: "TLS 1.3 & STARTTLS", desc: "End-to-end encryption for message transport over Port 587 and Port 465." },
                { icon: Zap, title: "High-Throughput Mail Queue", desc: "Low-latency message relay optimized for transactional alerts and OTPs." },
                { icon: RefreshCw, title: "Self-Healing Mail Daemons", desc: "Automatic health probes and daemon failover guarantee continuous uptime." },
              ].map((feat, i) => (
                <div key={i} className="p-4 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] flex items-start gap-3">
                  <feat.icon className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-bold text-[var(--text-primary)] mb-0.5">{feat.title}</h4>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{feat.desc}</p>
                  </div>
                </div>
              ))}
            </div>

          </div>
        </section>

        {/* ── 5. ENTERPRISE CAPABILITIES GRID ────────────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              ENTERPRISE CAPABILITIES
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-4">
              Everything Your Communication Layer Requires
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { icon: KeyRound, title: "2048-Bit DKIM Rotation", desc: "Seamless cryptographic keypair rotation under new selectors without delivery drops." },
              { icon: ShieldCheck, title: "DMARC Policy Enforcement", desc: "1-Click configuration for Quarantine or Strict Reject with aggregate XML reports." },
              { icon: Bot, title: "Vacation Autoresponder", desc: "Smart 24-hour rate limit per sender with automated suppression of bulk newsletters." },
              { icon: Inbox, title: "Full Browser Webmail", desc: "Rich webmail interface for managing drafts, sent mail, folders, and attachments." },
              { icon: Globe, title: "Multi-Domain Support", desc: "Host multiple company domains and separate mailbox branding under a single service." },
              { icon: HardDrive, title: "Dedicated NVMe Storage", desc: "Fast Maildir storage backed by low-latency NVMe SSDs in our Indonesian datacenter." },
              { icon: Zap, title: "Ports 587 & 465 Relay", desc: "Support for standard STARTTLS submission on Port 587 and implicit SSL on Port 465." },
              { icon: Activity, title: "Real-Time Delivery Logs", desc: "Audit outgoing delivery attempts, bounced recipients, and queue statuses in dashboard." },
            ].map((feat, i) => (
              <FadeIn key={i} delay={i * 0.05} direction="up" className="h-full">
                <div className="p-6 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] hover:border-cyan-500/40 transition-colors flex flex-col justify-between h-full shadow-sm">
                  <div>
                    <div className="w-10 h-10 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 mb-4">
                      <feat.icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">
                      {feat.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                      {feat.desc}
                    </p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 6. HOW IT WORKS SECTION ───────────────────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              PROVISIONING WORKFLOW
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-4">
              Deploy Your Email Infrastructure in 3 Steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative items-stretch">
            <div className="hidden md:block absolute top-12 left-[15%] right-[15%] h-[2px] bg-slate-200 dark:bg-white/10 overflow-hidden rounded-full">
              <AnimatedBeam />
            </div>

            {[
              { step: "01", title: "Select Plan & Storage", desc: "Choose your storage quota, daily send limit, and mailbox capacity to match your application needs." },
              { step: "02", title: "Add Domain & Verify DNS", desc: "Connect your custom domain and configure guided SPF, 2048-bit DKIM, and DMARC records." },
              { step: "03", title: "Send & Connect Clients", desc: "Integrate SMTP credentials into your backend code or connect Webmail, Outlook, and Apple Mail." }
            ].map((st, i) => (
              <FadeIn key={i} delay={i * 0.15} direction="up" className="h-full">
                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-8 text-center shadow-sm hover:border-cyan-500/40 transition-all duration-300 h-full flex flex-col justify-between relative z-10 group">
                  <div>
                    <div className="w-20 h-20 mx-auto rounded-full bg-[var(--surface-secondary)] border border-[var(--border-primary)] flex items-center justify-center mb-6 relative group-hover:scale-110 transition-transform duration-300">
                      <OrbitalRings />
                      <span className="relative z-10 text-3xl font-black bg-gradient-to-br from-cyan-600 to-cyan-400 bg-clip-text text-transparent">
                        {st.step}
                      </span>
                    </div>

                    <h3 className="text-xl font-bold text-[var(--text-primary)] mb-3">
                      {st.title}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {st.desc}
                    </p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 7. PROVISIONING SECTION (Live SMTP & Relay Terminal Visualizer) ─ */}
        <ProvisioningSection
          subtitle="AUTOMATED CLOUD PROVISIONING"
          title="Instant, high-deliverability SMTP relay deployment."
          description="Our automated mail orchestrator manages DNS validation, 2048-bit DKIM keypair rotation, Postfix TLS 1.3 submission daemons, and Dovecot IMAP storage automatically. Your email service is ready to send in seconds."
          buttonText="Open Email Panel"
          buttonHref="/dashboard/email"
          logs={EMAIL_TERMINAL_LOGS}
          stats={EMAIL_TERMINAL_STATS}
          terminalTitle="PROVISIONING EMAIL & SMTP RELAY"
          iconType="api-hub"
          targetServer="Dell PowerEdge R630 • Sidoarjo DC (Mail Cluster)"
          provisionEstimate="Backend: Postfix & Dovecot Cluster (~10 Seconds)"
        />

        {/* ── 8. FAQ SECTION ───────────────────────────────────────────── */}
        <FaqSection faqs={EMAIL_FAQS} />

        {/* ── 9. FINAL CTA SECTION ──────────────────────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10 w-full">
          <GlowCtaCard>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
              <div className="max-w-2xl space-y-2.5">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  START SENDING TODAY
                </span>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-[var(--text-primary)] tracking-tight leading-tight">
                  Ready for High-Deliverability Cloud Email?
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Deploy enterprise mailboxes and transactional SMTP relay with 2048-bit DKIM rotation, automated DMARC, and built-in Webmail. Enjoy transparent Rupiah Pay-As-You-Go pricing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Button
                  variant="primary"
                  size="lg"
                  href="/dashboard/email/new"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Deploy Email Service
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/contact"
                >
                  Contact Support
                </Button>
              </div>
            </div>
          </GlowCtaCard>
        </section>

      </div>
    </div>
  );
}
