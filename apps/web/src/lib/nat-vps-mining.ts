export const MINING_PROCESS_REGEX =
  /\b(xmrig|minerd|cpuminer|ccminer|hellminer|srbminer|nanominer|lolminer|nbminer|gminer|t-rex|bzminer|rigel|ethminer|kdevtmpfsi|kinsing|xmr-stak|moneroocean|c3pool|supportxmr|hashvault)\b|stratum\+(?:tcp|ssl):\/\//i;

export const MINING_HEX_PORT_MAP: Record<string, number> = {
  '0D05': 3333,
  '115C': 4444,
  '15B3': 5555,
  '1E61': 7777,
  '386C': 14444,
  '3861': 14433,
  '0F74': 3956,
  'B284': 45700,
};

export const NAT_VPS_MINING_PROC_CMD =
  `ps -eo comm=,args= 2>/dev/null | grep -iE 'xmrig|minerd|cpuminer|ccminer|hellminer|srbminer|nanominer|lolminer|nbminer|gminer|t-rex|bzminer|rigel|ethminer|kdevtmpfsi|kinsing|xmr-stak|stratum\\+tcp|stratum\\+ssl|moneroocean|c3pool|supportxmr|hashvault' | grep -vE 'grep|awk' | head -n 3 | tr '\\n' ';'`;

export const NAT_VPS_MINING_PORT_CMD =
  `awk 'NR>1 && $4=="01" {split($3,a,":"); p=toupper(a[2]); if(p=="0D05"||p=="115C"||p=="15B3"||p=="1E61"||p=="386C"||p=="3861"||p=="0F74"||p=="B284") print p}' /proc/net/tcp /proc/net/tcp6 2>/dev/null | sort -u | tr '\\n' ','`;

export interface NatVpsMiningDetectionResult {
  detected: boolean;
  matchedProcesses: string[];
  matchedPorts: number[];
  evidence: string | null;
}

/**
 * Inspects process list and established TCP hex-port snapshots from a NAT VPS
 * container for known cryptocurrency mining indicators without false positives.
 */
export function detectNatVpsMiningIndicators(
  procSnapshot: string,
  hexPortSnapshot: string
): NatVpsMiningDetectionResult {
  const matchedProcesses: string[] = [];
  const rawProcLines = (procSnapshot || '')
    .split(/[\n;]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of rawProcLines) {
    const lower = line.toLowerCase();
    // Skip probe/shell wrapper commands so the monitor never self-triggers.
    if (
      lower.startsWith('grep ') ||
      lower.startsWith('awk ') ||
      lower.includes('ps -eo comm=')
    ) {
      continue;
    }
    const match = line.match(MINING_PROCESS_REGEX);
    if (match) {
      const token = (match[1] || match[0]).toLowerCase();
      if (!matchedProcesses.includes(token)) {
        matchedProcesses.push(token);
      }
    }
  }

  const matchedPorts: number[] = [];
  const rawHexPorts = (hexPortSnapshot || '')
    .split(/[,\s]+/)
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);

  for (const hex of rawHexPorts) {
    const port = MINING_HEX_PORT_MAP[hex];
    if (port && !matchedPorts.includes(port)) {
      matchedPorts.push(port);
    }
  }

  const evidenceParts: string[] = [];
  if (matchedProcesses.length > 0) {
    evidenceParts.push(`process:${matchedProcesses.join(',')}`);
  }
  if (matchedPorts.length > 0) {
    evidenceParts.push(`pool_port:${matchedPorts.join(',')}`);
  }

  const detected = evidenceParts.length > 0;
  return {
    detected,
    matchedProcesses,
    matchedPorts,
    evidence: detected ? evidenceParts.join('; ') : null,
  };
}

/**
 * Formats a standardized abuse-locked suspension reason for crypto mining so
 * auto-unsuspend and customer top-ups never reactivate the container.
 */
export function buildMiningSuspendReason(evidence: string): string {
  const cleanEvidence = (evidence || 'suspicious mining activity').trim();
  return `[ABUSE_LOCKED] Crypto mining detected (${cleanEvidence}). Service suspended automatically for Terms of Service violation.`;
}

export function isMiningLockedSuspendReason(reason?: string | null): boolean {
  const r = (reason || '').toLowerCase();
  return r.includes('[abuse_locked]') && r.includes('mining');
}
