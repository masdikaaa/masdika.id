import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { syncNatVpsFirewallNetworkPolicy } from '@/lib/k8s-nat-vps';
import {
  MAX_NAT_VPS_FIREWALL_RULES,
  validateNatVpsFirewallInput,
  type NormalizedFirewallRuleInput,
} from '@/lib/nat-vps-firewall';
import { recordNatVpsLog } from '@/lib/nat-vps-log';

export const dynamic = 'force-dynamic';

function buildSafeDefaultRules(vps: {
  portForwards?: Array<{ protocol: string; internalPort: number; label: string }>;
  domains?: Array<{ domain: string; targetPort: number }>;
}): NormalizedFirewallRuleInput[] {
  const defaults: NormalizedFirewallRuleInput[] = [
    {
      direction: 'in',
      action: 'ACCEPT',
      protocol: 'tcp',
      portRange: '22',
      cidr: null,
      comment: 'Default SSH access',
      enabled: true,
    },
  ];

  const seen = new Set<string>(['in:tcp:22']);
  for (const pf of vps.portForwards || []) {
    const proto = pf.protocol?.toUpperCase() === 'UDP' ? 'udp' : 'tcp';
    const portStr = String(pf.internalPort);
    const key = `in:${proto}:${portStr}`;
    if (seen.has(key)) continue;
    seen.add(key);
    defaults.push({
      direction: 'in',
      action: 'ACCEPT',
      protocol: proto,
      portRange: portStr,
      cidr: null,
      comment: `Port Forward: ${pf.label || portStr}`,
      enabled: true,
    });
  }

  for (const dom of vps.domains || []) {
    const portStr = String(dom.targetPort || 80);
    const key = `in:tcp:${portStr}`;
    if (seen.has(key)) continue;
    seen.add(key);
    defaults.push({
      direction: 'in',
      action: 'ACCEPT',
      protocol: 'tcp',
      portRange: portStr,
      cidr: null,
      comment: `Web Route: ${dom.domain}`,
      enabled: true,
    });
  }

  return defaults;
}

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
        firewallRules: { orderBy: [{ direction: 'asc' }, { id: 'asc' }] },
        portForwards: { select: { protocol: true, internalPort: true, label: true } },
        domains: { select: { domain: true, targetPort: true } },
      },
    });

    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      firewallEnabled: Boolean(vps.firewallEnabled),
      rules: vps.firewallRules,
      suggestedDefaults: buildSafeDefaultRules(vps),
    });
  } catch (error: any) {
    console.error('[NAT VPS Firewall GET] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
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
      include: {
        firewallRules: { orderBy: [{ direction: 'asc' }, { id: 'asc' }] },
        portForwards: { select: { protocol: true, internalPort: true, label: true } },
        domains: { select: { domain: true, targetPort: true } },
      },
    });

    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
      return NextResponse.json({ error: 'Cannot modify firewall while service is suspended or terminated.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const actorRole: 'USER' | 'ADMIN' = user.role === 'ADMIN' && vps.userId !== user.id ? 'ADMIN' : 'USER';

    // Action 1: Toggle master Firewall protection on/off
    if (body.action === 'toggle-firewall') {
      const nextEnabled = Boolean(body.enabled);
      const shouldSeed = Boolean(body.seedDefaults) && vps.firewallRules.length === 0;
      const defaults = shouldSeed ? buildSafeDefaultRules(vps) : [];

      const prevEnabled = Boolean(vps.firewallEnabled);
      await prisma.$transaction(async (tx) => {
        await tx.natVpsService.update({
          where: { id: vps.id },
          data: { firewallEnabled: nextEnabled },
        });
        if (defaults.length > 0) {
          await tx.natVpsFirewallRule.createMany({
            data: defaults.map((r) => ({ ...r, natVpsId: vps.id })),
          });
        }
      });

      const updatedRules = await prisma.natVpsFirewallRule.findMany({
        where: { natVpsId: vps.id },
        orderBy: [{ direction: 'asc' }, { id: 'asc' }],
      });

      try {
        await syncNatVpsFirewallNetworkPolicy(
          {
            id: vps.id,
            subdomain: vps.subdomain,
            firewallEnabled: nextEnabled,
            k8sNamespace: vps.k8sNamespace,
            k8sDeployment: vps.k8sDeployment,
          },
          updatedRules
        );
      } catch (k8sErr: any) {
        // Rollback DB state if Kubernetes NetworkPolicy sync fails
        await prisma.natVpsService.update({
          where: { id: vps.id },
          data: { firewallEnabled: prevEnabled },
        }).catch(() => {});
        if (defaults.length > 0) {
          await prisma.natVpsFirewallRule.deleteMany({
            where: { natVpsId: vps.id, id: { in: updatedRules.map((r) => r.id) } },
          }).catch(() => {});
        }
        return NextResponse.json(
          { error: k8sErr?.message || 'Failed to sync firewall policy to Kubernetes cluster.' },
          { status: 500 }
        );
      }

      await recordNatVpsLog({
        natVpsId: vps.id,
        action: 'FIREWALL_UPDATE',
        actor: actorRole,
        detail: `${nextEnabled ? 'Enabled' : 'Disabled'} Kubernetes host firewall${defaults.length > 0 ? ` (${defaults.length} default rules added)` : ''}.`,
      });

      return NextResponse.json({
        success: true,
        firewallEnabled: nextEnabled,
        rules: updatedRules,
        message: nextEnabled
          ? `Kubernetes Firewall enabled${defaults.length > 0 ? ` with ${defaults.length} safe default rule(s)` : ''}.`
          : 'Kubernetes Firewall disabled (all traffic open by default).',
      });
    }

    // Action 2: Seed missing baseline rules (SSH 22 + active port forwards + domain target ports)
    if (body.action === 'seed-defaults') {
      const candidates = buildSafeDefaultRules(vps);
      const existingKeys = new Set(
        vps.firewallRules.map(
          (r) => `${r.direction}:${r.action}:${r.protocol}:${r.portRange || ''}:${r.cidr || ''}`
        )
      );
      const toCreate = candidates.filter(
        (c) => !existingKeys.has(`${c.direction}:${c.action}:${c.protocol}:${c.portRange || ''}:${c.cidr || ''}`)
      );

      if (vps.firewallRules.length + toCreate.length > MAX_NAT_VPS_FIREWALL_RULES) {
        return NextResponse.json(
          { error: `Firewall limit reached (max ${MAX_NAT_VPS_FIREWALL_RULES} rules per instance).` },
          { status: 400 }
        );
      }

      if (toCreate.length > 0) {
        await prisma.natVpsFirewallRule.createMany({
          data: toCreate.map((r) => ({ ...r, natVpsId: vps.id })),
        });
      }

      const updatedRules = await prisma.natVpsFirewallRule.findMany({
        where: { natVpsId: vps.id },
        orderBy: [{ direction: 'asc' }, { id: 'asc' }],
      });

      if (vps.firewallEnabled) {
        await syncNatVpsFirewallNetworkPolicy(
          {
            id: vps.id,
            subdomain: vps.subdomain,
            firewallEnabled: true,
            k8sNamespace: vps.k8sNamespace,
            k8sDeployment: vps.k8sDeployment,
          },
          updatedRules
        );
      }

      if (toCreate.length > 0) {
        await recordNatVpsLog({
          natVpsId: vps.id,
          action: 'FIREWALL_UPDATE',
          actor: actorRole,
          detail: `Added ${toCreate.length} default service rule(s) (SSH/Port Forwards/Web Routes).`,
        });
      }

      return NextResponse.json({
        success: true,
        firewallEnabled: Boolean(vps.firewallEnabled),
        rules: updatedRules,
        addedCount: toCreate.length,
        message:
          toCreate.length > 0
            ? `Added ${toCreate.length} default rule(s) from your active services.`
            : 'All default SSH, port forward, and domain rules are already present.',
      });
    }

    // Action 3: Create a new firewall rule
    if (vps.firewallRules.length >= MAX_NAT_VPS_FIREWALL_RULES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_NAT_VPS_FIREWALL_RULES} firewall rules reached per instance.` },
        { status: 400 }
      );
    }

    let normalized: NormalizedFirewallRuleInput;
    try {
      normalized = validateNatVpsFirewallInput(body);
    } catch (valErr: any) {
      return NextResponse.json({ error: valErr?.message || 'Invalid firewall rule.' }, { status: 400 });
    }

    const duplicate = vps.firewallRules.some(
      (r) =>
        r.direction === normalized.direction &&
        r.action === normalized.action &&
        r.protocol === normalized.protocol &&
        (r.portRange || null) === normalized.portRange &&
        (r.cidr || null) === normalized.cidr
    );
    if (duplicate) {
      return NextResponse.json({ error: 'An identical firewall rule already exists.' }, { status: 409 });
    }

    const shouldEnableFirewall = body.enableFirewall !== false;
    const enableFirewallNow = shouldEnableFirewall && !vps.firewallEnabled;
    const nextFirewallEnabled = Boolean(vps.firewallEnabled) || enableFirewallNow;

    const created = await prisma.$transaction(async (tx) => {
      if (enableFirewallNow) {
        await tx.natVpsService.update({
          where: { id: vps.id },
          data: { firewallEnabled: true },
        });
      }
      return tx.natVpsFirewallRule.create({
        data: {
          natVpsId: vps.id,
          ...normalized,
        },
      });
    });

    const updatedRules = [...vps.firewallRules, created];
    if (nextFirewallEnabled) {
      try {
        await syncNatVpsFirewallNetworkPolicy(
          {
            id: vps.id,
            subdomain: vps.subdomain,
            firewallEnabled: true,
            k8sNamespace: vps.k8sNamespace,
            k8sDeployment: vps.k8sDeployment,
          },
          updatedRules
        );
      } catch (k8sErr: any) {
        await prisma.natVpsFirewallRule.delete({ where: { id: created.id } }).catch(() => {});
        if (enableFirewallNow) {
          await prisma.natVpsService.update({ where: { id: vps.id }, data: { firewallEnabled: false } }).catch(() => {});
        }
        return NextResponse.json(
          { error: k8sErr?.message || 'Failed to apply firewall rule to Kubernetes cluster.' },
          { status: 500 }
        );
      }
    }

    await recordNatVpsLog({
      natVpsId: vps.id,
      action: 'FIREWALL_UPDATE',
      actor: actorRole,
      detail: `Added ${normalized.direction.toUpperCase()} ${normalized.action} ${normalized.protocol.toUpperCase()} port ${normalized.portRange || 'ALL'} (${normalized.cidr || '0.0.0.0/0'})`,
    });

    return NextResponse.json({
      success: true,
      firewallEnabled: nextFirewallEnabled,
      rule: created,
      rules: updatedRules,
      message: 'Firewall rule added successfully.',
    });
  } catch (error: any) {
    console.error('[NAT VPS Firewall POST] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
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
    if (isNaN(vpsId)) return NextResponse.json({ error: 'Invalid NAT VPS ID' }, { status: 400 });

    const body = await req.json().catch(() => null);
    const ids: number[] = Array.isArray(body?.ids)
      ? body.ids.map((x: any) => parseInt(String(x), 10)).filter((n: number) => !isNaN(n) && n > 0)
      : [];
    if (ids.length === 0) {
      return NextResponse.json({ error: 'No rule IDs specified.' }, { status: 400 });
    }

    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      include: { firewallRules: true },
    });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
      return NextResponse.json({ error: 'Cannot modify firewall while service is suspended or terminated.' }, { status: 403 });
    }

    const remainingRules = vps.firewallRules.filter((r) => !ids.includes(r.id));
    const nextFirewallEnabled = remainingRules.length === 0 ? false : Boolean(vps.firewallEnabled);
    if (vps.firewallEnabled) {
      await syncNatVpsFirewallNetworkPolicy(
        {
          id: vps.id,
          subdomain: vps.subdomain,
          firewallEnabled: nextFirewallEnabled,
          k8sNamespace: vps.k8sNamespace,
          k8sDeployment: vps.k8sDeployment,
        },
        remainingRules
      );
    }

    const deleted = await prisma.$transaction(async (tx) => {
      const delRes = await tx.natVpsFirewallRule.deleteMany({
        where: { natVpsId: vps.id, id: { in: ids } },
      });
      if (vps.firewallEnabled && !nextFirewallEnabled) {
        await tx.natVpsService.update({
          where: { id: vps.id },
          data: { firewallEnabled: false },
        });
      }
      return delRes;
    });

    const actorRole: 'USER' | 'ADMIN' = user.role === 'ADMIN' && vps.userId !== user.id ? 'ADMIN' : 'USER';
    await recordNatVpsLog({
      natVpsId: vps.id,
      action: 'FIREWALL_UPDATE',
      actor: actorRole,
      detail: `Removed ${deleted.count} firewall rule(s).${vps.firewallEnabled && !nextFirewallEnabled ? ' (auto-disabled firewall with 0 rules)' : ''}`,
    });

    return NextResponse.json({
      success: true,
      firewallEnabled: nextFirewallEnabled,
      deletedCount: deleted.count,
      rules: remainingRules,
      message: `Deleted ${deleted.count} firewall rule(s).`,
    });
  } catch (error: any) {
    console.error('[NAT VPS Firewall Bulk DELETE] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}
