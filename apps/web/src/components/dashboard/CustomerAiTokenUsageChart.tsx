'use client';

import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '@/components/ThemeProvider';
import { cn } from '@/lib/utils';
import { HorizontalScrollRow } from '@/components/ui/HorizontalScrollRow';
import { Activity, Zap, ArrowDownLeft, ArrowUpRight, Database } from 'lucide-react';

export interface CustomerTokenTimelineEntry {
  date: string;
  fullDate: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  costRp: number;
}

interface CustomerAiTokenUsageChartProps {
  data: CustomerTokenTimelineEntry[];
}

export function CustomerAiTokenUsageChart({ data }: CustomerAiTokenUsageChartProps) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [metric, setMetric] = useState<'total' | 'breakdown'>('total');

  const chartData = useMemo(() => {
    return data || [];
  }, [data]);

  const totals = useMemo(() => {
    return chartData.reduce(
      (acc, item) => {
        acc.totalTokens += item.totalTokens || 0;
        acc.inputTokens += item.inputTokens || 0;
        acc.outputTokens += item.outputTokens || 0;
        acc.cachedTokens += item.cachedTokens || 0;
        acc.requests += item.requests || 0;
        acc.costRp += item.costRp || 0;
        return acc;
      },
      { totalTokens: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, requests: 0, costRp: 0 },
    );
  }, [chartData]);

  const formatTokenNumber = (val: number) => {
    if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(0)}k`;
    return `${val}`;
  };

  return (
    <div
      className={cn(
        'rounded-2xl p-4 sm:p-6 border transition-all space-y-4 shadow-2xs',
        isDark
          ? 'bg-[#111115] border-white/[0.08]'
          : 'bg-white border-slate-200',
      )}
    >
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 border-inherit">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <h2
              className={cn(
                'text-xs sm:text-sm font-bold uppercase tracking-wider',
                isDark ? 'text-white' : 'text-slate-900',
              )}
            >
              Token Usage Trends (Last 14 Days)
            </h2>
          </div>
          <p className={cn('text-[11px] sm:text-xs', isDark ? 'text-zinc-400' : 'text-slate-600')}>
            Daily aggregate token consumption, cache hits, and request volume for your account.
          </p>
        </div>

        {/* View Toggle - Strictly Cyan & Smooth horizontal swipe with hidden scrollbar */}
        <HorizontalScrollRow
          isDark={isDark}
          className="w-full sm:w-auto bg-slate-100 dark:bg-white/[0.04] p-1 rounded-xl border border-slate-200 dark:border-white/[0.08]"
          innerClassName="gap-1"
        >
          <button
            type="button"
            onClick={() => setMetric('total')}
            className={cn(
              'flex-1 sm:flex-initial text-center justify-center px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
              metric === 'total'
                ? 'bg-cyan-400 text-slate-950 font-bold shadow-xs'
                : isDark
                ? 'text-zinc-400 hover:text-white'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            Total Tokens
          </button>
          <button
            type="button"
            onClick={() => setMetric('breakdown')}
            className={cn(
              'flex-1 sm:flex-initial text-center justify-center px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
              metric === 'breakdown'
                ? 'bg-cyan-400 text-slate-950 font-bold shadow-xs'
                : isDark
                ? 'text-zinc-400 hover:text-white'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            Breakdown
          </button>
        </HorizontalScrollRow>
      </div>

      {/* Quick Summary Badges - Cyan Monochromatic Theme */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        {/* Total 14-Day Tokens */}
        <div
          className={cn(
            'p-2.5 sm:p-3 rounded-xl border transition-all',
            isDark ? 'bg-black/30 border-cyan-500/20' : 'bg-cyan-50/50 border-cyan-200/80',
          )}
        >
          <div className={cn('flex items-center gap-1.5 text-[11px] font-semibold', isDark ? 'text-cyan-400' : 'text-cyan-700')}>
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">14-Day Total</span>
          </div>
          <div
            className={cn(
              'text-base sm:text-lg font-black font-mono mt-1 truncate',
              isDark ? 'text-white' : 'text-slate-900',
            )}
          >
            {formatTokenNumber(totals.totalTokens)}
          </div>
          <div className={cn('text-[10px] truncate', isDark ? 'text-zinc-500' : 'text-slate-500')}>
            {totals.totalTokens.toLocaleString('id-ID')} tokens
          </div>
        </div>

        {/* Input Tokens */}
        <div
          className={cn(
            'p-2.5 sm:p-3 rounded-xl border transition-all',
            isDark ? 'bg-black/30 border-cyan-500/15' : 'bg-slate-50 border-slate-200',
          )}
        >
          <div className={cn('flex items-center gap-1.5 text-[11px] font-medium', isDark ? 'text-cyan-400' : 'text-sky-700')}>
            <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Input Tokens</span>
          </div>
          <div
            className={cn(
              'text-base sm:text-lg font-black font-mono mt-1 truncate',
              isDark ? 'text-white' : 'text-slate-900',
            )}
          >
            {formatTokenNumber(totals.inputTokens)}
          </div>
          <div className={cn('text-[10px] truncate', isDark ? 'text-zinc-500' : 'text-slate-500')}>
            {totals.inputTokens.toLocaleString('id-ID')} tokens
          </div>
        </div>

        {/* Output Tokens */}
        <div
          className={cn(
            'p-2.5 sm:p-3 rounded-xl border transition-all',
            isDark ? 'bg-black/30 border-cyan-500/15' : 'bg-slate-50 border-slate-200',
          )}
        >
          <div className={cn('flex items-center gap-1.5 text-[11px] font-medium', isDark ? 'text-cyan-500' : 'text-teal-700')}>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Output Tokens</span>
          </div>
          <div
            className={cn(
              'text-base sm:text-lg font-black font-mono mt-1 truncate',
              isDark ? 'text-white' : 'text-slate-900',
            )}
          >
            {formatTokenNumber(totals.outputTokens)}
          </div>
          <div className={cn('text-[10px] truncate', isDark ? 'text-zinc-500' : 'text-slate-500')}>
            {totals.outputTokens.toLocaleString('id-ID')} tokens
          </div>
        </div>

        {/* Cached Tokens */}
        <div
          className={cn(
            'p-2.5 sm:p-3 rounded-xl border transition-all',
            isDark ? 'bg-black/30 border-cyan-500/15' : 'bg-slate-50 border-slate-200',
          )}
        >
          <div className={cn('flex items-center gap-1.5 text-[11px] font-medium', isDark ? 'text-cyan-300' : 'text-cyan-800')}>
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Cached Tokens</span>
          </div>
          <div
            className={cn(
              'text-base sm:text-lg font-black font-mono mt-1 truncate',
              isDark ? 'text-white' : 'text-slate-900',
            )}
          >
            {formatTokenNumber(totals.cachedTokens)}
          </div>
          <div className={cn('text-[10px] truncate', isDark ? 'text-zinc-500' : 'text-slate-500')}>
            {totals.cachedTokens.toLocaleString('id-ID')} tokens
          </div>
        </div>
      </div>

      {/* Chart Canvas - Responsive & Pure Cyan */}
      <div className="h-[200px] sm:h-[250px] md:h-[270px] w-full pt-1 sm:pt-2">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <AreaChart
            data={chartData}
            margin={{
              top: 8,
              right: 8,
              left: 0,
              bottom: 0,
            }}
          >
            <defs>
              {/* Cyan Gradients Only */}
              <linearGradient id="customerCyanTotal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={isDark ? '#06b6d4' : '#0891b2'} stopOpacity={isDark ? 0.35 : 0.28} />
                <stop offset="95%" stopColor={isDark ? '#06b6d4' : '#0891b2'} stopOpacity={isDark ? 0.0 : 0.02} />
              </linearGradient>
              <linearGradient id="customerCyanInput" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={isDark ? '#22d3ee' : '#0284c7'} stopOpacity={isDark ? 0.28 : 0.24} />
                <stop offset="95%" stopColor={isDark ? '#22d3ee' : '#0284c7'} stopOpacity={isDark ? 0.0 : 0.02} />
              </linearGradient>
              <linearGradient id="customerCyanOutput" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={isDark ? '#0891b2' : '#0d9488'} stopOpacity={isDark ? 0.28 : 0.24} />
                <stop offset="95%" stopColor={isDark ? '#0891b2' : '#0d9488'} stopOpacity={isDark ? 0.0 : 0.02} />
              </linearGradient>
              <linearGradient id="customerCyanCache" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={isDark ? '#67e8f9' : '#0e7490'} stopOpacity={isDark ? 0.22 : 0.2} />
                <stop offset="95%" stopColor={isDark ? '#67e8f9' : '#0e7490'} stopOpacity={isDark ? 0.0 : 0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke={isDark ? '#27272a' : '#cbd5e1'}
              vertical={false}
            />
            <XAxis
              dataKey="date"
              stroke={isDark ? '#71717a' : '#475569'}
              fontSize={10}
              tickLine={false}
              axisLine={false}
              tickMargin={6}
            />
            <YAxis
              stroke={isDark ? '#71717a' : '#475569'}
              tickLine={false}
              axisLine={false}
              width={48}
              tick={({ y, payload }) => (
                <text
                  x={0}
                  y={y}
                  dy={4}
                  textAnchor="start"
                  fill={isDark ? '#71717a' : '#475569'}
                  fontSize={10}
                >
                  {formatTokenNumber(Number(payload?.value ?? 0))}
                </text>
              )}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  const entry = payload[0].payload as CustomerTokenTimelineEntry;
                  return (
                    <div
                      className={cn(
                        'border rounded-xl p-3 shadow-xl text-xs space-y-2 min-w-[190px] max-w-[260px]',
                        isDark
                          ? 'bg-[#0f1015] border-cyan-500/30 text-white'
                          : 'bg-white border-cyan-200 text-slate-900 shadow-md',
                      )}
                    >
                      <div className="flex items-center justify-between border-b pb-1.5 border-inherit">
                        <span className="font-bold">{label}</span>
                        <span className="text-[10px] text-zinc-500 font-mono">
                          {entry.requests} req{entry.requests !== 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="space-y-1 font-mono text-[11px]">
                        <div className={cn('flex items-center justify-between', isDark ? 'text-cyan-400' : 'text-cyan-700')}>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />
                            Total Tokens:
                          </span>
                          <span className="font-bold">
                            {entry.totalTokens.toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className={cn('flex items-center justify-between', isDark ? 'text-cyan-300' : 'text-sky-700')}>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
                            Input:
                          </span>
                          <span>{entry.inputTokens.toLocaleString('id-ID')}</span>
                        </div>
                        <div className={cn('flex items-center justify-between', isDark ? 'text-cyan-500' : 'text-teal-700')}>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-teal-500 shrink-0" />
                            Output:
                          </span>
                          <span>{entry.outputTokens.toLocaleString('id-ID')}</span>
                        </div>
                        {entry.cachedTokens > 0 && (
                          <div className={cn('flex items-center justify-between', isDark ? 'text-cyan-200' : 'text-slate-700')}>
                            <span className="flex items-center gap-1.5">
                              <span className={cn('w-2 h-2 rounded-full shrink-0', isDark ? 'bg-cyan-200' : 'bg-cyan-600')} />
                              Cached:
                            </span>
                            <span className="font-semibold">{entry.cachedTokens.toLocaleString('id-ID')}</span>
                          </div>
                        )}
                        <div className={cn('flex items-center justify-between pt-1 border-t border-inherit text-[10px]', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                          <span>Billed:</span>
                          <span className={cn('font-bold', isDark ? 'text-cyan-400' : 'text-cyan-700')}>
                            Rp {(entry.costRp || 0).toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
              cursor={{
                stroke: isDark ? '#06b6d4' : '#0891b2',
                strokeWidth: 1.5,
                strokeDasharray: '4 4',
                fill: 'transparent',
              }}
            />
            {metric === 'total' ? (
              <Area
                type="monotone"
                dataKey="totalTokens"
                name="Total Tokens"
                stroke={isDark ? '#06b6d4' : '#0891b2'}
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#customerCyanTotal)"
                activeDot={{
                  r: 5,
                  fill: isDark ? '#09090b' : '#ffffff',
                  stroke: isDark ? '#06b6d4' : '#0891b2',
                  strokeWidth: 2,
                }}
              />
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="inputTokens"
                  name="Input Tokens"
                  stroke={isDark ? '#22d3ee' : '#0284c7'}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#customerCyanInput)"
                  activeDot={{
                    r: 4,
                    fill: isDark ? '#09090b' : '#ffffff',
                    stroke: isDark ? '#22d3ee' : '#0284c7',
                    strokeWidth: 2,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="outputTokens"
                  name="Output Tokens"
                  stroke={isDark ? '#0891b2' : '#0f766e'}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#customerCyanOutput)"
                  activeDot={{
                    r: 4,
                    fill: isDark ? '#09090b' : '#ffffff',
                    stroke: isDark ? '#0891b2' : '#0f766e',
                    strokeWidth: 2,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cachedTokens"
                  name="Cached Tokens"
                  stroke={isDark ? '#67e8f9' : '#0e7490'}
                  strokeWidth={1.75}
                  fillOpacity={1}
                  fill="url(#customerCyanCache)"
                  activeDot={{
                    r: 4,
                    fill: isDark ? '#09090b' : '#ffffff',
                    stroke: isDark ? '#67e8f9' : '#0e7490',
                    strokeWidth: 2,
                  }}
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
