import { NAT_VPS_PLANS } from './nat-vps-plans';
import { OFFICIAL_DATABASE_PLANS } from './database-plans';
import { OFFICIAL_APP_PLATFORM_PLANS } from './app-platform-plans';
import { OFFICIAL_OBJECT_STORAGE_PLANS } from './object-storage-plans';
import { OFFICIAL_EMAIL_SERVICE_PLANS } from './email-service-plans';
import { OFFICIAL_CDN_PLANS } from './cdn-plans';
import { WA_GATEWAY_PLANS } from './wa-plans';
import { MANAGED_APP_PLANS } from './app-catalog';

export const VOUCHER_SERVICE_TYPES = [
  'CLOUD_VPS',
  'NAT_VPS',
  'DATABASE',
  'APP',
  'APP_PLATFORM',
  'OBJECT_STORAGE',
  'EMAIL_SMTP',
  'WHATSAPP_OTP',
  'CDN',
  'RESERVED_IP',
] as const;

export type VoucherServiceType = (typeof VOUCHER_SERVICE_TYPES)[number];

export interface VoucherCatalogPlanOption {
  code: string;
  label: string;
  sublabel?: string;
  aliases?: string[];
}

export interface VoucherCatalogServiceDefinition {
  service: VoucherServiceType;
  label: string;
  description: string;
  customSpecs: boolean; // true for Cloud VPS (KVM): no fixed plans
  plans: VoucherCatalogPlanOption[];
}

export interface VoucherTargetScope {
  service: VoucherServiceType;
  plans: string[]; // empty array = all plans for that service (or custom specs for CLOUD_VPS)
}

function normalizeToken(val: string | number | null | undefined): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function buildStaticPlansForService(service: VoucherServiceType): VoucherCatalogPlanOption[] {
  switch (service) {
    case 'CLOUD_VPS':
      return [];
    case 'NAT_VPS':
      return NAT_VPS_PLANS.map((p) => ({
        code: p.code,
        label: `${p.code} (${p.name})`,
        sublabel: `${p.cpuShares} vCPU / ${p.memoryMb >= 1024 ? `${p.memoryMb / 1024} GB` : `${p.memoryMb} MB`} / Rp ${p.monthlyPrice.toLocaleString('id-ID')}/mo`,
        aliases: [p.name, p.code],
      }));
    case 'DATABASE':
      return OFFICIAL_DATABASE_PLANS.map((p) => ({
        code: p.name,
        label: p.name,
        sublabel: `${p.limits.cpu} / ${p.limits.ram} / Rp ${p.price.toLocaleString('id-ID')}/mo`,
        aliases: [
          p.name,
          ...(p.limits.shared ? ['SHARED', 'Shared MySQL', 'Shared MariaDB', 'Shared PostgreSQL', 'Shared MongoDB', 'Shared Redis'] : []),
        ],
      }));
    case 'APP':
      return MANAGED_APP_PLANS.map((p) => ({
        code: p.planCode,
        label: `Shared App ${p.planCode}`,
        sublabel: `${p.cpuLabel} / ${p.ramLabel} / Rp ${p.monthlyPrice.toLocaleString('id-ID')}/mo`,
        aliases: [p.planCode, `Shared App ${p.planCode}`, p.id],
      }));
    case 'APP_PLATFORM':
      return OFFICIAL_APP_PLATFORM_PLANS.map((p) => ({
        code: p.planCode,
        label: `${p.name} (${p.planCode})`,
        sublabel: `${p.cpuLabel} / ${p.ramLabel} / Rp ${p.monthlyPrice.toLocaleString('id-ID')}/mo`,
        aliases: [p.planCode, p.name, p.id],
      }));
    case 'OBJECT_STORAGE':
      return OFFICIAL_OBJECT_STORAGE_PLANS.map((p) => ({
        code: p.name,
        label: p.name,
        sublabel: `${p.limits.storage} / Rp ${p.price.toLocaleString('id-ID')}/mo`,
        aliases: [p.name, `S3 ${p.limits.storage}`, `${p.limits.storageGb}GB`],
      }));
    case 'EMAIL_SMTP':
      return OFFICIAL_EMAIL_SERVICE_PLANS.map((p) => ({
        code: p.name,
        label: p.name,
        sublabel: `${p.limits.storage} / Rp ${p.price.toLocaleString('id-ID')}/mo`,
        aliases: [p.name, p.limits.storage],
      }));
    case 'WHATSAPP_OTP':
      return WA_GATEWAY_PLANS.map((p) => ({
        code: p.id,
        label: `${p.name} (${p.maxDevices} Dev)`,
        sublabel: `${p.dailySendLimit.toLocaleString('id-ID')} msg/day / Rp ${p.monthlyPrice.toLocaleString('id-ID')}/mo`,
        aliases: [p.id, p.name],
      }));
    case 'CDN':
      return OFFICIAL_CDN_PLANS.map((p) => ({
        code: p.name,
        label: p.name,
        sublabel: `${p.limits.storage} / Rp ${p.price.toLocaleString('id-ID')}/mo`,
        aliases: [p.name, `CDN ${p.limits.storage}`],
      }));
    case 'RESERVED_IP':
      return [
        { code: 'IPv4', label: 'Elastic Public IPv4', sublabel: 'Dedicated Static IPv4', aliases: ['4', 'IPv4', 'Elastic IPv4'] },
        { code: 'IPv6', label: 'Elastic Public IPv6', sublabel: 'Dedicated Static IPv6', aliases: ['6', 'IPv6', 'Elastic IPv6'] },
      ];
  }
}

export const VOUCHER_SERVICE_CATALOG: VoucherCatalogServiceDefinition[] = [
  {
    service: 'CLOUD_VPS',
    label: 'Cloud VPS (KVM)',
    description: 'Custom vCPU, RAM, Storage & 1-Click Apps (no fixed plans)',
    customSpecs: true,
    plans: [],
  },
  {
    service: 'NAT_VPS',
    label: 'NAT VPS',
    description: 'Container NAT VPS instances by plan tier',
    customSpecs: false,
    plans: buildStaticPlansForService('NAT_VPS'),
  },
  {
    service: 'DATABASE',
    label: 'Managed Database',
    description: 'Shared & Dedicated database flavors',
    customSpecs: false,
    plans: buildStaticPlansForService('DATABASE'),
  },
  {
    service: 'APP',
    label: 'Managed Applications',
    description: '1-Click Managed AI & Workflow applications by compute plan',
    customSpecs: false,
    plans: buildStaticPlansForService('APP'),
  },
  {
    service: 'APP_PLATFORM',
    label: 'App Platform',
    description: 'PaaS Git & Container deployments by compute tier',
    customSpecs: false,
    plans: buildStaticPlansForService('APP_PLATFORM'),
  },
  {
    service: 'OBJECT_STORAGE',
    label: 'Object Storage (S3)',
    description: 'S3-compatible isolated object storage plans',
    customSpecs: false,
    plans: buildStaticPlansForService('OBJECT_STORAGE'),
  },
  {
    service: 'EMAIL_SMTP',
    label: 'Email & SMTP Relay',
    description: 'Transactional SMTP & webmail hosting plans',
    customSpecs: false,
    plans: buildStaticPlansForService('EMAIL_SMTP'),
  },
  {
    service: 'WHATSAPP_OTP',
    label: 'WhatsApp OTP Gateway',
    description: 'Multi-session WhatsApp API & OTP plans',
    customSpecs: false,
    plans: buildStaticPlansForService('WHATSAPP_OTP'),
  },
  {
    service: 'CDN',
    label: 'File CDN',
    description: 'Edge File CDN storage subscription plans',
    customSpecs: false,
    plans: buildStaticPlansForService('CDN'),
  },
  {
    service: 'RESERVED_IP',
    label: 'Elastic Static IP',
    description: 'Public IPv4 / IPv6 reservations',
    customSpecs: false,
    plans: buildStaticPlansForService('RESERVED_IP'),
  },
];

export function getVoucherCatalogWithDbPlans(
  dbPlans?: Array<{ id: number; name: string; service: string; price: number; limits?: string | null }>
): VoucherCatalogServiceDefinition[] {
  if (!dbPlans || dbPlans.length === 0) return VOUCHER_SERVICE_CATALOG;

  const mergeServicePlans = (
    svcKey: VoucherServiceType,
    staticPlans: VoucherCatalogPlanOption[],
    dbSvcName: string
  ): VoucherCatalogPlanOption[] => {
    const matched = dbPlans.filter((p) => p.service.toUpperCase() === dbSvcName);
    if (matched.length === 0) return staticPlans;

    const merged = [...staticPlans];
    const seen = new Set(staticPlans.map((s) => normalizeToken(s.code)));

    for (const p of matched) {
      let planCode = p.name;
      const aliases = [p.name, String(p.id)];
      try {
        const parsed = p.limits ? JSON.parse(p.limits) : {};
        if (parsed.planCode) {
          planCode = String(parsed.planCode);
          aliases.push(planCode);
        }
        if (parsed.storageGb) {
          aliases.push(`${parsed.storageGb}GB`);
        }
      } catch {}

      const norm = normalizeToken(planCode);
      if (!seen.has(norm)) {
        seen.add(norm);
        merged.push({
          code: planCode,
          label: p.name,
          sublabel: `Rp ${p.price.toLocaleString('id-ID')}/mo`,
          aliases,
        });
      }
    }
    return merged;
  };

  return VOUCHER_SERVICE_CATALOG.map((def) => {
    if (def.service === 'DATABASE') {
      return { ...def, plans: mergeServicePlans('DATABASE', def.plans, 'DATABASE') };
    }
    if (def.service === 'APP') {
      return { ...def, plans: mergeServicePlans('APP', def.plans, 'APP') };
    }
    if (def.service === 'OBJECT_STORAGE') {
      return { ...def, plans: mergeServicePlans('OBJECT_STORAGE', def.plans, 'OBJECT_STORAGE') };
    }
    if (def.service === 'EMAIL_SMTP') {
      return { ...def, plans: mergeServicePlans('EMAIL_SMTP', def.plans, 'EMAIL_SMTP') };
    }
    if (def.service === 'CDN') {
      return { ...def, plans: mergeServicePlans('CDN', def.plans, 'CDN') };
    }
    return def;
  });
}

export function normalizeTargetScopes(raw: unknown): VoucherTargetScope[] {
  if (!raw) return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const validServices = new Set<string>(VOUCHER_SERVICE_TYPES);
  const byService = new Map<VoucherServiceType, Set<string>>();

  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const svc = String((item as any).service || '').trim().toUpperCase();
    if (!validServices.has(svc)) continue;

    const typedSvc = svc as VoucherServiceType;
    const def = VOUCHER_SERVICE_CATALOG.find((c) => c.service === typedSvc);
    const existingSet = byService.get(typedSvc) ?? new Set<string>();

    // Cloud VPS has custom specs: always empty plan array
    if (!def?.customSpecs && Array.isArray((item as any).plans)) {
      for (const pl of (item as any).plans) {
        const cleanPlan = String(pl || '').trim();
        if (cleanPlan) existingSet.add(cleanPlan);
      }
    }
    byService.set(typedSvc, existingSet);
  }

  return Array.from(byService.entries()).map(([service, plansSet]) => ({
    service,
    plans: Array.from(plansSet),
  }));
}

export function isPlanMatchForService(
  service: VoucherServiceType,
  allowedPlans: string[],
  candidatePlan?: string | null
): boolean {
  if (!allowedPlans || allowedPlans.length === 0) return true;
  if (service === 'CLOUD_VPS') return true;
  if (!candidatePlan) return false;

  const candNorm = normalizeToken(candidatePlan);
  if (!candNorm) return false;

  const catalogDef = VOUCHER_SERVICE_CATALOG.find((c) => c.service === service);

  for (const allowed of allowedPlans) {
    if (normalizeToken(allowed) === candNorm) return true;

    const catalogOption = catalogDef?.plans.find(
      (opt) =>
        normalizeToken(opt.code) === normalizeToken(allowed) ||
        normalizeToken(opt.label) === normalizeToken(allowed) ||
        opt.aliases?.some((a) => normalizeToken(a) === normalizeToken(allowed))
    );

    if (catalogOption) {
      if (
        normalizeToken(catalogOption.code) === candNorm ||
        normalizeToken(catalogOption.label) === candNorm ||
        catalogOption.aliases?.some((a) => normalizeToken(a) === candNorm)
      ) {
        return true;
      }
    }

    // Handle shared database naming variants like "Shared MySQL 8.0" -> "Shared Database"
    if (
      service === 'DATABASE' &&
      normalizeToken(allowed).includes('shareddatabase') &&
      candNorm.startsWith('shared')
    ) {
      return true;
    }

    // Handle object storage "S3 10 GB" vs "S3 Basic 10 GB" by extracting storage size token
    if (service === 'OBJECT_STORAGE' || service === 'CDN') {
      const allowedGb = allowed.match(/(\d+)\s*GB/i)?.[1];
      const candGb = candidatePlan.match(/(\d+)\s*GB/i)?.[1];
      if (allowedGb && candGb && allowedGb === candGb) return true;
    }
  }

  return false;
}

export function formatVoucherScopesSummary(rawScopes: unknown): string {
  const scopes = normalizeTargetScopes(rawScopes);
  if (scopes.length === 0) return 'All Services';

  return scopes
    .map((s) => {
      const def = VOUCHER_SERVICE_CATALOG.find((d) => d.service === s.service);
      const label = def?.label || s.service;
      if (def?.customSpecs || s.plans.length === 0) return label;
      return `${label} (${s.plans.join(', ')})`;
    })
    .join(' • ');
}
