import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { normalizePermissions, normalizeResourceScopes } from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const roleId = Number(id);
  if (!Number.isInteger(roleId) || roleId <= 0) {
    return NextResponse.json({ error: 'Invalid role ID' }, { status: 400 });
  }

  const ownerUserId = auth.userId!;
  const existing = await prisma.workspaceRole.findFirst({
    where: { id: roleId, ownerUserId },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Role not found' }, { status: 404 });
  }

  let body: {
    name?: string;
    description?: string;
    permissions?: unknown;
    resourceScopes?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  if (name.length < 2 || name.length > 48) {
    return NextResponse.json(
      { error: 'Role name must be between 2 and 48 characters' },
      { status: 400 }
    );
  }

  const description =
    body.description !== undefined ? body.description.trim().slice(0, 200) : existing.description;
  const permissions =
    body.permissions !== undefined
      ? normalizePermissions(body.permissions)
      : normalizePermissions(existing.permissions);
  const resourceScopes =
    body.resourceScopes !== undefined
      ? normalizeResourceScopes(body.resourceScopes)
      : normalizeResourceScopes(existing.resourceScopes);

  const updated = await prisma.workspaceRole.update({
    where: { id: roleId },
    data: {
      name,
      description: description || null,
      permissions,
      resourceScopes,
    },
  });

  return NextResponse.json({
    success: true,
    data: {
      id: updated.id,
      name: updated.name,
      description: updated.description || '',
      permissions: normalizePermissions(updated.permissions),
      resourceScopes: normalizeResourceScopes(updated.resourceScopes),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const roleId = Number(id);
  if (!Number.isInteger(roleId) || roleId <= 0) {
    return NextResponse.json({ error: 'Invalid role ID' }, { status: 400 });
  }

  const existing = await prisma.workspaceRole.findFirst({
    where: { id: roleId, ownerUserId: auth.userId! },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Role not found' }, { status: 404 });
  }

  await prisma.workspaceRole.delete({ where: { id: roleId } });
  return NextResponse.json({ success: true });
}
