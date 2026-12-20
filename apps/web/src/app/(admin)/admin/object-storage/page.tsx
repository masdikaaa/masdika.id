'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useTheme } from '@/components/ThemeProvider';
import { toast } from 'sonner';
import { Database, HardDrive, RefreshCw, ShieldAlert, Play, Pause, Trash2, ExternalLink, Loader2 } from 'lucide-react';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

function formatBytes(bytes: number) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export default function AdminObjectStoragePage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({});
  const [publicEndpoint, setPublicEndpoint] = useState('');
  const [suspendTarget, setSuspendTarget] = useState<any | null>(null);
  const [suspendReason, setSuspendReason] = useState<string>('Suspended by Administrator');
  const [terminateTarget, setTerminateTarget] = useState<any | null>(null);
  const [actingId, setActingId] = useState<number | null>(null);

  const fetchMonitor = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/object-storage');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setServices(data.services || []);
      setStats(data.stats || {});
      setPublicEndpoint(data.publicEndpoint || '');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load Object Storage monitor');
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
      const res = await fetch(`/api/admin/services/object-storage/${suspendTarget.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suspend,
          action: suspend ? 'suspend' : 'unsuspend',
          status: suspend ? 'SUSPENDED' : 'RUNNING',
          reason: suspend ? (suspendReason.trim() || 'Suspended by Administrator') : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Action failed');
      toast.success(suspend ? 'Service suspended & S3 keys disabled' : 'Service unsuspended');
      setSuspendTarget(null);
      fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update status');
    } finally {
      setActingId(null);
    }
  };

  const executeTerminate = async () => {
    if (!terminateTarget) return;
    setActingId(terminateTarget.id);
    try {
      const res = await fetch(`/api/admin/services/object-storage/${terminateTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed');
      toast.success('Object Storage terminated');
      setTerminateTarget(null);
      fetchMonitor();
    } catch {
      toast.error('Failed to terminate service');
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className={cn('text-xl sm:text-2xl font-bold mb-1 tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
            Object Storage Monitor
          </h1>
          <p className={cn('text-sm font-medium', isDark ? 'text-zinc-400' : 'text-slate-500')}>
            Monitor customer S3 Object Storage services, bucket quotas, IAM keys &amp; cluster usage ({publicEndpoint || 'No public domain configured'}).
          </p>
        </div>
        <div className="flex justify-end w-full sm:w-auto shrink-0">
          <button
            onClick={fetchMonitor}
            className={cn('h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap', isDark ? 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50')}
          >
            <RefreshCw className={cn('w-4 h-4 shrink-0', loading && 'animate-spin')} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Active Services', value: stats.totalServices ?? 0, sub: `${stats.runningCount ?? 0} running • ${stats.suspendedCount ?? 0} suspended` },
          { label: 'Allocated Quota', value: `${stats.totalQuotaGb ?? 0} GB`, sub: 'Total customer S3 quota' },
          { label: 'Actual Used', value: formatBytes(stats.totalUsedBytes ?? 0), sub: 'Across all customer buckets' },
          { label: 'Hourly Revenue', value: `Rp ${(stats.totalHourlyRevenue ?? 0).toLocaleString('id-ID')}/hr`, sub: 'Active PAYG burn rate' },
        ].map((card) => (
          <div key={card.label} className={cn('p-4 rounded-2xl border', isDark ? 'bg-[#0a0a0c] border-white/[0.08]' : 'bg-white border-slate-200')}>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">{card.label}</div>
            <div className={cn('text-xl font-bold mt-1', isDark ? 'text-white' : 'text-slate-900')}>{card.value}</div>
            <div className="text-[11px] text-zinc-500 mt-0.5">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className={cn('rounded-2xl border overflow-hidden', isDark ? 'bg-[#0a0a0c] border-white/[0.08]' : 'bg-white border-slate-200')}>
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-cyan-400" /></div>
        ) : services.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-500">No customer Object Storage services deployed yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={cn('border-b text-[11px] uppercase tracking-wider', isDark ? 'border-white/[0.08] bg-white/[0.02] text-zinc-400' : 'border-slate-200 bg-slate-50 text-slate-500')}>
                <tr>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Usage / Quota</th>
                  <th className="px-4 py-3">Buckets / Keys</th>
                  <th className="px-4 py-3">Billing</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {services.map((svc) => (
                  <tr key={svc.id} className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3">
                      <div className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>{svc.name}</div>
                      <div className="text-[11px] text-zinc-500">{svc.planName}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/customers/${svc.user.id}`} className={cn('hover:underline font-semibold flex items-center gap-1', isDark ? 'text-cyan-400' : 'text-cyan-700')}>
                        {svc.user.name} <ExternalLink className="w-3 h-3" />
                      </Link>
                      <div className="text-[11px] text-zinc-500">{svc.user.email}</div>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {formatBytes(svc.usedBytes)} / {svc.storageGb} GB
                    </td>
                    <td className="px-4 py-3">
                      {svc.buckets?.length || 0} buckets • {svc.keys?.length || 0} keys
                    </td>
                    <td className="px-4 py-3">
                      <div>Rp {svc.hourlyRate.toLocaleString('id-ID')}/hr</div>
                      <div className="text-[11px] text-zinc-500">Acc: Rp {svc.accumulatedCost.toLocaleString('id-ID')}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-bold border', svc.status === 'SUSPENDED' ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400')}>
                        {svc.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setSuspendTarget(svc);
                            setSuspendReason(svc.suspendReason || 'Suspended by Administrator');
                          }}
                          disabled={actingId === svc.id}
                          title={svc.status === 'SUSPENDED' ? 'Unsuspend' : 'Suspend'}
                          className="p-1.5 rounded-lg border border-white/10 hover:bg-white/10 text-amber-400 cursor-pointer disabled:opacity-50"
                        >
                          {svc.status === 'SUSPENDED' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => setTerminateTarget(svc)}
                          disabled={actingId === svc.id}
                          title="Terminate"
                          className="p-1.5 rounded-lg border border-white/10 hover:bg-red-500/20 text-red-400 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={!!suspendTarget}
        onClose={() => setSuspendTarget(null)}
        onConfirm={executeSuspend}
        title={suspendTarget?.status === 'SUSPENDED' ? `Unsuspend "${suspendTarget?.name}"?` : `Suspend "${suspendTarget?.name}"?`}
        description={
          suspendTarget?.status === 'SUSPENDED'
            ? 'This will reactivate S3 credentials and allow read/write access to all customer buckets.'
            : 'This will revoke S3 access credentials, pause object access, start the 3-day grace period, and notify the customer.'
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
            <label className={cn("block text-xs font-semibold mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
              Suspension Reason
            </label>
            <input
              type="text"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="e.g. Terms violation, overdue payment..."
              className={cn(
                "w-full px-3 py-2 text-xs rounded-xl border focus:outline-none focus:border-cyan-500 transition-colors",
                isDark ? "bg-[#0a0a0c] border-white/10 text-white placeholder:text-zinc-600" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
              )}
            />
          </div>
        )}
      </ConfirmModal>

      <ConfirmModal
        isOpen={!!terminateTarget}
        onClose={() => setTerminateTarget(null)}
        onConfirm={executeTerminate}
        title={`Terminate "${terminateTarget?.name}"?`}
        description="This will permanently delete all customer S3 buckets, stored objects, IAM access keys, and settle PAYG invoices. This action cannot be undone."
        confirmText={actingId === terminateTarget?.id ? 'Terminating...' : 'Yes, Terminate'}
        cancelText="Cancel"
        variant="danger"
        isLoading={actingId === terminateTarget?.id}
      />
    </div>
  );
}
