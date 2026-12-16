import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { getClientIp } from '@/lib/get-ip';
import { resolveCanonicalBaseUrl } from '@/lib/request-origin';
import {
  IAM_ROLE_PRESETS,
  IAM_SERVICES,
  hashInviteToken,
  normalizePermissions,
  normalizeResourceScopes,
  type IamRolePreset,
} from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ownerUserId = auth.userId!;

  const [members, auditLogs] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { ownerUserId },
      include: {
        memberUser: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.workspaceAuditLog.findMany({
      where: { ownerUserId },
      orderBy: { createdAt: 'desc' },
      take: 40,
    }),
  ]);

  const actorIds = Array.from(new Set(auditLogs.map((l) => l.actorUserId)));
  const actorUsers = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const actorMap = new Map(
    actorUsers.map((u) => [
      u.id,
      {
        name: decryptDeterministic(u.name) || u.name || 'User',
        email: decryptDeterministic(u.email) || u.email || '',
      },
    ])
  );

  return NextResponse.json({
    success: true,
    data: {
      members: members.map((m) => ({
        id: m.id,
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
        resourceScopes: normalizeResourceScopes(
          (() => {
            try {
              return m.resourceScopesJson ? JSON.parse(m.resourceScopesJson) : {};
            } catch {
              return {};
            }
          })()
        ),
        status: m.status,
        expiresAt: m.expiresAt,
        acceptedAt: m.acceptedAt,
        revokedAt: m.revokedAt,
        createdAt: m.createdAt,
      })),
      auditLogs: auditLogs.map((l) => ({
        id: l.id,
        actorName: actorMap.get(l.actorUserId)?.name || `User #${l.actorUserId}`,
        actorEmail: actorMap.get(l.actorUserId)?.email || '',
        service: l.service,
        action: l.action,
        method: l.method,
        path: l.path,
        resourceId: l.resourceId,
        ipAddress: l.ipAddress,
        createdAt: l.createdAt,
      })),
      services: IAM_SERVICES,
      presets: Object.entries(IAM_ROLE_PRESETS).map(([key, val]) => ({
        key,
        label: val.label,
        description: val.description,
        permissions: val.permissions,
      })),
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ownerUserId = auth.userId!;
  const actorUserId = auth.actorUserId || ownerUserId;
  const ownerUser = auth.user!;
  const ownerEmail = (decryptDeterministic(ownerUser.email) || ownerUser.email || '').trim().toLowerCase();
  const ownerName = decryptDeterministic(ownerUser.name) || ownerUser.name || 'Workspace Owner';

  const body = await req.json().catch(() => ({}));
  const cleanEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }
  if (cleanEmail === ownerEmail) {
    return NextResponse.json({ error: 'You cannot invite your own account.' }, { status: 400 });
  }

  const rawPreset = String(body.rolePreset || 'VIEWER').toUpperCase();
  const rolePreset: IamRolePreset =
    rawPreset === 'ADMINISTRATOR' ||
    rawPreset === 'DEVELOPER' ||
    rawPreset === 'OPERATOR' ||
    rawPreset === 'BILLING' ||
    rawPreset === 'VIEWER' ||
    rawPreset === 'CUSTOM'
      ? rawPreset
      : 'VIEWER';

  const permissions = normalizePermissions(body.permissions, rolePreset);
  const resourceScopes = normalizeResourceScopes(body.resourceScopes);

  const encryptedInviteEmail = encryptDeterministic(cleanEmail);
  const existingTargetUser = await prisma.user.findFirst({
    where: { OR: [{ email: encryptedInviteEmail }, { email: cleanEmail }] },
    select: { id: true, role: true },
  });

  if (existingTargetUser && existingTargetUser.role !== 'USER') {
    return NextResponse.json(
      { error: 'Cannot invite an administrator account to a customer workspace.' },
      { status: 403 }
    );
  }

  const existingMember = await prisma.workspaceMember.findFirst({
    where: {
      ownerUserId,
      OR: [{ invitedEmail: encryptedInviteEmail }, { invitedEmail: cleanEmail }],
    },
  });

  if (existingMember && existingMember.status === 'ACTIVE') {
    return NextResponse.json(
      { error: 'This user is already an active member of your workspace.' },
      { status: 409 }
    );
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const inviteTokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const member = existingMember
    ? await prisma.workspaceMember.update({
        where: { id: existingMember.id },
        data: {
          invitedEmail: encryptedInviteEmail,
          memberUserId: existingTargetUser?.id ?? null,
          rolePreset,
          permissionsJson: JSON.stringify(permissions),
          resourceScopesJson: Object.keys(resourceScopes).length > 0 ? JSON.stringify(resourceScopes) : null,
          status: 'PENDING',
          inviteTokenHash,
          invitedByName: ownerName,
          expiresAt,
          acceptedAt: null,
          revokedAt: null,
        },
      })
    : await prisma.workspaceMember.create({
        data: {
          ownerUserId,
          memberUserId: existingTargetUser?.id ?? null,
          invitedEmail: encryptedInviteEmail,
          rolePreset,
          permissionsJson: JSON.stringify(permissions),
          resourceScopesJson: Object.keys(resourceScopes).length > 0 ? JSON.stringify(resourceScopes) : null,
          status: 'PENDING',
          inviteTokenHash,
          invitedByName: ownerName,
          expiresAt,
        },
      });

  const ipAddress = getClientIp(req);
  await prisma.workspaceAuditLog
    .create({
      data: {
        ownerUserId,
        actorUserId,
        memberId: member.id,
        service: 'iam',
        action: 'INVITE_SENT',
        method: 'POST',
        path: '/api/user/iam/members',
        resourceId: String(member.id),
        ipAddress,
      },
    })
    .catch(() => {});

  const baseUrl = resolveCanonicalBaseUrl();
  const inviteUrl = `${baseUrl}/dashboard/team?invite=${rawToken}`;

  try {
    const { sendWorkspaceInviteEmail } = await import('@/lib/email');
    if (typeof sendWorkspaceInviteEmail === 'function') {
      await sendWorkspaceInviteEmail({
        toEmail: cleanEmail,
        ownerName,
        rolePreset,
        inviteUrl,
        expiresAt,
      }).catch((e) => console.error('[IAM_INVITE_EMAIL]', e));
    }
  } catch {
    // non-fatal
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        id: member.id,
        invitedEmail: cleanEmail,
        rolePreset: member.rolePreset,
        status: member.status,
        inviteUrl,
        expiresAt: member.expiresAt,
      },
    },
    { status: 201 }
  );
}
