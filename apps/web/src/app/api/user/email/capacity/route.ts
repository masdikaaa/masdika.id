import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { getEmailClusterCapacity } from '@/lib/kumo-mail';

export async function GET() {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }

  const capacity = await getEmailClusterCapacity();
  return NextResponse.json({
    success: true,
    data: capacity,
  });
}
