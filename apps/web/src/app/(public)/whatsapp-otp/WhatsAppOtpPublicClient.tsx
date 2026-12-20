"use client";

import { useState } from "react";
import {
  Smartphone,
  QrCode,
  ShieldCheck,
  Zap,
  ArrowRight,
  Terminal,
  Copy,
  Check,
  CheckCircle2,
  Webhook,
  Send,
  Sparkles,
  Activity,
  Image as ImageIcon,
  MessageSquare,
  Bot,
  BookOpen,
} from "lucide-react";
import {
  SiNodedotjs,
  SiPython,
  SiPhp,
  SiGo,
  SiLaravel,
} from "react-icons/si";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import { FadeIn } from "@/components/animations/FadeIn";
import { FaqSection } from "@/components/ui/FaqSection";
import { GlowCtaCard } from "@/components/ui/GlowCtaCard";
import { cn } from "@/lib/utils";
import type { WaGatewayPlan } from "@/lib/wa-plans";

const WA_FAQS = [
  {
    q: "Do I need Meta Business API approval to start sending OTPs?",
    a: "No! Pair your existing WhatsApp or WhatsApp Business number in seconds using QR Code scan or an 8-digit Pairing Code. Your REST API endpoint is ready immediately without waiting for template reviews.",
  },
  {
    q: "How does the AI Chat Bot, RAG Knowledge Base, and Multi-Model Fallback work?",
    a: "Connect any OpenAI-compatible router (9Router, OpenAI, Groq, DeepSeek), Google Gemini, Anthropic Claude, or Masdika AI Gateway. Enter up to 5 comma-separated models for automatic failover, train RAG documents/FAQs/product catalogs (ISP WiFi CS, Online Shop with automatic product photos & order links, SaaS Helpdesk), or leave RAG empty so the AI answers naturally in context.",
  },
  {
    q: "Is fast 0s - 3s AI Auto-Reply safe from WhatsApp bans?",
    a: "Yes! Outbound messages pass through a per-session Go queue with an enforced 800ms - 2100ms randomized anti-ban jitter floor and optional 'typing...' presence. Auto-replies only respond to inbound 1-on-1 personal messages initiated by the sender while automatically ignoring groups (@g.us), channels (@newsletter), and self-messages.",
  },
  {
    q: "Can I send bulk media broadcasts to contacts and WhatsApp Groups without coding?",
    a: "Yes! Use the built-in Send & Broadcast GUI tab (or POST /api/v1/whatsapp/broadcast) to dispatch text, photos, MP4 videos, PDF/Office documents, or branded banners to up to 250 numbers or joined WhatsApp Groups (@g.us) per batch.",
  },
  {
    q: "Can I customize the OTP banner and message branding?",
    a: "Yes! Every gateway includes Branded OTP Studio. Upload your own product banner (or use our high-contrast default OTP banner), set your Brand Name, and customize your confidential footer text.",
  },
  {
    q: "How do I receive delivery status & incoming message events?",
    a: "Configure a Webhook URL and secret in your gateway dashboard. Masdika signs every event (message sent, delivered, read, incoming reply, session status) with an X-Masdika-Signature HMAC-SHA256 header so your backend can verify authenticity.",
  },
  {
    q: "Can I connect multiple WhatsApp numbers in one gateway?",
    a: "Yes! Depending on your plan (1 up to 20 active devices), you can pair multiple numbers under a single API key and route OTP, Broadcast, or AI Bot traffic across specific sessions.",
  },
  {
    q: "How does Pay-As-You-Go billing work?",
    a: "All WhatsApp OTP Gateway plans run on 100% Pay-As-You-Go hourly billing (starting from Rp 7/hour, ~Rp 5.000/month equivalent) deducted from your Masdika wallet balance so you only pay while your gateway is active, with no monthly lock-in.",
  },
];

const WA_SNIPPETS: Record<"curl" | "laravel" | "node" | "php" | "python" | "go", string> = {
  curl: `curl -X POST "https://www.masdika.id/api/v1/whatsapp/send" \\
  -H "Authorization: Bearer masdika_your_whatsapp_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "081234567890",
    "otpCode": "5521",
    "brandName": "Masdika Cloud",
    "useDefaultBanner": true,
    "simulateTyping": true
  }'`,
  laravel: `use Illuminate\\Support\\Facades\\Http;

$otp = (string) random_int(100000, 999999);

$response = Http::withToken(config('services.masdika_wa.key'))
    ->acceptJson()
    ->timeout(20)
    ->post('https://www.masdika.id/api/v1/whatsapp/send', [
        'to' => $user->phone,
        'otpCode' => $otp,
        'brandName' => config('app.name'),
        'useDefaultBanner' => true,
        'simulateTyping' => true,
    ]);`,
  node: `const res = await fetch("https://www.masdika.id/api/v1/whatsapp/send", {
  method: "POST",
  headers: {
    "Authorization": "Bearer masdika_your_whatsapp_api_key",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    to: "081234567890",
    otpCode: "5521",
    brandName: "Masdika Cloud",
    useDefaultBanner: true,
    simulateTyping: true,
  }),
});
const data = await res.json();`,
  php: `$ch = curl_init("https://www.masdika.id/api/v1/whatsapp/send");
curl_setopt_array($ch, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer masdika_your_whatsapp_api_key",
    "Content-Type: application/json",
  ],
  CURLOPT_POSTFIELDS => json_encode([
    "to" => "081234567890",
    "otpCode" => "5521",
    "brandName" => "Masdika Cloud",
    "useDefaultBanner" => true,
  ]),
]);
$response = json_decode(curl_exec($ch), true);`,
  python: `import requests

res = requests.post(
    "https://www.masdika.id/api/v1/whatsapp/send",
    headers={"Authorization": "Bearer masdika_your_whatsapp_api_key"},
    json={
        "to": "081234567890",
        "otpCode": "5521",
        "brandName": "Masdika Cloud",
        "useDefaultBanner": True,
        "simulateTyping": True,
    },
    timeout=20,
)
print(res.json())`,
  go: `payload := []byte(\`{"to":"081234567890","otpCode":"5521","brandName":"Masdika Cloud","useDefaultBanner":true}\`)
req, _ := http.NewRequest("POST", "https://www.masdika.id/api/v1/whatsapp/send", bytes.NewBuffer(payload))
req.Header.Set("Authorization", "Bearer masdika_your_whatsapp_api_key")
req.Header.Set("Content-Type", "application/json")
resp, _ := http.DefaultClient.Do(req)`,
};

interface WhatsAppOtpPublicClientProps {
  plans: WaGatewayPlan[];
}

export default function WhatsAppOtpPublicClient({ plans }: WhatsAppOtpPublicClientProps) {
  const [simBrand, setSimBrand] = useState("Masdika Cloud");
  const [simOtp, setSimOtp] = useState("5521");
  const [simTyping, setSimTyping] = useState(true);
  const [simBanner, setSimBanner] = useState(true);

  const [activeLang, setActiveLang] = useState<"curl" | "laravel" | "node" | "php" | "python" | "go">("curl");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val);

  const copySnippet = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const liveCurlPreview = `curl -X POST "https://www.masdika.id/api/v1/whatsapp/send" \\
  -H "Authorization: Bearer masdika_live_xxxxxxxx" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "081234567890",
    "otpCode": "${simOtp || "5521"}",
    "brandName": "${simBrand || "Masdika Cloud"}",
    "useDefaultBanner": ${simBanner},
    "simulateTyping": ${simTyping}
  }'`;

  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 overflow-x-hidden">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">
        {/* ── 0. HERO ──────────────────────────────────────────────────── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-8 items-start w-full">
            {/* Left */}
            <div className="max-w-2xl relative z-30 lg:pt-16">
              <div className="mb-8">
                <Badge
                  variant="brand"
                  dot
                  dotColor="bg-cyan-400"
                  size="md"
                  className="font-mono uppercase whitespace-nowrap"
                >
                  WHATSAPP OTP, BROADCAST &amp; AI BOT GATEWAY
                </Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[68px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                Instant Branded <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  WhatsApp OTP &amp; AI Bot.
                </span>
              </h1>

              <p className="text-lg md:text-xl mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Dispatch branded OTP cards, run GUI media &amp; group broadcasts, and automate 24/7 customer replies with AI Chat Bot (RAG), multi-model fallback, and anti-ban queue jitter directly from your own paired WhatsApp numbers.
              </p>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-4 w-full sm:w-auto">
                <Button
                  variant="primary"
                  size="lg"
                  href="#pricing"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Deploy WA Gateway
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="#otp-studio"
                  leftIcon={<Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Try Live OTP Studio
                </Button>
              </div>
            </div>

            {/* Right - Hero Mascot */}
            <div className="relative flex items-center justify-center mt-6 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/whatsapp-otp.webp"
                imageAlt="Masdika - Multi-Session WhatsApp OTP, Broadcast & AI Bot Gateway"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  { icon: QrCode, label: "Instant Pairing", value: "QR Scan & 8-Digit Code" },
                  { icon: Bot, label: "AI Chat Bot + RAG", value: "Multi-Model Auto-Fallback" },
                  { icon: Send, label: "GUI & API Broadcast", value: "Media, PDF & WA Groups" },
                  { icon: Zap, label: "Pay-As-You-Go", value: "Starting from Rp 7 / Hour" },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── 1. INTERACTIVE BRANDED OTP STUDIO SIMULATOR (Unique Section) ── */}
        <section id="otp-studio" className="py-10 sm:py-14 relative z-10">
          <FadeIn>
            <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
              <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
                INTERACTIVE OTP STUDIO
              </span>
              <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
                Preview Branded OTP Delivery in Real Time
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                Customize your brand header, verification code, and anti-ban flags below to see how your OTP renders on customer phones alongside the exact REST API call.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left Controls + Code */}
              <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#09090b] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                      Brand Name
                    </label>
                    <input
                      type="text"
                      value={simBrand}
                      onChange={(e) => setSimBrand(e.target.value)}
                      maxLength={32}
                      placeholder="Masdika Cloud"
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-[var(--border-primary)] bg-[var(--surface)] text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                      Sample OTP Code
                    </label>
                    <input
                      type="text"
                      value={simOtp}
                      onChange={(e) => setSimOtp(e.target.value)}
                      maxLength={10}
                      placeholder="5521"
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono border border-[var(--border-primary)] bg-[var(--surface)] text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setSimBanner((v) => !v)}
                    className={cn(
                      "px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 cursor-pointer transition-colors",
                      simBanner
                        ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-500 dark:text-cyan-400"
                        : "border-[var(--border-primary)] text-[var(--text-secondary)]"
                    )}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Default Branded Banner: {simBanner ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimTyping((v) => !v)}
                    className={cn(
                      "px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-2 cursor-pointer transition-colors",
                      simTyping
                        ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-500 dark:text-cyan-400"
                        : "border-[var(--border-primary)] text-[var(--text-secondary)]"
                    )}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Simulate &quot;typing...&quot;: {simTyping ? "ON" : "OFF"}</span>
                  </button>
                </div>

                {/* Live cURL macOS Card (Consistent with AI Playground & Email) */}
                <div className="w-full rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#0d0e15] text-slate-800 dark:text-slate-100 shadow-xl dark:shadow-2xl overflow-hidden ring-1 ring-black/5 dark:ring-white/5">
                  <div className="flex items-center justify-between px-3 sm:px-4 py-2.5 sm:py-3 border-b border-slate-200/90 dark:border-white/[0.08] bg-slate-100/90 dark:bg-[#14151f] gap-2 sm:gap-3 select-none">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0" aria-hidden="true">
                        <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] border border-[#e0443e]/80 shadow-xs inline-block" />
                        <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] border border-[#dea123]/80 shadow-xs inline-block" />
                        <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] border border-[#1aab29]/80 shadow-xs inline-block" />
                      </div>
                      <span className="text-[11px] font-mono text-slate-600 dark:text-zinc-400 truncate">
                        POST /api/v1/whatsapp/send
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="h-4 w-px bg-slate-300 dark:bg-white/10 shrink-0" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => copySnippet(liveCurlPreview, "studio")}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold text-cyan-700 dark:text-cyan-400 hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {copiedKey === "studio" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === "studio" ? "Copied" : "Copy Code"}</span>
                      </button>
                    </div>
                  </div>
                  <pre className="p-4 text-xs font-mono bg-white dark:bg-[#0d0e15] text-slate-800 dark:text-slate-100 overflow-x-auto leading-relaxed">
                    <code>{liveCurlPreview}</code>
                  </pre>
                </div>
              </div>

              {/* Right Live WhatsApp Phone Bubble Preview (Adaptive Light/Dark) */}
              <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-white/10 bg-[#efeae2] dark:bg-[#0b141a] p-5 sm:p-6 flex flex-col justify-between relative overflow-hidden shadow-sm">
                <div className="flex items-center justify-between border-b border-black/10 dark:border-white/10 pb-3 mb-4">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-cyan-500/15 dark:bg-cyan-500/20 border border-cyan-600/30 dark:border-cyan-500/35 flex items-center justify-center text-cyan-700 dark:text-cyan-400 shrink-0">
                      <Smartphone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {simBrand || "Masdika Cloud"}
                      </div>
                      <div className="text-[10px] text-cyan-700 dark:text-cyan-400 font-mono">
                        {simTyping ? "typing..." : "online"}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/30">
                    Live Preview
                  </span>
                </div>

                <div className="my-auto max-w-sm w-full mx-auto rounded-xl bg-white dark:bg-[#202c33] border border-slate-200/80 dark:border-white/10 overflow-hidden shadow-md">
                  {simBanner && (
                    <div className="h-28 bg-gradient-to-br from-cyan-500 via-cyan-600 to-teal-700 flex flex-col items-center justify-center border-b border-cyan-400/30 px-4 text-center relative overflow-hidden">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-100">
                        Verification Code
                      </span>
                      <span className="text-lg font-black text-white tracking-tight mt-0.5 drop-shadow-xs">
                        {simBrand || "Masdika Cloud"}
                      </span>
                    </div>
                  )}
                  <div className="p-4 space-y-2.5 text-xs text-slate-800 dark:text-zinc-100">
                    <p className="text-slate-600 dark:text-zinc-300">Kode verifikasi (OTP) Anda adalah:</p>
                    <p className="text-2xl font-black font-mono tracking-widest text-slate-900 dark:text-white">
                      {simOtp || "5521"}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                      Kode verifikasi bersifat rahasia. Jangan bagikan kepada siapapun.
                    </p>
                    <div className="pt-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-zinc-400">
                      <span className="font-bold text-slate-900 dark:text-white">{simBrand || "Masdika Cloud"}</span>
                      <span>14:59 ✓✓</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-black/10 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-600 dark:text-zinc-400">
                  <span>Engine: Go whatsmeow Multi-Device</span>
                  <span className="text-cyan-700 dark:text-cyan-400 font-mono font-semibold">~1.2s avg dispatch</span>
                </div>
              </div>
            </div>
          </FadeIn>
        </section>

        {/* ── 1.5 COMPLETE WHATSAPP SUITE (6-Card Feature Grid) ────────── */}
        <section id="features" className="py-10 sm:py-14 relative z-10">
          <FadeIn>
            <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
              <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
                ALL-IN-ONE WHATSAPP PLATFORM
              </span>
              <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
                Complete OTP, Broadcast &amp; AI Customer Bot Suite
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                Everything you need to verify users, broadcast media updates, and run 24/7 AI support from a single dashboard or REST API.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[
                {
                  icon: Sparkles,
                  badge: "OTP STUDIO",
                  title: "Branded OTP Cards & Instant Pairing",
                  desc: "Pair personal or WhatsApp Business numbers via QR scan or 8-digit Pairing Code. Upload custom 16:9 / 4:3 / 1:1 banners hosted on RustFS S3.",
                },
                {
                  icon: Bot,
                  badge: "MULTI-MODEL AI",
                  title: "Smart AI Chat Bot & Auto-Fallback",
                  desc: "Connect 9Router, OpenAI, Groq, DeepSeek, Gemini, Claude, or Masdika AI. Add up to 5 comma-separated models for automatic zero-downtime failover and 8-turn chat memory.",
                },
                {
                  icon: BookOpen,
                  badge: "RAG & CATALOG",
                  title: "RAG Docs, FAQ & Product Catalog",
                  desc: "1-click presets for ISP / WiFi CS, Online Shop, SaaS Helpdesk, and Booking. Automatically sends external product photos and order links, or runs as pure Contextual AI.",
                },
                {
                  icon: Send,
                  badge: "BROADCAST GUI",
                  title: "Media & WhatsApp Group Broadcast",
                  desc: "Send text, photos, MP4 videos, PDF/Office documents, or banners to up to 250 numbers or joined WhatsApp Groups (@g.us) with anti-ban jitter pacing.",
                },
                {
                  icon: MessageSquare,
                  badge: "ZERO-COST RULES",
                  title: "Keyword Auto-Reply & Live Simulator",
                  desc: "Handle exact, contains, or regex triggers instantly at zero LLM cost, and test AI + RAG responses inside the built-in macOS Live Chat Simulator before going live.",
                },
                {
                  icon: Terminal,
                  badge: "API & MCP",
                  title: "REST API v1, Webhooks & MCP Tools",
                  desc: "Full endpoints for /send, /broadcast, /groups, /check-number, and /auto-reply with X-Masdika-Signature HMAC-SHA256 webhooks and @masdika/mcp agent tools.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#09090b] p-6 flex flex-col justify-between gap-4 hover:border-cyan-500/40 transition-colors shadow-sm"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 px-2.5 py-1 rounded-full border border-cyan-500/20">
                          {item.badge}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">
                        {item.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </FadeIn>
        </section>

        {/* ── 2. 3-STAGE DELIVERY & ANTI-BAN PIPELINE (Unique Section) ──── */}
        <section className="py-10 sm:py-14 relative z-10">
          <FadeIn>
            <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
              <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
                DELIVERY PIPELINE
              </span>
              <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
                Three-Stage Anti-Ban &amp; Dispatch Architecture
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                Built to keep your paired numbers healthy while delivering high-priority OTPs and transactional alerts.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  step: "01",
                  icon: QrCode,
                  title: "Zero-Wait Device Pairing",
                  desc: "Link personal or WhatsApp Business numbers via QR scan or 8-digit Pairing Code. Manage up to 15 devices under one API key with auto-reconnect.",
                  bullets: ["QR & 8-Digit Pairing Code", "Multi-Device Session Isolation", "Instant Disconnect / Relink"],
                },
                {
                  step: "02",
                  icon: ShieldCheck,
                  title: "Pre-Flight Check & Typing Jitter",
                  desc: "Verify target phone registration before sending (/check-number), simulate natural typing presence, and pace bulk broadcasts with random jitter.",
                  bullets: ["Batch 100-Number Checker", "Natural 'typing...' Presence", "Randomized Anti-Ban Queue"],
                },
                {
                  step: "03",
                  icon: Webhook,
                  title: "Signed Webhooks & Audit Logs",
                  desc: "Track every OTP, PDF invoice, location, and contact card with 30-day delivery logs and real-time HMAC-SHA256 webhook callbacks.",
                  bullets: ["HMAC-SHA256 Signatures", "Message Ack & Reply Events", "30-Day Searchable History"],
                },
              ].map((stage) => {
                const Icon = stage.icon;
                return (
                  <div
                    key={stage.step}
                    className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#09090b] p-6 flex flex-col justify-between gap-5 hover:border-cyan-500/40 transition-colors shadow-sm"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <div className="w-11 h-11 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-500 dark:text-cyan-400">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-xs font-mono font-bold text-cyan-500 dark:text-cyan-400 bg-cyan-500/10 px-2.5 py-1 rounded-full border border-cyan-500/20">
                          STAGE {stage.step}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                        {stage.title}
                      </h3>
                      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                        {stage.desc}
                      </p>
                    </div>
                    <ul className="space-y-2 pt-3 border-t border-[var(--border-primary)]">
                      {stage.bullets.map((b) => (
                        <li key={b} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </FadeIn>
        </section>

        {/* ── 3. PRICING PLANS ─────────────────────────────────────────── */}
        <section id="pricing" className="py-10 sm:py-14 relative z-10">
          <FadeIn>
            <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
              <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
                TRANSPARENT PRICING
              </span>
              <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
                Choose Your WhatsApp OTP Gateway Plan
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                Zero per-message markup. 100% Pay-As-You-Go hourly billing with transparent monthly accumulation estimates.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 items-stretch">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className={cn(
                    "rounded-2xl border p-6 flex flex-col justify-between gap-6 transition-all shadow-sm",
                    plan.popular
                      ? "border-cyan-500/60 dark:border-cyan-400/60 bg-white dark:bg-[#091318] shadow-[0_0_30px_rgba(34,211,238,0.08)]"
                      : "border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#09090b]"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-lg font-black text-[var(--text-primary)]">{plan.name}</h3>
                      {plan.popular && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-400 text-slate-950">
                          Popular
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] min-h-[32px]">
                      {plan.tagline}
                    </p>

                    <div className="mt-5 pb-5 border-b border-[var(--border-primary)]">
                      <div className="text-3xl font-black text-[var(--text-primary)]">
                        {formatCurrency(plan.monthlyPrice)}
                        <span className="text-xs font-semibold text-[var(--text-muted)]">
                          {" "}/ month
                        </span>
                      </div>
                      <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-[11px] font-mono font-bold text-cyan-600 dark:text-cyan-400">
                        <Zap className="w-3 h-3 shrink-0" />
                        <span>Pay-As-You-Go: {formatCurrency(plan.hourlyRate)}/hr</span>
                      </div>
                    </div>

                    <ul className="mt-5 space-y-2.5">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button
                    variant={plan.popular ? "primary" : "secondary"}
                    size="md"
                    href={`/dashboard/whatsapp/new?plan=${plan.id}`}
                    className="w-full justify-center"
                    rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                  >
                    Deploy {plan.name}
                  </Button>
                </div>
              ))}
            </div>
          </FadeIn>
        </section>

        {/* ── 4. MULTI-LANGUAGE API SNIPPETS ───────────────────────────── */}
        <section id="snippets" className="py-10 sm:py-14 relative z-10">
          <FadeIn>
            <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
              <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
                DEVELOPER EXPERIENCE
              </span>
              <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
                Drop-In REST API for Any Backend Stack
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-secondary)]">
                Authenticate with a single Bearer API key and dispatch OTPs in under 10 lines of code.
              </p>
            </div>

            <div className="max-w-4xl mx-auto w-full rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#0d0e15] text-slate-800 dark:text-slate-100 shadow-xl dark:shadow-2xl overflow-hidden ring-1 ring-black/5 dark:ring-white/5">
              <div className="flex items-center justify-between px-3 sm:px-4 py-2.5 sm:py-3 border-b border-slate-200/90 dark:border-white/[0.08] bg-slate-100/90 dark:bg-[#14151f] gap-2 sm:gap-3 select-none">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0" aria-hidden="true">
                    <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] border border-[#e0443e]/80 shadow-xs inline-block" />
                    <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] border border-[#dea123]/80 shadow-xs inline-block" />
                    <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] border border-[#1aab29]/80 shadow-xs inline-block" />
                  </div>
                  <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden flex-1 min-w-0 px-1">
                    {(
                      [
                        { id: "curl", label: "cURL", Icon: Terminal, color: "text-cyan-600 dark:text-cyan-400" },
                        { id: "laravel", label: "Laravel", Icon: SiLaravel, color: "text-[#FF2D20]" },
                        { id: "node", label: "Node.js", Icon: SiNodedotjs, color: "text-[#5FA04E]" },
                        { id: "php", label: "PHP", Icon: SiPhp, color: "text-[#777BB4]" },
                        { id: "python", label: "Python", Icon: SiPython, color: "text-[#3776AB]" },
                        { id: "go", label: "Go", Icon: SiGo, color: "text-[#00ADD8]" },
                      ] as const
                    ).map(({ id: langId, label, Icon, color }) => (
                      <button
                        key={langId}
                        type="button"
                        onClick={() => setActiveLang(langId)}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0",
                          activeLang === langId
                            ? "bg-white dark:bg-cyan-500/20 text-slate-900 dark:text-cyan-300 border border-slate-300/80 dark:border-cyan-500/40 shadow-xs font-bold"
                            : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-slate-200/50 dark:hover:bg-white/5"
                        )}
                      >
                        <Icon className={cn("w-3.5 h-3.5 shrink-0", color)} />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="h-4 w-px bg-slate-300 dark:bg-white/10 shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => copySnippet(WA_SNIPPETS[activeLang], "sdk")}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold text-cyan-700 dark:text-cyan-400 hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {copiedKey === "sdk" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === "sdk" ? "Copied" : "Copy Code"}</span>
                  </button>
                </div>
              </div>
              <pre className="p-4 sm:p-5 text-xs font-mono bg-white dark:bg-[#0d0e15] text-slate-800 dark:text-slate-100 overflow-x-auto leading-relaxed">
                <code>{WA_SNIPPETS[activeLang]}</code>
              </pre>
            </div>
          </FadeIn>
        </section>

        {/* ── 5. FAQ & CTA ─────────────────────────────────────────────── */}
        <FaqSection faqs={WA_FAQS} />

        <section className="pt-10 sm:pt-14 pb-0 relative z-10 w-full">
          <GlowCtaCard>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
              <div className="max-w-2xl space-y-2.5">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  START SENDING TODAY
                </span>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-[var(--text-primary)] tracking-tight leading-tight">
                  Ready to Automate Your WhatsApp OTPs?
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Pair your WhatsApp number in under 60 seconds and start sending branded verification codes from Rp 7/hour. Zero Meta business verification delays.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-3 w-full sm:w-auto sm:shrink-0">
                <Button
                  variant="primary"
                  size="lg"
                  href="/dashboard/whatsapp/new"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Deploy WA Gateway
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/dashboard/whatsapp/docs"
                >
                  Read API Docs
                </Button>
              </div>
            </div>
          </GlowCtaCard>
        </section>
      </div>
    </div>
  );
}
