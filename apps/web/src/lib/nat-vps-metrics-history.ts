export type NatVpsMetricRange = '1h' | '12h' | '24h';

export interface RawNatVpsMetricRow {
  cpuPercent: number;
  memoryPercent: number;
  memoryUsedMb: number;
  diskPercent: number;
  rxKbps: number;
  txKbps: number;
  createdAt: Date;
}

export interface NatVpsChartPoint {
  time: string;
  fullTime: string;
  timestamp: number;
  cpuPct: number;
  ramPct: number;
  ramMb: number;
  diskPct: number;
  rxKbps: number;
  txKbps: number;
  rxMbps: number;
  txMbps: number;
}

export const NAT_VPS_RANGE_CONFIG: Record<
  NatVpsMetricRange,
  { windowMs: number; bucketMs: number; label: string }
> = {
  '1h': { windowMs: 60 * 60 * 1000, bucketMs: 60 * 1000, label: 'Last 1 Hour' },
  '12h': { windowMs: 12 * 60 * 60 * 1000, bucketMs: 5 * 60 * 1000, label: 'Last 12 Hours' },
  '24h': { windowMs: 24 * 60 * 60 * 1000, bucketMs: 10 * 60 * 1000, label: 'Last 24 Hours' },
};

export function normalizeNatVpsMetricRange(raw?: string | null): NatVpsMetricRange {
  if (raw === '12h' || raw === '24h') return raw;
  return '1h';
}

function formatChartTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatFullTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Aggregates raw 1-minute NatVpsMetric rows into evenly-sized time buckets
 * for 1h (1m), 12h (5m), or 24h (10m) charts.
 */
export function aggregateNatVpsMetrics(
  rows: RawNatVpsMetricRow[],
  range: NatVpsMetricRange
): NatVpsChartPoint[] {
  if (rows.length === 0) return [];
  const { bucketMs } = NAT_VPS_RANGE_CONFIG[range];

  const buckets = new Map<number, RawNatVpsMetricRow[]>();
  for (const row of rows) {
    const ts = row.createdAt.getTime();
    const bucketKey = Math.floor(ts / bucketMs) * bucketMs;
    const list = buckets.get(bucketKey);
    if (list) {
      list.push(row);
    } else {
      buckets.set(bucketKey, [row]);
    }
  }

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
  return sortedKeys.map((bucketTs) => {
    const group = buckets.get(bucketTs)!;
    const n = group.length;
    const avg = (fn: (r: RawNatVpsMetricRow) => number) =>
      group.reduce((acc, r) => acc + fn(r), 0) / n;

    const rxKbps = Number(avg((r) => r.rxKbps).toFixed(1));
    const txKbps = Number(avg((r) => r.txKbps).toFixed(1));

    return {
      time: formatChartTime(bucketTs),
      fullTime: formatFullTime(bucketTs),
      timestamp: bucketTs,
      cpuPct: Number(avg((r) => r.cpuPercent).toFixed(1)),
      ramPct: Number(avg((r) => r.memoryPercent).toFixed(1)),
      ramMb: Math.round(avg((r) => r.memoryUsedMb)),
      diskPct: Number(avg((r) => r.diskPercent).toFixed(1)),
      rxKbps,
      txKbps,
      rxMbps: Number((rxKbps / 1000).toFixed(2)),
      txMbps: Number((txKbps / 1000).toFixed(2)),
    };
  });
}
