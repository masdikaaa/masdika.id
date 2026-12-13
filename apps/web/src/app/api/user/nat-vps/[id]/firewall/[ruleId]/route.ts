import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { syncNatVpsFirewallNetworkPolicy } from '@/lib/k8s-nat-vps';
import { validateNatVpsFirewallInput } from '@/lib/nat-vps-firewall';
import { recordNatVpsLog } from '@/lib/nat-vps-log';

export const dynamic = 'force-dynamic';

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string; ruleId: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id, ruleId } = await context.params;
    const vpsId = parseInt(id, 10);
    const parsedRuleId = parseInt(ruleId, 10);
    if (isNaN(vpsId) || isNaN(parsedRuleId)) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }

    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      include: { firewallRules: { orderBy: [{ direction: 'asc' }, { id: 'asc' }] } },
    });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
      return NextResponse.json({ error: 'Cannot modify firewall while service is suspended or terminated.' }, { status: 403 });
    }
    if (!vps.firewallEnabled) {
      return NextResponse.json(
        { error: 'Firewall must be enabled before modifying rules. Please enable the firewall first.' },
        { status: 400 }
      );
    }

    const existingRule = vps.firewallRules.find((r) => r.id === parsedRuleId);
    if (!existingRule) {
      return NextResponse.json({ error: 'Firewall rule not found' }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    let normalized;
    try {
      normalized = validateNatVpsFirewallInput({
        direction: body.direction ?? body.type ?? existingRule.direction,
        action: body.action ?? existingRule.action,
        protocol: body.protocol ?? body.proto ?? existingRule.protocol,
        portRange: body.portRange !== undefined ? body.portRange : body.dport !== undefined ? body.dport : existingRule.portRange,
        cidr: body.cidr !== undefined ? body.cidr : body.source !== undefined ? body.source : existingRule.cidr,
        comment: body.comment !== undefined ? body.comment : existingRule.comment,
        enabled: body.enabled !== undefined ? body.enabled : existingRule.enabled,
      });
    } catch (valErr: any) {
      return NextResponse.json({ error: valErr?.message || 'Invalid firewall rule.' }, { status: 400 });
    }

    const duplicate = vps.firewallRules.some(
      (r) =>
        r.id !== parsedRuleId &&
        r.direction === normalized.direction &&
        r.action === normalized.action &&
        r.protocol === normalized.protocol &&
        (r.portRange || null) === normalized.portRange &&
        (r.cidr || null) === normalized.cidr
    );
    if (duplicate) {
      return NextResponse.json({ error: 'An identical firewall rule already exists.' }, { status: 409 });
    }

    const nextRules = vps.firewallRules.map((r) =>
      r.id === parsedRuleId ? { ...r, ...normalized } : r
    );

    if (vps.firewallEnabled) {
      await syncNatVpsFirewallNetworkPolicy(
        {
          id: vps.id,
          subdomain: vps.subdomain,
          firewallEnabled: true,
          k8sNamespace: vps.k8sNamespace,
          k8sDeployment: vps.k8sDeployment,
        },
        nextRules
      );
    }

    const updated = await prisma.natVpsFirewallRule.update({
      where: { id: parsedRuleId },
      data: normalized,
    });

    const actorRole: 'USER' | 'ADMIN' = user.role === 'ADMIN' && vps.userId !== user.id ? 'ADMIN' : 'USER';
    await recordNatVpsLog({
      natVpsId: vps.id,
      action: 'FIREWALL_UPDATE',
      actor: actorRole,
      detail: `Updated rule #${parsedRuleId}: ${normalized.direction.toUpperCase()} ${normalized.action} ${normalized.protocol.toUpperCase()} port ${normalized.portRange || 'ALL'} (${normalized.cidr || '0.0.0.0/0'}) [${normalized.enabled ? 'enabled' : 'disabled'}]`,
    });

    return NextResponse.json({
      success: true,
      rule: updated,
      rules: nextRules,
      message: 'Firewall rule updated successfully.',
    });
  } catch (error: any) {
    console.error('[NAT VPS Firewall PUT] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string; ruleId: string }> }
) {
  try {
    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = auth.user!;

    const { id, ruleId } = await context.params;
    const vpsId = parseInt(id, 10);
    const parsedRuleId = parseInt(ruleId, 10);
    if (isNaN(vpsId) || isNaN(parsedRuleId)) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }

    const vps = await prisma.natVpsService.findUnique({
      where: { id: vpsId },
      include: { firewallRules: { orderBy: [{ direction: 'asc' }, { id: 'asc' }] } },
    });
    if (!vps) return NextResponse.json({ error: 'NAT VPS not found' }, { status: 404 });
    if (user.role !== 'ADMIN' && vps.userId !== user.id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (vps.status === 'SUSPENDED' || vps.status === 'TERMINATED') {
      return NextResponse.json({ error: 'Cannot modify firewall while service is suspended or terminated.' }, { status: 403 });
    }
    if (!vps.firewallEnabled) {
      return NextResponse.json(
        { error: 'Firewall must be enabled before modifying rules. Please enable the firewall first.' },
        { status: 400 }
      );
    }

    const existingRule = vps.firewallRules.find((r) => r.id === parsedRuleId);
    if (!existingRule) {
      return NextResponse.json({ error: 'Firewall rule not found' }, { status: 404 });
    }

    const remainingRules = vps.firewallRules.filter((r) => r.id !== parsedRuleId);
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

    await prisma.$transaction(async (tx) => {
      await tx.natVpsFirewallRule.delete({ where: { id: parsedRuleId } });
      if (vps.firewallEnabled && !nextFirewallEnabled) {
        await tx.natVpsService.update({
          where: { id: vps.id },
          data: { firewallEnabled: false },
        });
      }
    });

    const actorRole: 'USER' | 'ADMIN' = user.role === 'ADMIN' && vps.userId !== user.id ? 'ADMIN' : 'USER';
    await recordNatVpsLog({
      natVpsId: vps.id,
      action: 'FIREWALL_UPDATE',
      actor: actorRole,
      detail: `Deleted rule #${parsedRuleId}: ${existingRule.direction.toUpperCase()} ${existingRule.action} ${existingRule.protocol.toUpperCase()} port ${existingRule.portRange || 'ALL'}${vps.firewallEnabled && !nextFirewallEnabled ? ' (auto-disabled firewall with 0 rules)' : ''}`,
    });

    return NextResponse.json({
      success: true,
      firewallEnabled: nextFirewallEnabled,
      rules: remainingRules,
      message: 'Firewall rule deleted successfully.',
    });
  } catch (error: any) {
    console.error('[NAT VPS Firewall DELETE] Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}
