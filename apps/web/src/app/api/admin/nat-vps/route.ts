import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import {
  applyNatVpsResources,
  checkNatVpsCapacity,
  deleteNatVpsResources,
  scaleNatVpsDeployment,
} from '@/lib/k8s-nat-vps';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const [services, capacity] = await Promise.all([
      prisma.natVpsService.findMany({
        where: { status: { not: 'TERMINATED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true, email: true } },
          portForwards: { select: { id: true, publicPort: true, internalPort: true, protocol: true } },
          domains: { select: { id: true, domain: true, targetPort: true, isDefault: true } },
        },
      }),
      checkNatVpsCapacity(0, 0, 0).catch(() => null),
    ]);

    const safe = services.map(({ rootPassword: _p, user, ...rest }) => ({
      ...rest,
      customerName: user?.name ? decryptDeterministic(user.name) || user.name : 'Customer',
      customerEmail: user?.email ? decryptDeterministic(user.email) || user.email : '-',
    }));

    return NextResponse.json({ success: true, data: safe, capacity });
  } catch (error: any) {
    console.error('[Admin NAT VPS GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 });
    }

    const id = parseInt(String(body.id || ''), 10);
    const action = String(body.action || '');
    if (isNaN(id)) return NextResponse.json({ error: 'Invalid NAT VPS ID.' }, { status: 400 });

    const vps = await prisma.natVpsService.findUnique({
      where: { id },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found.' }, { status: 404 });

    const customerEmail = vps.user?.email ? decryptDeterministic(vps.user.email) || vps.user.email : '';
    const customerName = vps.user?.name ? decryptDeterministic(vps.user.name) || vps.user.name : 'Customer';

    if (action === 'start') {
      await scaleNatVpsDeployment(vps, 1);
      await prisma.natVpsService.update({ where: { id }, data: { status: 'RUNNING' } });
      return NextResponse.json({ success: true, message: 'NAT VPS started.' });
    }
    if (action === 'stop') {
      await scaleNatVpsDeployment(vps, 0);
      await prisma.natVpsService.update({ where: { id }, data: { status: 'STOPPED' } });
      return NextResponse.json({ success: true, message: 'NAT VPS stopped.' });
    }
    if (action === 'restart') {
      await applyNatVpsResources({ ...vps, status: 'RUNNING' });
      await prisma.natVpsService.update({ where: { id }, data: { status: 'RUNNING' } });
      return NextResponse.json({ success: true, message: 'NAT VPS restarted.' });
    }
    if (action === 'suspend') {
      await scaleNatVpsDeployment(vps, 0).catch(() => {});
      const termDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
      await prisma.natVpsService.update({
        where: { id },
        data: {
          status: 'SUSPENDED',
          suspendReason: String(body.reason || 'Suspended by Administrator'),
          terminationDate: termDate,
        },
      });
      if (customerEmail) {
        const { sendVpsSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('@/lib/email');
        await sendVpsSuspendedGracePeriodEmail({
          email: customerEmail,
          userName: customerName,
          vpsHostname: vps.name,
          terminationDate: termDate,
          hourlyRate: vps.hourlyRate,
          reason: String(body.reason || 'Suspended by Administrator'),
        }).catch(() => {});
        await sendAdminServiceSuspendedEmail(customerName, customerEmail, vps.name, 'NAT VPS').catch(() => {});
      }
      return NextResponse.json({ success: true, message: 'NAT VPS suspended with 3-day grace period.' });
    }
    if (action === 'unsuspend') {
      await scaleNatVpsDeployment(vps, 1);
      await prisma.natVpsService.update({
        where: { id },
        data: { status: 'RUNNING', suspendReason: null, terminationDate: null },
      });
      if (customerEmail) {
        const { sendReactivatedEmail, sendAdminServiceReactivatedEmail } = await import('@/lib/email');
        await sendReactivatedEmail(customerEmail, customerName, vps.name, vps.planName).catch(() => {});
        await sendAdminServiceReactivatedEmail(customerName, customerEmail, vps.name, 'NAT VPS').catch(() => {});
      }
      return NextResponse.json({ success: true, message: 'NAT VPS reactivated.' });
    }
    if (action === 'delete') {
      await deleteNatVpsResources(vps).catch(() => {});
      await prisma.natVpsService.delete({ where: { id } });
      return NextResponse.json({ success: true, message: 'NAT VPS deleted permanently.' });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error: any) {
    console.error('[Admin NAT VPS POST] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
