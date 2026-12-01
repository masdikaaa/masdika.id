import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { detectSafeRasterImageType, readWhatsAppBannerFromRustFS } from '@/lib/rustfs';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const authResult = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
  if (authResult.error) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const user = authResult.user!;
  const { id } = await props.params;
  const serviceId = Number(id);
  if (!Number.isFinite(serviceId)) {
    return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
  }

  const service = await prisma.whatsAppService.findFirst({
    where: { id: serviceId, userId: user.id },
    select: { defaultBannerUrl: true },
  });
  if (!service || !service.defaultBannerUrl) {
    return NextResponse.json({ error: 'Banner not found' }, { status: 404 });
  }

  if (!service.defaultBannerUrl.startsWith('rustfs://')) {
    return NextResponse.redirect(service.defaultBannerUrl);
  }

  const key = service.defaultBannerUrl.replace(/^rustfs:\/\//, '');
  if (!key.startsWith(`wa-banners/svc-${serviceId}/`) || key.includes('..')) {
    return NextResponse.json({ error: 'Invalid banner key' }, { status: 403 });
  }

  const file = await readWhatsAppBannerFromRustFS(key);
  if (!file) {
    return NextResponse.json({ error: 'Banner object not found in RustFS' }, { status: 404 });
  }

  const detected = detectSafeRasterImageType(file.buffer);
  if (!detected) {
    return NextResponse.json({ error: 'Invalid image content' }, { status: 400 });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    status: 200,
    headers: {
      'Content-Type': detected.mime,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=300',
    },
  });
}
