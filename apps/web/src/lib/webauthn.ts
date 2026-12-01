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
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = forwardedHost || req.headers.get('host') || '';
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (hostHeader) {
    const hostname = hostHeader.split(':')[0].toLowerCase();
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    const proto = isLocal ? (forwardedProto || 'http') : 'https';
    // Normalize www.masdika.id -> masdika.id so passkeys stay valid across apex & www
    const rpID = hostname === 'www.masdika.id' ? 'masdika.id' : hostname;
    const origin = `${proto}://${hostHeader}`;
    const allowedRpIDs = Array.from(new Set([rpID, hostname]));
    const allowedOrigins = isLocal
      ? [origin]
      : Array.from(new Set([origin, `https://${rpID}`, `https://www.${rpID}`]));
    return {
      rpID,
      rpName: 'Masdika Cloud',
      origin,
      allowedRpIDs,
      allowedOrigins,
    };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const parsed = new URL(appUrl);
  const rpID = parsed.hostname === 'www.masdika.id' ? 'masdika.id' : parsed.hostname;
  return {
    rpID,
    rpName: 'Masdika Cloud',
    origin: parsed.origin,
    allowedRpIDs: Array.from(new Set([rpID, parsed.hostname])),
    allowedOrigins: [parsed.origin],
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
