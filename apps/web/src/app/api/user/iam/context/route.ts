import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import {
  IAM_ROLE_PRESETS,
  IAM_SERVICES,
  createPermissionsTemplate,
  normalizePermissions,
  normalizeResourceScopes,
} from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const actorUser = auth.actorUser || auth.user!;
  const actorId = auth.actorUserId || auth.userId!;
  const actorEmailPlain = (decryptDeterministic(actorUser.email) || actorUser.email || '').trim().toLowerCase();
  const actorNamePlain = decryptDeterministic(actorUser.name) || actorUser.name || 'Customer';
  const encryptedActorEmail = encryptDeterministic(actorEmailPlain);

  const [memberships, pendingInvites] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { memberUserId: actorId, status: 'ACTIVE' },
      include: {
        owner: { select: { id: true, name: true, email: true, isSuspended: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.workspaceMember.findMany({
      where: {
        status: 'PENDING',
        expiresAt: { gt: new Date() },
        OR: [
          { memberUserId: actorId },
          { invitedEmail: encryptedActorEmail },
          { invitedEmail: actorEmailPlain },
        ],
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const iamCtx = auth.iamContext;
  const activeOwner = auth.user!;
  const activeOwnerName = decryptDeterministic(activeOwner.name) || activeOwner.name || 'Workspace';
  const activeOwnerEmail = decryptDeterministic(activeOwner.email) || activeOwner.email || '';

  return NextResponse.json({
    success: true,
    data: {
      actor: {
        id: actorId,
        name: actorNamePlain,
        email: actorEmailPlain,
      },
      activeWorkspace: iamCtx
        ? {
            isTeamWorkspace: true,
            ownerUserId: iamCtx.ownerUserId,
            ownerName: activeOwnerName,
            ownerEmail: activeOwnerEmail,
            memberId: iamCtx.memberId,
            rolePreset: iamCtx.rolePreset,
            permissions: iamCtx.permissions,
            resourceScopes: iamCtx.resourceScopes,
          }
        : {
            isTeamWorkspace: false,
            ownerUserId: actorId,
            ownerName: actorNamePlain,
            ownerEmail: actorEmailPlain,
            memberId: null,
            rolePreset: 'OWNER',
            permissions: createPermissionsTemplate('ADMIN'),
            resourceScopes: {},
          },
      availableWorkspaces: memberships
        .filter((m) => m.owner && !m.owner.isSuspended)
        .map((m) => ({
          memberId: m.id,
          ownerUserId: m.ownerUserId,
          ownerName: decryptDeterministic(m.owner.name) || m.owner.name || 'Workspace',
          ownerEmail: decryptDeterministic(m.owner.email) || m.owner.email || '',
          rolePreset: m.rolePreset,
          permissions: normalizePermissions(
            (() => {
              try {
                return JSON.parse(m.permissionsJson || '{}');
              } catch {
                return {};
              }
            })(),
            m.rolePreset
          ),
          resourceScopes: normalizeResourceScopes(
            (() => {
              try {
                return m.resourceScopesJson ? JSON.parse(m.resourceScopesJson) : {};
              } catch {
                return {};
              }
            })()
          ),
        })),
      pendingInvites: pendingInvites.map((inv) => ({
        memberId: inv.id,
        ownerUserId: inv.ownerUserId,
        ownerName: decryptDeterministic(inv.owner.name) || inv.owner.name || 'Workspace Owner',
        rolePreset: inv.rolePreset,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt,
      })),
      catalog: {
        services: IAM_SERVICES,
        presets: Object.entries(IAM_ROLE_PRESETS).map(([key, val]) => ({
          key,
          label: val.label,
          description: val.description,
          permissions: val.permissions,
        })),
      },
    },
  });
}
