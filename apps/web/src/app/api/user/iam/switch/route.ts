import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { WORKSPACE_COOKIE_NAME, signWorkspaceCookie } from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const actorId = auth.actorUserId || auth.userId!;
  const body = await req.json().catch(() => ({}));
  const targetOwnerId = body.ownerUserId ? Number(body.ownerUserId) : null;

  // Switch back to Personal Workspace
  if (!targetOwnerId || targetOwnerId === actorId) {
    const res = NextResponse.json({ success: true, mode: 'PERSONAL', ownerUserId: actorId });
    res.cookies.delete(WORKSPACE_COOKIE_NAME);
    return res;
  }

  const membership = await prisma.workspaceMember.findFirst({
    where: {
      ownerUserId: targetOwnerId,
      memberUserId: actorId,
      status: 'ACTIVE',
    },
    include: {
      owner: { select: { id: true, isSuspended: true, role: true } },
    },
  });

  if (!membership || !membership.owner || membership.owner.isSuspended || membership.owner.role !== 'USER') {
    return NextResponse.json(
      { error: 'You do not have active access to this workspace.' },
      { status: 403 }
    );
  }

  const signed = signWorkspaceCookie({
    memberId: membership.id,
    ownerUserId: membership.ownerUserId,
    actorUserId: actorId,
  });

  if (!signed) {
    return NextResponse.json(
      { error: 'Workspace signing secret is not configured.' },
      { status: 500 }
    );
  }

  const res = NextResponse.json({
    success: true,
    mode: 'TEAM',
    ownerUserId: membership.ownerUserId,
    memberId: membership.id,
    rolePreset: membership.rolePreset,
  });

  res.cookies.set(WORKSPACE_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  });

  return res;
}
