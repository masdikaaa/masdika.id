'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { TrendingUp, ShieldAlert, ShieldCheck, AlertTriangle, RefreshCw, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useTheme } from '@/components/ThemeProvider';
import { formatRupiah } from '@/lib/billing';

interface AdminGuardItem {
  id: number;
  userId: number;
  userName: string;
  userEmail: string;
  userBalanceRp: number;
  serviceCategory: string;
  serviceLabel: string;
  monthlyLimitRp: number;
  alertThresholdPct: number;
  enforceHardStop: boolean;
  isEnabled: boolean;
  usedRp: number;
  usagePct: number;
  status: 'OK' | 'WARNING' | 'EXCEEDED';
}

interface CustomerFinOpsSummary {
  userId: number;
  name: string;
  email: string;
  balanceRp: number;
  activeHourlyBurnRp: number;
  avgDailyTotalBurn7dRp: number;
  mtdTotalSpendRp: number;
  estimatedDaysRemaining: number | null;
}

export default function AdminCostExplorerPage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [guards, setGuards] = useState<AdminGuardItem[]>([]);
  const [customers, setCustomers] = useState<CustomerFinOpsSummary[]>([]);
  const [stats, setStats] = useState({
    totalGuards: 0,
    exceededGuards: 0,
    warningGuards: 0,
    hardStopEnabled: 0,
  });

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch('/api/admin/cost-explorer', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load FinOps monitor');
      setGuards(json.guards ?? []);
      setCustomers(json.customerSummaries ?? []);
      setStats(
        json.stats ?? {
          totalGuards: 0,
          exceededGuards: 0,
          warningGuards: 0,
          hardStopEnabled: 0,
        }
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load FinOps monitor');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const cardBg = isDark
    ? 'bg-[#09090b] border-white/[0.08] text-white shadow-2xs'
    : 'bg-white border-slate-200/90 text-slate-900 shadow-2xs';
  const mutedText = isDark ? 'text-zinc-400' : 'text-slate-500';

  if (loading) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Cost &amp; Budget Guard Monitor
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                isDark
                  ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400'
                  : 'bg-cyan-50 border-cyan-200 text-cyan-700'
              }`}
            >
              <TrendingUp className="w-3 h-3" /> FinOps Monitor
            </span>
          </div>
          <p className={`text-xs sm:text-sm ${mutedText}`}>
            Platform-wide FinOps telemetry, customer 7-day burn runway, and active Budget Guard rules.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadData(true)}
          disabled={refreshing}
          className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border flex items-center gap-2 self-start cursor-pointer transition ${
            isDark
              ? 'border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-cyan-400' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`rounded-2xl border p-5 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium uppercase ${mutedText}`}>Total Budget Guards</span>
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.totalGuards}</div>
        </div>
        <div className={`rounded-2xl border p-5 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium uppercase ${mutedText}`}>Exceeded Caps</span>
            <ShieldAlert className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-400">{stats.exceededGuards}</div>
        </div>
        <div className={`rounded-2xl border p-5 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium uppercase ${mutedText}`}>Near Threshold</span>
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-400">{stats.warningGuards}</div>
        </div>
        <div className={`rounded-2xl border p-5 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium uppercase ${mutedText}`}>Hard Stop Active</span>
            <Users className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.hardStopEnabled}</div>
        </div>
      </div>

      {/* Customer Burn & Runway Table */}
      <div className={`rounded-2xl border p-5 ${cardBg}`}>
        <h2 className="mb-4 text-base font-semibold">Top Customer Spend &amp; Runway</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead>
              <tr className={`border-b text-xs uppercase ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                <th className="pb-3 font-semibold">Customer</th>
                <th className="pb-3 font-semibold">Balance</th>
                <th className="pb-3 font-semibold">Hourly Burn</th>
                <th className="pb-3 font-semibold">Avg Daily (7D)</th>
                <th className="pb-3 font-semibold">MTD Spend</th>
                <th className="pb-3 font-semibold">Est. Runway</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`py-6 text-center text-xs ${mutedText}`}>
                    No active customer FinOps data yet.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.userId}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold">{c.name}</div>
                      <div className={`text-xs ${mutedText}`}>{c.email}</div>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs">{formatRupiah(c.balanceRp)}</td>
                    <td className="py-3 pr-4 font-mono text-xs">{formatRupiah(c.activeHourlyBurnRp)}/hr</td>
                    <td className="py-3 pr-4 font-mono text-xs">{formatRupiah(c.avgDailyTotalBurn7dRp)}/day</td>
                    <td className="py-3 pr-4 font-mono text-xs font-semibold">{formatRupiah(c.mtdTotalSpendRp)}</td>
                    <td className="py-3 text-xs">
                      {c.estimatedDaysRemaining !== null ? `${c.estimatedDaysRemaining} days` : 'Unlimited'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* All Budget Guards Table */}
      <div className={`rounded-2xl border p-5 ${cardBg}`}>
        <h2 className="mb-4 text-base font-semibold">Customer Budget Guards ({guards.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead>
              <tr className={`border-b text-xs uppercase ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                <th className="pb-3 font-semibold">Customer</th>
                <th className="pb-3 font-semibold">Scope</th>
                <th className="pb-3 font-semibold">Used / Limit</th>
                <th className="pb-3 font-semibold">Mode</th>
                <th className="pb-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
              {guards.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`py-6 text-center text-xs ${mutedText}`}>
                    No Budget Guard rules created by customers yet.
                  </td>
                </tr>
              ) : (
                guards.map((g) => (
                  <tr key={g.id}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold">{g.userName}</div>
                      <div className={`text-xs ${mutedText}`}>{g.userEmail}</div>
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium">{g.serviceLabel}</td>
                    <td className="py-3 pr-4 font-mono text-xs">
                      {formatRupiah(g.usedRp)} / {formatRupiah(g.monthlyLimitRp)} ({g.usagePct}%)
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {g.enforceHardStop ? 'Hard Stop' : `Alert (${g.alertThresholdPct}%)`}
                    </td>
                    <td className="py-3 text-xs font-semibold">
                      <span
                        className={
                          g.status === 'EXCEEDED'
                            ? 'text-rose-400'
                            : g.status === 'WARNING'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }
                      >
                        {g.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
