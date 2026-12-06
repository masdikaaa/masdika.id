import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { testNatVpsClusterConnection } from '@/lib/k8s-nat-vps';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await req.json().catch(() => ({}));
    const result = await testNatVpsClusterConnection({
      authMode: body.authMode,
      apiServer: body.apiServer,
      kubeconfig: body.kubeconfig,
      serviceToken: body.serviceToken,
      skipTlsVerify: body.skipTlsVerify,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || 'Connection test failed' },
      { status: 500 }
    );
  }
}
