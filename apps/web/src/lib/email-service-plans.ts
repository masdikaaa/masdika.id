export interface OfficialEmailServicePlan {
  name: string;
  service: 'EMAIL_SMTP';
  description: string;
  price: number;
  hourlyPrice: number;
  limits: {
    storage: string;
    storageGb: number;
    storageMb: number;
    maxDomains: number;
    maxMailboxes: number;
    dailySendLimit: number;
  };
  isActive: boolean;
  isPopular: boolean;
}

export const OFFICIAL_EMAIL_SERVICE_PLANS: OfficialEmailServicePlan[] = [
  {
    name: 'Mail Nano 500 MB',
    service: 'EMAIL_SMTP',
    description: 'Entry 500 MB SMTP relay & custom-domain webmail for alerts, OTPs, and personal inboxes.',
    price: 7500,
    hourlyPrice: 11,
    limits: {
      storage: '500 MB',
      storageGb: 1,
      storageMb: 500,
      maxDomains: 1,
      maxMailboxes: 3,
      dailySendLimit: 300,
    },
    isActive: true,
    isPopular: false,
  },
  {
    name: 'Mail Micro 1 GB',
    service: 'EMAIL_SMTP',
    description: 'Compact 1 GB SMTP relay & IMAP webmail for side projects and lightweight apps.',
    price: 12000,
    hourlyPrice: 17,
    limits: {
      storage: '1 GB',
      storageGb: 1,
      storageMb: 1024,
      maxDomains: 1,
      maxMailboxes: 5,
      dailySendLimit: 500,
    },
    isActive: true,
    isPopular: false,
  },
  {
    name: 'Mail Starter 5 GB',
    service: 'EMAIL_SMTP',
    description: 'Transactional SMTP + IMAP/Webmail hosting with 5 GB storage for startups and small teams.',
    price: 25000,
    hourlyPrice: 35,
    limits: {
      storage: '5 GB',
      storageGb: 5,
      storageMb: 5120,
      maxDomains: 3,
      maxMailboxes: 15,
      dailySendLimit: 2000,
    },
    isActive: true,
    isPopular: false,
  },
  {
    name: 'Mail Growth 15 GB',
    service: 'EMAIL_SMTP',
    description: 'Popular 15 GB SMTP relay & multi-domain mailbox plan with dedicated DKIM & high-deliverability routing.',
    price: 50000,
    hourlyPrice: 70,
    limits: {
      storage: '15 GB',
      storageGb: 15,
      storageMb: 15360,
      maxDomains: 5,
      maxMailboxes: 30,
      dailySendLimit: 5000,
    },
    isActive: true,
    isPopular: true,
  },
  {
    name: 'Mail Pro 50 GB',
    service: 'EMAIL_SMTP',
    description: 'High-throughput transactional email relay and team webmail with 50 GB SSD mail storage.',
    price: 110000,
    hourlyPrice: 153,
    limits: {
      storage: '50 GB',
      storageGb: 50,
      storageMb: 51200,
      maxDomains: 10,
      maxMailboxes: 75,
      dailySendLimit: 15000,
    },
    isActive: true,
    isPopular: false,
  },
  {
    name: 'Mail Scale 100 GB',
    service: 'EMAIL_SMTP',
    description: 'Scale-grade SMTP relay & 100 GB business webmail for SaaS apps and agencies.',
    price: 195000,
    hourlyPrice: 271,
    limits: {
      storage: '100 GB',
      storageGb: 100,
      storageMb: 102400,
      maxDomains: 25,
      maxMailboxes: 150,
      dailySendLimit: 50000,
    },
    isActive: true,
    isPopular: false,
  },
];

export function formatEmailStorageLabel(
  planName?: string | null,
  storageGb?: number | null,
  storageMb?: number | null
): string {
  if (typeof storageMb === 'number' && storageMb > 0) {
    return storageMb >= 1024 && storageMb % 1024 === 0
      ? `${storageMb / 1024} GB`
      : `${storageMb} MB`;
  }
  if (planName) {
    const lower = planName.toLowerCase().trim();
    const matched = OFFICIAL_EMAIL_SERVICE_PLANS.find(
      (p) => p.name.toLowerCase() === lower
    );
    if (matched) return matched.limits.storage;
    if (lower.includes('500 mb') || lower.includes('500mb') || lower.includes('nano')) return '500 MB';
  }
  return `${Number(storageGb) || 1} GB`;
}

export function resolveEmailPlanStorageMb(
  planName?: string | null,
  storageMb?: number | null,
  storageGb?: number | null,
  planLimitsJson?: string | null
): number {
  if (typeof storageMb === 'number' && storageMb > 0) {
    return Math.round(storageMb);
  }
  if (planLimitsJson) {
    try {
      const parsed = JSON.parse(planLimitsJson);
      if (Number(parsed?.storageMb) > 0) return Math.round(Number(parsed.storageMb));
    } catch {}
  }
  if (planName) {
    const lower = planName.toLowerCase().trim();
    const matched = OFFICIAL_EMAIL_SERVICE_PLANS.find(
      (p) => p.name.toLowerCase() === lower
    );
    if (matched?.limits?.storageMb) return matched.limits.storageMb;
    if (lower.includes('500 mb') || lower.includes('500mb') || lower.includes('nano')) return 500;
  }
  return Math.max(50, Math.round((Number(storageGb) || 1) * 1024));
}
