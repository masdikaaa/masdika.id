import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { sendNatVpsProvisionedEmail } from '@/lib/email';
import { getUserServicesCommitment } from '@/lib/billing-commitment';
import { getClientIp } from '@/lib/get-ip';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  calculateNatVpsPrice,
  getNatVpsBandwidthOptions,
  getActiveNatVpsOsTemplates,
  getNatVpsOsTemplate,
  getNextNatVpsUpgradePlan,
  resolveNatVpsTransitionStage,
} from '@/lib/nat-vps-plans';
import { getDynamicNatVpsPlans } from '@/lib/nat-vps-plans-server';
import {
  getNatVpsResourceAlertPref,
  isResourceExhaustionSuspension,
  NAT_VPS_DEFAULT_WARN_COOLDOWN_HOURS,
  NAT_VPS_MAX_WARN_COOLDOWN_HOURS,
  NAT_VPS_MAX_WARN_THRESHOLD,
  NAT_VPS_MIN_WARN_COOLDOWN_HOURS,
  NAT_VPS_MIN_WARN_THRESHOLD,
  setNatVpsResourceAlertPref,
} from '@/lib/nat-vps-abuse';
import {
  allocateNatVpsNodePortTx,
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
  generateNatVpsSshKeyPair,
  getNatVpsClusterConfig,
  getNatVpsLiveClusterCapacity,
  getNatVpsMetrics,
  getNatVpsPodStatus,
  getNatVpsUsedK8sNodePorts,
  NAT_VPS_GLOBAL_LOCK_KEY,
  parseAndValidateSshPublicKey,
  releaseNatVpsNodePortReservation,
  scaleNatVpsDeployment,
  syncNatVpsPasswordAuth,
  syncNatVpsSshKeys,
} from '@/lib/k8s-nat-vps';
import { recordNatVpsLog } from '@/lib/nat-vps-log';

export const dynamic = 'force-dynamic';

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const SERVER_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,46}[a-zA-Z0-9]$/;

export async function GET(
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

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      include: {
        portForwards: { orderBy: { createdAt: 'asc' } },
        domains: { orderBy: { createdAt: 'asc' } },
        sshKeys: { orderBy: { createdAt: 'desc' } },
        firewallRules: { orderBy: [{ direction: 'asc' }, { id: 'asc' }] },
        logs: {
          where: { createdAt: { gte: thirtyDaysAgo } },
          orderBy: { createdAt: 'desc' },
          take: 200,
        },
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

    const [cfg, capacity, podLive, dbUser, commitment, dynamicPlans, resourceAlertConfig] = await Promise.all([
      getNatVpsClusterConfig().catch(() => null),
      checkNatVpsCapacity(0, 0, 0).catch(() => null),
      vps.status === 'PROVISIONING' || vps.status === 'RUNNING'
        ? getNatVpsPodStatus(vps).catch(() => null)
        : Promise.resolve(null),
      prisma.user.findUnique({ where: { id: vps.userId }, select: { balance: true } }),
      getUserServicesCommitment(vps.userId).catch(() => null),
      getDynamicNatVpsPlans(),
      getNatVpsResourceAlertPref(vps.id).catch(() => ({
        enabled: false,
        thresholdPercent: 85,
        cooldownHours: NAT_VPS_DEFAULT_WARN_COOLDOWN_HOURS,
      })),
    ]);

    let resolvedStatus = vps.status;
    const msSinceUpdate = Date.now() - new Date(vps.updatedAt).getTime();
    if (vps.status === 'PROVISIONING' && podLive?.podReady && msSinceUpdate > 8000) {
      resolvedStatus = 'RUNNING';
      await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' } }).catch(() => { });
    }

    const isMonitoringPoll = req.nextUrl.searchParams.get('monitoring') === '1';
    const expectedPublicIp = vps.publicIp || vps.host || cfg?.publicIp || '';
    const [metrics, enrichedDomains] = await Promise.all([
      resolvedStatus === 'RUNNING' && podLive?.podReady
        ? getNatVpsMetrics(vps, { sampleWindowMs: isMonitoringPoll ? 500 : 0 }).catch(() => null)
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

    const resolvedPodReady = resolvedStatus === 'PROVISIONING' && msSinceUpdate <= 8000 ? false : Boolean(podLive?.podReady);
    const transitionStage = resolveNatVpsTransitionStage(
      resolvedStatus,
      resolvedPodReady,
      vps.logs?.[0]?.action
    );

    return NextResponse.json({
      success: true,
      data: {
        ...vps,
        domains: enrichedDomains,
        maxPortForwards: Math.max(20, Number(vps.maxPortForwards || 20)),
        status: resolvedStatus,
        podReady: resolvedPodReady,
        transitionStage,
        buildStage: podLive?.buildStage || (resolvedStatus === 'RUNNING' ? 'ONLINE' : resolvedStatus),
        buildMessage: podLive?.buildMessage || '',
        rootPassword: plainPassword,
        sshCommand: `ssh root@${expectedPublicIp} -p ${vps.sshPort}`,
        defaultWebUrl: null,
        metrics,
        plans: dynamicPlans,
        capacity,
        recommendedUpgradePlan: getNextNatVpsUpgradePlan(vps.planName, vps.cpuShares, vps.memoryMb, dynamicPlans),
        isResourceSuspended: vps.status === 'SUSPENDED' && isResourceExhaustionSuspension(vps.suspendReason),
        resourceAlertConfig,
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
    if (isNaN(vpsId) || vpsId <= 0) return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });

    const clientIp = getClientIp(req);
    if (!(await checkRateLimit('NAT_VPS_ACTION', `${user.id}:${vpsId}:${clientIp}`, 20, 30))) {
      return NextResponse.json({ error: 'Too many requests. Please wait a moment before trying again.' }, { status: 429 });
    }

    const accountUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { isSuspended: true, suspendReason: true },
    });
    if (!accountUser || (user.role !== 'ADMIN' && accountUser.isSuspended)) {
      return NextResponse.json(
        { error: accountUser?.suspendReason || 'Your account is currently suspended.' },
        { status: 403 }
      );
    }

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
    const actorRole: 'USER' | 'ADMIN' = user.role === 'ADMIN' && vps.userId !== user.id ? 'ADMIN' : 'USER';
    const getSshKeyStrings = async () => {
      const rows = await prisma.natVpsSshKey.findMany({
        where: { natVpsId: vps.id },
        orderBy: { createdAt: 'asc' },
        select: { publicKey: true },
      });
      return rows.map((r) => r.publicKey);
    };

    if (action === 'update-resource-alert') {
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : false;
      const rawThreshold = Number(body.thresholdPercent);
      const rawCooldown =
        body.cooldownHours !== undefined ? Number(body.cooldownHours) : NAT_VPS_DEFAULT_WARN_COOLDOWN_HOURS;
      if (
        !Number.isFinite(rawThreshold) ||
        !Number.isInteger(rawThreshold) ||
        rawThreshold < NAT_VPS_MIN_WARN_THRESHOLD ||
        rawThreshold > NAT_VPS_MAX_WARN_THRESHOLD
      ) {
        return NextResponse.json(
          {
            error: `Alert threshold must be a whole number between ${NAT_VPS_MIN_WARN_THRESHOLD}% and ${NAT_VPS_MAX_WARN_THRESHOLD}% (99% triggers auto-suspension).`,
          },
          { status: 400 }
        );
      }
      if (
        !Number.isFinite(rawCooldown) ||
        !Number.isInteger(rawCooldown) ||
        rawCooldown < NAT_VPS_MIN_WARN_COOLDOWN_HOURS ||
        rawCooldown > NAT_VPS_MAX_WARN_COOLDOWN_HOURS
      ) {
        return NextResponse.json(
          {
            error: `Cooldown must be a whole number between ${NAT_VPS_MIN_WARN_COOLDOWN_HOURS} and ${NAT_VPS_MAX_WARN_COOLDOWN_HOURS} hours.`,
          },
          { status: 400 }
        );
      }

      const updatedConfig = await setNatVpsResourceAlertPref(vps.id, {
        enabled,
        thresholdPercent: rawThreshold,
        cooldownHours: rawCooldown,
      });
      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'RESOURCE_ALERT_CONFIG',
        actor: actorRole,
        detail: updatedConfig.enabled
          ? `Enabled high-resource email alerts at >= ${updatedConfig.thresholdPercent}% CPU/RAM (cooldown: ${updatedConfig.cooldownHours}h).`
          : `Disabled high-resource email alerts (threshold: ${updatedConfig.thresholdPercent}%, cooldown: ${updatedConfig.cooldownHours}h).`,
      });
      return NextResponse.json({
        success: true,
        data: updatedConfig,
        message: updatedConfig.enabled
          ? `Resource alert emails enabled at >= ${updatedConfig.thresholdPercent}% CPU/RAM (cooldown: ${updatedConfig.cooldownHours}h).`
          : 'Resource alert emails disabled for this NAT VPS.',
      });
    }

    if (action === 'start' || action === 'stop' || action === 'restart') {
      if (vps.status === 'SUSPENDED') {
        if (isResourceExhaustionSuspension(vps.suspendReason)) {
          return NextResponse.json(
            {
              error:
                'Suspended due to resource limits (CPU >= 99% or RAM >= 99%). Please upgrade to a higher NAT VPS plan to reactivate.',
            },
            { status: 403 }
          );
        }
        return NextResponse.json(
          { error: 'Service is suspended. Please top up your balance to reactivate.' },
          { status: 403 }
        );
      }
      if (vps.status === 'PROVISIONING') {
        return NextResponse.json(
          { error: 'Container is currently building or reinstalling. Please wait until it finishes.' },
          { status: 409 }
        );
      }
      if (action === 'start') {
        await scaleNatVpsDeployment(vps, 1);
        await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' } });
        await recordNatVpsLog({ natVpsId: vps.id, action: 'START', actor: actorRole, detail: 'Container started (1 replica).' });
        return NextResponse.json({ success: true, message: 'NAT VPS container started.' });
      }
      if (action === 'stop') {
        await scaleNatVpsDeployment(vps, 0);
        await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'STOPPED' } });
        await recordNatVpsLog({ natVpsId: vps.id, action: 'STOP', actor: actorRole, detail: 'Container stopped (0 replicas).' });
        return NextResponse.json({ success: true, message: 'NAT VPS container stopped.' });
      }
      const sshKeys = await getSshKeyStrings();
      await applyNatVpsResources({ ...vps, status: 'RUNNING' }, { sshKeys });
      await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' } });
      await recordNatVpsLog({ natVpsId: vps.id, action: 'RESTART', actor: actorRole, detail: 'Container restarted.' });
      return NextResponse.json({ success: true, message: 'NAT VPS container restarted.' });
    }

    if (action === 'reinstall') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot reinstall while suspended.' }, { status: 403 });
      }
      if (vps.status === 'PROVISIONING') {
        const liveReinstallCheck = await getNatVpsPodStatus(vps).catch(() => null);
        if (String(liveReinstallCheck?.buildStage || '').toUpperCase() !== 'ERROR') {
          return NextResponse.json(
            { error: 'Container is already building or reinstalling. Please wait until it finishes.' },
            { status: 409 }
          );
        }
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

      const sshKeys = await getSshKeyStrings();
      await applyNatVpsResources(
        {
          ...vps,
          osTemplate: tpl.id,
          rootPassword: encryptedPwd,
          status: 'RUNNING',
        },
        { cleanReinstall, resetRootfs: true, sshKeys }
      );

      await prisma.natVpsService.update({
        where: { id: vps.id },
        data: { osTemplate: tpl.id, rootPassword: encryptedPwd, status: 'PROVISIONING' },
      });
      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'REINSTALL',
        actor: actorRole,
        detail: `OS reinstalled to ${tpl.label}${cleanReinstall ? ' (clean disk)' : ' (data preserved)'}.`,
      });

      const owner = await prisma.user.findUnique({
        where: { id: vps.userId },
        select: { email: true, name: true },
      }).catch(() => null);
      const ownerEmail = owner?.email ? decryptDeterministic(owner.email) || owner.email : user.email;
      const ownerName = owner?.name ? decryptDeterministic(owner.name) || owner.name : user.name;
      if (ownerEmail) {
        const cfgReinstall = await getNatVpsClusterConfig().catch(() => null);
        sendNatVpsProvisionedEmail({
          toEmail: ownerEmail,
          customerName: ownerName || 'Customer',
          vpsId: vps.id,
          name: vps.name,
          hostname: vps.hostname,
          osLabel: tpl.label,
          planName: `${vps.planName} (${vps.cpuShares} vCPU / ${vps.memoryMb} MB / ${vps.storageGb} GB HDD)`,
          publicIp: vps.publicIp || vps.host || cfgReinstall?.publicIp || '',
          sshPort: vps.sshPort,
          rootPassword: newPlain,
          username: 'root',
          isReinstall: true,
        }).catch(() => { });
      }

      return NextResponse.json({
        success: true,
        message: `OS reinstalled to ${tpl.label}${cleanReinstall ? ' (clean disk)' : ' (data preserved)'}.`,
      });
    }

    if (action === 'reset-password' || action === 'change-password') {
      if (vps.status === 'SUSPENDED') {
        return NextResponse.json({ error: 'Cannot change password while suspended.' }, { status: 403 });
      }
      if (vps.status === 'PROVISIONING') {
        return NextResponse.json(
          { error: 'Container is currently building or reinstalling. Please wait until it finishes.' },
          { status: 409 }
        );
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
        ).catch(() => { });
        const sshKeys = await getSshKeyStrings();
        await applyNatVpsResources({ ...vps, rootPassword: encryptedPwd }, { sshKeys }).catch(() => { });
      }
      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'PASSWORD_CHANGE',
        actor: actorRole,
        detail: action === 'change-password' ? 'Root password updated.' : 'Root password reset.',
      });
      return NextResponse.json({
        success: true,
        message: action === 'change-password' ? 'Root password updated successfully.' : 'Root password reset successfully.',
        rootPassword: newPlain,
      });
    }

    if (action === 'scale') {
      const wasResourceSuspended =
        vps.status === 'SUSPENDED' && isResourceExhaustionSuspension(vps.suspendReason);
      if (vps.status === 'SUSPENDED' && !wasResourceSuspended) {
        return NextResponse.json(
          { error: 'Cannot upgrade while suspended for billing or admin lock. Please resolve the suspension first.' },
          { status: 403 }
        );
      }
      if (vps.status === 'PROVISIONING') {
        return NextResponse.json(
          { error: 'Container is currently building or reinstalling. Please wait until it finishes.' },
          { status: 409 }
        );
      }
      const cfgScale = await getNatVpsClusterConfig();
      const dynamicPlans = await getDynamicNatVpsPlans();
      const currentBw = Number((vps as any).bandwidthMbps || 100);
      const targetPlanCode = String(body.planCode || body.planId || vps.planName).toUpperCase();
      if (!dynamicPlans.some((p) => p.code === targetPlanCode)) {
        return NextResponse.json({ error: 'Invalid target plan selected.' }, { status: 400 });
      }
      const rawStorage = body.storageGb !== undefined ? Number(body.storageGb) : vps.storageGb;
      if (!Number.isFinite(rawStorage) || rawStorage < vps.storageGb || rawStorage > 100_000) {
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
      if (!Number.isSafeInteger(targetStorageGb) || targetStorageGb > 100_000) {
        return NextResponse.json({ error: 'Invalid target storage size.' }, { status: 400 });
      }
      const { plan, monthlyPrice, hourlyRate, bandwidthMbps } = calculateNatVpsPrice(targetPlanCode, targetStorageGb, rawBw, dynamicPlans);
      if (plan.cpuShares < vps.cpuShares || plan.memoryMb < vps.memoryMb || targetStorageGb < vps.storageGb || bandwidthMbps < currentBw) {
        return NextResponse.json({ error: 'Spec downgrade is not supported on persistent NAT VPS.' }, { status: 400 });
      }
      if (
        wasResourceSuspended &&
        plan.cpuShares <= vps.cpuShares &&
        plan.memoryMb <= vps.memoryMb
      ) {
        const nextTier = getNextNatVpsUpgradePlan(vps.planName, vps.cpuShares, vps.memoryMb, dynamicPlans);
        return NextResponse.json(
          {
            error: nextTier
              ? `Your container was suspended due to full CPU/RAM. Please select a higher compute tier (recommended: ${nextTier.name} — ${nextTier.cpuShares} vCPU / ${nextTier.memoryMb} MB RAM) to reactivate.`
              : 'Container is on the highest NAT VPS tier. Please contact support to migrate to Cloud VPS (KVM).',
          },
          { status: 400 }
        );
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
      const liveCapScale = cfgScale.autoCapacity
        ? await getNatVpsLiveClusterCapacity().catch(() => null)
        : null;
      const cap = await checkNatVpsCapacity(deltaCpu, deltaRam, deltaDisk, {
        clusterConfig: cfgScale,
        liveCapacity: liveCapScale,
        instanceSlotsRequested: 0,
      });
      if (!cap.available) {
        return NextResponse.json({ error: cap.reason || 'Cluster capacity full for upgrade.' }, { status: 503 });
      }

      const scaleTxResult = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${NAT_VPS_GLOBAL_LOCK_KEY})`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${vps.userId})`;

          // Re-read authoritative state inside lock to defeat concurrent downgrade/race tampering
          const freshVps = await tx.natVpsService.findUnique({ where: { id: vps.id } });
          if (!freshVps || freshVps.status === 'TERMINATED') {
            throw new Error('NOT_FOUND');
          }
          if (freshVps.status === 'PROVISIONING') {
            throw new Error('PROVISIONING_CONFLICT');
          }
          const freshResourceSuspended =
            freshVps.status === 'SUSPENDED' && isResourceExhaustionSuspension(freshVps.suspendReason);
          if (freshVps.status === 'SUSPENDED' && !freshResourceSuspended) {
            throw new Error('UPGRADE_SUSPENDED');
          }
          const freshBw = Number((freshVps as any).bandwidthMbps || 100);
          if (
            plan.cpuShares < freshVps.cpuShares ||
            plan.memoryMb < freshVps.memoryMb ||
            targetStorageGb < freshVps.storageGb ||
            bandwidthMbps < freshBw
          ) {
            throw new Error('INVALID_DOWNGRADE');
          }
          if (
            plan.code === freshVps.planName &&
            targetStorageGb === freshVps.storageGb &&
            bandwidthMbps === freshBw
          ) {
            throw new Error('IDENTICAL_SPEC');
          }

          const txDeltaCpu = Math.max(0, plan.cpuShares - freshVps.cpuShares);
          const txDeltaRam = Math.max(0, plan.memoryMb - freshVps.memoryMb);
          const txDeltaDisk = Math.max(0, targetStorageGb - freshVps.storageGb);
          const txCap = await checkNatVpsCapacity(txDeltaCpu, txDeltaRam, txDeltaDisk, {
            tx,
            clusterConfig: cfgScale,
            liveCapacity: liveCapScale,
            instanceSlotsRequested: 0,
          });
          if (!txCap.available) {
            throw new Error(`CLUSTER_CAPACITY_FULL:${txCap.reason || 'Cluster capacity full for upgrade.'}`);
          }

          const [txUser, txCommitment] = await Promise.all([
            tx.user.findUnique({ where: { id: freshVps.userId }, select: { balance: true, isSuspended: true } }),
            getUserServicesCommitment(freshVps.userId, tx),
          ]);
          if (!txUser || txUser.isSuspended) {
            throw new Error('USER_SUSPENDED');
          }
          const txBal = txUser.balance ?? 0;
          const txNewCommitment = Math.max(0, txCommitment.totalMonthly - freshVps.monthlyPrice + monthlyPrice);

          let monthlyUpgradeCharge = 0;
          let upgradeInvoiceId: number | null = null;
          if (freshVps.billingMode === 'MONTHLY' && monthlyPrice > freshVps.monthlyPrice) {
            const fullDiff = monthlyPrice - freshVps.monthlyPrice;
            const remainingMs = freshVps.terminationDate
              ? Math.max(0, new Date(freshVps.terminationDate).getTime() - Date.now())
              : 30 * 24 * 60 * 60 * 1000;
            const cycleRatio = Math.min(1, Math.max(0.05, remainingMs / (30 * 24 * 60 * 60 * 1000)));
            monthlyUpgradeCharge = Math.max(1, Math.round(fullDiff * cycleRatio));
            const requiredForMonthly = Math.max(txNewCommitment, monthlyUpgradeCharge);
            if (txBal < requiredForMonthly) {
              throw new Error(`INSUFFICIENT_COMMITMENT:${requiredForMonthly}`);
            }
            const deducted = await tx.user.updateMany({
              where: { id: freshVps.userId, isSuspended: false, balance: { gte: requiredForMonthly } },
              data: { balance: { decrement: monthlyUpgradeCharge } },
            });
            if (deducted.count !== 1) {
              throw new Error(`INSUFFICIENT_COMMITMENT:${requiredForMonthly}`);
            }
            const invNo = `INV-UPG-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
            const inv = await tx.invoice.create({
              data: {
                invoiceNumber: invNo,
                userId: freshVps.userId,
                natVpsServiceId: freshVps.id,
                amount: monthlyUpgradeCharge,
                status: 'PAID',
                paymentMethod: 'Account Balance',
                merchantOrderId: invNo,
                type: 'NAT_VPS',
                paidAt: new Date(),
                reference: 'MONTHLY_UPGRADE',
                details: JSON.stringify({
                  natVpsServiceId: freshVps.id,
                  name: freshVps.name,
                  previousPlan: freshVps.planName,
                  planName: plan.code,
                  storageGb: targetStorageGb,
                  bandwidthMbps,
                  billingMode: 'MONTHLY',
                }),
              },
            });
            upgradeInvoiceId = inv.id;
          } else if (txBal < txNewCommitment) {
            throw new Error(`INSUFFICIENT_COMMITMENT:${txNewCommitment}`);
          }

          await tx.natVpsService.update({
            where: { id: freshVps.id },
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
              ...(freshResourceSuspended ? { suspendReason: null, terminationDate: null } : {}),
              status: freshVps.status === 'STOPPED' ? 'STOPPED' : 'PROVISIONING',
            },
          });

          return {
            previousVps: freshVps,
            monthlyUpgradeCharge,
            upgradeInvoiceId,
            freshResourceSuspended,
          };
        },
        { maxWait: 20000, timeout: 20000 }
      );

      try {
        const sshKeys = await getSshKeyStrings();
        await applyNatVpsResources(
          {
            ...scaleTxResult.previousVps,
            cpuShares: plan.cpuShares,
            memoryMb: plan.memoryMb,
            storageGb: targetStorageGb,
            bandwidthMbps,
            status: scaleTxResult.freshResourceSuspended ? 'RUNNING' : scaleTxResult.previousVps.status,
          },
          { sshKeys }
        );
      } catch (k8sScaleErr: any) {
        // Rollback DB specs & any charged monthly upgrade fee if cluster apply fails
        await prisma.$transaction(async (rbTx) => {
          const prev = scaleTxResult.previousVps;
          await rbTx.natVpsService.update({
            where: { id: prev.id },
            data: {
              planName: prev.planName,
              cpuShares: prev.cpuShares,
              memoryMb: prev.memoryMb,
              storageGb: prev.storageGb,
              bandwidthMbps: Number((prev as any).bandwidthMbps || 100),
              maxPortForwards: prev.maxPortForwards,
              maxDomains: prev.maxDomains,
              monthlyPrice: prev.monthlyPrice,
              hourlyRate: prev.hourlyRate,
              suspendReason: prev.suspendReason,
              terminationDate: prev.terminationDate,
              status: prev.status,
            },
          });
          if (scaleTxResult.monthlyUpgradeCharge > 0) {
            await rbTx.user.update({
              where: { id: prev.userId },
              data: { balance: { increment: scaleTxResult.monthlyUpgradeCharge } },
            });
          }
          if (scaleTxResult.upgradeInvoiceId) {
            await rbTx.invoice.update({
              where: { id: scaleTxResult.upgradeInvoiceId },
              data: { status: 'CANCELLED', reference: 'UPGRADE_ROLLBACK' },
            });
          }
        }).catch(() => { });
        return NextResponse.json(
          { error: k8sScaleErr?.message || 'Failed to apply upgraded specs on cluster.' },
          { status: 500 }
        );
      }

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'SCALE',
        actor: actorRole,
        detail: `${wasResourceSuspended ? 'Upgraded & reactivated from resource-limit suspend to' : 'Upgraded spec to'} ${plan.name} (${plan.cpuShares} vCPU / ${plan.memoryMb} MB / ${targetStorageGb} GB / ${bandwidthMbps} Mbps).`,
      });
      if (wasResourceSuspended) {
        const owner = await prisma.user.findUnique({
          where: { id: vps.userId },
          select: { email: true, name: true },
        }).catch(() => null);
        const ownerEmail = owner?.email ? decryptDeterministic(owner.email) || owner.email : user.email;
        const ownerName = owner?.name ? decryptDeterministic(owner.name) || owner.name : user.name;
        if (ownerEmail) {
          const { sendReactivatedEmail, sendAdminServiceReactivatedEmail } = await import('@/lib/email');
          sendReactivatedEmail(ownerEmail, ownerName || 'Customer', vps.name, `${plan.name} (NAT VPS)`).catch(() => { });
          sendAdminServiceReactivatedEmail(ownerName || 'Customer', ownerEmail, vps.name, 'NAT VPS').catch(() => { });
        }
      }
      return NextResponse.json({
        success: true,
        message: wasResourceSuspended
          ? 'NAT VPS upgraded & reactivated with zero data loss.'
          : 'NAT VPS specs upgraded with zero data loss.',
      });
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
      const internalPort = parseInt(String(body.internalPort || ''), 10);
      const protocol = String(body.protocol || 'TCP').toUpperCase() === 'UDP' ? 'UDP' : 'TCP';
      const label = String(body.label || `Port ${internalPort}`).trim().slice(0, 40);

      if (isNaN(internalPort) || internalPort < 1 || internalPort > 65535 || internalPort === 22) {
        return NextResponse.json(
          { error: 'Internal port must be between 1 and 65535 (excluding SSH port 22).' },
          { status: 400 }
        );
      }

      const k8sUsedPorts = await getNatVpsUsedK8sNodePorts();
      let allocatedPublicPort: number | null = null;
      let txResult: { pf: any; txVps: any };

      try {
        txResult = await prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${NAT_VPS_GLOBAL_LOCK_KEY})`;

            const txVps = await tx.natVpsService.findUnique({
              where: { id: vps.id },
              include: { portForwards: { orderBy: { createdAt: 'asc' } } },
            });
            if (!txVps || txVps.status === 'TERMINATED') {
              throw new Error('NOT_FOUND');
            }
            if (txVps.status === 'SUSPENDED') {
              throw new Error('SERVICE_SUSPENDED');
            }

            const maxPortForwards = Math.max(20, Number(txVps.maxPortForwards || 20));
            if (txVps.portForwards.length >= maxPortForwards) {
              throw new Error(`PORT_QUOTA_REACHED:${maxPortForwards}`);
            }
            if (txVps.portForwards.some((p) => p.internalPort === internalPort)) {
              throw new Error(`INTERNAL_PORT_EXISTS:${internalPort}`);
            }

            const publicPort = await allocateNatVpsNodePortTx(tx, { k8sUsedPorts });
            allocatedPublicPort = publicPort;

            const pf = await tx.natVpsPortForward.create({
              data: { natVpsId: txVps.id, label, protocol, publicPort, internalPort },
            });
            return { pf, txVps };
          },
          { maxWait: 20000, timeout: 20000 }
        );
      } catch (txErr) {
        if (allocatedPublicPort !== null) releaseNatVpsNodePortReservation(allocatedPublicPort);
        throw txErr;
      }

      try {
        const svcName = await applyNatVpsPortForwardService(txResult.txVps, txResult.pf);
        const updatedPf = await prisma.natVpsPortForward.update({
          where: { id: txResult.pf.id },
          data: { k8sService: svcName },
        });
        return NextResponse.json({ success: true, data: updatedPf });
      } catch (err: any) {
        releaseNatVpsNodePortReservation(txResult.pf.publicPort);
        await prisma.natVpsPortForward.deleteMany({ where: { id: txResult.pf.id } }).catch(() => { });
        return NextResponse.json({ error: err?.message || 'Failed to apply port forward service.' }, { status: 500 });
      }
    }

    if (action === 'remove-port') {
      const pfId = parseInt(String(body.portForwardId || body.portId || ''), 10);
      const pf = vps.portForwards.find((p) => p.id === pfId);
      if (!pf) return NextResponse.json({ error: 'Port forward rule not found.' }, { status: 404 });
      if (pf.k8sService) {
        await deleteNatVpsPortForwardService(vps, pf.k8sService).catch(() => { });
      }
      releaseNatVpsNodePortReservation(pf.publicPort);
      await prisma.natVpsPortForward.deleteMany({ where: { id: pf.id } });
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
          await prisma.natVpsDomain.delete({ where: { id: existingDom.id } }).catch(() => { });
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
        const expectedIp = vps.publicIp || vps.host || cfgDom?.publicIp || '';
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
        await prisma.natVpsDomain.delete({ where: { id: dom.id } }).catch(() => { });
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
      await deleteNatVpsDomainIngress(vps, dom.k8sService, dom.k8sIngress).catch(() => { });
      await prisma.natVpsDomain.delete({ where: { id: dom.id } });
      return NextResponse.json({ success: true, message: 'Domain route removed.' });
    }

    if (action === 'add-ssh-key') {
      if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
        return NextResponse.json({ error: 'Cannot manage SSH keys while service is suspended or terminated.' }, { status: 403 });
      }
      const keyName = String(body.name || '').trim().slice(0, 64);
      if (!keyName) {
        return NextResponse.json({ error: 'SSH key name is required.' }, { status: 400 });
      }
      let parsed: { normalizedKey: string; fingerprint: string; comment: string };
      try {
        parsed = parseAndValidateSshPublicKey(String(body.publicKey || ''));
      } catch (parseErr: any) {
        return NextResponse.json({ error: parseErr.message || 'Invalid SSH public key.' }, { status: 400 });
      }

      const existingCount = await prisma.natVpsSshKey.count({ where: { natVpsId: vps.id } });
      if (existingCount >= 20) {
        return NextResponse.json({ error: 'Maximum of 20 SSH keys per NAT VPS reached.' }, { status: 400 });
      }
      const duplicate = await prisma.natVpsSshKey.findFirst({
        where: { natVpsId: vps.id, fingerprint: parsed.fingerprint },
      });
      if (duplicate) {
        return NextResponse.json({ error: `SSH key already exists (${duplicate.name}).` }, { status: 409 });
      }

      const createdKey = await prisma.natVpsSshKey.create({
        data: {
          natVpsId: vps.id,
          name: keyName,
          publicKey: parsed.normalizedKey,
          fingerprint: parsed.fingerprint,
        },
      });

      const allKeys = await getSshKeyStrings();
      if (vps.status === 'RUNNING') {
        try {
          await syncNatVpsSshKeys(vps, allKeys);
        } catch (syncErr: any) {
          await prisma.natVpsSshKey.delete({ where: { id: createdKey.id } }).catch(() => { });
          return NextResponse.json(
            { error: syncErr?.message || 'Failed to sync SSH key to running container.' },
            { status: 500 }
          );
        }
      } else {
        await applyNatVpsResources(vps, { sshKeys: allKeys }).catch(() => { });
      }

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'SSH_KEY_ADD',
        actor: actorRole,
        detail: `Added SSH key "${keyName}" (${parsed.fingerprint}).`,
      });
      return NextResponse.json({ success: true, data: createdKey, message: `SSH key "${keyName}" added.` });
    }

    if (action === 'generate-ssh-key') {
      if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
        return NextResponse.json({ error: 'Cannot generate SSH keys while service is suspended or terminated.' }, { status: 403 });
      }
      const rawAlg = String(body.algorithm || 'ed25519').toLowerCase();
      const algorithm: 'ed25519' | 'rsa' | 'ecdsa' =
        rawAlg === 'rsa' ? 'rsa' : rawAlg === 'ecdsa' ? 'ecdsa' : 'ed25519';
      const keyName = String(body.name || `${vps.subdomain}-${algorithm}`).trim().slice(0, 64) || `${vps.subdomain}-${algorithm}`;

      const existingCount = await prisma.natVpsSshKey.count({ where: { natVpsId: vps.id } });
      if (existingCount >= 20) {
        return NextResponse.json({ error: 'Maximum of 20 SSH keys per NAT VPS reached.' }, { status: 400 });
      }

      const generated = generateNatVpsSshKeyPair(algorithm, keyName);
      const createdKey = await prisma.natVpsSshKey.create({
        data: {
          natVpsId: vps.id,
          name: keyName,
          publicKey: generated.publicKey,
          fingerprint: generated.fingerprint,
        },
      });

      const allKeys = await getSshKeyStrings();
      if (vps.status === 'RUNNING') {
        try {
          await syncNatVpsSshKeys(vps, allKeys);
        } catch (syncErr: any) {
          await prisma.natVpsSshKey.delete({ where: { id: createdKey.id } }).catch(() => { });
          return NextResponse.json(
            { error: syncErr?.message || 'Failed to sync generated SSH key to running container.' },
            { status: 500 }
          );
        }
      } else {
        await applyNatVpsResources(vps, { sshKeys: allKeys }).catch(() => { });
      }

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'SSH_KEY_ADD',
        actor: actorRole,
        detail: `Auto-generated ${algorithm.toUpperCase()} SSH key "${keyName}" (${generated.fingerprint}).`,
      });
      return NextResponse.json({
        success: true,
        data: createdKey,
        privateKey: generated.privateKey,
        algorithm,
        message: `Generated & synced ${algorithm.toUpperCase()} SSH key "${keyName}". Download or copy the private key now.`,
      });
    }

    if (action === 'remove-ssh-key') {
      const keyId = Number(body.keyId || 0);
      if (!keyId) return NextResponse.json({ error: 'Invalid SSH key ID.' }, { status: 400 });

      const targetKey = await prisma.natVpsSshKey.findFirst({
        where: { id: keyId, natVpsId: vps.id },
      });
      if (!targetKey) return NextResponse.json({ error: 'SSH key not found.' }, { status: 404 });

      const totalKeys = await prisma.natVpsSshKey.count({ where: { natVpsId: vps.id } });
      if (vps.disablePasswordAuth && totalKeys <= 1) {
        return NextResponse.json(
          { error: 'Cannot delete the last SSH key while Password SSH Login is disabled. Re-enable password login first.' },
          { status: 400 }
        );
      }

      await prisma.natVpsSshKey.delete({ where: { id: targetKey.id } });
      const remainingKeys = await getSshKeyStrings();
      if (vps.status === 'RUNNING') {
        await syncNatVpsSshKeys(vps, remainingKeys).catch(() => { });
      } else {
        await applyNatVpsResources(vps, { sshKeys: remainingKeys }).catch(() => { });
      }

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'SSH_KEY_REMOVE',
        actor: actorRole,
        detail: `Removed SSH key "${targetKey.name}" (${targetKey.fingerprint}).`,
      });
      return NextResponse.json({ success: true, message: `SSH key "${targetKey.name}" removed.` });
    }

    if (action === 'rename') {
      if (typeof body.name !== 'string') {
        return NextResponse.json({ error: 'Server name must be a valid string.' }, { status: 400 });
      }
      const nextName = body.name.trim().replace(/\s+/g, ' ');
      if (nextName.length < 2 || nextName.length > 48) {
        return NextResponse.json(
          { error: 'Server name must be between 2 and 48 characters.' },
          { status: 400 }
        );
      }
      if (!SERVER_NAME_REGEX.test(nextName)) {
        return NextResponse.json(
          {
            error:
              'Server name can only contain letters, numbers, spaces, hyphens, underscores, and dots, and must start and end with a letter or number.',
          },
          { status: 400 }
        );
      }
      if (nextName === vps.name) {
        return NextResponse.json({
          success: true,
          message: 'Server name is unchanged.',
          data: { name: vps.name },
        });
      }

      const updated = await prisma.natVpsService.update({
        where: { id: vps.id },
        data: { name: nextName },
        select: { id: true, name: true },
      });

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'RENAME',
        status: 'SUCCESS',
        actor: actorRole,
        detail: `Renamed instance from "${vps.name}" to "${nextName}".`,
      });

      return NextResponse.json({
        success: true,
        message: 'Server renamed successfully.',
        data: updated,
      });
    }

    if (action === 'toggle-password-auth') {
      if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
        return NextResponse.json({ error: 'Cannot change SSH auth mode while suspended or terminated.' }, { status: 403 });
      }
      const disablePasswordAuth = Boolean(body.disablePasswordAuth);
      const sshKeys = await getSshKeyStrings();
      if (disablePasswordAuth && sshKeys.length === 0) {
        return NextResponse.json(
          { error: 'Add at least one SSH Public Key before disabling Password SSH Login.' },
          { status: 400 }
        );
      }

      await prisma.natVpsService.update({
        where: { id: vps.id },
        data: { disablePasswordAuth },
      });

      if (vps.status === 'RUNNING') {
        try {
          await syncNatVpsSshKeys(vps, sshKeys);
          await syncNatVpsPasswordAuth(vps, disablePasswordAuth);
        } catch (syncErr: any) {
          await prisma.natVpsService.update({
            where: { id: vps.id },
            data: { disablePasswordAuth: vps.disablePasswordAuth },
          }).catch(() => { });
          return NextResponse.json(
            { error: syncErr?.message || 'Failed to apply SSH authentication mode on container.' },
            { status: 500 }
          );
        }
      }
      // Keep Deployment env in sync so future Start/Restart/Upgrade preserves the setting
      await applyNatVpsResources({ ...vps, disablePasswordAuth }, { sshKeys }).catch(() => { });

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'SSH_AUTH_MODE',
        actor: actorRole,
        detail: disablePasswordAuth
          ? 'Disabled Password SSH Login (SSH Key only).'
          : 'Enabled Password SSH Login.',
      });
      return NextResponse.json({
        success: true,
        disablePasswordAuth,
        message: disablePasswordAuth
          ? 'Password SSH Login disabled. Only authorized SSH keys can connect.'
          : 'Password SSH Login enabled.',
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error: any) {
    if (error?.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'NAT VPS not found.' }, { status: 404 });
    }
    if (error?.message === 'USER_SUSPENDED') {
      return NextResponse.json({ error: 'Your account is currently suspended.' }, { status: 403 });
    }
    if (error?.message === 'PROVISIONING_CONFLICT') {
      return NextResponse.json(
        { error: 'Container is currently building or reinstalling. Please wait until it finishes.' },
        { status: 409 }
      );
    }
    if (error?.message === 'UPGRADE_SUSPENDED') {
      return NextResponse.json(
        { error: 'Cannot upgrade while suspended for billing or admin lock.' },
        { status: 403 }
      );
    }
    if (error?.message === 'INVALID_DOWNGRADE') {
      return NextResponse.json(
        { error: 'Spec downgrade is not supported on persistent NAT VPS.' },
        { status: 400 }
      );
    }
    if (error?.message === 'IDENTICAL_SPEC') {
      return NextResponse.json(
        { error: 'Please select a higher tier, additional storage, or higher bandwidth to upgrade.' },
        { status: 400 }
      );
    }
    if (error?.message === 'SERVICE_SUSPENDED') {
      return NextResponse.json({ error: 'Cannot modify port forwards while suspended.' }, { status: 403 });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('PORT_QUOTA_REACHED:')) {
      const limit = Number(error.message.split(':')[1] || 20);
      return NextResponse.json(
        { error: `Port forward quota reached (${limit} max for your plan).` },
        { status: 400 }
      );
    }
    if (typeof error?.message === 'string' && error.message.startsWith('INTERNAL_PORT_EXISTS:')) {
      const p = error.message.split(':')[1] || '';
      return NextResponse.json({ error: `Internal port ${p} is already forwarded.` }, { status: 409 });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('CLUSTER_CAPACITY_FULL:')) {
      return NextResponse.json(
        { error: error.message.slice('CLUSTER_CAPACITY_FULL:'.length) || 'Cluster capacity full for upgrade.' },
        { status: 503 }
      );
    }
    if (typeof error?.message === 'string' && error.message.startsWith('NO_AVAILABLE_PORT:')) {
      return NextResponse.json(
        { error: error.message.slice('NO_AVAILABLE_PORT:'.length) || 'No available NodePorts remaining.' },
        { status: 503 }
      );
    }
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
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id } = await context.params;
    const vpsId = parseInt(id, 10);
    if (isNaN(vpsId) || vpsId <= 0) return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });

    const clientIp = getClientIp(req);
    if (!(await checkRateLimit('NAT_VPS_ACTION', `${user.id}:${vpsId}:${clientIp}`, 20, 30))) {
      return NextResponse.json({ error: 'Too many requests. Please wait a moment before trying again.' }, { status: 429 });
    }

    const accountUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { isSuspended: true, suspendReason: true },
    });
    if (!accountUser || (user.role !== 'ADMIN' && accountUser.isSuspended)) {
      return NextResponse.json(
        { error: accountUser?.suspendReason || 'Your account is currently suspended.' },
        { status: 403 }
      );
    }

    const vps = await prisma.natVpsService.findUnique({ where: { id: vpsId } });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    await deleteNatVpsResources(vps).catch((err) => console.error('[NAT VPS DELETE K8s]', err));
    await prisma.natVpsDomain.deleteMany({ where: { natVpsId: vps.id } }).catch(() => { });
    await prisma.natVpsPortForward.deleteMany({ where: { natVpsId: vps.id } }).catch(() => { });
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
    }).catch(() => { });

    return NextResponse.json({ success: true, message: 'NAT VPS terminated successfully.' });
  } catch (error: any) {
    console.error('[NAT VPS DELETE] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
