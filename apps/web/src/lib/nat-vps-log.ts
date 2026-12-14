import { prisma } from './prisma';

export type NatVpsLogAction =
  | 'CREATE'
  | 'START'
  | 'STOP'
  | 'RESTART'
  | 'REINSTALL'
  | 'SCALE'
  | 'SUSPEND'
  | 'UNSUSPEND'
  | 'PASSWORD_CHANGE'
  | 'SSH_KEY_ADD'
  | 'SSH_KEY_REMOVE'
  | 'SSH_AUTH_MODE'
  | 'FIREWALL_UPDATE'
  | 'RENAME'
  | 'RESOURCE_WARNING'
  | 'RESOURCE_ALERT_CONFIG';

export async function recordNatVpsLog(params: {
  natVpsId: number;
  action: NatVpsLogAction;
  actor?: 'USER' | 'ADMIN' | 'SYSTEM';
  status?: 'SUCCESS' | 'FAILED';
  detail?: string;
}) {
  try {
    await (prisma as any).natVpsLog?.create?.({
      data: {
        natVpsId: params.natVpsId,
        action: params.action,
        actor: params.actor || 'USER',
        status: params.status || 'SUCCESS',
        detail: params.detail || null,
      },
    });
  } catch (err) {
    console.warn(`[NatVpsLog] Failed to record ${params.action} for NAT VPS ${params.natVpsId}:`, err);
  }
}
