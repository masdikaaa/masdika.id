import { cookies, headers } from 'next/headers';
import { getSessionPayload } from './session';
import { prisma } from './prisma';
import {
  WORKSPACE_COOKIE_NAME,
  hasIamPermission,
  normalizePermissions,
  normalizeResourceScopes,
  resolveIamRequirement,
  verifyWorkspaceCookie,
  type IamPermissionsMap,
  type IamResourceScopesMap,
} from './iam';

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

  // Workspace IAM Context Resolution (AWS-style Team Access Control across all /api/user/* endpoints)
  const rawWorkspaceCookie = cookieStore.get(WORKSPACE_COOKIE_NAME)?.value;
  const workspaceToken = verifyWorkspaceCookie(rawWorkspaceCookie);

  if (workspaceToken && workspaceToken.actorUserId === userId && workspaceToken.ownerUserId !== userId) {
    const membership = await prisma.workspaceMember?.findUnique?.({
      where: { id: workspaceToken.memberId },
      include: { owner: true },
    }).catch(() => null);

    if (
      !membership ||
      membership.status !== 'ACTIVE' ||
      membership.ownerUserId !== workspaceToken.ownerUserId ||
      membership.memberUserId !== userId ||
      !membership.owner ||
      membership.owner.isSuspended ||
      membership.owner.role !== 'USER'
    ) {
      return { error: 'Workspace membership is no longer active.', status: 403 };
    }

    let perms: IamPermissionsMap;
    let scopes: IamResourceScopesMap;
    try {
      perms = normalizePermissions(JSON.parse(membership.permissionsJson || '{}'), membership.rolePreset);
    } catch {
      perms = normalizePermissions({}, membership.rolePreset);
    }
    try {
      scopes = normalizeResourceScopes(membership.resourceScopesJson ? JSON.parse(membership.resourceScopesJson) : {});
    } catch {
      scopes = {};
    }

    const hdrs = await headers();
    const reqPath = hdrs.get('x-masdika-path') || '';
    const reqMethod = hdrs.get('x-masdika-method') || 'GET';

    const iamContext = {
      isTeamWorkspace: true,
      memberId: membership.id,
      ownerUserId: membership.ownerUserId,
      actorUserId: userId,
      actorUser: user,
      rolePreset: membership.rolePreset,
      permissions: perms,
      resourceScopes: scopes,
    };

    if (
      reqPath.startsWith('/api/user') ||
      reqPath.startsWith('/api/dashboard') ||
      reqPath.startsWith('/api/auth/2fa') ||
      reqPath.startsWith('/api/auth/passkeys')
    ) {
      const reqPolicy = resolveIamRequirement(reqPath, reqMethod);
      if (reqPolicy.ownerOnly) {
        return {
          error: 'Forbidden: This action is restricted to the Workspace Owner.',
          status: 403,
        };
      }
      if (!reqPolicy.bypassWorkspace && reqPolicy.service) {
        const allowed = hasIamPermission(
          perms,
          scopes,
          reqPolicy.service,
          reqPolicy.requiredLevel,
          reqPolicy.resourceId
        );
        if (!allowed) {
          return {
            error: `IAM Access Denied: Requires ${reqPolicy.requiredLevel} permission on ${reqPolicy.service}.`,
            status: 403,
          };
        }

        if (reqPolicy.requiredLevel !== 'READ') {
          const forwardedFor = hdrs.get('x-forwarded-for') || '';
          const ipAddress = forwardedFor.split(',')[0]?.trim() || hdrs.get('x-real-ip') || null;
          prisma.workspaceAuditLog
            ?.create?.({
              data: {
                ownerUserId: membership.ownerUserId,
                actorUserId: userId,
                memberId: membership.id,
                service: reqPolicy.service,
                action: reqPolicy.requiredLevel,
                method: reqMethod,
                path: reqPath.slice(0, 250),
                resourceId: reqPolicy.resourceId ? String(reqPolicy.resourceId) : null,
                ipAddress,
              },
            })
            .catch(() => {});
        }
      }

      if (!reqPolicy.bypassWorkspace) {
        return {
          userId: membership.ownerUserId,
          user: membership.owner,
          actorUserId: userId,
          actorUser: user,
          iamContext,
          sessionId: payload?.sessionId,
          impersonatedBy: payload?.impersonatedBy,
        };
      }
    }

    return {
      userId,
      user,
      actorUserId: userId,
      actorUser: user,
      iamContext,
      sessionId: payload?.sessionId,
      impersonatedBy: payload?.impersonatedBy,
    };
  }

  return { userId, user, sessionId: payload?.sessionId, impersonatedBy: payload?.impersonatedBy };
}
