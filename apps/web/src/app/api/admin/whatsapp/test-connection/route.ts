import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { getWaGatewayHealth, getWaGatewayRuntimeConfig } from '@/lib/wa-gateway';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';

export async function POST(req: NextRequest) {
  const authResult = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });

  const body = await req.json().catch(() => ({}));
  const cfg = await getWaGatewayRuntimeConfig();

  const apiUrl = String(body?.apiUrl || cfg.apiUrl || '').trim().replace(/\/+$/, '');
  const rawSecret = String(body?.apiSecret || '').trim();
  const apiSecret = rawSecret && rawSecret !== '••••••••' ? rawSecret : cfg.apiSecret;

  if (!apiUrl) {
    return NextResponse.json({ error: 'WA Gateway URL is required' }, { status: 400 });
  }

  try {
    await validateClusterOrStorageEndpoint(apiUrl, 'WhatsApp Gateway URL');
    const started = Date.now();
    const health = await getWaGatewayHealth(apiUrl, apiSecret);
    const latencyMs = Date.now() - started;
    return NextResponse.json({
      success: true,
      message: `Connected to whatsmeow engine (${health.totalSessions ?? 0} sessions, ${health.connectedSessions ?? 0} online)`,
      latencyMs,
      health,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to connect to WhatsApp Gateway' },
      { status: 502 }
    );
  }
}
