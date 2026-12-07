import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
import {
  calculateNatVpsPrice,
  getNatVpsBandwidthOptions,
  getActiveNatVpsOsTemplates,
  getNatVpsOsTemplate,
  NAT_VPS_PLANS,
} from '@/lib/nat-vps-plans';
import {
  allocateNatVpsNodePort,
  applyNatVpsDomainIngress,
  applyNatVpsPortForwardService,
  applyNatVpsResources,
  checkNatVpsCapacity,
  checkNatVpsDomainDnsAndSsl,
  deleteNatVpsDomainIngress,
  deleteNatVpsPortForwardService,
  deleteNatVpsResources,
  execNatVpsCommand,
  generateNatVpsPassword,
  getNatVpsClusterConfig,
  getNatVpsMetrics,
  getNatVpsPodStatus,
  scaleNatVpsDeployment,
} from '@/lib/k8s-nat-vps';

export const dynamic = 'force-dynamic';

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id } = await context.params;
    const vpsId = parseInt(id, 10);
    if (isNaN(vpsId)) return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });

    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      include: {
        portForwards: { orderBy: { createdAt: 'asc' } },
        domains: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    let plainPassword = vps.rootPassword;
    try {
      plainPassword = decryptDeterministic(vps.rootPassword) || vps.rootPassword;
    } catch {
      // leave as is
    }

    const [cfg, podLive, dbUser, commitment] = await Promise.all([
      getNatVpsClusterConfig().catch(() => null),
      vps.status === 'PROVISIONING' || vps.status === 'RUNNING'
        ? getNatVpsPodStatus(vps).catch(() => null)
        : Promise.resolve(null),
      prisma.user.findUnique({ where: { id: vps.userId }, select: { balance: true } }),
      getUserServicesCommitment(vps.userId).catch(() => null),
    ]);

    let resolvedStatus = vps.status;
    const msSinceUpdate = Date.now() - new Date(vps.updatedAt).getTime();
    if (vps.status === 'PROVISIONING' && podLive?.podReady && msSinceUpdate > 8000) {
      resolvedStatus = 'RUNNING';
      await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' } }).catch(() => {});
    }

    const expectedPublicIp = vps.publicIp || vps.host || cfg?.publicIp || '202.10.40.24';
    const [metrics, enrichedDomains] = await Promise.all([
      resolvedStatus === 'RUNNING' && podLive?.podReady
        ? getNatVpsMetrics(vps).catch(() => null)
        : Promise.resolve(null),
      Promise.all(
        (vps.domains || []).map(async (dom) => {
          const check = await checkNatVpsDomainDnsAndSsl(
            vps,
            { id: dom.id, domain: dom.domain, ingressName: dom.k8sIngress },
            expectedPublicIp
          ).catch(() => null);
          return {
            ...dom,
            ...(check || {
              dnsStatus: 'PENDING_DNS',
              dnsResolved: false,
              resolvedIp: null,
              sslReady: false,
              dnsMessage: `Point your A record for ${dom.domain} to ${expectedPublicIp}.`,
            }),
          };
        })
      ),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        ...vps,
        domains: enrichedDomains,
        maxPortForwards: Math.max(20, Number(vps.maxPortForwards || 20)),
        status: resolvedStatus,
        podReady: resolvedStatus === 'PROVISIONING' && msSinceUpdate <= 8000 ? false : Boolean(podLive?.podReady),
        buildStage: podLive?.buildStage || (resolvedStatus === 'RUNNING' ? 'ONLINE' : resolvedStatus),
        buildMessage: podLive?.buildMessage || '',
        rootPassword: plainPassword,
        sshCommand: `ssh root@${expectedPublicIp} -p ${vps.sshPort}`,
        defaultWebUrl: null,
        metrics,
        plans: NAT_VPS_PLANS,
        osTemplates: getActiveNatVpsOsTemplates(),
        maxBandwidthMbps: cfg?.maxBandwidthMbps || 300,
        bandwidthOptions: getNatVpsBandwidthOptions(cfg?.maxBandwidthMbps || 300),
        userBalance: dbUser?.balance ?? 0,
        servicesCommitment: commitment?.totalMonthly ?? 0,
      },
    });
  } catch (error: any) {
    console.error('[NAT VPS Detail GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id } = await context.params;
    const vpsId = parseInt(id, 10);
    if (isNaN(vpsId)) return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });

    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      include: { portForwards: true, domains: true },
    });

    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (vps.status === 'TERMINATED') {
      return NextResponse.json({ error: 'This NAT VPS has been terminated.' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const action = String(body.action || '');

    if (action === 'start' || action === 'stop' || action === 'restart') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json(
          { error: 'Service is suspended. Please top up your balance to reactivate.' },
          { status: 403 }
        );
      }
      if (action === 'start') {
        await scaleNatVpsDeployment(vps, 1);
        await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' } });
        return NextResponse.json({ success: true, message: 'NAT VPS container started.' });
      }
      if (action === 'stop') {
        await scaleNatVpsDeployment(vps, 0);
        await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'STOPPED' } });
        return NextResponse.json({ success: true, message: 'NAT VPS container stopped.' });
      }
      await applyNatVpsResources({ ...vps, status: 'RUNNING' });
      await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' } });
      return NextResponse.json({ success: true, message: 'NAT VPS container restarted.' });
    }

    if (action === 'reinstall') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot reinstall while suspended.' }, { status: 403 });
      }
      const tpl = getNatVpsOsTemplate(String(body.osTemplate || body.osId || vps.osTemplate));
      if (tpl.deprecated) {
        return NextResponse.json({ error: 'Selected OS template is deprecated and unavailable for reinstall.' }, { status: 400 });
      }
      const cleanReinstall = Boolean(body.cleanReinstall);
      let newPlain: string;
      if (typeof body.password === 'string' && body.password.length > 0) {
        if (body.password.length < 8 || body.password.length > 64 || /[\r\n\0]/.test(body.password)) {
          return NextResponse.json(
            { error: 'Password must be between 8 and 64 characters.' },
            { status: 400 }
          );
        }
        newPlain = body.password;
      } else {
        newPlain = generateNatVpsPassword(16);
      }
      const encryptedPwd = encryptDeterministic(newPlain);

      await applyNatVpsResources(
        {
          ...vps,
          osTemplate: tpl.id,
          rootPassword: encryptedPwd,
          status: 'RUNNING',
        },
        { cleanReinstall, resetRootfs: true }
      );

      await prisma.natVpsService.update({
        where: { id: vps.id },
        data: { osTemplate: tpl.id, rootPassword: encryptedPwd, status: 'PROVISIONING' },
      });

      return NextResponse.json({
        success: true,
        message: `OS reinstalled to ${tpl.label}${cleanReinstall ? ' (clean disk)' : ' (data preserved)'}.`,
      });
    }

    if (action === 'reset-password' || action === 'change-password') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot change password while suspended.' }, { status: 403 });
      }
      let newPlain: string;
      if (action === 'change-password') {
        const customPwd = typeof body.password === 'string' ? body.password : '';
        if (customPwd.length < 8 || customPwd.length > 64 || /[\r\n\0]/.test(customPwd)) {
          return NextResponse.json(
            { error: 'Password must be between 8 and 64 characters.' },
            { status: 400 }
          );
        }
        newPlain = customPwd;
      } else {
        newPlain = generateNatVpsPassword(16);
      }

      const encryptedPwd = encryptDeterministic(newPlain);
      await prisma.natVpsService.update({
        where: { id: vps.id },
        data: { rootPassword: encryptedPwd },
      });
      if (vps.status === 'RUNNING') {
        const chpasswdB64 = Buffer.from(`root:${newPlain}\n`, 'utf8').toString('base64');
        await execNatVpsCommand(
          vps,
          `printf '%s' '${chpasswdB64}' | base64 -d | chpasswd && passwd -u root >/dev/null 2>&1 || true`
        ).catch(() => {});
        await applyNatVpsResources({ ...vps, rootPassword: encryptedPwd }).catch(() => {});
      }
      return NextResponse.json({
        success: true,
        message: action === 'change-password' ? 'Root password updated successfully.' : 'Root password reset successfully.',
        rootPassword: newPlain,
      });
    }

    if (action === 'scale') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot upgrade while suspended.' }, { status: 403 });
      }
      const cfgScale = await getNatVpsClusterConfig();
      const currentBw = Number((vps as any).bandwidthMbps || 100);
      const targetPlanCode = String(body.planCode || body.planId || vps.planName).toUpperCase();
      if (!NAT_VPS_PLANS.some((p) => p.code === targetPlanCode)) {
        return NextResponse.json({ error: 'Invalid target plan selected.' }, { status: 400 });
      }
      const rawStorage = body.storageGb !== undefined ? Number(body.storageGb) : vps.storageGb;
      if (!Number.isFinite(rawStorage) || rawStorage < vps.storageGb || rawStorage > 2000) {
        return NextResponse.json({ error: 'Invalid target storage size.' }, { status: 400 });
      }
      const rawBw = body.bandwidthMbps !== undefined ? Number(body.bandwidthMbps) : currentBw;
      if (!Number.isFinite(rawBw) || rawBw < currentBw || rawBw > cfgScale.maxBandwidthMbps) {
        return NextResponse.json(
          { error: `Bandwidth upgrade must be between ${currentBw} Mbps and ${cfgScale.maxBandwidthMbps} Mbps.` },
          { status: 400 }
        );
      }
      const targetStorageGb = Math.ceil(Math.max(vps.storageGb, rawStorage));
      const { plan, monthlyPrice, hourlyRate, bandwidthMbps } = calculateNatVpsPrice(targetPlanCode, targetStorageGb, rawBw);
      if (plan.cpuShares < vps.cpuShares || plan.memoryMb < vps.memoryMb || targetStorageGb < vps.storageGb || bandwidthMbps < currentBw) {
        return NextResponse.json({ error: 'Spec downgrade is not supported on persistent NAT VPS.' }, { status: 400 });
      }
      if (plan.code === vps.planName && targetStorageGb === vps.storageGb && bandwidthMbps === currentBw) {
        return NextResponse.json(
          { error: 'Please select a higher tier, additional storage, or higher bandwidth to upgrade.' },
          { status: 400 }
        );
      }

      const deltaCpu = Math.max(0, plan.cpuShares - vps.cpuShares);
      const deltaRam = Math.max(0, plan.memoryMb - vps.memoryMb);
      const deltaDisk = Math.max(0, targetStorageGb - vps.storageGb);
      const cap = await checkNatVpsCapacity(deltaCpu, deltaRam, deltaDisk);
      if (!cap.available) {
        return NextResponse.json({ error: cap.reason || 'Cluster capacity full for upgrade.' }, { status: 503 });
      }

      await prisma.$transaction(async (tx) => {
        const [txUser, txCommitment] = await Promise.all([
          tx.user.findUnique({ where: { id: vps.userId }, select: { balance: true } }),
          getUserServicesCommitment(vps.userId, tx),
        ]);
        const txBal = txUser?.balance ?? 0;
        const txNewCommitment = Math.max(0, txCommitment.totalMonthly - vps.monthlyPrice + monthlyPrice);
        if (txBal < txNewCommitment) {
          throw new Error(`INSUFFICIENT_COMMITMENT:${txNewCommitment}`);
        }
        await tx.natVpsService.update({
          where: { id: vps.id },
          data: {
            planName: plan.code,
            cpuShares: plan.cpuShares,
            memoryMb: plan.memoryMb,
            storageGb: targetStorageGb,
            bandwidthMbps,
            maxPortForwards: plan.maxPortForwards,
            maxDomains: plan.maxDomains,
            monthlyPrice,
            hourlyRate,
            status: vps.status === 'STOPPED' ? 'STOPPED' : 'PROVISIONING',
          },
        });
      });

      try {
        await applyNatVpsResources({
          ...vps,
          cpuShares: plan.cpuShares,
          memoryMb: plan.memoryMb,
          storageGb: targetStorageGb,
          bandwidthMbps,
        });
      } catch (k8sScaleErr: any) {
        // Rollback DB specs to previous values if cluster apply fails
        await prisma.natVpsService.update({
          where: { id: vps.id },
          data: {
            planName: vps.planName,
            cpuShares: vps.cpuShares,
            memoryMb: vps.memoryMb,
            storageGb: vps.storageGb,
            bandwidthMbps: currentBw,
            maxPortForwards: vps.maxPortForwards,
            maxDomains: vps.maxDomains,
            monthlyPrice: vps.monthlyPrice,
            hourlyRate: vps.hourlyRate,
            status: vps.status,
          },
        }).catch(() => {});
        return NextResponse.json(
          { error: k8sScaleErr?.message || 'Failed to apply upgraded specs on cluster.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true, message: 'NAT VPS specs upgraded with zero data loss.' });
    }

    if (action === 'exec') {
      if (vps.status !== 'RUNNING') {
        return NextResponse.json({ error: 'NAT VPS must be RUNNING to execute commands.' }, { status: 400 });
      }
      const cmd = String(body.command || '').trim();
      if (!cmd) return NextResponse.json({ error: 'Command is required.' }, { status: 400 });
      const res = await execNatVpsCommand(vps, cmd);
      return NextResponse.json({ success: true, data: res });
    }

    if (action === 'add-port') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot modify port forwards while suspended.' }, { status: 403 });
      }
      const maxPortForwards = Math.max(20, Number(vps.maxPortForwards || 20));
      if (vps.portForwards.length >= maxPortForwards) {
        return NextResponse.json(
          { error: `Port forward quota reached (${maxPortForwards} max for your plan).` },
          { status: 400 }
        );
      }
      const internalPort = parseInt(String(body.internalPort || ''), 10);
      const protocol = String(body.protocol || 'TCP').toUpperCase() === 'UDP' ? 'UDP' : 'TCP';
      const label = String(body.label || `Port ${internalPort}`).trim().slice(0, 40);

      if (isNaN(internalPort) || internalPort < 1 || internalPort > 65535 || internalPort === 22) {
        return NextResponse.json(
          { error: 'Internal port must be between 1 and 65535 (excluding SSH port 22).' },
          { status: 400 }
        );
      }
      if (vps.portForwards.some((p) => p.internalPort === internalPort)) {
        return NextResponse.json({ error: `Internal port ${internalPort} is already forwarded.` }, { status: 409 });
      }

      const publicPort = await allocateNatVpsNodePort();
      const pf = await prisma.natVpsPortForward.create({
        data: { natVpsId: vps.id, label, protocol, publicPort, internalPort },
      });

      try {
        const svcName = await applyNatVpsPortForwardService(vps, pf);
        const updatedPf = await prisma.natVpsPortForward.update({
          where: { id: pf.id },
          data: { k8sService: svcName },
        });
        return NextResponse.json({ success: true, data: updatedPf });
      } catch (err: any) {
        await prisma.natVpsPortForward.delete({ where: { id: pf.id } }).catch(() => {});
        return NextResponse.json({ error: err?.message || 'Failed to apply port forward service.' }, { status: 500 });
      }
    }

    if (action === 'remove-port') {
      const pfId = parseInt(String(body.portForwardId || body.portId || ''), 10);
      const pf = vps.portForwards.find((p) => p.id === pfId);
      if (!pf) return NextResponse.json({ error: 'Port forward rule not found.' }, { status: 404 });
      if (pf.k8sService) {
        await deleteNatVpsPortForwardService(vps, pf.k8sService).catch(() => {});
      }
      await prisma.natVpsPortForward.delete({ where: { id: pf.id } });
      return NextResponse.json({ success: true, message: 'Port forward removed.' });
    }

    if (action === 'add-domain') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot add domains while suspended.' }, { status: 403 });
      }
      if (vps.domains.length >= vps.maxDomains) {
        return NextResponse.json(
          { error: `Domain quota reached (${vps.maxDomains} max for your plan).` },
          { status: 400 }
        );
      }
      const domain = String(body.domain || '').trim().toLowerCase();
      const targetPort = parseInt(String(body.targetPort || '80'), 10);

      if (
        !DOMAIN_REGEX.test(domain) ||
        domain.endsWith('.local') ||
        domain.endsWith('.internal') ||
        domain.endsWith('.localhost') ||
        domain.endsWith('.arpa') ||
        domain === 'masdika.id' ||
        domain.endsWith('.masdika.id') ||
        domain === 'masdikacloud.my.id' ||
        domain.endsWith('.masdikacloud.my.id') ||
        domain === 'masdika.com' ||
        domain.endsWith('.masdika.com')
      ) {
        return NextResponse.json({ error: 'Please enter a valid custom domain name (e.g. app.yourdomain.com).' }, { status: 400 });
      }
      if (isNaN(targetPort) || targetPort < 1 || targetPort > 65535) {
        return NextResponse.json({ error: 'Target port must be between 1 and 65535.' }, { status: 400 });
      }
      const existingDom = await prisma.natVpsDomain.findUnique({
        where: { domain },
        include: { natVps: { select: { id: true, status: true } } },
      });
      if (existingDom) {
        if (existingDom.natVps?.status === 'TERMINATED') {
          await prisma.natVpsDomain.delete({ where: { id: existingDom.id } }).catch(() => {});
        } else {
          return NextResponse.json({ error: 'This domain is already bound to a service.' }, { status: 409 });
        }
      }

      const dom = await prisma.natVpsDomain.create({
        data: { natVpsId: vps.id, domain, targetPort, isDefault: false, sslEnabled: true },
      });

      try {
        const { svcName, ingName } = await applyNatVpsDomainIngress(vps, dom);
        const updatedDom = await prisma.natVpsDomain.update({
          where: { id: dom.id },
          data: { k8sService: svcName, k8sIngress: ingName },
        });
        const cfgDom = await getNatVpsClusterConfig().catch(() => null);
        const expectedIp = vps.publicIp || vps.host || cfgDom?.publicIp || '202.10.40.24';
        const dnsCheck = await checkNatVpsDomainDnsAndSsl(
          vps,
          { id: updatedDom.id, domain: updatedDom.domain, ingressName: updatedDom.k8sIngress },
          expectedIp
        ).catch(() => null);
        return NextResponse.json({
          success: true,
          data: { ...updatedDom, ...(dnsCheck || {}) },
          dnsCheck,
        });
      } catch (err: any) {
        await prisma.natVpsDomain.delete({ where: { id: dom.id } }).catch(() => {});
        return NextResponse.json({ error: err?.message || 'Failed to create domain ingress.' }, { status: 500 });
      }
    }

    if (action === 'remove-domain') {
      const domId = parseInt(String(body.domainId || ''), 10);
      const dom = vps.domains.find((d) => d.id === domId);
      if (!dom) return NextResponse.json({ error: 'Domain route not found.' }, { status: 404 });
      if (dom.isDefault) {
        return NextResponse.json({ error: 'Default subdomain route cannot be deleted.' }, { status: 400 });
      }
      await deleteNatVpsDomainIngress(vps, dom.k8sService, dom.k8sIngress).catch(() => {});
      await prisma.natVpsDomain.delete({ where: { id: dom.id } });
      return NextResponse.json({ success: true, message: 'Domain route removed.' });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error: any) {
    if (typeof error?.message === 'string' && error.message.startsWith('INSUFFICIENT_COMMITMENT:')) {
      const reqBal = Number(error.message.split(':')[1] || 0);
      return NextResponse.json(
        { error: `Insufficient balance for upgrade. Required balance: Rp ${reqBal.toLocaleString('id-ID')}.` },
        { status: 402 }
      );
    }
    console.error('[NAT VPS Detail POST] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id } = await context.params;
    const vpsId = parseInt(id, 10);
    if (isNaN(vpsId)) return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });

    const vps = await prisma.natVpsService.findUnique({ where: { id: vpsId } });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    await deleteNatVpsResources(vps).catch((err) => console.error('[NAT VPS DELETE K8s]', err));
    await prisma.natVpsDomain.deleteMany({ where: { natVpsId: vps.id } }).catch(() => {});
    await prisma.natVpsPortForward.deleteMany({ where: { natVpsId: vps.id } }).catch(() => {});
    await prisma.natVpsService.update({
      where: { id: vps.id },
      data: { status: 'TERMINATED', terminationDate: new Date() },
    });
    const { settleServicePaygInvoices } = await import('@/lib/payg-invoice');
    await settleServicePaygInvoices(prisma, {
      userId: vps.userId,
      serviceIdField: 'natVpsServiceId',
      serviceId: vps.id,
      serviceName: vps.name,
      type: 'NAT_VPS',
    }).catch(() => {});

    return NextResponse.json({ success: true, message: 'NAT VPS terminated successfully.' });
  } catch (error: any) {
    console.error('[NAT VPS DELETE] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
