'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useUrlNumber, useUrlString } from '@/lib/useUrlTab';
import { cn } from '@/lib/utils';
import { HorizontalScrollRow } from '@/components/ui/HorizontalScrollRow';
import { useTheme } from '@/components/ThemeProvider';
import { formatRupiah } from '@/lib/billing';
import { formatWaPlanName } from '@/lib/wa-plans';
import { toast } from 'sonner';
import {
  Activity,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wallet,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Pagination } from '@/components/ui/Pagination';

export default function AdminWhatsAppOtpPage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [recentIssueLogs, setRecentIssueLogs] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({});
  const [gatewayReady, setGatewayReady] = useState(true);

  const [statusFilter, setStatusFilter] = useUrlString<'all' | 'running' | 'suspended' | 'high-risk'>('status', 'all');
  const [searchQuery, setSearchQuery] = useUrlString<string>('search', '');
  const [currentPage, setCurrentPage] = useUrlNumber('page', 1);
  const ITEMS_PER_PAGE = 10;

  const [terminateTarget, setTerminateTarget] = useState<any>(null);
  const [suspendTarget, setSuspendTarget] = useState<any>(null);
  const [suspendReason, setSuspendReason] = useState<string>('Suspended by Administrator');
  const [actingId, setActingId] = useState<number | null>(null);

  const fetchMonitor = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/whatsapp', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load WhatsApp OTP monitor');
      setServices(data.services || []);
      setRecentIssueLogs(data.recentIssueLogs || []);
      setStats(data.stats || {});
      setGatewayReady(Boolean(data.gatewayReady));
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load WhatsApp OTP monitor');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMonitor();
  }, []);

  const executeSuspend = async () => {
    if (!suspendTarget) return;
    const suspend = suspendTarget.status !== 'SUSPENDED';
    setActingId(suspendTarget.id);
    try {
      const res = await fetch(`/api/admin/services/whatsapp/${suspendTarget.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suspend,
          action: suspend ? 'suspend' : 'unsuspend',
          status: suspend ? 'SUSPENDED' : 'RUNNING',
          reason: suspend ? suspendReason.trim() || 'Suspended by Administrator' : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Action failed');
      toast.success(suspend ? `Gateway "${suspendTarget.name}" suspended` : `Gateway "${suspendTarget.name}" reactivated`);
      setSuspendTarget(null);
      await fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Action failed');
    } finally {
      setActingId(null);
    }
  };

  const executeTerminate = async () => {
    if (!terminateTarget) return;
    setActingId(terminateTarget.id);
    try {
      const res = await fetch(`/api/admin/services/whatsapp/${terminateTarget.id}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Terminate failed');
      toast.success(`Gateway "${terminateTarget.name}" terminated`);
      setTerminateTarget(null);
      await fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Terminate failed');
    } finally {
      setActingId(null);
    }
  };

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((s) => {
      if (statusFilter === 'running' && s.status !== 'RUNNING') return false;
      if (statusFilter === 'suspended' && s.status !== 'SUSPENDED') return false;
      if (statusFilter === 'high-risk' && s.telemetry24h?.abuseRisk !== 'HIGH') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.planName.toLowerCase().includes(q) ||
        s.user?.name?.toLowerCase().includes(q) ||
        s.user?.email?.toLowerCase().includes(q) ||
        s.sessions?.some((d: any) => d.label.toLowerCase().includes(q))
      );
    });
  }, [services, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredServices.length / ITEMS_PER_PAGE));
  const paginatedServices = filteredServices.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className={cn('text-xl sm:text-2xl font-bold tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
              WhatsApp OTP Gateway Monitor
            </h1>
            <span
              className={cn(
                'px-2.5 py-0.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5',
                gatewayReady
                  ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/25'
              )}
            >
              <Smartphone className="w-3 h-3" />
              <span>{gatewayReady ? 'Cluster Online' : 'Not Configured'}</span>
            </span>
          </div>
          <p className={cn('text-xs sm:text-sm mt-1', isDark ? 'text-zinc-400' : 'text-slate-600')}>
            Monitor customer WhatsApp OTP gateways, paired devices, daily send quotas, and suspend abusive accounts.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <Link
            href="/admin/settings"
            className={cn(
              'h-10 px-3.5 rounded-xl justify-center text-xs font-bold border transition-colors inline-flex items-center gap-1.5',
              isDark ? 'border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            <Settings className="w-3.5 h-3.5 text-cyan-400" />
            <span>Gateway Settings</span>
          </Link>
          <button
            type="button"
            onClick={fetchMonitor}
            className={cn(
              'h-10 px-3.5 rounded-md justify-center text-xs font-bold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
              isDark ? 'border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'WA GATEWAYS',
            value: String(stats.totalServices || 0),
            sub: `${stats.runningServices || 0} Running`,
            icon: Smartphone,
          },
          {
            label: 'PAIRED DEVICES',
            value: String(stats.connectedSessions || 0),
            sub: `/ ${stats.totalSessions || 0} Sessions`,
            icon: Activity,
          },
          {
            label: 'ABUSE / HIGH RISK',
            value: String(stats.highRiskCount || 0),
            sub: `${stats.suspendedServices || 0} Suspended`,
            icon: ShieldAlert,
          },
          {
            label: 'ACTIVE MRR',
            value: formatRupiah(stats.totalMonthlyRevenue || 0),
            sub: '/mo',
            icon: Wallet,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={cn(
                'rounded-2xl border p-5 transition-all shadow-2xs',
                isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-slate-200/90'
              )}
            >
              <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
                <span className={cn('text-[11px] font-bold uppercase tracking-wider', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                  {kpi.label}
                </span>
                <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center', isDark ? 'bg-cyan-500/15 border-cyan-500/25 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className={cn('text-2xl font-black tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
                  {kpi.value}
                </span>
                <span className="text-xs font-semibold text-cyan-400">{kpi.sub}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filters & Search matching Email & SMTP Monitor */}
      <div
        className={cn(
          'flex flex-col sm:flex-row sm:items-center justify-between gap-3 border p-2.5 sm:p-3 rounded-2xl',
          isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-slate-200 shadow-2xs'
        )}
      >
        <HorizontalScrollRow
          isDark={isDark}
          className={cn(
            'p-1 rounded-xl border w-fit max-w-full',
            isDark ? 'bg-[#0a0a0c] border-white/[0.08]' : 'bg-slate-100 border-slate-200'
          )}
          innerClassName="gap-1"
        >
          {(
            [
              { id: 'all', label: 'All Services', count: services.length },
              { id: 'running', label: 'Running', count: services.filter((s) => s.status === 'RUNNING').length },
              { id: 'suspended', label: 'Suspended', count: services.filter((s) => s.status === 'SUSPENDED').length },
              { id: 'high-risk', label: 'Abuse Risk', count: services.filter((s) => s.telemetry24h?.abuseRisk === 'HIGH').length },
            ] as const
          ).map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setStatusFilter(f.id);
                  setCurrentPage(1);
                }}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0',
                  active
                    ? 'bg-cyan-400 text-slate-950 shadow-sm'
                    : isDark
                      ? 'text-zinc-400 hover:text-white hover:bg-white/5'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                )}
              >
                <span>{f.label}</span>
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold',
                    active
                      ? 'bg-slate-950/15 text-slate-950'
                      : isDark
                        ? 'bg-white/[0.08] text-zinc-300'
                        : 'bg-slate-200 text-slate-700'
                  )}
                >
                  {f.count}
                </span>
              </button>
            );
          })}
        </HorizontalScrollRow>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search gateway, customer, device..."
            className={cn(
              'w-full pl-9 pr-3.5 py-2 rounded-xl text-xs border focus:outline-none focus:border-cyan-400',
              isDark ? 'bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500' : 'bg-slate-50 border-slate-200 text-slate-900'
            )}
          />
        </div>
      </div>

      {/* Services List (Mobile Cards + Desktop Table) */}
      <div className={cn('rounded-2xl border overflow-hidden', isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-slate-200 shadow-2xs')}>
        {/* Mobile Responsive Cards */}
        <div className="lg:hidden divide-y divide-white/[0.06]">
          {paginatedServices.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-zinc-500">
              {loading ? 'Loading WhatsApp OTP gateways...' : 'No matching WhatsApp OTP gateways found.'}
            </div>
          ) : (
            paginatedServices.map((svc) => {
              const risk = svc.telemetry24h?.abuseRisk || 'LOW';
              const isSuspended = svc.status === 'SUSPENDED';
              const onlineCount = svc.sessions?.filter((d: any) => d.status === 'CONNECTED').length || 0;
              return (
                <div key={svc.id} className="p-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={cn('font-bold text-sm truncate', isDark ? 'text-white' : 'text-slate-900')}>{svc.name}</div>
                      <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                        {formatWaPlanName(svc.planName)} • {formatRupiah(svc.hourlyRate)}/hr
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border',
                          risk === 'HIGH'
                            ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            : risk === 'MEDIUM'
                              ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                              : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25'
                        )}
                      >
                        {risk}
                      </span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border',
                          isSuspended
                            ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                        )}
                      >
                        {svc.status}
                      </span>
                    </div>
                  </div>

                  <div className={cn('p-2.5 rounded-xl border space-y-1', isDark ? 'bg-[#0a0a0c] border-white/[0.06]' : 'bg-slate-50 border-slate-200')}>
                    <Link
                      href={`/admin/customers/${svc.user?.id}`}
                      className="font-semibold text-cyan-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>{svc.user?.name}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    <div className="text-[11px] text-zinc-400 truncate">{svc.user?.email}</div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 font-mono">
                    <div className={cn('p-2.5 rounded-xl border', isDark ? 'bg-[#0a0a0c] border-white/[0.06]' : 'bg-slate-50 border-slate-200')}>
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">DEVICES</div>
                      <div className={cn('font-bold mt-0.5', isDark ? 'text-white' : 'text-slate-900')}>
                        {onlineCount} / {svc.maxDevices} Online
                      </div>
                    </div>
                    <div className={cn('p-2.5 rounded-xl border', isDark ? 'bg-[#0a0a0c] border-white/[0.06]' : 'bg-slate-50 border-slate-200')}>
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">TODAY QUOTA</div>
                      <div className={cn('font-bold mt-0.5', isDark ? 'text-white' : 'text-slate-900')}>
                        {svc.telemetry24h?.usedToday || 0} / {svc.dailySendLimit}
                      </div>
                    </div>
                  </div>

                  {isSuspended && svc.suspendReason && (
                    <div className="text-[11px] text-rose-400 truncate">Reason: {svc.suspendReason}</div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={actingId === svc.id}
                      onClick={() => {
                        setSuspendReason(isSuspended ? '' : 'Suspended by Administrator (Abuse / Spam)');
                        setSuspendTarget(svc);
                      }}
                      className={cn(
                        'flex-1 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer inline-flex items-center justify-center gap-1.5',
                        isSuspended
                          ? 'border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10'
                          : 'border-amber-500/30 text-amber-400 hover:bg-amber-500/10'
                      )}
                    >
                      {isSuspended ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      <span>{isSuspended ? 'Unsuspend' : 'Suspend'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={actingId === svc.id}
                      onClick={() => setTerminateTarget(svc)}
                      className="px-3 py-2 rounded-xl text-xs font-bold border border-rose-500/25 text-rose-400 hover:bg-rose-500/10 cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Terminate</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={cn('text-[10px] uppercase font-bold tracking-wider border-b', isDark ? 'bg-[#0a0a0c] border-white/[0.08] text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-500')}>
              <tr>
                <th className="px-4 py-3">Gateway &amp; Plan</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Devices</th>
                <th className="px-4 py-3">Today Quota &amp; 24h</th>
                <th className="px-4 py-3">Abuse Risk</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={cn('divide-y', isDark ? 'divide-white/[0.06]' : 'divide-slate-100')}>
              {paginatedServices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-zinc-500">
                    {loading ? 'Loading WhatsApp OTP gateways...' : 'No matching WhatsApp OTP gateways found.'}
                  </td>
                </tr>
              ) : (
                paginatedServices.map((svc) => {
                  const risk = svc.telemetry24h?.abuseRisk || 'LOW';
                  const isSuspended = svc.status === 'SUSPENDED';
                  return (
                    <tr key={svc.id} className={cn(isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70')}>
                      <td className="px-4 py-3.5">
                        <div className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>{svc.name}</div>
                        <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                          {formatWaPlanName(svc.planName)} • {formatRupiah(svc.hourlyRate)}/hr
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/admin/customers/${svc.user?.id}`}
                          className="font-semibold text-cyan-400 hover:underline inline-flex items-center gap-1"
                        >
                          <span>{svc.user?.name}</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                        <div className="text-[11px] text-zinc-400">{svc.user?.email}</div>
                      </td>
                      <td className="px-4 py-3.5 font-mono">
                        <div className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>
                          {svc.sessions?.filter((d: any) => d.status === 'CONNECTED').length || 0} / {svc.maxDevices} Online
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate max-w-[160px]">
                          {svc.sessions?.map((d: any) => d.label).join(', ') || 'No devices'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono">
                        <div className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>
                          {svc.telemetry24h?.usedToday || 0} / {svc.dailySendLimit} ({svc.telemetry24h?.usagePct || 0}%)
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          24h: {svc.telemetry24h?.sent || 0} sent • {svc.telemetry24h?.failed || 0} failed
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border',
                            risk === 'HIGH'
                              ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                              : risk === 'MEDIUM'
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25'
                          )}
                        >
                          {risk}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border',
                            isSuspended
                              ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                              : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                          )}
                        >
                          {svc.status}
                        </span>
                        {isSuspended && svc.suspendReason && (
                          <div className="text-[10px] text-rose-400 mt-1 max-w-[160px] truncate" title={svc.suspendReason}>
                            {svc.suspendReason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={actingId === svc.id}
                            onClick={() => {
                              setSuspendReason(isSuspended ? '' : 'Suspended by Administrator (Abuse / Spam)');
                              setSuspendTarget(svc);
                            }}
                            title={isSuspended ? 'Unsuspend Gateway' : 'Suspend Gateway'}
                            className={cn(
                              'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer inline-flex items-center gap-1',
                              isSuspended
                                ? 'border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10'
                                : 'border-amber-500/30 text-amber-400 hover:bg-amber-500/10'
                            )}
                          >
                            {isSuspended ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                            <span>{isSuspended ? 'Unsuspend' : 'Suspend'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={actingId === svc.id}
                            onClick={() => setTerminateTarget(svc)}
                            title="Terminate Gateway"
                            className="p-1.5 rounded-lg border border-rose-500/25 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className={cn('px-4 py-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs', isDark ? 'border-white/[0.06] text-zinc-400' : 'border-slate-200 text-slate-500')}>
          <span>
            Showing {filteredServices.length === 0 ? 0 : (currentPage - 1) * ITEMS_PER_PAGE + 1}-
            {Math.min(currentPage * ITEMS_PER_PAGE, filteredServices.length)} of {filteredServices.length} services
          </span>
          {totalPages > 1 && (
            <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
          )}
        </div>
      </div>

      {/* 24h Abuse & Delivery Telemetry matching Email & SMTP Monitor */}
      <div className={cn('rounded-2xl border overflow-hidden', isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-slate-200 shadow-2xs')}>
        <div className={cn('p-5 border-b flex items-center gap-3', isDark ? 'border-white/[0.08]' : 'border-slate-200')}>
          <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center shrink-0', isDark ? 'bg-cyan-500/15 border-cyan-500/25 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className={cn('text-sm font-bold', isDark ? 'text-white' : 'text-slate-900')}>
              24h Abuse &amp; Delivery Telemetry
            </h2>
            <p className={cn('text-xs mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
              Monitor recent WhatsApp bulk bursts and failed deliveries across all customers ({recentIssueLogs.length} events in 24h).
            </p>
          </div>
        </div>
        {recentIssueLogs.length === 0 ? (
          <p className="text-xs text-zinc-500 py-8 text-center">No bulk bursts or failed deliveries recorded in the last 24 hours.</p>
        ) : (
          <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
            {recentIssueLogs.map((log) => (
              <div
                key={log.id}
                className={cn('p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2', isDark ? 'bg-[#0a0a0c] border-white/[0.06]' : 'bg-slate-50 border-slate-200')}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>{log.service?.name}</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/5 text-cyan-400">{log.messageType}</span>
                    <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-bold', log.status === 'FAILED' ? 'bg-rose-500/15 text-rose-400' : 'bg-amber-500/15 text-amber-400')}>
                      {log.status}
                    </span>
                    <span className="font-mono text-zinc-400">{log.recipient}</span>
                  </div>
                  {log.error && <div className="text-[11px] text-rose-400 mt-1 truncate">{log.error}</div>}
                </div>
                <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                  {new Date(log.createdAt).toLocaleString('en-GB')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Suspend / Unsuspend Modal matching Email & SMTP Monitor */}
      <ConfirmModal
        isOpen={!!suspendTarget}
        onClose={() => setSuspendTarget(null)}
        onConfirm={executeSuspend}
        title={suspendTarget?.status === 'SUSPENDED' ? `Unsuspend "${suspendTarget?.name}"?` : `Suspend "${suspendTarget?.name}"?`}
        description={
          suspendTarget?.status === 'SUSPENDED'
            ? 'This will reactivate this WhatsApp OTP Gateway and allow the customer to resume sending OTPs.'
            : 'This will immediately block all UI & REST API sending and pause paired WhatsApp sessions without deleting any data.'
        }
        confirmText={
          actingId === suspendTarget?.id
            ? (suspendTarget?.status === 'SUSPENDED' ? 'Unsuspending...' : 'Suspending...')
            : (suspendTarget?.status === 'SUSPENDED' ? 'Yes, Unsuspend' : 'Yes, Suspend')
        }
        cancelText="Cancel"
        variant={suspendTarget?.status === 'SUSPENDED' ? 'success' : 'warning'}
        isLoading={actingId === suspendTarget?.id}
      >
        {suspendTarget?.status !== 'SUSPENDED' && (
          <div className="mt-3 text-left">
            <label className={cn('block text-xs font-semibold mb-1.5', isDark ? 'text-zinc-300' : 'text-slate-700')}>
              Suspension Reason
            </label>
            <input
              type="text"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="e.g. Abuse / Spam detected, overdue payment..."
              className={cn(
                'w-full px-3 py-2 text-xs rounded-xl border focus:outline-none focus:border-cyan-500 transition-colors',
                isDark ? 'bg-[#0a0a0c] border-white/10 text-white placeholder:text-zinc-600' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
              )}
            />
          </div>
        )}
      </ConfirmModal>

      {/* Terminate Modal */}
      <ConfirmModal
        isOpen={Boolean(terminateTarget)}
        title="Terminate WhatsApp Gateway?"
        description={`This will permanently terminate "${terminateTarget?.name}" and disconnect all paired WhatsApp devices.`}
        confirmText="Terminate"
        variant="danger"
        isLoading={actingId !== null && actingId === terminateTarget?.id}
        onClose={() => setTerminateTarget(null)}
        onConfirm={executeTerminate}
      />
    </div>
  );
}
