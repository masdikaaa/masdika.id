import { describe, it, expect } from 'vitest';
import {
  aggregateNatVpsMetrics,
  normalizeNatVpsMetricRange,
  type RawNatVpsMetricRow,
} from '../nat-vps-metrics-history';

describe('nat-vps-metrics-history', () => {
  it('normalizes range values safely', () => {
    expect(normalizeNatVpsMetricRange('1h')).toBe('1h');
    expect(normalizeNatVpsMetricRange('12h')).toBe('12h');
    expect(normalizeNatVpsMetricRange('24h')).toBe('24h');
    expect(normalizeNatVpsMetricRange('invalid')).toBe('1h');
    expect(normalizeNatVpsMetricRange(null)).toBe('1h');
  });

  it('returns empty array when no rows exist', () => {
    expect(aggregateNatVpsMetrics([], '1h')).toEqual([]);
  });

  it('keeps 1-minute resolution for 1h range', () => {
    const base = new Date('2026-12-14T07:00:00Z').getTime();
    const rows: RawNatVpsMetricRow[] = [
      {
        cpuPercent: 10,
        memoryPercent: 20,
        memoryUsedMb: 100,
        diskPercent: 30,
        rxKbps: 500,
        txKbps: 250,
        createdAt: new Date(base),
      },
      {
        cpuPercent: 20,
        memoryPercent: 30,
        memoryUsedMb: 150,
        diskPercent: 30,
        rxKbps: 1500,
        txKbps: 500,
        createdAt: new Date(base + 60_000),
      },
    ];

    const res = aggregateNatVpsMetrics(rows, '1h');
    expect(res).toHaveLength(2);
    expect(res[0].cpuPct).toBe(10);
    expect(res[1].rxMbps).toBe(1.5);
    expect(res[1].txMbps).toBe(0.5);
  });

  it('aggregates into 5-minute buckets for 12h range', () => {
    const base = new Date('2026-12-14T07:00:00Z').getTime();
    const rows: RawNatVpsMetricRow[] = [
      {
        cpuPercent: 10,
        memoryPercent: 20,
        memoryUsedMb: 100,
        diskPercent: 40,
        rxKbps: 100,
        txKbps: 200,
        createdAt: new Date(base + 60_000), // 07:01 -> 07:00 bucket
      },
      {
        cpuPercent: 30,
        memoryPercent: 40,
        memoryUsedMb: 200,
        diskPercent: 40,
        rxKbps: 300,
        txKbps: 400,
        createdAt: new Date(base + 2 * 60_000), // 07:02 -> 07:00 bucket
      },
      {
        cpuPercent: 50,
        memoryPercent: 60,
        memoryUsedMb: 300,
        diskPercent: 42,
        rxKbps: 500,
        txKbps: 600,
        createdAt: new Date(base + 6 * 60_000), // 07:06 -> 07:05 bucket
      },
    ];

    const res = aggregateNatVpsMetrics(rows, '12h');
    expect(res).toHaveLength(2);
    expect(res[0].cpuPct).toBe(20);
    expect(res[0].ramPct).toBe(30);
    expect(res[0].ramMb).toBe(150);
    expect(res[0].rxKbps).toBe(200);
    expect(res[0].txKbps).toBe(300);
    expect(res[1].cpuPct).toBe(50);
  });

  it('aggregates into 10-minute buckets for 24h range', () => {
    const base = new Date('2026-12-14T07:00:00Z').getTime();
    const rows: RawNatVpsMetricRow[] = [
      {
        cpuPercent: 12,
        memoryPercent: 24,
        memoryUsedMb: 120,
        diskPercent: 10,
        rxKbps: 100,
        txKbps: 100,
        createdAt: new Date(base + 1 * 60_000),
      },
      {
        cpuPercent: 18,
        memoryPercent: 26,
        memoryUsedMb: 130,
        diskPercent: 10,
        rxKbps: 200,
        txKbps: 300,
        createdAt: new Date(base + 8 * 60_000),
      },
    ];

    const res = aggregateNatVpsMetrics(rows, '24h');
    expect(res).toHaveLength(1);
    expect(res[0].cpuPct).toBe(15);
    expect(res[0].ramMb).toBe(125);
    expect(res[0].rxKbps).toBe(150);
    expect(res[0].txKbps).toBe(200);
  });
});
