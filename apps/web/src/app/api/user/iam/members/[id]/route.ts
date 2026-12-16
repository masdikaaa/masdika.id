import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { getClientIp } from '@/lib/get-ip';
import {
  normalizePermissions,
  normalizeResourceScopes,
  type IamRolePreset,
} from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ownerUserId = auth.userId!;
  const actorUserId = auth.actorUserId || ownerUserId;
  const { id } = await context.params;
  const memberId = parseInt(id, 10);
  if (isNaN(memberId)) {
    return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
  }

  const existing = await prisma.workspaceMember.findFirst({
    where: { id: memberId, ownerUserId },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Workspace member not found' }, { status: 404 });
  }
  if (existing.memberUserId && existing.memberUserId === actorUserId) {
    return NextResponse.json({ error: 'You cannot modify your own IAM permissions.' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const rawPreset = String(body.rolePreset || existing.rolePreset).toUpperCase();
  const rolePreset: IamRolePreset =
    rawPreset === 'ADMINISTRATOR' ||
    rawPreset === 'DEVELOPER' ||
    rawPreset === 'OPERATOR' ||
    rawPreset === 'BILLING' ||
    rawPreset === 'VIEWER' ||
    rawPreset === 'CUSTOM'
      ? rawPreset
      : 'CUSTOM';

  const permissions = normalizePermissions(body.permissions, rolePreset);
  const resourceScopes = normalizeResourceScopes(body.resourceScopes);

  const updated = await prisma.workspaceMember.update({
    where: { id: memberId },
    data: {
      rolePreset,
      permissionsJson: JSON.stringify(permissions),
      resourceScopesJson: Object.keys(resourceScopes).length > 0 ? JSON.stringify(resourceScopes) : null,
    },
  });

  await prisma.workspaceAuditLog
    .create({
      data: {
        ownerUserId,
        actorUserId,
        memberId: updated.id,
        service: 'iam',
        action: 'POLICY_UPDATED',
        method: 'PATCH',
        path: `/api/user/iam/members/${memberId}`,
        resourceId: String(memberId),
        ipAddress: getClientIp(req),
      },
    })
    .catch(() => {});

  return NextResponse.json({ success: true, data: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ownerUserId = auth.userId!;
  const actorUserId = auth.actorUserId || ownerUserId;
  const { id } = await context.params;
  const memberId = parseInt(id, 10);
  if (isNaN(memberId)) {
    return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
  }

  const existing = await prisma.workspaceMember.findFirst({
    where: { id: memberId, ownerUserId },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Workspace member not found' }, { status: 404 });
  }
  if (existing.memberUserId && existing.memberUserId === actorUserId) {
    return NextResponse.json({ error: 'You cannot revoke your own membership.' }, { status: 403 });
  }

  const isPermanentDelete = existing.status === 'REVOKED' || req.nextUrl.searchParams.get('permanent') === 'true';

  if (isPermanentDelete) {
    await prisma.workspaceMember.delete({ where: { id: memberId } });
  } else {
    await prisma.workspaceMember.update({
      where: { id: memberId },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
      },
    });
  }

  await prisma.workspaceAuditLog
    .create({
      data: {
        ownerUserId,
        actorUserId,
        memberId: isPermanentDelete ? null : memberId,
        service: 'iam',
        action: isPermanentDelete ? 'MEMBER_DELETED' : 'MEMBER_REVOKED',
        method: 'DELETE',
        path: `/api/user/iam/members/${memberId}`,
        resourceId: String(memberId),
        ipAddress: getClientIp(req),
      },
    })
    .catch(() => {});

  return NextResponse.json({ success: true });
}
