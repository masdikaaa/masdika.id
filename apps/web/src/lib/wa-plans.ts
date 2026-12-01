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
    tagline: 'Entry-level OTP & notifications for personal projects & UMKM',
    monthlyPrice: 5000,
    hourlyRate: 7,
    maxDevices: 1,
    dailySendLimit: 300,
    features: [
      '1 Active WhatsApp Device (QR / Pairing Code)',
      '300 Messages / Day',
      'Branded Image + OTP Card & Salin OTP',
      'Anti-Ban Queue + Random Jitter',
    ],
  },
  {
    id: 'wa-micro',
    name: 'WA Micro',
    tagline: 'Dual-device redundancy for small stores & login OTPs',
    monthlyPrice: 10000,
    hourlyRate: 14,
    maxDevices: 2,
    dailySendLimit: 800,
    features: [
      '2 Active WhatsApp Devices',
      '800 Messages / Day',
      'Branded OTP Studio + RustFS Banner',
      'REST API & 30-Day Delivery Logs',
    ],
  },
  {
    id: 'wa-starter',
    name: 'WA Starter',
    tagline: 'Reliable transactional OTP for growing apps & online stores',
    monthlyPrice: 15000,
    hourlyRate: 21,
    maxDevices: 3,
    dailySendLimit: 1500,
    popular: true,
    features: [
      '3 Active WhatsApp Devices',
      '1,500 Messages / Day',
      'Media, PDF Invoice, Location & vCard',
      'Real-Time HMAC Webhooks + Ack Status',
    ],
  },
  {
    id: 'wa-growth',
    name: 'WA Growth',
    tagline: 'Higher daily throughput for SaaS apps & multi-brand senders',
    monthlyPrice: 25000,
    hourlyRate: 35,
    maxDevices: 4,
    dailySendLimit: 3000,
    features: [
      '4 Active WhatsApp Devices',
      '3,000 Messages / Day',
      'Number Checker & Group Messaging',
      'Typing Simulation & Anti-Ban Protection',
    ],
  },
  {
    id: 'wa-pro',
    name: 'WA Pro',
    tagline: 'Multi-session gateway for fintech, marketplaces & high-volume alerts',
    monthlyPrice: 45000,
    hourlyRate: 63,
    maxDevices: 6,
    dailySendLimit: 6000,
    features: [
      '6 Active WhatsApp Devices',
      '6,000 Messages / Day',
      'Bulk Broadcast Queue (up to 250/batch)',
      'Priority Queue + Full Webhook Events',
    ],
  },
  {
    id: 'wa-scale',
    name: 'WA Scale',
    tagline: 'Balanced high-throughput pool for multi-tenant SaaS & e-commerce',
    monthlyPrice: 60000,
    hourlyRate: 83,
    maxDevices: 8,
    dailySendLimit: 9000,
    features: [
      '8 Active WhatsApp Devices',
      '9,000 Messages / Day',
      'Branded OTP Studio + RustFS Banner',
      'Real-Time HMAC Webhooks + Group API',
    ],
  },
  {
    id: 'wa-business',
    name: 'WA Business',
    tagline: 'High-concurrency multi-device pool for teams & resellers',
    monthlyPrice: 75000,
    hourlyRate: 104,
    maxDevices: 10,
    dailySendLimit: 12000,
    features: [
      '10 Active WhatsApp Devices',
      '12,000 Messages / Day',
      'Batch Number Verification (100/call)',
      'Full REST API + 30-Day Audit Logs',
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
      'Unlimited Branded OTP Templates',
      'Full REST API + Priority Support',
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
