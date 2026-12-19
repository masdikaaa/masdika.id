import { describe, expect, it } from 'vitest';
import {
  buildMiningSuspendReason,
  detectNatVpsMiningIndicators,
  isMiningLockedSuspendReason,
} from '../nat-vps-mining';

describe('NAT VPS Crypto Mining Detection & Auto-Suspend Reason', () => {
  it('returns detected=false for normal Node.js, Caddy, and Docker workloads', () => {
    const procOutput = [
      'node node --max-old-space-size=800 index.js',
      'caddy caddy run --config /etc/caddy/Caddyfile',
      'postgres postgres -D /var/lib/postgresql/data',
    ].join('\n');
    const hexPortOutput = '';

    const result = detectNatVpsMiningIndicators(procOutput, hexPortOutput);
    expect(result.detected).toBe(false);
    expect(result.matchedProcesses).toEqual([]);
    expect(result.matchedPorts).toEqual([]);
    expect(result.evidence).toBeNull();
  });

  it('detects known crypto miner process names (xmrig, cpuminer, kinsing, stratum)', () => {
    const procOutput = [
      'xmrig /tmp/.cache/xmrig -o stratum+tcp://pool.supportxmr.com:3333 -u wallet',
      'kdevtmpfsi /tmp/kdevtmpfsi',
    ].join('\n');

    const result = detectNatVpsMiningIndicators(procOutput, '');
    expect(result.detected).toBe(true);
    expect(result.matchedProcesses.length).toBeGreaterThan(0);
    expect(result.evidence).toContain('process:');
  });

  it('ignores grep/awk/probe shell wrapper lines to avoid self-detection', () => {
    const procOutput = [
      'sh sh -c ps -eo comm=,args= | grep -iE xmrig|minerd',
      'grep grep -iE xmrig',
    ].join('\n');

    const result = detectNatVpsMiningIndicators(procOutput, '');
    expect(result.detected).toBe(false);
  });

  it('detects outbound connections to common mining pool ports from /proc/net/tcp hex ports', () => {
    const result = detectNatVpsMiningIndicators('', '0D05,115C');
    expect(result.detected).toBe(true);
    expect(result.matchedPorts).toEqual([3333, 4444]);
    expect(result.evidence).toContain('pool_port:3333,4444');
  });

  it('formats suspendReason with [ABUSE_LOCKED] and mining keyword so auto-unsuspend is blocked', () => {
    const reason = buildMiningSuspendReason('process:xmrig; pool_port:3333');
    expect(reason).toContain('[ABUSE_LOCKED]');
    expect(reason.toLowerCase()).toContain('mining');
    expect(reason).toContain('process:xmrig; pool_port:3333');
    expect(isMiningLockedSuspendReason(reason)).toBe(true);
  });
});
