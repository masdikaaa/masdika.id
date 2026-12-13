import type { NextRequest } from 'next/server';

const DEFAULT_CANONICAL_BASE_URL = 'https://www.masdika.id';
const PRODUCTION_TRUSTED_HOSTS = new Set(['masdika.id', 'www.masdika.id']);
const ALLOWED_PAYMENT_RETURN_PREFIXES = ['/dashboard', '/invoice/'] as const;

function normalizeBaseUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Returns the canonical fallback origin for server-initiated URLs (e.g. webhooks or MCP tools).
 */
export function resolveCanonicalBaseUrl(): string {
  return (
    normalizeBaseUrl(process.env.NEXT_PUBLIC_BASE_URL) ||
    normalizeBaseUrl(process.env.NEXT_PUBLIC_APP_URL) ||
    DEFAULT_CANONICAL_BASE_URL
  );
}

function getConfiguredOriginHost(): string | null {
  const configured =
    normalizeBaseUrl(process.env.NEXT_PUBLIC_BASE_URL) ||
    normalizeBaseUrl(process.env.NEXT_PUBLIC_APP_URL);
  if (!configured) return null;
  return new URL(configured).host.toLowerCase();
}

function isTrustedHost(host: string): boolean {
  const normalizedHost = host.trim().toLowerCase();
  if (!normalizedHost || /[\s/\\@?#]/.test(normalizedHost)) return false;

  const hostname = normalizedHost.split(':')[0];
  if (PRODUCTION_TRUSTED_HOSTS.has(normalizedHost) || PRODUCTION_TRUSTED_HOSTS.has(hostname)) {
    return true;
  }

  const configuredHost = getConfiguredOriginHost();
  if (configuredHost && normalizedHost === configuredHost) {
    return true;
  }

  if (process.env.NODE_ENV !== 'production') {
    if (/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(normalizedHost)) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves a request's own origin (e.g. https://masdika.id vs https://www.masdika.id)
 * against a strict host allowlist so host-only session cookies remain intact across
 * external payment gateway redirects without enabling Host-header injection.
 */
export function resolveTrustedRequestOrigin(req?: Request | NextRequest | null): string {
  if (!req) return resolveCanonicalBaseUrl();

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = req.headers.get('host')?.trim();
  let urlHost = '';
  let urlProto = '';
  try {
    const parsedUrl = new URL(req.url);
    urlHost = parsedUrl.host;
    urlProto = parsedUrl.protocol.replace(/:$/, '').toLowerCase();
  } catch {
    // Ignore malformed req.url
  }

  const explicitHost = forwardedHost || hostHeader;
  if (explicitHost) {
    if (!isTrustedHost(explicitHost)) {
      return resolveCanonicalBaseUrl();
    }
    const hostname = explicitHost.split(':')[0].toLowerCase();
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    const proto = isLocal
      ? forwardedProto === 'https' || urlProto === 'https'
        ? 'https'
        : 'http'
      : 'https';
    return `${proto}://${explicitHost.toLowerCase()}`;
  }

  if (urlHost && isTrustedHost(urlHost)) {
    const hostname = urlHost.split(':')[0].toLowerCase();
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    const proto = isLocal && urlProto !== 'https' ? 'http' : 'https';
    return `${proto}://${urlHost.toLowerCase()}`;
  }

  return resolveCanonicalBaseUrl();
}

/**
 * Validates that a payment return target stays strictly on safe internal dashboard/invoice paths.
 */
export function sanitizePaymentReturnTarget(
  rawTarget?: string | null,
  fallback = '/dashboard/billing'
): string {
  const safeFallback = ALLOWED_PAYMENT_RETURN_PREFIXES.some((prefix) => fallback.startsWith(prefix))
    ? fallback
    : '/dashboard/billing';

  if (!rawTarget || typeof rawTarget !== 'string') return safeFallback;
  const trimmed = rawTarget.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || /[\\\r\n\0]/.test(trimmed)) {
    return safeFallback;
  }

  const pathnameOnly = trimmed.split(/[?#]/, 1)[0];
  const isAllowedPrefix = ALLOWED_PAYMENT_RETURN_PREFIXES.some(
    (prefix) => pathnameOnly === prefix || pathnameOnly.startsWith(`${prefix}/`) || (prefix.endsWith('/') && pathnameOnly.startsWith(prefix))
  );
  if (!isAllowedPrefix) return safeFallback;

  return trimmed;
}

/**
 * Builds the payment gateway returnUrl using our same-origin GET/POST return bridge.
 */
export function buildPaymentReturnUrl(origin: string, targetPath = '/dashboard/billing'): string {
  const safeOrigin = normalizeBaseUrl(origin) || resolveCanonicalBaseUrl();
  const safeTarget = sanitizePaymentReturnTarget(targetPath);
  return `${safeOrigin}/payment/return?to=${encodeURIComponent(safeTarget)}`;
}
