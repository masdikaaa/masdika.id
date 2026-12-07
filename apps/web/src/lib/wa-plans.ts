export interface WaGatewayPlan {
  id: string;
  name: string;
  tagline: string;
  monthlyPrice: number;
  hourlyRate: number;
  maxDevices: number;
  dailySendLimit: number;
  features: string[];
  popular?: boolean;
}

export const WA_GATEWAY_PLANS: WaGatewayPlan[] = [
  {
    id: 'wa-nano',
    name: 'WA Nano',
    tagline: 'Entry-level OTP, AI Chat Bot & notifications for personal projects & UMKM',
    monthlyPrice: 5000,
    hourlyRate: 7,
    maxDevices: 1,
    dailySendLimit: 300,
    features: [
      '1 Active WhatsApp Device (QR / Pairing Code)',
      '300 Messages / Day',
      'Branded OTP Studio + RustFS Banner',
      'AI Chat Bot (RAG) + Keyword Auto-Reply',
    ],
  },
  {
    id: 'wa-micro',
    name: 'WA Micro',
    tagline: 'Dual-device redundancy with AI Bot & Broadcast for small stores',
    monthlyPrice: 10000,
    hourlyRate: 14,
    maxDevices: 2,
    dailySendLimit: 800,
    features: [
      '2 Active WhatsApp Devices',
      '800 Messages / Day',
      'AI Bot + Multi-Model Fallback & Catalog RAG',
      'GUI Media & Group Broadcast + REST API',
    ],
  },
  {
    id: 'wa-starter',
    name: 'WA Starter',
    tagline: 'Reliable OTP, AI Customer Support & Broadcast for growing stores',
    monthlyPrice: 15000,
    hourlyRate: 21,
    maxDevices: 3,
    dailySendLimit: 1500,
    popular: true,
    features: [
      '3 Active WhatsApp Devices',
      '1,500 Messages / Day',
      'AI Chat Bot (RAG, Catalog & Live Simulator)',
      'Media, PDF, Group Broadcast & HMAC Webhooks',
    ],
  },
  {
    id: 'wa-growth',
    name: 'WA Growth',
    tagline: 'Higher daily throughput for SaaS, ISPs & multi-brand AI support',
    monthlyPrice: 25000,
    hourlyRate: 35,
    maxDevices: 4,
    dailySendLimit: 3000,
    features: [
      '4 Active WhatsApp Devices',
      '3,000 Messages / Day',
      'AI Bot Multi-Model Fallback (up to 5 Models)',
      'Number Checker, Group Broadcast & Anti-Ban Jitter',
    ],
  },
  {
    id: 'wa-pro',
    name: 'WA Pro',
    tagline: 'Multi-session gateway for fintech, ISPs, marketplaces & AI CS',
    monthlyPrice: 45000,
    hourlyRate: 63,
    maxDevices: 6,
    dailySendLimit: 6000,
    features: [
      '6 Active WhatsApp Devices',
      '6,000 Messages / Day',
      'Bulk Media & Group Broadcast (up to 250/batch)',
      'AI Bot + RAG Docs, Priority Queue & Webhooks',
    ],
  },
  {
    id: 'wa-scale',
    name: 'WA Scale',
    tagline: 'Balanced high-throughput pool for multi-tenant SaaS & e-commerce',
    monthlyPrice: 60000,
    hourlyRate: 84,
    maxDevices: 8,
    dailySendLimit: 9000,
    features: [
      '8 Active WhatsApp Devices',
      '9,000 Messages / Day',
      'Branded OTP Studio + AI Bot Catalog Photos',
      'Real-Time HMAC Webhooks + Group & Broadcast API',
    ],
  },
  {
    id: 'wa-business',
    name: 'WA Business',
    tagline: 'High-concurrency multi-device pool for teams, ISPs & resellers',
    monthlyPrice: 75000,
    hourlyRate: 105,
    maxDevices: 10,
    dailySendLimit: 12000,
    features: [
      '10 Active WhatsApp Devices',
      '12,000 Messages / Day',
      'Batch Number Verification (100/call) + AI Bot',
      'Full REST API + MCP Tools + 30-Day Audit Logs',
    ],
  },
  {
    id: 'wa-enterprise',
    name: 'WA Enterprise',
    tagline: 'Dedicated multi-device cluster quota for agencies & large platforms',
    monthlyPrice: 120000,
    hourlyRate: 167,
    maxDevices: 20,
    dailySendLimit: 30000,
    features: [
      '20 Active WhatsApp Devices',
      '30,000 Messages / Day',
      'Unlimited Branded OTP, AI RAG & Broadcasts',
      'Full REST API + MCP Tools + Priority Support',
    ],
  },
];

export function formatWaPlanName(name?: string | null): string {
  return String(name || 'WA Nano').replace(/\s+\d+K$/i, '').trim();
}

export function getWaPlanByIdOrName(input?: string | null): WaGatewayPlan {
  const key = (input || '').trim().toLowerCase();
  return (
    WA_GATEWAY_PLANS.find(
      (p) => p.id === key || p.name.toLowerCase() === key || (key && key.startsWith(p.name.toLowerCase()))
    ) || WA_GATEWAY_PLANS[0]
  );
}

export function buildBrandedOtpText(params: {
  otpCode: string;
  brandName?: string | null;
  footerText?: string | null;
  customMessage?: string | null;
}) {
  const brand = (params.brandName || 'Masdika Cloud').trim();
  const footer = (params.footerText || 'Jangan bagikan kode ini kepada siapapun termasuk pihak ' + brand + '.').trim();
  if (params.customMessage && params.customMessage.trim()) {
    return params.customMessage
      .replace(/\{otp\}/gi, params.otpCode)
      .replace(/\{brand\}/gi, brand);
  }
  return `Kode verifikasi (OTP) Anda adalah:\n*${params.otpCode}*\n\n${footer}`;
}
