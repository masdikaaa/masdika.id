import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { getClientIp } from '@/lib/get-ip';
import { hashInviteToken } from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const actorUser = auth.actorUser || auth.user!;
  const actorId = auth.actorUserId || auth.userId!;
  const actorEmail = (decryptDeterministic(actorUser.email) || actorUser.email || '').trim().toLowerCase();
  const encryptedActorEmail = encryptDeterministic(actorEmail);

  const body = await req.json().catch(() => ({}));
  const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
  const memberId = body.memberId ? Number(body.memberId) : null;
  const action = body.action === 'decline' ? 'decline' : 'accept';

  let invite = null;
  if (rawToken) {
    const tokenHash = hashInviteToken(rawToken);
    invite = await prisma.workspaceMember.findUnique({
      where: { inviteTokenHash: tokenHash },
    });
  } else if (memberId && Number.isSafeInteger(memberId)) {
    invite = await prisma.workspaceMember.findFirst({
      where: {
        id: memberId,
        OR: [
          { memberUserId: actorId },
          { invitedEmail: encryptedActorEmail },
          { invitedEmail: actorEmail },
        ],
      },
    });
  }

  if (!invite) {
    return NextResponse.json({ error: 'Invitation not found or invalid.' }, { status: 404 });
  }

  const invitedPlainEmail = (decryptDeterministic(invite.invitedEmail) || invite.invitedEmail || '').trim().toLowerCase();
  if (invitedPlainEmail !== actorEmail && invite.memberUserId !== actorId) {
    return NextResponse.json(
      { error: 'This invitation belongs to a different email address.' },
      { status: 403 }
    );
  }

  if (invite.status !== 'PENDING') {
    return NextResponse.json(
      { error: `Invitation has already been ${invite.status.toLowerCase()}.` },
      { status: 409 }
    );
  }

  if (invite.expiresAt < new Date()) {
    return NextResponse.json({ error: 'Invitation link has expired.' }, { status: 410 });
  }

  const nextStatus = action === 'decline' ? 'REVOKED' : 'ACTIVE';
  const updated = await prisma.workspaceMember.update({
    where: { id: invite.id },
    data: {
      memberUserId: actorId,
      status: nextStatus,
      acceptedAt: action === 'accept' ? new Date() : null,
      revokedAt: action === 'decline' ? new Date() : null,
    },
  });

  await prisma.workspaceAuditLog
    .create({
      data: {
        ownerUserId: invite.ownerUserId,
        actorUserId: actorId,
        memberId: invite.id,
        service: 'iam',
        action: action === 'accept' ? 'INVITE_ACCEPTED' : 'INVITE_DECLINED',
        method: 'POST',
        path: '/api/user/iam/accept',
        resourceId: String(invite.id),
        ipAddress: getClientIp(req),
      },
    })
    .catch(() => {});

  return NextResponse.json({
    success: true,
    status: updated.status,
    ownerUserId: updated.ownerUserId,
  });
}
