import { signDomainToken, verifyDomainToken } from './session';

const CHALLENGE_DOMAIN = 'webauthn-challenge';
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function getWebAuthnRpConfig(req: Request): {
  rpID: string;
  rpName: string;
  origin: string;
} {
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = forwardedHost || req.headers.get('host') || '';
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (hostHeader) {
    const hostname = hostHeader.split(':')[0].toLowerCase();
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    const proto = forwardedProto || (isLocal ? 'http' : 'https');
    return {
      rpID: hostname,
      rpName: 'Masdika Cloud',
      origin: `${proto}://${hostHeader}`,
    };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const parsed = new URL(appUrl);
  return {
    rpID: parsed.hostname,
    rpName: 'Masdika Cloud',
    origin: parsed.origin,
  };
}

export function signWebAuthnChallenge(payloadObj: {
  challenge: string;
  userId?: number;
}): string {
  const data = Buffer.from(
    JSON.stringify({
      ...payloadObj,
      exp: Date.now() + CHALLENGE_TTL_MS,
    })
  ).toString('base64url');
  const sig = signDomainToken(CHALLENGE_DOMAIN, data);
  return `${data}.${sig}`;
}

export function verifyWebAuthnChallenge(
  cookieValue: string | undefined | null
): { challenge: string; userId?: number; exp: number } | null {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const parts = cookieValue.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!verifyDomainToken(CHALLENGE_DOMAIN, data, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed?.challenge || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
