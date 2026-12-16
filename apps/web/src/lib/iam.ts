import crypto from 'crypto';

export type IamAccessLevel = 'NONE' | 'READ' | 'WRITE' | 'ADMIN';

export type IamServiceKey =
  | 'vps'
  | 'nat_vps'
  | 'database'
  | 'apps'
  | 'app_platform'
  | 'object_storage'
  | 'file_cdn'
  | 'email_smtp'
  | 'whatsapp_otp'
  | 'ai_gateway'
  | 'network'
  | 'billing'
  | 'tickets'
  | 'mcp'
  | 'iam';

export type IamRolePreset =
  | 'ADMINISTRATOR'
  | 'DEVELOPER'
  | 'OPERATOR'
  | 'BILLING'
  | 'VIEWER'
  | 'CUSTOM';

export type IamPermissionsMap = Record<IamServiceKey, IamAccessLevel>;
export type IamResourceScopesMap = Partial<Record<IamServiceKey, number[]>>;

export interface IamServiceCatalogItem {
  key: IamServiceKey;
  label: string;
  category: string;
  description: string;
}

export const IAM_SERVICES: IamServiceCatalogItem[] = [
  { key: 'vps', label: 'Cloud VPS', category: 'Compute & IaaS', description: 'Proxmox KVM instances, console, snapshots, backups & reinstall' },
  { key: 'nat_vps', label: 'NAT VPS', category: 'Compute & IaaS', description: 'Container VPS, port forwarding, HTTPS domains & web terminal' },
  { key: 'database', label: 'Managed Database', category: 'Platform (PaaS)', description: 'PostgreSQL, MySQL, MariaDB, Redis, MongoDB & credentials' },
  { key: 'apps', label: 'Managed Apps', category: 'Platform (PaaS)', description: 'One-click apps (n8n, WordPress, 9Router, OpenClaw, etc.)' },
  { key: 'app_platform', label: 'App Platform', category: 'Platform (PaaS)', description: 'GitHub/GitLab/Docker PaaS deployments, env vars, logs & builds' },
  { key: 'object_storage', label: 'Object Storage (S3)', category: 'Storage & CDN', description: 'S3 buckets, objects, IAM S3 keys & presigned URLs' },
  { key: 'file_cdn', label: 'File CDN', category: 'Storage & CDN', description: 'CDN spaces, encrypted uploads, expiry links & CDN API keys' },
  { key: 'email_smtp', label: 'Email & SMTP Relay', category: 'Messaging', description: 'Mailboxes, custom domains, SMTP/IMAP & delivery logs' },
  { key: 'whatsapp_otp', label: 'WhatsApp OTP', category: 'Messaging', description: 'WA sessions, OTP Studio, bulk broadcast & AI auto-reply' },
  { key: 'ai_gateway', label: 'AI Token Gateway', category: 'AI & Automation', description: 'LLM API keys, AI credit top-ups, models & token usage logs' },
  { key: 'network', label: 'Network & Security', category: 'Compute & IaaS', description: 'Elastic IPs, DNS, Cloudflared, Firewalls, VPC, SSH Keys & Monitoring' },
  { key: 'billing', label: 'Billing & Checkout', category: 'Finance', description: 'Invoices, top-up invoices & new service checkout (excludes wallet transfer)' },
  { key: 'tickets', label: 'Support Tickets', category: 'Support', description: 'Create, view, and reply to technical support tickets' },
  { key: 'mcp', label: 'MCP & API Keys', category: 'AI & Automation', description: 'Manage Masdika MCP keys & developer API tokens' },
  { key: 'iam', label: 'Team & IAM', category: 'Security', description: 'Invite members, edit IAM policies, revoke access & view audit logs' },
];

const LEVEL_RANK: Record<IamAccessLevel, number> = {
  NONE: 0,
  READ: 1,
  WRITE: 2,
  ADMIN: 3,
};

export function createPermissionsTemplate(fill: IamAccessLevel = 'NONE'): IamPermissionsMap {
  return {
    vps: fill,
    nat_vps: fill,
    database: fill,
    apps: fill,
    app_platform: fill,
    object_storage: fill,
    file_cdn: fill,
    email_smtp: fill,
    whatsapp_otp: fill,
    ai_gateway: fill,
    network: fill,
    billing: fill,
    tickets: fill,
    mcp: fill,
    iam: fill,
  };
}

export const IAM_ROLE_PRESETS: Record<Exclude<IamRolePreset, 'CUSTOM'>, { label: string; description: string; permissions: IamPermissionsMap }> = {
  ADMINISTRATOR: {
    label: 'AdministratorAccess',
    description: 'Full control over all cloud services, billing checkout & team IAM (excludes owner wallet transfer & account deletion).',
    permissions: createPermissionsTemplate('ADMIN'),
  },
  DEVELOPER: {
    label: 'DeveloperAccess',
    description: 'Read/Write access to compute, PaaS, databases, storage, AI Gateway, networking & tickets. Read-only billing.',
    permissions: {
      vps: 'WRITE',
      nat_vps: 'WRITE',
      database: 'WRITE',
      apps: 'WRITE',
      app_platform: 'WRITE',
      object_storage: 'WRITE',
      file_cdn: 'WRITE',
      email_smtp: 'WRITE',
      whatsapp_otp: 'WRITE',
      ai_gateway: 'WRITE',
      network: 'WRITE',
      billing: 'READ',
      tickets: 'WRITE',
      mcp: 'READ',
      iam: 'NONE',
    },
  },
  OPERATOR: {
    label: 'InfraOperator',
    description: 'Operational Read/Write on VPS, NAT VPS, Databases, Apps & Networking. No billing or IAM access.',
    permissions: {
      vps: 'WRITE',
      nat_vps: 'WRITE',
      database: 'WRITE',
      apps: 'WRITE',
      app_platform: 'WRITE',
      object_storage: 'READ',
      file_cdn: 'READ',
      email_smtp: 'READ',
      whatsapp_otp: 'READ',
      ai_gateway: 'READ',
      network: 'WRITE',
      billing: 'NONE',
      tickets: 'WRITE',
      mcp: 'NONE',
      iam: 'NONE',
    },
  },
  BILLING: {
    label: 'BillingManager',
    description: 'Manage invoices, top-ups & view active service usage across all products. Cannot modify servers or data.',
    permissions: {
      vps: 'READ',
      nat_vps: 'READ',
      database: 'READ',
      apps: 'READ',
      app_platform: 'READ',
      object_storage: 'READ',
      file_cdn: 'READ',
      email_smtp: 'READ',
      whatsapp_otp: 'READ',
      ai_gateway: 'READ',
      network: 'READ',
      billing: 'WRITE',
      tickets: 'READ',
      mcp: 'NONE',
      iam: 'NONE',
    },
  },
  VIEWER: {
    label: 'ReadOnlyAccess',
    description: 'View-only monitoring across all services, metrics, logs & invoices. Cannot start, stop, deploy, or edit.',
    permissions: {
      ...createPermissionsTemplate('READ'),
      mcp: 'NONE',
      iam: 'NONE',
    },
  },
};

export function normalizePermissions(raw: unknown, preset?: string): IamPermissionsMap {
  const base =
    preset && preset !== 'CUSTOM' && preset in IAM_ROLE_PRESETS
      ? { ...IAM_ROLE_PRESETS[preset as Exclude<IamRolePreset, 'CUSTOM'>].permissions }
      : createPermissionsTemplate('NONE');

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const svc of IAM_SERVICES) {
      const val = String(obj[svc.key] || '').toUpperCase();
      if (val === 'NONE' || val === 'READ' || val === 'WRITE' || val === 'ADMIN') {
        base[svc.key] = val;
      }
    }
  }
  return base;
}

export function normalizeResourceScopes(raw: unknown): IamResourceScopesMap {
  const clean: IamResourceScopesMap = {};
  if (!raw || typeof raw !== 'object') return clean;
  const obj = raw as Record<string, unknown>;
  for (const svc of IAM_SERVICES) {
    const arr = obj[svc.key];
    if (Array.isArray(arr)) {
      const ids = Array.from(
        new Set(arr.map((n) => Number(n)).filter((n) => Number.isSafeInteger(n) && n > 0))
      );
      if (ids.length > 0) {
        clean[svc.key] = ids;
      }
    }
  }
  return clean;
}

export function hasIamPermission(
  permissions: IamPermissionsMap,
  resourceScopes: IamResourceScopesMap | null | undefined,
  service: IamServiceKey,
  requiredLevel: IamAccessLevel,
  resourceId?: number | null
): boolean {
  const granted = permissions[service] || 'NONE';
  if (LEVEL_RANK[granted] < LEVEL_RANK[requiredLevel]) {
    return false;
  }
  if (resourceId && Number.isSafeInteger(resourceId) && resourceId > 0 && resourceScopes) {
    const scopedIds = resourceScopes[service];
    if (Array.isArray(scopedIds) && scopedIds.length > 0 && !scopedIds.includes(resourceId)) {
      return false;
    }
  }
  return true;
}

export interface IamRouteRequirement {
  service?: IamServiceKey;
  requiredLevel: IamAccessLevel;
  resourceId?: number | null;
  ownerOnly?: boolean;
  bypassWorkspace?: boolean;
}

function extractNumericId(pathname: string, prefix: string): number | null {
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length).replace(/^\/+/, '');
  const firstSeg = rest.split('/')[0];
  if (!firstSeg || !/^\d+$/.test(firstSeg)) return null;
  const id = Number(firstSeg);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Maps every /api/user/* endpoint + HTTP method to its exact IAM service, required access level,
 * and optional resource ID. Unknown /api/user/* routes fail closed to ADMIN on iam.
 */
export function resolveIamRequirement(pathname: string, method: string): IamRouteRequirement {
  const m = method.toUpperCase();
  const isRead = m === 'GET' || m === 'HEAD';
  const isDelete = m === 'DELETE';

  // Endpoints always allowed for the signed-in actor (switching workspace / accepting invite / notifications)
  if (
    pathname === '/api/user/iam/context' ||
    pathname === '/api/user/iam/switch' ||
    pathname === '/api/user/iam/accept' ||
    pathname.startsWith('/api/user/notifications') ||
    pathname === '/api/user/storage-usage'
  ) {
    return { bypassWorkspace: true, requiredLevel: 'READ' };
  }

  // Strictly Owner-Only sensitive actions (members can NEVER transfer balance, manage owner 2FA/passkeys, or affiliate payouts)
  if (
    pathname.startsWith('/api/user/balance-transfer') ||
    pathname.startsWith('/api/user/affiliate') ||
    pathname.startsWith('/api/user/security') ||
    pathname.startsWith('/api/dashboard/settings') ||
    pathname.startsWith('/api/auth/2fa') ||
    pathname.startsWith('/api/auth/passkeys')
  ) {
    return { ownerOnly: true, requiredLevel: 'ADMIN' };
  }

  if (pathname.startsWith('/api/user/iam')) {
    return { service: 'iam', requiredLevel: isRead ? 'READ' : 'ADMIN' };
  }

  if (pathname.startsWith('/api/user/vps')) {
    const resourceId = extractNumericId(pathname, '/api/user/vps');
    const isAdminOp =
      isDelete ||
      pathname === '/api/user/vps/order' ||
      pathname.endsWith('/upgrade') ||
      pathname.endsWith('/reinstall');
    return {
      service: 'vps',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/nat-vps')) {
    const resourceId = extractNumericId(pathname, '/api/user/nat-vps');
    const isAdminOp = isDelete || (pathname === '/api/user/nat-vps' && m === 'POST');
    return {
      service: 'nat_vps',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/database')) {
    const resourceId = extractNumericId(pathname, '/api/user/database');
    const isAdminOp =
      isDelete ||
      (pathname === '/api/user/database' && m === 'POST') ||
      pathname.endsWith('/upgrade');
    return {
      service: 'database',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/apps')) {
    const resourceId = extractNumericId(pathname, '/api/user/apps');
    const isAdminOp =
      isDelete ||
      (pathname === '/api/user/apps' && m === 'POST') ||
      pathname.endsWith('/upgrade');
    return {
      service: 'apps',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/app-platform')) {
    const resourceId = extractNumericId(pathname, '/api/user/app-platform');
    const isAdminOp =
      isDelete ||
      (pathname === '/api/user/app-platform' && m === 'POST') ||
      pathname.endsWith('/upgrade');
    return {
      service: 'app_platform',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/object-storage')) {
    const resourceId = extractNumericId(pathname, '/api/user/object-storage');
    const isAdminOp =
      (isDelete && !pathname.includes('/objects')) ||
      (pathname === '/api/user/object-storage' && m === 'POST') ||
      pathname.endsWith('/keys');
    return {
      service: 'object_storage',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/cdn') || pathname.startsWith('/api/user/subscription')) {
    const resourceId = extractNumericId(pathname, '/api/user/cdn/services') ?? extractNumericId(pathname, '/api/user/subscription');
    const isAdminOp =
      (isDelete && (pathname.startsWith('/api/user/cdn/services/') || pathname.startsWith('/api/user/subscription/'))) ||
      pathname.startsWith('/api/user/cdn/keys');
    return {
      service: 'file_cdn',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/email')) {
    const resourceId = extractNumericId(pathname, '/api/user/email');
    const isAdminOp =
      isDelete ||
      (pathname === '/api/user/email' && m === 'POST') ||
      pathname.endsWith('/upgrade');
    return {
      service: 'email_smtp',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/whatsapp')) {
    const resourceId = extractNumericId(pathname, '/api/user/whatsapp');
    const isAdminOp =
      isDelete ||
      (pathname === '/api/user/whatsapp' && m === 'POST') ||
      pathname.endsWith('/upgrade');
    return {
      service: 'whatsapp_otp',
      resourceId,
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/ai-gateway') || pathname.startsWith('/api/user/ai-vouchers')) {
    const isAdminOp = isDelete || (m === 'POST' && pathname === '/api/user/ai-gateway');
    return {
      service: 'ai_gateway',
      requiredLevel: isRead ? 'READ' : isAdminOp ? 'ADMIN' : 'WRITE',
    };
  }

  if (
    pathname.startsWith('/api/user/reserved-ips') ||
    pathname.startsWith('/api/user/dns') ||
    pathname.startsWith('/api/user/cloudflared') ||
    pathname.startsWith('/api/user/firewalls') ||
    pathname.startsWith('/api/user/vpc') ||
    pathname.startsWith('/api/user/ssh-keys') ||
    pathname.startsWith('/api/user/monitoring') ||
    pathname.startsWith('/api/user/incidents') ||
    pathname.startsWith('/api/user/schedules') ||
    pathname.startsWith('/api/user/api-vps')
  ) {
    return {
      service: 'network',
      requiredLevel: isRead ? 'READ' : isDelete ? 'ADMIN' : 'WRITE',
    };
  }

  if (
    pathname.startsWith('/api/user/billing') ||
    pathname.startsWith('/api/user/cost-explorer') ||
    pathname.startsWith('/api/user/topup') ||
    pathname.startsWith('/api/user/checkout') ||
    pathname.startsWith('/api/user/vouchers')
  ) {
    return {
      service: 'billing',
      requiredLevel: isRead ? 'READ' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/tickets')) {
    return {
      service: 'tickets',
      requiredLevel: isRead ? 'READ' : isDelete ? 'ADMIN' : 'WRITE',
    };
  }

  if (pathname.startsWith('/api/user/mcp') || pathname.startsWith('/api/user/api-keys')) {
    return {
      service: 'mcp',
      requiredLevel: isRead ? 'READ' : 'ADMIN',
    };
  }

  // Fail closed for any unknown /api/user/* route when acting inside a Team Workspace
  return { service: 'iam', requiredLevel: 'ADMIN' };
}

export interface WorkspaceCookiePayload {
  memberId: number;
  ownerUserId: number;
  actorUserId: number;
  exp: number;
}

export const WORKSPACE_COOKIE_NAME = 'masdika_workspace';

function getWorkspaceSigningSecret(): string | null {
  const secret = process.env.SESSION_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 16) return null;
  return secret;
}

export function signWorkspaceCookie(payload: Omit<WorkspaceCookiePayload, 'exp'>): string | null {
  const secret = getWorkspaceSigningSecret();
  if (!secret) return null;
  const fullPayload: WorkspaceCookiePayload = {
    ...payload,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyWorkspaceCookie(token: string | undefined | null): WorkspaceCookiePayload | null {
  if (!token) return null;
  const secret = getWorkspaceSigningSecret();
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as WorkspaceCookiePayload;
    if (
      !Number.isSafeInteger(parsed.memberId) ||
      !Number.isSafeInteger(parsed.ownerUserId) ||
      !Number.isSafeInteger(parsed.actorUserId) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}
