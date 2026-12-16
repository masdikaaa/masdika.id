import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { normalizePermissions, normalizeResourceScopes } from '@/lib/iam';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ownerUserId = auth.userId!;
  const roles = await prisma.workspaceRole.findMany({
    where: { ownerUserId },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({
    success: true,
    data: roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description || '',
      permissions: normalizePermissions(r.permissions),
      resourceScopes: normalizeResourceScopes(r.resourceScopes),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ownerUserId = auth.userId!;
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

  const name = (body.name || '').trim();
  if (name.length < 2 || name.length > 48) {
    return NextResponse.json(
      { error: 'Role name must be between 2 and 48 characters' },
      { status: 400 }
    );
  }

  const description = (body.description || '').trim().slice(0, 200);
  const permissions = normalizePermissions(body.permissions);
  const resourceScopes = normalizeResourceScopes(body.resourceScopes);

  const existing = await prisma.workspaceRole.findUnique({
    where: { ownerUserId_name: { ownerUserId, name } },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json(
      { error: `Role "${name}" already exists` },
      { status: 409 }
    );
  }

  const created = await prisma.workspaceRole.create({
    data: {
      ownerUserId,
      name,
      description: description || null,
      permissions,
      resourceScopes,
    },
  });

  return NextResponse.json(
    {
      success: true,
      data: {
        id: created.id,
        name: created.name,
        description: created.description || '',
        permissions: normalizePermissions(created.permissions),
        resourceScopes: normalizeResourceScopes(created.resourceScopes),
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    },
    { status: 201 }
  );
}
