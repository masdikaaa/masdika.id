import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  IAM_SERVICES,
  IAM_ROLE_PRESETS,
  hasIamPermission,
  normalizePermissions,
  normalizeResourceScopes,
  resolveIamRequirement,
  signWorkspaceCookie,
  verifyWorkspaceCookie,
} from '../iam';

describe('Masdika Workspace IAM & RBAC Engine', () => {
  const origSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.SESSION_SECRET = 'test_iam_signing_secret_at_least_32_chars_long';
  });

  afterEach(() => {
    if (origSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = origSecret;
  });

  it('1. covers all 15 Masdika Cloud services across presets', () => {
    expect(IAM_SERVICES.length).toBe(15);
    for (const preset of Object.values(IAM_ROLE_PRESETS)) {
      for (const svc of IAM_SERVICES) {
        expect(['NONE', 'READ', 'WRITE', 'ADMIN']).toContain(preset.permissions[svc.key]);
      }
    }
  });

  it('2. resolves every service route and enforces owner-only and fail-closed defaults', () => {
    expect(resolveIamRequirement('/api/user/vps/12/metrics', 'GET')).toEqual({
      service: 'vps',
      resourceId: 12,
      requiredLevel: 'READ',
    });
    expect(resolveIamRequirement('/api/user/vps/12', 'DELETE')).toEqual({
      service: 'vps',
      resourceId: 12,
      requiredLevel: 'ADMIN',
    });
    expect(resolveIamRequirement('/api/user/nat-vps/7', 'PATCH')).toEqual({
      service: 'nat_vps',
      resourceId: 7,
      requiredLevel: 'WRITE',
    });
    expect(resolveIamRequirement('/api/user/app-platform/9/power', 'POST')).toEqual({
      service: 'app_platform',
      resourceId: 9,
      requiredLevel: 'WRITE',
    });
    expect(resolveIamRequirement('/api/user/object-storage/3/buckets/b1/objects', 'DELETE')).toEqual({
      service: 'object_storage',
      resourceId: 3,
      requiredLevel: 'WRITE',
    });
    expect(resolveIamRequirement('/api/user/object-storage/3', 'DELETE')).toEqual({
      service: 'object_storage',
      resourceId: 3,
      requiredLevel: 'ADMIN',
    });
    expect(resolveIamRequirement('/api/user/email/4/send', 'POST')).toEqual({
      service: 'email_smtp',
      resourceId: 4,
      requiredLevel: 'WRITE',
    });
    expect(resolveIamRequirement('/api/user/whatsapp/8/sessions', 'POST')).toEqual({
      service: 'whatsapp_otp',
      resourceId: 8,
      requiredLevel: 'WRITE',
    });
    expect(resolveIamRequirement('/api/user/ai-gateway', 'GET')).toEqual({
      service: 'ai_gateway',
      requiredLevel: 'READ',
    });
    expect(resolveIamRequirement('/api/user/billing', 'GET')).toEqual({
      service: 'billing',
      requiredLevel: 'READ',
    });

    // Strictly owner-only actions
    expect(resolveIamRequirement('/api/user/balance-transfer', 'POST').ownerOnly).toBe(true);
    expect(resolveIamRequirement('/api/user/affiliate/withdraw', 'POST').ownerOnly).toBe(true);
    expect(resolveIamRequirement('/api/auth/2fa/disable', 'POST').ownerOnly).toBe(true);

    // Unknown route fails closed to ADMIN on iam
    expect(resolveIamRequirement('/api/user/unknown-future-route', 'GET')).toEqual({
      service: 'iam',
      requiredLevel: 'ADMIN',
    });
  });

  it('3. enforces permission hierarchy and per-resource ID scoping', () => {
    const perms = normalizePermissions({ vps: 'WRITE', billing: 'READ' }, 'CUSTOM');
    const scopes = normalizeResourceScopes({ vps: [12, 15] });

    expect(hasIamPermission(perms, scopes, 'vps', 'READ', 12)).toBe(true);
    expect(hasIamPermission(perms, scopes, 'vps', 'WRITE', 15)).toBe(true);
    expect(hasIamPermission(perms, scopes, 'vps', 'ADMIN', 12)).toBe(false);
    expect(hasIamPermission(perms, scopes, 'vps', 'READ', 99)).toBe(false); // out of scope!
    expect(hasIamPermission(perms, scopes, 'billing', 'WRITE')).toBe(false);
    expect(hasIamPermission(perms, scopes, 'iam', 'READ')).toBe(false);
  });

  it('4. signs and verifies workspace cookie with HMAC tamper detection', () => {
    const token = signWorkspaceCookie({ memberId: 4, ownerUserId: 10, actorUserId: 25 });
    expect(token).toBeTruthy();

    const verified = verifyWorkspaceCookie(token);
    expect(verified?.memberId).toBe(4);
    expect(verified?.ownerUserId).toBe(10);
    expect(verified?.actorUserId).toBe(25);

    // Tampered token rejected
    const tampered = token!.slice(0, -2) + 'xx';
    expect(verifyWorkspaceCookie(tampered)).toBeNull();
  });
});
