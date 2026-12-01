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
    name: 'WA Nano 5K',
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
      'REST API & 30-Day Delivery Logs',
    ],
  },
  {
    id: 'wa-starter',
    name: 'WA Starter',
    tagline: 'Reliable transactional OTP for growing apps & online stores',
    monthlyPrice: 15000,
    hourlyRate: 21,
    maxDevices: 2,
    dailySendLimit: 1500,
    popular: true,
    features: [
      '2 Active WhatsApp Devices',
      '1,500 Messages / Day',
      'Media, PDF Invoice, Location & vCard',
      'Real-Time HMAC Webhooks + Ack Status',
      'Number Checker & Group Messaging',
    ],
  },
  {
    id: 'wa-pro',
    name: 'WA Pro',
    tagline: 'Multi-session gateway for SaaS, fintech & high-volume alerts',
    monthlyPrice: 35000,
    hourlyRate: 49,
    maxDevices: 5,
    dailySendLimit: 5000,
    features: [
      '5 Active WhatsApp Devices',
      '5,000 Messages / Day',
      'Bulk Broadcast Queue (up to 250/batch)',
      'Typing Simulation & Anti-Ban Protection',
      'Priority Queue + Full Webhook Events',
    ],
  },
  {
    id: 'wa-enterprise',
    name: 'WA Enterprise',
    tagline: 'Dedicated multi-device cluster quota for agencies & platforms',
    monthlyPrice: 75000,
    hourlyRate: 104,
    maxDevices: 15,
    dailySendLimit: 20000,
    features: [
      '15 Active WhatsApp Devices',
      '20,000 Messages / Day',
      'Unlimited Branded OTP Templates',
      'Batch Number Verification (100/call)',
      'Full REST API + 30-Day Audit Logs',
    ],
  },
];

export function getWaPlanByIdOrName(input?: string | null): WaGatewayPlan {
  const key = (input || '').trim().toLowerCase();
  return (
    WA_GATEWAY_PLANS.find((p) => p.id === key || p.name.toLowerCase() === key) ||
    WA_GATEWAY_PLANS[0]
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
