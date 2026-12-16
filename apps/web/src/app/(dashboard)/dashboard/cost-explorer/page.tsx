'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  TrendingUp,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  Clock,
  Plus,
  Trash2,
  Loader2,
  AlertTriangle,
  SlidersHorizontal,
  RefreshCw,
  CheckCircle2,
  Calendar,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  Cell,
} from 'recharts';
import { toast } from 'sonner';
import { useTheme } from '@/components/ThemeProvider';
import { formatRupiah } from '@/lib/billing';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Select } from '@/components/ui/Select';
import { AdminCheckbox } from '@/components/ui/AdminCheckbox';
import type {
  BudgetGuardStatusItem,
  BudgetScopeCategory,
  CostExplorerPayload,
  CostServiceCategory,
} from '@/lib/cost-explorer';

const SERVICE_OPTIONS: Array<{ value: BudgetScopeCategory; label: string }> = [
  { value: 'ALL', label: 'All Cloud Services (Total Account)' },
  { value: 'vps', label: 'Cloud VPS' },
  { value: 'nat_vps', label: 'NAT VPS' },
  { value: 'database', label: 'Managed Database' },
  { value: 'apps', label: 'Managed Apps' },
  { value: 'app_platform', label: 'App Platform' },
  { value: 'object_storage', label: 'Object Storage (S3)' },
  { value: 'file_cdn', label: 'File CDN' },
  { value: 'email_smtp', label: 'Email & SMTP' },
  { value: 'whatsapp_otp', label: 'WhatsApp OTP' },
  { value: 'network', label: 'Elastic Static IPs' },
  { value: 'ai_gateway', label: 'AI Token Gateway' },
];

export default function CostExplorerPage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [days, setDays] = useState<7 | 14 | 30>(30);
  const [data, setData] = useState<CostExplorerPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formCategory, setFormCategory] = useState<BudgetScopeCategory>('ai_gateway');
  const [formLimit, setFormLimit] = useState('100000');
  const [formThreshold, setFormThreshold] = useState('80');
  const [formHardStop, setFormHardStop] = useState(true);
  const [formEnabled, setFormEnabled] = useState(true);

  const [deleteTarget, setDeleteTarget] = useState<BudgetGuardStatusItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async (selectedDays: 7 | 14 | 30, silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch(`/api/user/cost-explorer?days=${selectedDays}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load Cost Explorer');
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load Cost Explorer');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(days);
  }, [days, loadData]);

  const openBudgetModal = (category: BudgetScopeCategory, existing?: BudgetGuardStatusItem) => {
    setFormCategory(category);
    if (existing) {
      setFormLimit(String(existing.monthlyLimitRp));
      setFormThreshold(String(existing.alertThresholdPct));
      setFormHardStop(existing.enforceHardStop);
      setFormEnabled(existing.isEnabled);
    } else {
      setFormLimit(category === 'ALL' ? '250000' : '50000');
      setFormThreshold('80');
      setFormHardStop(category === 'ai_gateway');
      setFormEnabled(true);
    }
    setModalOpen(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const limitNum = Number(formLimit);
    const thresholdNum = Number(formThreshold);
    if (!Number.isInteger(limitNum) || limitNum < 1000) {
      toast.error('Monthly limit must be at least Rp 1,000');
      return;
    }
    if (!Number.isInteger(thresholdNum) || thresholdNum < 10 || thresholdNum > 100) {
      toast.error('Alert threshold must be between 10% and 100%');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/user/cost-explorer/budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceCategory: formCategory,
          monthlyLimitRp: limitNum,
          alertThresholdPct: thresholdNum,
          enforceHardStop: formCategory === 'ai_gateway' ? formHardStop : false,
          isEnabled: formEnabled,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save Budget Guard');
      toast.success('Budget Guard saved');
      setModalOpen(false);
      await loadData(days, true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save Budget Guard');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBudget = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/user/cost-explorer/budgets/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to delete Budget Guard');
      toast.success('Budget Guard removed');
      setDeleteTarget(null);
      await loadData(days, true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete Budget Guard');
    } finally {
      setDeleting(false);
    }
  };

  const cardBg = isDark
    ? 'bg-[#09090b] border-white/[0.08] text-white shadow-2xs'
    : 'bg-white border-slate-200/90 text-slate-900 shadow-2xs';
  const mutedText = isDark ? 'text-zinc-400' : 'text-slate-500';

  if (loading && !data) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
      </div>
    );
  }

  const summary = data?.summary;
  const breakdown = data?.breakdown ?? [];
  const dailyTrend = data?.dailyTrend ?? [];
  const budgets = data?.budgets ?? [];

  const chartServices = breakdown.filter((b) => b.mtdSpendRp > 0 || b.hourlyRateRp > 0);
  const exceededCount = budgets.filter((b) => b.status === 'EXCEEDED').length;
  const warningCount = budgets.filter((b) => b.status === 'WARNING').length;

  const runoutFormatted = summary?.estimatedRunoutDate
    ? new Date(summary.estimatedRunoutDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'No active burn';

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Cost Explorer &amp; Budget Guard
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                isDark
                  ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400'
                  : 'bg-cyan-50 border-cyan-200 text-cyan-700'
              }`}
            >
              <TrendingUp className="w-3 h-3" /> FinOps &amp; Spend Guard
            </span>
          </div>
          <p className={`text-xs sm:text-sm ${mutedText}`}>
            Real-time FinOps breakdown across all 11 Masdika Cloud services, 7-day burn runway, and automated spend caps.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <div
              className={`inline-flex h-10 flex-1 sm:flex-initial items-center justify-center rounded-xl border p-1 ${
                isDark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-100'
              }`}
            >
              {([7, 14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    days === d
                      ? 'bg-cyan-400 text-slate-950 font-bold shadow-sm'
                      : isDark
                        ? 'text-zinc-400 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => loadData(days, true)}
              disabled={refreshing}
              className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border flex items-center justify-center gap-2 cursor-pointer transition shrink-0 ${
                isDark
                  ? 'border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openBudgetModal('ai_gateway')}
            className="h-10 px-4 rounded-xl text-xs sm:text-sm font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex items-center justify-center gap-2 cursor-pointer shadow-sm transition w-full sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            <span>New Budget Guard</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className={`rounded-2xl border p-4 sm:p-5 transition-all ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
              Balance Runway (7D)
            </span>
            <div className={`p-2 rounded-xl border ${isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-600'}`}>
              <Calendar className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-xl sm:text-2xl font-bold tracking-tight">
            {summary?.estimatedDaysRemaining !== null && summary?.estimatedDaysRemaining !== undefined
              ? `${summary.estimatedDaysRemaining} days`
              : 'Unlimited'}
          </div>
          <p className={`mt-1 text-xs ${mutedText}`}>
            Est. runout: <span className="font-semibold text-cyan-400">{runoutFormatted}</span>
          </p>
        </div>

        <div className={`rounded-2xl border p-4 sm:p-5 transition-all ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
              Avg Daily Burn (7D)
            </span>
            <div className={`p-2 rounded-xl border ${isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-600'}`}>
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-xl sm:text-2xl font-bold tracking-tight">
            {formatRupiah(summary?.avgDailyTotalBurn7dRp ?? 0)}
            <span className={`text-xs font-normal ${mutedText}`}>/day</span>
          </div>
          <p className={`mt-1 text-xs ${mutedText}`}>
            Infra {formatRupiah(summary?.activeHourlyBurnRp ?? 0)}/hr + AI {formatRupiah(summary?.avgDailyAiBurn7dRp ?? 0)}/day
          </p>
        </div>

        <div className={`rounded-2xl border p-4 sm:p-5 transition-all ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
              Month-to-Date Spend
            </span>
            <div className={`p-2 rounded-xl border ${isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-600'}`}>
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-xl sm:text-2xl font-bold tracking-tight">
            {formatRupiah(summary?.mtdTotalSpendRp ?? 0)}
          </div>
          <p className={`mt-1 text-xs ${mutedText}`}>
            Projected infra: {formatRupiah(summary?.monthlyProjectedInfraRp ?? 0)}/mo
          </p>
        </div>

        <div className={`rounded-2xl border p-4 sm:p-5 transition-all ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
              Budget Guards
            </span>
            <div className={`p-2 rounded-xl border ${isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-600'}`}>
              {exceededCount > 0 ? (
                <ShieldAlert className="h-4 w-4 text-rose-400" />
              ) : warningCount > 0 ? (
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
            </div>
          </div>
          <div className="mt-3 text-xl sm:text-2xl font-bold tracking-tight">{budgets.length} Active</div>
          <p className={`mt-1 text-xs ${mutedText}`}>
            {exceededCount > 0 ? (
              <span className="font-semibold text-rose-400">{exceededCount} exceeded</span>
            ) : warningCount > 0 ? (
              <span className="font-semibold text-amber-400">{warningCount} near limit</span>
            ) : (
              <span className="text-emerald-400">All spend within budget</span>
            )}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className={`rounded-2xl border p-5 lg:col-span-2 ${cardBg}`}>
          <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold">Daily Cost Trend ({days} Days)</h2>
              <p className={`text-xs ${mutedText}`}>
                Realized infrastructure invoices &amp; AI Gateway token spend per day
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-500" />
                Infra &amp; PaaS
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-300" />
                AI Gateway
              </span>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyTrend} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="infraGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="aiGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={20}
                />
                <YAxis
                  width={42}
                  tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                />
                <Tooltip
                  cursor={{ stroke: isDark ? '#334155' : '#cbd5e1', strokeWidth: 1 }}
                  contentStyle={{
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    borderColor: isDark ? '#1e293b' : '#cbd5e1',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: isDark ? '#f8fafc' : '#0f172a', fontWeight: 600 }}
                  itemStyle={{ color: isDark ? '#22d3ee' : '#0891b2' }}
                  formatter={(value) => [formatRupiah(Number(value ?? 0))]}
                />
                <Area
                  type="monotone"
                  dataKey="infraRp"
                  name="Infra & PaaS"
                  stackId="1"
                  stroke="#06b6d4"
                  strokeWidth={2}
                  fill="url(#infraGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="aiGatewayRp"
                  name="AI Gateway"
                  stackId="1"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  fill="url(#aiGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`rounded-2xl border p-5 ${cardBg}`}>
          <div className="mb-4">
            <h2 className="text-base font-semibold">MTD Spend by Service</h2>
            <p className={`text-xs ${mutedText}`}>
              Distribution across active cloud categories
            </p>
          </div>

          {chartServices.length === 0 ? (
            <div className={`flex h-72 flex-col items-center justify-center text-center text-xs ${mutedText}`}>
              <Wallet className="mb-2 h-8 w-8 opacity-40" />
              No active service spend recorded yet.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartServices}
                  layout="vertical"
                  margin={{ top: 5, right: 12, left: -8, bottom: 5 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? '#1e293b' : '#e2e8f0'}
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={96}
                    tick={{ fill: isDark ? '#cbd5e1' : '#334155', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)' }}
                    contentStyle={{
                      backgroundColor: isDark ? '#0f172a' : '#ffffff',
                      borderColor: isDark ? '#1e293b' : '#cbd5e1',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                    labelStyle={{ color: isDark ? '#f8fafc' : '#0f172a', fontWeight: 600 }}
                    itemStyle={{ color: isDark ? '#22d3ee' : '#0891b2' }}
                    formatter={(value) => [formatRupiah(Number(value ?? 0)), 'MTD Spend']}
                  />
                  <Bar dataKey="mtdSpendRp" radius={[0, 6, 6, 0]}>
                    {chartServices.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Budget Guards Section */}
      <div className={`rounded-2xl border p-5 ${cardBg}`}>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">Budget Guard Rules</h2>
            <p className={`text-xs ${mutedText}`}>
              Set monthly spend limits per service or account-wide. Enable Hard Stop to automatically block AI Gateway requests when the cap is reached.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openBudgetModal('ALL')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              isDark
                ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Set Account-Wide Cap
          </button>
        </div>

        {budgets.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className={`w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center ${isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700'}`}>
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
              No Budget Guards Configured Yet
            </h3>
            <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
              Click <strong>New Budget Guard</strong> or pick any service below to set monthly spend alerts and protect your balance.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {budgets.map((b) => {
              const pctClamped = Math.min(100, b.usagePct);
              const barColor =
                b.status === 'EXCEEDED'
                  ? 'bg-rose-500'
                  : b.status === 'WARNING'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
              const badgeCls =
                b.status === 'EXCEEDED'
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                  : b.status === 'WARNING'
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';

              return (
                <div
                  key={b.id}
                  className={`rounded-xl border p-4 ${
                    isDark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{b.serviceLabel}</div>
                      <div className={`mt-0.5 text-xs ${mutedText}`}>
                        Alert at {b.alertThresholdPct}% &bull;{' '}
                        {b.enforceHardStop ? 'Hard Stop ON' : 'Alert Only'}
                      </div>
                    </div>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}>
                      {b.status}
                    </span>
                  </div>

                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span>{formatRupiah(b.usedRp)}</span>
                      <span className={mutedText}>Limit {formatRupiah(b.monthlyLimitRp)}</span>
                    </div>
                    <div className={`h-2 w-full overflow-hidden rounded-full ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pctClamped}%` }} />
                    </div>
                    <div className={`mt-1 flex items-center justify-between text-[11px] ${mutedText}`}>
                      <span>{b.usagePct}% used</span>
                      <span>{formatRupiah(b.remainingRp)} remaining</span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => openBudgetModal(b.serviceCategory, b)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        isDark ? 'bg-slate-800 text-slate-200 hover:bg-slate-700' : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                      }`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(b)}
                      className="rounded-lg p-1.5 text-rose-400 transition hover:bg-rose-500/15"
                      title="Delete Budget Guard"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* All 11 Cloud Services Breakdown Table */}
      <div className={`rounded-2xl border p-5 ${cardBg}`}>
        <div className="mb-4">
          <h2 className="text-base font-semibold">All Cloud Services Cost Breakdown</h2>
          <p className={`text-xs ${mutedText}`}>
            Complete visibility across every Masdika Cloud service category
          </p>
        </div>

        {breakdown.length === 0 ? (
          <div className="py-10 text-center space-y-2.5">
            <div className={`w-12 h-12 rounded-2xl border mx-auto flex items-center justify-center ${isDark ? 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700'}`}>
              <Wallet className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold">No Service Breakdown Loaded</div>
            <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
              Click Refresh to load live cost telemetry across all 11 Masdika Cloud service categories.
            </p>
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead>
              <tr className={`border-b text-xs uppercase ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                <th className="pb-3 font-semibold">Service Category</th>
                <th className="pb-3 font-semibold">Instances</th>
                <th className="pb-3 font-semibold">Hourly Rate</th>
                <th className="pb-3 font-semibold">Monthly Est.</th>
                <th className="pb-3 font-semibold">7D Spend</th>
                <th className="pb-3 font-semibold">MTD Spend</th>
                <th className="pb-3 font-semibold">Share</th>
                <th className="pb-3 text-right font-semibold">Budget Guard</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
              {breakdown.map((row) => {
                const existingBudget = budgets.find((b) => b.serviceCategory === row.key);
                return (
                  <tr key={row.key} className={isDark ? 'hover:bg-slate-900/40' : 'hover:bg-slate-50/70'}>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <div>
                          <div className="font-semibold">{row.label}</div>
                          <div className={`text-[11px] ${mutedText}`}>{row.group}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      <span className="font-semibold">{row.activeCount} active</span>
                      {row.suspendedCount > 0 && (
                        <span className="ml-1.5 text-amber-400">({row.suspendedCount} susp.)</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs">{formatRupiah(row.hourlyRateRp)}/hr</td>
                    <td className="py-3 pr-4 font-mono text-xs">{formatRupiah(row.monthlyProjectedRp)}</td>
                    <td className="py-3 pr-4 font-mono text-xs">{formatRupiah(row.last7dSpendRp)}</td>
                    <td className="py-3 pr-4 font-mono text-xs font-semibold">{formatRupiah(row.mtdSpendRp)}</td>
                    <td className="py-3 pr-4 text-xs">{row.sharePct}%</td>
                    <td className="py-3 text-right">
                      {existingBudget ? (
                        <button
                          type="button"
                          onClick={() => openBudgetModal(row.key as CostServiceCategory, existingBudget)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/25"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {formatRupiah(existingBudget.monthlyLimitRp)}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openBudgetModal(row.key as CostServiceCategory)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                            isDark
                              ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Set Limit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
      </div>

      {/* Create / Edit Budget Guard Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-2xl border p-6 ${cardBg}`}>
            <h3 className="text-lg font-bold">Configure Budget Guard</h3>
            <p className={`mt-1 text-xs ${mutedText}`}>
              Protect against unexpected spend spikes with monthly caps and automated alerts.
            </p>

            <form onSubmit={handleSaveBudget} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Service Scope</label>
                <Select
                  value={formCategory}
                  onChange={(val) => {
                    const next = val as BudgetScopeCategory;
                    setFormCategory(next);
                    if (next !== 'ai_gateway') {
                      setFormHardStop(false);
                    }
                  }}
                  options={SERVICE_OPTIONS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Monthly Limit (IDR)</label>
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={formLimit}
                    onChange={(e) => setFormLimit(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${
                      isDark
                        ? 'border-slate-700 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-900'
                    }`}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Alert Threshold (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={formThreshold}
                    onChange={(e) => setFormThreshold(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${
                      isDark
                        ? 'border-slate-700 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-900'
                    }`}
                    required
                  />
                </div>
              </div>

              {formCategory === 'ai_gateway' ? (
                <div
                  onClick={() => setFormHardStop((v) => !v)}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                    isDark
                      ? 'border-white/10 bg-white/[0.02] hover:border-cyan-500/30'
                      : 'border-slate-200 bg-slate-50/70 hover:border-cyan-300'
                  }`}
                >
                  <div onClick={(e) => e.stopPropagation()} className="pt-0.5">
                    <AdminCheckbox checked={formHardStop} onChange={setFormHardStop} />
                  </div>
                  <span>
                    <strong className="block text-sm">Enforce Hard Stop (AI Gateway)</strong>
                    Automatically pause AI Gateway API requests when monthly spend reaches 100% of this limit.
                  </span>
                </div>
              ) : (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    isDark
                      ? 'border-white/10 bg-white/[0.02] text-zinc-400'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  <strong className={`block text-xs mb-0.5 ${isDark ? 'text-zinc-200' : 'text-slate-800'}`}>
                    Budget Alert Mode
                  </strong>
                  {formCategory === 'ALL'
                    ? 'Account-wide budget alert across all provisioned services. You will be notified when total monthly spend reaches '
                    : 'Infrastructure & PaaS services continue hourly billing while provisioned. You will receive an alert when monthly spend reaches '}
                  {formThreshold || 80}% of your limit.
                </div>
              )}

              <AdminCheckbox
                checked={formEnabled}
                onChange={setFormEnabled}
                label={<span className="text-xs font-medium">Rule enabled</span>}
              />

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold ${
                    isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Budget Guard
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal
          isOpen={true}
          onClose={() => !deleting && setDeleteTarget(null)}
          onConfirm={handleDeleteBudget}
          isLoading={deleting}
          variant="danger"
          title="Delete Budget Guard"
          description={`Remove the monthly Budget Guard for ${deleteTarget.serviceLabel}?`}
          confirmText="Delete Rule"
        />
      )}
    </div>
  );
}
