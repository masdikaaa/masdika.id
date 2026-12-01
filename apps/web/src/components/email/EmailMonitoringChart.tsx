"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, AlertTriangle, CheckCircle2, Mail, Send } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";

interface EmailLogItem {
  id?: string;
  type: string;
  sender?: string;
  recipient?: string;
  eventTime?: string;
  code?: number | null;
  message?: string;
}

interface EmailMonitoringChartProps {
  logs: EmailLogItem[];
  dailySendLimit: number;
  planName: string;
}

export function EmailMonitoringChart({ logs, dailySendLimit, planName }: EmailMonitoringChartProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [chartType, setChartType] = useState<"area" | "bar">("area");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const { kpis, series } = useMemo(() => {
    const delivered = logs.filter((l) => l.type === "Delivery").length;
    const queued = logs.filter((l) => l.type === "Reception").length;
    const issues = logs.filter((l) => l.type === "Bounce" || l.type === "TransientFailure").length;
    const totalAttempts = delivered + issues;
    const deliveryRate = totalAttempts > 0 ? Math.round((delivered / totalAttempts) * 1000) / 10 : 100;

    // Count outbound deliveries in last 24 hours
    const cutoff24h = nowMs - 24 * 60 * 60 * 1000;
    const sent24h = logs.filter(
      (l) => l.type === "Delivery" && l.eventTime && new Date(l.eventTime).getTime() >= cutoff24h
    ).length;

    // Build hourly timeline buckets for the last 12 hours (or matching log hours)
    const now = new Date(nowMs);
    const bucketMap = new Map<string, { label: string; delivered: number; queued: number; issues: number }>();

    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 60 * 60 * 1000);
      const key = `${String(d.getHours()).padStart(2, "0")}:00`;
      bucketMap.set(key, { label: key, delivered: 0, queued: 0, issues: 0 });
    }

    for (const l of logs) {
      if (!l.eventTime) continue;
      const d = new Date(l.eventTime);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${String(d.getHours()).padStart(2, "0")}:00`;
      if (!bucketMap.has(key)) {
        bucketMap.set(key, { label: key, delivered: 0, queued: 0, issues: 0 });
      }
      const entry = bucketMap.get(key)!;
      if (l.type === "Delivery") entry.delivered += 1;
      else if (l.type === "Reception") entry.queued += 1;
      else if (l.type === "Bounce" || l.type === "TransientFailure") entry.issues += 1;
    }

    return {
      kpis: { delivered, queued, issues, deliveryRate, sent24h },
      series: Array.from(bucketMap.values()),
    };
  }, [logs, nowMs]);

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
      <div
        className={cn(
          "rounded-xl border px-3.5 py-2.5 shadow-xl text-xs space-y-1.5 backdrop-blur-md",
          isDark ? "bg-[#0c0c0e]/95 border-white/15 text-zinc-100" : "bg-white/95 border-slate-200 text-slate-900"
        )}
      >
        <div className="font-mono font-bold text-cyan-400">{label}</div>
        {payload.map((entry: any) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[11px]">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-mono font-bold">{entry.value}</span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 4 Telemetry KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: "Delivered",
            value: kpis.delivered,
            sub: `${kpis.deliveryRate}% success rate`,
            icon: CheckCircle2,
            accent: "text-emerald-400",
          },
          {
            label: "Accepted / Queued",
            value: kpis.queued,
            sub: "Processed by relay",
            icon: Send,
            accent: "text-cyan-400",
          },
          {
            label: "Bounced / Deferred",
            value: kpis.issues,
            sub: kpis.issues === 0 ? "Reputation healthy" : "Inspect SMTP codes",
            icon: AlertTriangle,
            accent: kpis.issues > 0 ? "text-rose-400" : "text-emerald-400",
          },
          {
            label: "24h Quota Used",
            value: `${kpis.sent24h} / ${dailySendLimit.toLocaleString()}`,
            sub: planName,
            icon: Mail,
            accent: "text-cyan-400",
          },
        ].map((card) => (
          <div
            key={card.label}
            className={cn(
              "rounded-2xl border p-4 shadow-2xs transition-colors",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className={cn("text-[10px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
                {card.label}
              </span>
              <card.icon className={cn("w-4 h-4 shrink-0", card.accent)} />
            </div>
            <div className={cn("text-lg sm:text-xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {card.value}
            </div>
            <div className={cn("text-[11px] mt-0.5 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Monitoring Chart Card */}
      <div
        className={cn(
          "rounded-2xl border p-4 sm:p-5 shadow-2xs space-y-4",
          isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
        )}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                Delivery &amp; Reputation Telemetry
              </h3>
              <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>
                Hourly outbound delivery, relay queue throughput, and bounce monitoring.
              </p>
            </div>
          </div>

          <div
            className={cn(
              "inline-flex items-center gap-1 p-1 rounded-xl border self-start sm:self-auto",
              isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200"
            )}
          >
            <button
              type="button"
              onClick={() => setChartType("area")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                chartType === "area"
                  ? "bg-cyan-400 text-slate-950 shadow-xs"
                  : isDark
                  ? "text-zinc-400 hover:text-white"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setChartType("bar")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                chartType === "bar"
                  ? "bg-cyan-400 text-slate-950 shadow-xs"
                  : isDark
                  ? "text-zinc-400 hover:text-white"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Breakdown
            </button>
          </div>
        </div>

        <div className="h-[220px] sm:h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "area" ? (
              <AreaChart data={series} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="emailDeliveredGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="emailQueuedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="emailIssueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)"} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: isDark ? "#a1a1aa" : "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: isDark ? "#a1a1aa" : "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ stroke: isDark ? "rgba(34, 211, 238, 0.25)" : "rgba(15, 23, 42, 0.15)", strokeWidth: 1 }}
                  content={<CustomTooltip />}
                />
                <Area type="monotone" dataKey="delivered" name="Delivered" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#emailDeliveredGrad)" />
                <Area type="monotone" dataKey="queued" name="Queued" stroke="#22d3ee" strokeWidth={2} fillOpacity={1} fill="url(#emailQueuedGrad)" />
                <Area type="monotone" dataKey="issues" name="Bounce / Defer" stroke="#f43f5e" strokeWidth={2} fillOpacity={1} fill="url(#emailIssueGrad)" />
              </AreaChart>
            ) : (
              <BarChart data={series} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)"} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: isDark ? "#a1a1aa" : "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: isDark ? "#a1a1aa" : "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? "rgba(34, 211, 238, 0.07)" : "rgba(15, 23, 42, 0.05)", radius: 6 }}
                  content={<CustomTooltip />}
                />
                <Bar dataKey="delivered" name="Delivered" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="queued" name="Queued" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                <Bar dataKey="issues" name="Bounce / Defer" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
