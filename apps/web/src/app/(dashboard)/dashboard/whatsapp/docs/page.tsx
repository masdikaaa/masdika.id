"use client";

import Link from "next/link";
import { BookOpen, Check, ChevronLeft, Code2, Copy, KeyRound, ShieldCheck, Smartphone, Webhook } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { useTheme } from "@/components/ThemeProvider";
import { toast } from "sonner";

export default function WhatsAppApiDocsPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sdkLang, setSdkLang] = useState<"curl" | "laravel" | "node" | "php" | "python" | "go">("laravel");

  const baseUrl =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
      ? window.location.origin
      : "https://www.masdika.id";

  const copyCode = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 2000);
  };

  const endpoints = [
    {
      method: "GET",
      path: "/api/v1/whatsapp",
      title: "List WhatsApp Gateways & Devices",
      desc: "Returns all active WhatsApp OTP Gateway services and connected device sessions under your account.",
      example: `curl -X GET "${baseUrl}/api/v1/whatsapp" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY"`,
    },
    {
      method: "POST",
      path: "/api/v1/whatsapp/send",
      title: "Send Branded OTP (With Optional Banner Image)",
      desc: "Automatically formats your OTP code with your configured Brand Name, Footer Warning, and Default Banner Image from OTP Studio.",
      example: `curl -X POST "${baseUrl}/api/v1/whatsapp/send" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "to": "081234567890",\n    "otpCode": "552194",\n    "brandName": "Masdika.id",\n    "useDefaultBanner": true\n  }'`,
    },
    {
      method: "POST",
      path: "/api/v1/whatsapp/send",
      title: "Send Custom Text, Image, PDF Document, Location, or Contact",
      desc: "Send plain text notifications, media URLs/Base64, GPS location pins, or vCard contacts using the same endpoint.",
      example: `curl -X POST "${baseUrl}/api/v1/whatsapp/send" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "to": "6281234567890",\n    "message": "Invoice #INV-1024 telah lunas!",\n    "mediaUrl": "https://example.com/invoice.pdf",\n    "filename": "invoice-1024.pdf",\n    "simulateTyping": true\n  }'`,
    },
    {
      method: "POST",
      path: "/api/v1/whatsapp/check-number",
      title: "Verify WhatsApp Registration (Single or Batch)",
      desc: "Check whether up to 100 phone numbers are active on WhatsApp before sending messages to reduce bounce/spam risk.",
      example: `curl -X POST "${baseUrl}/api/v1/whatsapp/check-number" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "phones": ["081234567890", "6285700001111"]\n  }'`,
    },
    {
      method: "POST",
      path: "/api/v1/whatsapp/broadcast",
      title: "Bulk Anti-Ban Broadcast (Personal Numbers & Groups)",
      desc: "Dispatch text, images, MP4 videos, PDF documents, or branded banners to up to 250 numbers or WhatsApp Groups (@g.us) with automatic anti-ban queue jitter.",
      example: `curl -X POST "${baseUrl}/api/v1/whatsapp/broadcast" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "recipients": ["081234567890", "6285700001111", "120363041234567890@g.us"],\n    "message": "Monthly network maintenance tonight at 23:00 WIB.",\n    "mediaUrl": "https://example.com/notice-banner.jpg",\n    "simulateTyping": true\n  }'`,
    },
    {
      method: "GET",
      path: "/api/v1/whatsapp/groups",
      title: "List Joined WhatsApp Groups (@g.us)",
      desc: "Fetch all WhatsApp groups joined by your paired session, including group JID (@g.us), group name, and participant count for broadcast targeting.",
      example: `curl -X GET "${baseUrl}/api/v1/whatsapp/groups" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY"`,
    },
    {
      method: "PATCH",
      path: "/api/v1/whatsapp/auto-reply",
      title: "Configure AI Chat Bot (RAG), Group Access Whitelist & Keyword Rules",
      desc: "Read (GET) or update (PATCH) your Keyword Auto-Reply rules, AI LLM provider (9Router, OpenAI, Gemini, Claude, Masdika AI), comma-separated model fallback list, cooldown, RAG/Catalog knowledge base, and whitelisted Group Access (@mention / reply-to-bot).",
      example: `curl -X PATCH "${baseUrl}/api/v1/whatsapp/auto-reply" \\\n  -H "Authorization: Bearer masdika_YOUR_WA_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "aiEnabled": true,\n    "aiProvider": "CUSTOM_OPENAI",\n    "aiBaseUrl": "https://router.example.com/v1",\n    "aiModel": "cx/gpt-5-mini, gemini-2.5-flash, deepseek-chat",\n    "autoReplyCooldown": 3,\n    "groupConfig": {\n      "enabled": true,\n      "triggerMode": "MENTION_OR_REPLY",\n      "allowedGroupIds": ["120363041234567890@g.us"]\n    },\n    "aiSystemPrompt": "Helpful 24/7 customer assistant. Answer concisely in Indonesian."\n  }'`,
    },
  ];

  return (
    <div className="space-y-6 w-full pb-14">
      <div className="space-y-2">
        <Link
          href="/dashboard/whatsapp"
          className={cn(
            "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-md transition-all border w-fit cursor-pointer",
            isDark
              ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
              : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
          Back to WhatsApp OTP
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            WhatsApp OTP &amp; Gateway API Documentation
          </h1>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
            v1 • Masdika OTP Engine
          </span>
        </div>
        <p className={cn("text-xs sm:text-sm max-w-3xl", isDark ? "text-zinc-400" : "text-slate-600")}>
          Complete REST API &amp; usage guide for sending OTP codes, branded banner cards, bulk broadcasts, WhatsApp group discovery, AI Chat Bot (RAG) configuration, and number verification.
        </p>
      </div>

      {/* Quick Start Steps */}
      <div className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <h2 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
          <KeyRound className="w-4 h-4 text-cyan-400" />
          Quick Start Guide (3 Steps)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          {[
            {
              step: "1. Pair Your Number",
              body: "Open Devices & Pairing in your WhatsApp Gateway service, then scan the QR Code or enter your phone number for an 8-digit Pairing Code.",
            },
            {
              step: "2. Customize & Test Dummy OTP",
              body: "Open OTP & Banner Studio to upload a banner image (16:9 / 4:3 / 1:1), set your Brand Name, and test sending a dummy OTP straight to your phone.",
            },
            {
              step: "3. Integrate REST API",
              body: "Generate a WHATSAPP API Key in REST API & Keys, then pass Authorization: Bearer <API_KEY> to POST /api/v1/whatsapp/send.",
            },
          ].map((item) => (
            <div key={item.step} className={cn("p-4 rounded-xl border space-y-1.5", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
              <div className="font-bold text-cyan-400">{item.step}</div>
              <p className={cn("leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>{item.body}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Integration Examples (macOS Terminal) */}
      <div className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
        <div>
          <h2 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <Code2 className="w-4 h-4 text-cyan-400" />
            OTP Integration Examples (Laravel, cURL, Node.js, PHP, Python, Go)
          </h2>
          <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-600")}>
            Copy-paste into your backend controller or auth service to send OTPs using your WHATSAPP API key.
          </p>
        </div>

        <div
          className={cn(
            "rounded-2xl border overflow-hidden shadow-2xs",
            isDark ? "border-zinc-800 bg-[#0d1117]" : "border-slate-200 bg-white"
          )}
        >
          <div
            className={cn(
              "px-3.5 py-2.5 border-b flex items-center justify-between gap-2",
              isDark ? "border-white/[0.08] bg-[#161b22]" : "border-slate-200 bg-slate-50"
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
              </div>
              <HorizontalScrollRow isDark={isDark} className="flex-1 min-w-0" innerClassName="gap-1">
                {(["laravel", "curl", "node", "php", "python", "go"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setSdkLang(l)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors shrink-0 whitespace-nowrap",
                      sdkLang === l
                        ? "bg-cyan-400 text-slate-950"
                        : isDark
                          ? "text-zinc-400 hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    {l}
                  </button>
                ))}
              </HorizontalScrollRow>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className={cn("h-4 w-px shrink-0", isDark ? "bg-white/10" : "bg-slate-200")} aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  const snippets: Record<typeof sdkLang, string> = {
                    laravel: `use Illuminate\\Support\\Facades\\Http;

// Example inside AuthController / OtpService.php
$otp = (string) random_int(100000, 999999);

$response = Http::withToken(config('services.masdika_wa.key'))
    ->acceptJson()
    ->timeout(20)
    ->post('${baseUrl}/api/v1/whatsapp/send', [
        'to' => $user->phone, // e.g. 081234567890 or 6281234567890
        'otpCode' => $otp,
        'brandName' => config('app.name'),
        'useDefaultBanner' => true,
    ]);

if ($response->failed()) {
    throw new \\RuntimeException('Failed to send WhatsApp OTP: ' . $response->body());
}`,
                    curl: `curl -X POST "${baseUrl}/api/v1/whatsapp/send" \\
  -H "Authorization: Bearer masdika_your_whatsapp_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "081234567890",
    "otpCode": "5521",
    "brandName": "Masdika Cloud",
    "useDefaultBanner": true
  }'`,
                    node: `const res = await fetch("${baseUrl}/api/v1/whatsapp/send", {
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
  }),
});
const data = await res.json();`,
                    php: `$ch = curl_init("${baseUrl}/api/v1/whatsapp/send");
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
    "${baseUrl}/api/v1/whatsapp/send",
    headers={"Authorization": "Bearer masdika_your_whatsapp_api_key"},
    json={
        "to": "081234567890",
        "otpCode": "5521",
        "brandName": "Masdika Cloud",
        "useDefaultBanner": True,
    },
    timeout=20,
)
print(res.json())`,
                    go: `payload := []byte(\`{"to":"081234567890","otpCode":"5521","brandName":"Masdika Cloud","useDefaultBanner":true}\`)
req, _ := http.NewRequest("POST", "${baseUrl}/api/v1/whatsapp/send", bytes.NewBuffer(payload))
req.Header.Set("Authorization", "Bearer masdika_your_whatsapp_api_key")
req.Header.Set("Content-Type", "application/json")
resp, _ := http.DefaultClient.Do(req)`,
                  };
                  copyCode(snippets[sdkLang], `sdk-${sdkLang}`);
                }}
                className={cn(
                  "text-xs font-bold hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap",
                  isDark ? "text-cyan-400" : "text-cyan-600"
                )}
              >
                {copiedId === `sdk-${sdkLang}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Copy Code</span>
              </button>
            </div>
          </div>
          <pre
            className="p-4 text-xs font-mono overflow-x-auto leading-relaxed"
            style={{
              backgroundColor: isDark ? "#0d1117" : "#ffffff",
              color: isDark ? "#e6edf3" : "#0f172a",
            }}
          >
            <code>
              {sdkLang === "laravel"
                ? `use Illuminate\\Support\\Facades\\Http;

// Example inside AuthController / OtpService.php
$otp = (string) random_int(100000, 999999);

$response = Http::withToken(config('services.masdika_wa.key'))
    ->acceptJson()
    ->timeout(20)
    ->post('${baseUrl}/api/v1/whatsapp/send', [
        'to' => $user->phone, // e.g. 081234567890 or 6281234567890
        'otpCode' => $otp,
        'brandName' => config('app.name'),
        'useDefaultBanner' => true,
    ]);

if ($response->failed()) {
    throw new \\RuntimeException('Failed to send WhatsApp OTP: ' . $response->body());
}`
                : sdkLang === "curl"
                  ? `curl -X POST "${baseUrl}/api/v1/whatsapp/send" \\
  -H "Authorization: Bearer masdika_your_whatsapp_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "081234567890",
    "otpCode": "5521",
    "brandName": "Masdika Cloud",
    "useDefaultBanner": true
  }'`
                  : sdkLang === "node"
                    ? `const res = await fetch("${baseUrl}/api/v1/whatsapp/send", {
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
  }),
});
const data = await res.json();`
                    : sdkLang === "php"
                      ? `$ch = curl_init("${baseUrl}/api/v1/whatsapp/send");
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
$response = json_decode(curl_exec($ch), true);`
                      : sdkLang === "python"
                        ? `import requests

res = requests.post(
    "${baseUrl}/api/v1/whatsapp/send",
    headers={"Authorization": "Bearer masdika_your_whatsapp_api_key"},
    json={
        "to": "081234567890",
        "otpCode": "5521",
        "brandName": "Masdika Cloud",
        "useDefaultBanner": True,
    },
    timeout=20,
)
print(res.json())`
                        : `payload := []byte(\`{"to":"081234567890","otpCode":"5521","brandName":"Masdika Cloud","useDefaultBanner":true}\`)
req, _ := http.NewRequest("POST", "${baseUrl}/api/v1/whatsapp/send", bytes.NewBuffer(payload))
req.Header.Set("Authorization", "Bearer masdika_your_whatsapp_api_key")
req.Header.Set("Content-Type", "application/json")
resp, _ := http.DefaultClient.Do(req)`}
            </code>
          </pre>
        </div>
      </div>

      {/* Endpoints */}
      <div className="space-y-4">
        {endpoints.map((ep, idx) => (
          <div key={idx} className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                {ep.method}
              </span>
              <code className={cn("text-xs sm:text-sm font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>{ep.path}</code>
            </div>
            <div>
              <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>{ep.title}</h3>
              <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-600")}>{ep.desc}</p>
            </div>
            <div className={cn("rounded-xl border overflow-hidden", isDark ? "border-zinc-800 bg-[#0d1117]" : "border-slate-200 bg-white")}>
              <div className={cn("px-3.5 py-2 border-b flex items-center justify-between gap-2", isDark ? "border-white/[0.08] bg-[#161b22]" : "border-slate-200 bg-slate-50")}>
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
                  <span className={cn("ml-2 text-[10px] font-mono", isDark ? "text-zinc-400" : "text-slate-500")}>bash - cURL</span>
                </div>
                <button
                  type="button"
                  onClick={() => copyCode(ep.example, `ep-${idx}`)}
                  className={cn("text-xs font-bold hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0", isDark ? "text-cyan-400" : "text-cyan-600")}
                >
                  {copiedId === `ep-${idx}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Copy Code</span>
                </button>
              </div>
              <pre
                className="p-4 text-xs font-mono overflow-x-auto leading-relaxed"
                style={{
                  backgroundColor: isDark ? "#0d1117" : "#ffffff",
                  color: isDark ? "#e6edf3" : "#0f172a",
                }}
              >
                <code>{ep.example}</code>
              </pre>
            </div>
          </div>
        ))}
      </div>

      {/* Webhook & Anti-Ban Notes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200")}>
          <h3 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <Webhook className="w-4 h-4 text-cyan-400" />
            Webhook HMAC-SHA256 Verification (Optional)
          </h3>
          <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
            Only needed if your app wants real-time callbacks (<code>message.received</code>, <code>message.ack</code>, <code>session.connected</code>, <code>session.disconnected</code>). Leave Webhook URL blank if you only send OTPs. Each event includes an <code>X-Masdika-Signature</code> HMAC-SHA256 header:
          </p>
          <div className={cn("rounded-xl border overflow-hidden", isDark ? "border-zinc-800 bg-[#0d1117]" : "border-slate-200 bg-white")}>
            <div className={cn("px-3.5 py-2 border-b flex items-center justify-between gap-2", isDark ? "border-white/[0.08] bg-[#161b22]" : "border-slate-200 bg-slate-50")}>
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
                <span className={cn("ml-2 text-[10px] font-mono", isDark ? "text-zinc-400" : "text-slate-500")}>Laravel - WebhookController.php</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyCode(
                    `$expected = hash_hmac('sha256', $request->getContent(), config('services.masdika_wa.webhook_secret'));\nabort_unless(hash_equals($expected, (string) $request->header('X-Masdika-Signature')), 401);`,
                    'webhook-hmac'
                  )
                }
                className={cn("text-xs font-bold hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0", isDark ? "text-cyan-400" : "text-cyan-600")}
              >
                {copiedId === 'webhook-hmac' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Copy Code</span>
              </button>
            </div>
            <pre
              className="p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed"
              style={{
                backgroundColor: isDark ? "#0d1117" : "#ffffff",
                color: isDark ? "#e6edf3" : "#0f172a",
              }}
            >
              <code>{`$expected = hash_hmac('sha256', $request->getContent(), config('services.masdika_wa.webhook_secret'));
abort_unless(hash_equals($expected, (string) $request->header('X-Masdika-Signature')), 401);`}</code>
            </pre>
          </div>
        </div>
        <div className={cn("p-5 rounded-2xl border space-y-2", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200")}>
          <h3 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            Anti-Ban &amp; Deliverability Best Practices
          </h3>
          <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
            Our Go engine enforces per-session queue pacing with random jitter and typing simulation. For best account longevity, pair aged/warmed-up WhatsApp numbers and avoid blasting unsolicited messages to unverified contacts.
          </p>
        </div>
      </div>
    </div>
  );
}
