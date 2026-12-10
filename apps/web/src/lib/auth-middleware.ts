import { cookies } from 'next/headers';
import { getSessionPayload } from './session';
import { prisma } from './prisma';

const AUTH_CACHE_TTL_MS = 3_000;
const MAX_AUTH_CACHE_SIZE = 500;
const authBurstCache = new Map<string, { user: any; expiresAt: number }>();

export function invalidateAuthCache(userId?: number) {
  if (userId === undefined) {
    authBurstCache.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const key of authBurstCache.keys()) {
    if (key.startsWith(prefix)) {
      authBurstCache.delete(key);
    }
  }
}

export async function requireAuth(options?: { allowedRoles?: string[] }) {
  const cookieStore = await cookies();
  const token = cookieStore.get('admin_session')?.value;
  
  if (!token) {
    return { error: 'Unauthorized', status: 401 };
  }

  const payload = getSessionPayload(token);
  const userId = payload?.userId;
  
  if (!userId) {
    return { error: 'Unauthorized', status: 401 };
  }

  const bypassCache = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const cacheKey = `${userId}:${payload?.sessionId || ''}:${payload?.impersonatedBy || ''}:${payload?.impersonatorSessionId || ''}`;
  const now = Date.now();

  let user: any = null;
  if (!bypassCache) {
    const cached = authBurstCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      user = cached.user;
    }
  }

  if (!user) {
    const [sessionLog, dbUser, adminUser, adminLog] = await Promise.all([
      payload?.sessionId
        ? prisma.loginLog.findFirst({
            where: { sessionId: payload.sessionId },
            select: { isRevoked: true },
          })
        : Promise.resolve(null),
      prisma.user.findUnique({
        where: { id: userId },
      }),
      payload?.impersonatedBy
        ? prisma.user.findUnique({
            where: { id: payload.impersonatedBy },
            select: { id: true, role: true, isSuspended: true },
          })
        : Promise.resolve(null),
      payload?.impersonatedBy && payload?.impersonatorSessionId
        ? prisma.loginLog.findFirst({
            where: { sessionId: payload.impersonatorSessionId },
            select: { isRevoked: true },
          })
        : Promise.resolve(null),
    ]);

    if (sessionLog && sessionLog.isRevoked) {
      return { error: 'Session has been revoked. Please log in again.', status: 401, isRevoked: true };
    }

    if (payload?.impersonatedBy) {
      if (!adminUser || adminUser.isSuspended || !['ADMIN', 'SUPER_ADMIN'].includes(adminUser.role)) {
        return { error: 'Impersonation session is no longer valid.', status: 401 };
      }
      if (adminLog?.isRevoked) {
        return { error: 'Impersonator admin session has been revoked.', status: 401, isRevoked: true };
      }
    }

    user = dbUser;
    if (!bypassCache && user) {
      if (authBurstCache.size >= MAX_AUTH_CACHE_SIZE) {
        const firstKey = authBurstCache.keys().next().value;
        if (firstKey) authBurstCache.delete(firstKey);
      }
      authBurstCache.set(cacheKey, { user, expiresAt: now + AUTH_CACHE_TTL_MS });
    }
  }

  if (!user) {
    return { error: 'Unauthorized', status: 401 };
  }

  if (user.isSuspended) {
    return { error: user.suspendReason || 'Your account has been blocked.', status: 403, isSuspended: true, userId, user };
  }

  const rawAllowedRoles = options?.allowedRoles || ['ADMIN'];
  const allowedRoles = rawAllowedRoles.includes('ADMIN') && !rawAllowedRoles.includes('SUPER_ADMIN')
    ? [...rawAllowedRoles, 'SUPER_ADMIN']
    : rawAllowedRoles;
  if (!allowedRoles.includes(user.role)) {
    return { error: 'Forbidden: Insufficient role', status: 403 };
  }

  return { userId, user, sessionId: payload?.sessionId, impersonatedBy: payload?.impersonatedBy };
}
