import { prisma } from './prisma';
import { signDomainToken, verifyDomainToken } from './session';

const CHALLENGE_DOMAIN = 'webauthn-challenge';
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

let passkeyTableEnsured = false;

export async function ensurePasskeyTable(): Promise<void> {
  if (passkeyTableEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "Passkey" (
        "id" TEXT NOT NULL,
        "userId" INTEGER NOT NULL,
        "credentialId" TEXT NOT NULL,
        "publicKey" TEXT NOT NULL,
        "counter" INTEGER NOT NULL DEFAULT 0,
        "deviceName" TEXT NOT NULL DEFAULT 'Biometric Device',
        "transports" TEXT[] DEFAULT ARRAY[]::TEXT[],
        "lastUsedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "Passkey_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "Passkey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "Passkey_credentialId_key" ON "Passkey"("credentialId");`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "Passkey_userId_idx" ON "Passkey"("userId");`
    );
    passkeyTableEnsured = true;
  } catch (err) {
    console.warn('[WebAuthn] ensurePasskeyTable warning:', err);
  }
}

export function getWebAuthnRpConfig(req: Request): {
  rpID: string;
  rpName: string;
  origin: string;
  allowedRpIDs: string[];
  allowedOrigins: string[];
} {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://masdika.id';
  let canonicalHost = 'masdika.id';
  let canonicalOrigin = 'https://masdika.id';
  try {
    const parsedApp = new URL(appUrl);
    canonicalHost = parsedApp.hostname.toLowerCase();
    canonicalOrigin = parsedApp.origin;
  } catch {}
  const canonicalRpId = canonicalHost === 'www.masdika.id' ? 'masdika.id' : canonicalHost;

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = forwardedHost || req.headers.get('host') || '';
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (hostHeader) {
    const hostname = hostHeader.split(':')[0].toLowerCase();
    const isLocal =
      process.env.NODE_ENV !== 'production' &&
      (hostname === 'localhost' || hostname === '127.0.0.1');
    const isTrustedProdHost =
      hostname === canonicalRpId ||
      hostname === `www.${canonicalRpId}` ||
      hostname === 'masdika.id' ||
      hostname === 'www.masdika.id';

    if (isLocal) {
      const proto = forwardedProto || 'http';
      const origin = `${proto}://${hostHeader}`;
      return {
        rpID: hostname,
        rpName: 'Masdika Cloud',
        origin,
        allowedRpIDs: [hostname],
        allowedOrigins: [origin],
      };
    }

    if (isTrustedProdHost) {
      const rpID = hostname === 'www.masdika.id' ? 'masdika.id' : hostname;
      const origin = `https://${hostHeader}`;
      return {
        rpID,
        rpName: 'Masdika Cloud',
        origin,
        allowedRpIDs: Array.from(new Set([rpID, hostname])),
        allowedOrigins: Array.from(new Set([origin, `https://${rpID}`, `https://www.${rpID}`])),
      };
    }
  }

  return {
    rpID: canonicalRpId,
    rpName: 'Masdika Cloud',
    origin: canonicalOrigin,
    allowedRpIDs: Array.from(new Set([canonicalRpId, canonicalHost])),
    allowedOrigins: Array.from(new Set([canonicalOrigin, `https://${canonicalRpId}`, `https://www.${canonicalRpId}`])),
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
