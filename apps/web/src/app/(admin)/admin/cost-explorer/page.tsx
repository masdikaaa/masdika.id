'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { TrendingUp, ShieldAlert, ShieldCheck, AlertTriangle, RefreshCw, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useTheme } from '@/components/ThemeProvider';
import { formatRupiah } from '@/lib/billing';
import { Pagination } from '@/components/ui/Pagination';
import { cn } from '@/lib/utils';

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
  const [customerPage, setCustomerPage] = useState(1);
  const [guardPage, setGuardPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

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

  const totalCustomerPages = Math.ceil(customers.length / ITEMS_PER_PAGE);
  const paginatedCustomers = customers.slice(
    (customerPage - 1) * ITEMS_PER_PAGE,
    customerPage * ITEMS_PER_PAGE
  );

  const totalGuardPages = Math.ceil(guards.length / ITEMS_PER_PAGE);
  const paginatedGuards = guards.slice(
    (guardPage - 1) * ITEMS_PER_PAGE,
    guardPage * ITEMS_PER_PAGE
  );

  return (
    <div className="space-y-6 pb-10">
      {/* Header matching Revenue Monitoring */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className={cn('text-xl sm:text-2xl font-bold tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
            Cost &amp; Budget Guard Monitor
          </h1>
          <p className={cn('text-xs sm:text-sm', mutedText)}>
            Platform-wide FinOps telemetry, customer 7-day burn runway, and active Budget Guard rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
          <span
            className={cn(
              'h-10 px-4 rounded-xl text-xs font-bold border inline-flex items-center',
              isDark
                ? 'bg-cyan-500/10 border-cyan-500/25 text-cyan-400'
                : 'bg-cyan-50 border-cyan-200 text-cyan-700'
            )}
          >
            Active Customers: {customers.length}
          </span>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className={cn(
              'h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border flex items-center gap-2 cursor-pointer transition',
              isDark
                ? 'border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            )}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin text-cyan-400')} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Cards matching Revenue Monitoring */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={cn('rounded-2xl border p-5 transition-all', cardBg)}>
          <div className="flex items-center justify-between gap-2">
            <span className={cn('text-[11px] font-bold uppercase tracking-wider', mutedText)}>
              Total Budget Guards
            </span>
            <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center shrink-0', isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight">{stats.totalGuards}</div>
          <div className="mt-1.5 text-xs font-medium text-cyan-400">Configured customer rules</div>
        </div>

        <div className={cn('rounded-2xl border p-5 transition-all', cardBg)}>
          <div className="flex items-center justify-between gap-2">
            <span className={cn('text-[11px] font-bold uppercase tracking-wider', mutedText)}>
              Exceeded Caps
            </span>
            <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center shrink-0', isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-rose-400' : 'bg-rose-50 border-rose-200 text-rose-600')}>
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-rose-400">{stats.exceededGuards}</div>
          <div className="mt-1.5 text-xs font-medium text-cyan-400">100%+ monthly limit reached</div>
        </div>

        <div className={cn('rounded-2xl border p-5 transition-all', cardBg)}>
          <div className="flex items-center justify-between gap-2">
            <span className={cn('text-[11px] font-bold uppercase tracking-wider', mutedText)}>
              Near Threshold
            </span>
            <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center shrink-0', isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-amber-400' : 'bg-amber-50 border-amber-200 text-amber-600')}>
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-amber-400">{stats.warningGuards}</div>
          <div className="mt-1.5 text-xs font-medium text-cyan-400">Warning alerts triggered</div>
        </div>

        <div className={cn('rounded-2xl border p-5 transition-all', cardBg)}>
          <div className="flex items-center justify-between gap-2">
            <span className={cn('text-[11px] font-bold uppercase tracking-wider', mutedText)}>
              Hard Stop Active
            </span>
            <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center shrink-0', isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight">{stats.hardStopEnabled}</div>
          <div className="mt-1.5 text-xs font-medium text-cyan-400">AI Gateway auto-pause guards</div>
        </div>
      </div>

      {/* Customer Burn & Runway Table */}
      <div className={cn('rounded-2xl border overflow-hidden', cardBg)}>
        <div className={cn('px-5 py-4 border-b flex items-center justify-between', isDark ? 'border-white/[0.06]' : 'border-slate-200')}>
          <h2 className="text-base font-bold">Top Customer Spend &amp; Runway</h2>
          <span className={cn('text-xs font-mono', mutedText)}>{customers.length} accounts</span>
        </div>

        {customers.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className={cn('w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center', isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
              <Users className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold">No Active FinOps Telemetry Yet</h3>
            <p className={cn('text-xs max-w-md mx-auto', mutedText)}>
              Customer hourly burn rates, 7-day averages, and runway forecasts will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead>
                  <tr className={cn('border-b text-[11px] font-bold uppercase tracking-wider', isDark ? 'border-white/[0.06] text-zinc-400 bg-[#0a0a0c]' : 'border-slate-200 text-slate-500 bg-slate-50')}>
                    <th className="py-3.5 px-5">Customer</th>
                    <th className="py-3.5 px-4">Balance</th>
                    <th className="py-3.5 px-4">Hourly Burn</th>
                    <th className="py-3.5 px-4">Avg Daily (7D)</th>
                    <th className="py-3.5 px-4">MTD Spend</th>
                    <th className="py-3.5 px-5 text-right">Est. Runway</th>
                  </tr>
                </thead>
                <tbody className={cn('divide-y text-xs', isDark ? 'divide-white/[0.05]' : 'divide-slate-100')}>
                  {paginatedCustomers.map((c) => (
                    <tr key={c.userId} className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}>
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-sm">{c.name}</div>
                        <div className={cn('text-xs', mutedText)}>{c.email}</div>
                      </td>
                      <td className="py-3.5 px-4 font-mono">{formatRupiah(c.balanceRp)}</td>
                      <td className="py-3.5 px-4 font-mono">{formatRupiah(c.activeHourlyBurnRp)}/hr</td>
                      <td className="py-3.5 px-4 font-mono">{formatRupiah(c.avgDailyTotalBurn7dRp)}/day</td>
                      <td className="py-3.5 px-4 font-mono font-bold text-cyan-400">{formatRupiah(c.mtdTotalSpendRp)}</td>
                      <td className="py-3.5 px-5 text-right font-mono">
                        {c.estimatedDaysRemaining !== null ? `${c.estimatedDaysRemaining} days` : 'Unlimited'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalCustomerPages > 1 && (
              <div className={cn('p-4 border-t flex justify-center', isDark ? 'border-white/[0.06]' : 'border-slate-200')}>
                <Pagination
                  currentPage={customerPage}
                  totalPages={totalCustomerPages}
                  onPageChange={setCustomerPage}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* All Budget Guards Table */}
      <div className={cn('rounded-2xl border overflow-hidden', cardBg)}>
        <div className={cn('px-5 py-4 border-b flex items-center justify-between', isDark ? 'border-white/[0.06]' : 'border-slate-200')}>
          <h2 className="text-base font-bold">Customer Budget Guards</h2>
          <span className={cn('text-xs font-mono', mutedText)}>{guards.length} rules</span>
        </div>

        {guards.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className={cn('w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center', isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold">No Budget Guards Configured Yet</h3>
            <p className={cn('text-xs max-w-md mx-auto', mutedText)}>
              Customer monthly spend caps and AI Gateway Hard Stop rules will appear here once created.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead>
                  <tr className={cn('border-b text-[11px] font-bold uppercase tracking-wider', isDark ? 'border-white/[0.06] text-zinc-400 bg-[#0a0a0c]' : 'border-slate-200 text-slate-500 bg-slate-50')}>
                    <th className="py-3.5 px-5">Customer</th>
                    <th className="py-3.5 px-4">Scope</th>
                    <th className="py-3.5 px-4">Used / Limit</th>
                    <th className="py-3.5 px-4">Mode</th>
                    <th className="py-3.5 px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className={cn('divide-y text-xs', isDark ? 'divide-white/[0.05]' : 'divide-slate-100')}>
                  {paginatedGuards.map((g) => (
                    <tr key={g.id} className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}>
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-sm">{g.userName}</div>
                        <div className={cn('text-xs', mutedText)}>{g.userEmail}</div>
                      </td>
                      <td className="py-3.5 px-4 font-medium">{g.serviceLabel}</td>
                      <td className="py-3.5 px-4 font-mono">
                        {formatRupiah(g.usedRp)} / {formatRupiah(g.monthlyLimitRp)} ({g.usagePct}%)
                      </td>
                      <td className="py-3.5 px-4">
                        {g.enforceHardStop ? 'Hard Stop' : `Alert (${g.alertThresholdPct}%)`}
                      </td>
                      <td className="py-3.5 px-5 text-right font-bold">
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
                  ))}
                </tbody>
              </table>
            </div>
            {totalGuardPages > 1 && (
              <div className={cn('p-4 border-t flex justify-center', isDark ? 'border-white/[0.06]' : 'border-slate-200')}>
                <Pagination
                  currentPage={guardPage}
                  totalPages={totalGuardPages}
                  onPageChange={setGuardPage}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
