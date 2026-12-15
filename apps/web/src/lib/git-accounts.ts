import { prisma } from './prisma';
import { decryptDeterministic, encryptDeterministic } from './encryption';

const GITLAB_ACCOUNTS_SETTING_KEY = 'app_platform_gitlab_accounts';

export interface StoredGitLabAccount {
  username: string;
  accessToken: string; // encrypted ("oauth:<tok>" or "pat:<tok>")
  updatedAt?: number;
}

export interface ResolvedGitLabAccount {
  username: string;
  token: string;
  isOAuth: boolean;
}

async function readGitLabAccountsMap(): Promise<Record<string, StoredGitLabAccount>> {
  const row = await prisma.setting
    .findUnique({ where: { key: GITLAB_ACCOUNTS_SETTING_KEY } })
    .catch(() => null);
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function writeGitLabAccountsMap(map: Record<string, StoredGitLabAccount>): Promise<void> {
  await prisma.setting.upsert({
    where: { key: GITLAB_ACCOUNTS_SETTING_KEY },
    update: { value: JSON.stringify(map) },
    create: { key: GITLAB_ACCOUNTS_SETTING_KEY, value: JSON.stringify(map) },
  });
}

export async function getGitLabAccount(userId: number): Promise<ResolvedGitLabAccount | null> {
  const map = await readGitLabAccountsMap();
  const entry = map[String(userId)];
  if (!entry?.accessToken) return null;
  let plain = entry.accessToken;
  try {
    plain = decryptDeterministic(plain) || plain;
  } catch {
    // keep raw if not encrypted
  }
  const isOAuth = plain.startsWith('oauth:');
  const token = isOAuth
    ? plain.slice('oauth:'.length)
    : plain.startsWith('pat:')
    ? plain.slice('pat:'.length)
    : plain;
  if (!token) return null;
  return {
    username: entry.username || 'gitlab-user',
    token,
    isOAuth,
  };
}

export async function setGitLabAccount(
  userId: number,
  username: string,
  rawToken: string,
  isOAuth: boolean
): Promise<void> {
  const map = await readGitLabAccountsMap();
  const prefixed = `${isOAuth ? 'oauth' : 'pat'}:${rawToken}`;
  map[String(userId)] = {
    username: username || 'gitlab-user',
    accessToken: encryptDeterministic(prefixed),
    updatedAt: Date.now(),
  };
  await writeGitLabAccountsMap(map);
}

export async function clearGitLabAccount(userId: number): Promise<void> {
  const map = await readGitLabAccountsMap();
  if (map[String(userId)]) {
    delete map[String(userId)];
    await writeGitLabAccountsMap(map);
  }
}

/**
 * Resolves the public-facing origin (e.g. https://masdika.id) even when running
 * behind Traefik / Cloudflare Tunnel where req.nextUrl.origin may be localhost:3000.
 */
export function getPublicAppOrigin(req: {
  nextUrl: URL;
  headers: { get(name: string): string | null };
}): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && !/localhost|127\.0\.0\.1/i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost && !/localhost|127\.0\.0\.1/i.test(forwardedHost)) {
    const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
    return `${forwardedProto}://${forwardedHost}`;
  }

  const hostHeader = req.headers.get('host')?.split(',')[0]?.trim();
  if (hostHeader && !/localhost|127\.0\.0\.1/i.test(hostHeader)) {
    const proto = req.nextUrl.protocol.replace(/:$/, '') || 'https';
    return `${proto}://${hostHeader}`;
  }

  if (process.env.NODE_ENV === 'production') {
    return 'https://masdika.id';
  }

  return req.nextUrl.origin;
}
