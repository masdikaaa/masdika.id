import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { normalizePermissions } from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const [members, auditLogs] = await Promise.all([
    prisma.workspaceMember.findMany({
      include: {
        owner: { select: { id: true, name: true, email: true } },
        memberUser: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.workspaceAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ]);

  const userIds = Array.from(
    new Set([
      ...auditLogs.map((l) => l.ownerUserId),
      ...auditLogs.map((l) => l.actorUserId),
    ])
  );
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const userMap = new Map(
    users.map((u) => [
      u.id,
      {
        name: decryptDeterministic(u.name) || u.name || `User #${u.id}`,
        email: decryptDeterministic(u.email) || u.email || '',
      },
    ])
  );

  return NextResponse.json({
    success: true,
    data: {
      members: members.map((m) => ({
        id: m.id,
        ownerUserId: m.ownerUserId,
        ownerName: decryptDeterministic(m.owner.name) || m.owner.name || 'Owner',
        ownerEmail: decryptDeterministic(m.owner.email) || m.owner.email || '',
        invitedEmail: decryptDeterministic(m.invitedEmail) || m.invitedEmail,
        memberName: m.memberUser ? decryptDeterministic(m.memberUser.name) || m.memberUser.name : null,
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
        status: m.status,
        createdAt: m.createdAt,
        acceptedAt: m.acceptedAt,
        revokedAt: m.revokedAt,
      })),
      auditLogs: auditLogs.map((l) => ({
        id: l.id,
        ownerName: userMap.get(l.ownerUserId)?.name || `User #${l.ownerUserId}`,
        actorName: userMap.get(l.actorUserId)?.name || `User #${l.actorUserId}`,
        actorEmail: userMap.get(l.actorUserId)?.email || '',
        service: l.service,
        action: l.action,
        method: l.method,
        path: l.path,
        resourceId: l.resourceId,
        ipAddress: l.ipAddress,
        createdAt: l.createdAt,
      })),
    },
  });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const idParam = req.nextUrl.searchParams.get('id');
  const memberId = idParam ? parseInt(idParam, 10) : NaN;
  if (isNaN(memberId)) {
    return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
  }

  await prisma.workspaceMember.update({
    where: { id: memberId },
    data: { status: 'REVOKED', revokedAt: new Date() },
  });

  return NextResponse.json({ success: true });
}
