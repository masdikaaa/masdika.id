'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useUrlNumber, useUrlString } from '@/lib/useUrlTab';
import { cn } from '@/lib/utils';
import { HorizontalScrollRow } from '@/components/ui/HorizontalScrollRow';
import { useTheme } from '@/components/ThemeProvider';
import { formatRupiah } from '@/lib/billing';
import { formatEmailStorageLabel } from '@/lib/email-service-plans';
import { toast } from 'sonner';
import {
  Mail,
  RefreshCw,
  Pause,
  Play,
  Trash2,
  ExternalLink,
  Search,
  Settings,
  Server,
  Users,
  Activity,
  Wallet,
  ShieldAlert,
  Plus,
  Inbox,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  AlertTriangle,
  X,
  CheckCircle2,
  ChevronDown,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Pagination } from '@/components/ui/Pagination';
import { WebmailClient } from '@/components/email/WebmailClient';

export default function AdminEmailSmtpPage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [recentIssueLogs, setRecentIssueLogs] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({});
  const [capacity, setCapacity] = useState<any>(null);
  const [endpointInfo, setEndpointInfo] = useState({ smtpHost: 'smtp.masdikacloud.my.id', smtpPort: 587 });

  const [statusFilter, setStatusFilter] = useUrlString<'all' | 'running' | 'suspended' | 'high-risk'>('status', 'all');
  const [searchQuery, setSearchQuery] = useUrlString<string>('search', '');
  const [currentPage, setCurrentPage] = useUrlNumber('page', 1);
  const ITEMS_PER_PAGE = 10;
  const [terminateTarget, setTerminateTarget] = useState<any>(null);
  const [suspendTarget, setSuspendTarget] = useState<any>(null);
  const [suspendReason, setSuspendReason] = useState<string>('Suspended by Administrator');
  const [actingId, setActingId] = useState<number | null>(null);

  // Admin Unlimited Email Creation & Workspace (Mailboxes + Webmail)
  const [showCreateUnlimited, setShowCreateUnlimited] = useState(false);
  const [newUnlimitedName, setNewUnlimitedName] = useState('Masdika Admin Mail');
  const [creatingUnlimited, setCreatingUnlimited] = useState(false);

  const [managingServiceId, setManagingServiceId] = useState<number | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'mailboxes' | 'webmail'>('mailboxes');
  const [selectedWebmailMailboxId, setSelectedWebmailMailboxId] = useState<number | ''>('');

  // Admin Create Mailbox form
  const [mbDomainId, setMbDomainId] = useState<number | ''>('');
  const [mbDomainOpen, setMbDomainOpen] = useState(false);
  const [mbCustomDomain, setMbCustomDomain] = useState('');
  const [mbUseCustomDomain, setMbUseCustomDomain] = useState(false);
  const [mbLocalPart, setMbLocalPart] = useState('');
  const [mbPassword, setMbPassword] = useState('');
  const [mbQuotaMb, setMbQuotaMb] = useState('10240');
  const [mbDisableStrictFromCheck, setMbDisableStrictFromCheck] = useState(false);
  const [mbDiscardIncoming, setMbDiscardIncoming] = useState(false);
  const [creatingMailbox, setCreatingMailbox] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<number, string>>({});
  const [editingMailbox, setEditingMailbox] = useState<any | null>(null);
  const [editMbPassword, setEditMbPassword] = useState('');
  const [editMbQuota, setEditMbQuota] = useState('');
  const [editMbDisableStrictFrom, setEditMbDisableStrictFrom] = useState(false);
  const [editMbDiscardIncoming, setEditMbDiscardIncoming] = useState(false);
  const [savingMailboxEdit, setSavingMailboxEdit] = useState(false);
  const [deleteMailboxTarget, setDeleteMailboxTarget] = useState<any | null>(null);
  const [deletingMailbox, setDeletingMailbox] = useState(false);

  const adminEmailServices = useMemo(
    () => services.filter((s) => s.planName === 'MAIL-UNLIMITED'),
    [services],
  );
  const customerServices = useMemo(
    () => services.filter((s) => s.planName !== 'MAIL-UNLIMITED'),
    [services],
  );

  const customerStats = useMemo(() => {
    const runningCount = customerServices.filter((s) => s.status === 'RUNNING').length;
    const suspendedCount = customerServices.filter((s) => s.status === 'SUSPENDED').length;
    const totalMailboxes = customerServices.reduce((acc, s) => acc + (s.mailboxes?.length || 0), 0);
    const totalDomains = customerServices.reduce((acc, s) => acc + (s.domains?.length || 0), 0);
    const totalHourlyRevenue = customerServices
      .filter((s) => s.status === 'RUNNING')
      .reduce((acc, s) => acc + (s.hourlyRate || 0), 0);
    const highRiskCount = customerServices.filter(
      (s) => s.telemetry24h?.abuseRisk === 'HIGH' || s.telemetry24h?.abuseRisk === 'MEDIUM',
    ).length;
    return {
      totalServices: customerServices.length,
      runningCount,
      suspendedCount,
      totalMailboxes,
      totalDomains,
      totalHourlyRevenue,
      highRiskCount,
    };
  }, [customerServices]);

  const managingService = useMemo(
    () => services.find((s) => s.id === managingServiceId) || null,
    [services, managingServiceId],
  );

  const fetchMonitor = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/email', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Email & SMTP monitor');
      setServices(data.services || []);
      setRecentIssueLogs(data.recentIssueLogs || []);
      setStats(data.stats || {});
      setCapacity(data.capacity || null);
      setEndpointInfo({
        smtpHost: data.smtpHost || 'smtp.masdikacloud.my.id',
        smtpPort: data.smtpPort || 587,
      });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load Email & SMTP monitor');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMonitor();
  }, []);

  const handleCreateUnlimitedService = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUnlimited(true);
    try {
      const res = await fetch('/api/admin/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newUnlimitedName.trim() || 'Masdika Admin Mail' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create unlimited email service');
      toast.success('Unlimited Admin Email service created!');
      setShowCreateUnlimited(false);
      await fetchMonitor();
      if (json.service?.id) {
        setManagingServiceId(json.service.id);
        setWorkspaceTab('mailboxes');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create email service');
    } finally {
      setCreatingUnlimited(false);
    }
  };

  const openWorkspace = (svc: any, initialTab: 'mailboxes' | 'webmail' = 'mailboxes') => {
    setManagingServiceId(svc.id);
    setWorkspaceTab(initialTab);
    setMbDomainId(svc.domains?.[0]?.id || '');
    setMbUseCustomDomain(false);
    setMbCustomDomain('');
    if (svc.mailboxes?.length > 0) {
      setSelectedWebmailMailboxId(svc.mailboxes[0].id);
    } else {
      setSelectedWebmailMailboxId('');
    }
  };

  const handleAdminCreateMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managingService) return;
    setCreatingMailbox(true);
    try {
      const res = await fetch('/api/admin/email/mailboxes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: managingService.id,
          ...(mbUseCustomDomain ? { customDomain: mbCustomDomain.trim() } : { domainId: Number(mbDomainId) }),
          localPart: mbLocalPart.trim(),
          password: mbPassword,
          quotaMb: Number(mbQuotaMb) || 10240,
          disableStrictFromCheck: mbDisableStrictFromCheck,
          discardIncoming: mbDiscardIncoming,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create mailbox');
      toast.success(`Mailbox ${json.data.email} created!`);
      setMbLocalPart('');
      setMbPassword('');
      setMbCustomDomain('');
      setMbDisableStrictFromCheck(false);
      setMbDiscardIncoming(false);
      await fetchMonitor();
      if (json.data?.id) setSelectedWebmailMailboxId(json.data.id);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create mailbox');
    } finally {
      setCreatingMailbox(false);
    }
  };

  const handleRevealAdminPassword = async (mailboxId: number) => {
    if (revealedPasswords[mailboxId]) {
      const copy = { ...revealedPasswords };
      delete copy[mailboxId];
      setRevealedPasswords(copy);
      return;
    }
    const res = await fetch(`/api/admin/email/mailboxes?mailboxId=${mailboxId}`);
    const json = await res.json();
    if (res.ok && json.password) {
      setRevealedPasswords((prev) => ({ ...prev, [mailboxId]: json.password }));
    } else {
      toast.error(json.error || 'Failed to reveal password');
    }
  };

  const handleSaveMailboxEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMailbox) return;
    setSavingMailboxEdit(true);
    try {
      const res = await fetch('/api/admin/email/mailboxes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mailboxId: editingMailbox.id,
          ...(editMbPassword.trim().length >= 8 ? { password: editMbPassword.trim() } : {}),
          ...(Number(editMbQuota) >= 50 ? { quotaMb: Number(editMbQuota) } : {}),
          disableStrictFromCheck: editMbDisableStrictFrom,
          discardIncoming: editMbDiscardIncoming,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update mailbox');
      toast.success(`Mailbox ${editingMailbox.email} updated`);
      setEditingMailbox(null);
      await fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update mailbox');
    } finally {
      setSavingMailboxEdit(false);
    }
  };

  const handleDeleteAdminMailbox = async () => {
    if (!deleteMailboxTarget) return;
    setDeletingMailbox(true);
    try {
      const res = await fetch(`/api/admin/email/mailboxes?mailboxId=${deleteMailboxTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to delete mailbox');
      toast.success(`Mailbox ${deleteMailboxTarget.email} deleted`);
      if (selectedWebmailMailboxId === deleteMailboxTarget.id) setSelectedWebmailMailboxId('');
      setDeleteMailboxTarget(null);
      await fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete mailbox');
    } finally {
      setDeletingMailbox(false);
    }
  };

  const executeSuspend = async () => {
    if (!suspendTarget) return;
    const suspend = suspendTarget.status !== 'SUSPENDED';
    setActingId(suspendTarget.id);
    try {
      const res = await fetch(`/api/admin/services/email/${suspendTarget.id}/status`, {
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
      toast.success(suspend ? 'Email service suspended & mailboxes disabled' : 'Email service unsuspended');
      setSuspendTarget(null);
      fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update status');
    } finally {
      setActingId(null);
    }
  };

  const handleTerminate = async () => {
    if (!terminateTarget) return;
    setActingId(terminateTarget.id);
    try {
      const res = await fetch(`/api/admin/services/email/${terminateTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to terminate');
      toast.success('Email & SMTP service terminated');
      setTerminateTarget(null);
      fetchMonitor();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to terminate service');
    } finally {
      setActingId(null);
    }
  };

  const filteredServices = useMemo(() => {
    return customerServices.filter((svc) => {
      if (statusFilter === 'running' && svc.status !== 'RUNNING') return false;
      if (statusFilter === 'suspended' && svc.status !== 'SUSPENDED') return false;
      if (statusFilter === 'high-risk' && svc.telemetry24h?.abuseRisk !== 'HIGH' && svc.telemetry24h?.abuseRisk !== 'MEDIUM') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = svc.name?.toLowerCase().includes(q);
        const matchUser = svc.user?.name?.toLowerCase().includes(q) || svc.user?.email?.toLowerCase().includes(q);
        const matchPlan = svc.planName?.toLowerCase().includes(q);
        return matchName || matchUser || matchPlan;
      }
      return true;
    });
  }, [customerServices, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredServices.length / ITEMS_PER_PAGE));
  const paginatedServices = filteredServices.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn('text-xl sm:text-2xl font-bold tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
              Email &amp; SMTP Monitor
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              KumoMTA + Dovecot
            </span>
          </div>
          <p className={cn('text-xs sm:text-sm mt-1', isDark ? 'text-zinc-400' : 'text-slate-500')}>
            Monitor customer Email &amp; SMTP services, custom domains, mailboxes &amp; cluster pool ({endpointInfo.smtpHost}:{endpointInfo.smtpPort}).
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setShowCreateUnlimited(true)}
            className="h-10 px-3 rounded-xl justify-center text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Create Unlimited</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (adminEmailServices.length > 0) {
                openWorkspace(adminEmailServices[0], 'mailboxes');
              } else {
                setShowCreateUnlimited(true);
              }
            }}
            className={cn(
              'h-10 px-3 rounded-xl justify-center text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
              isDark
                ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/20'
                : 'bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100'
            )}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" />
            <span>Admin Email</span>
            {adminEmailServices.length > 0 && (
              <span className={cn('px-1.5 py-0.5 rounded-md text-[10px] font-mono', isDark ? 'bg-cyan-400/20 text-cyan-300' : 'bg-cyan-100 text-cyan-800')}>
                {adminEmailServices.reduce((acc, s) => acc + (s.mailboxes?.length || 0), 0)}
              </span>
            )}
          </button>
          <Link
            href="/admin/settings?tab=smtp"
            className={cn(
              'h-10 px-3 rounded-xl justify-center text-xs font-bold border flex items-center gap-1.5 transition-colors whitespace-nowrap',
              isDark ? 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            )}
          >
            <Settings className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> SMTP Settings
          </Link>
          <button
            type="button"
            onClick={fetchMonitor}
            className={cn(
              'h-10 px-3 rounded-md justify-center text-xs font-bold border flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap',
              isDark ? 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            )}
          >
            <RefreshCw className={cn('w-3.5 h-3.5 shrink-0', loading && 'animate-spin')} /> Refresh
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Active Services',
            value: customerStats.totalServices,
            sub: `${customerStats.runningCount} running • ${customerStats.suspendedCount} suspended`,
            icon: Mail,
          },
          {
            label: 'Mailboxes & Domains',
            value: customerStats.totalMailboxes,
            sub: `${customerStats.totalDomains} domains configured`,
            icon: Users,
          },
          {
            label: 'Cluster Pool',
            value: capacity ? `${capacity.allocatedGb} / ${capacity.totalPoolGb} GB` : '-',
            sub: capacity ? `${capacity.freeGb.toFixed(1)} GB free` : 'Pool telemetry',
            icon: Server,
          },
          {
            label: 'Hourly Burn Rate',
            value: `${formatRupiah(customerStats.totalHourlyRevenue)}/hr`,
            sub: `${formatRupiah(customerStats.totalHourlyRevenue * 730)}/mo est.`,
            icon: Wallet,
          },
        ].map((card) => (
          <div
            key={card.label}
            className={cn(
              'rounded-2xl border p-5 transition-all shadow-2xs',
              isDark ? 'bg-[#111115] border-white/[0.08]' : 'bg-white border-slate-200/90'
            )}
          >
            <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
              <span className={cn('text-[11px] font-bold uppercase tracking-wider', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                {card.label}
              </span>
              <div className={cn('w-9 h-9 rounded-xl border flex items-center justify-center', isDark ? 'bg-cyan-500/15 border-cyan-500/25 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700')}>
                <card.icon className="w-4 h-4" />
              </div>
            </div>
            <div className={cn('text-xl sm:text-2xl font-black tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
              {card.value}
            </div>
            <div className={cn('text-xs mt-1', isDark ? 'text-zinc-400' : 'text-slate-500')}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Filter & Search Bar */}
      <div
        className={cn(
          'flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 border p-3.5 rounded-2xl',
          isDark ? 'bg-[#0c0c0e] border-white/[0.08]' : 'bg-white border-slate-200 shadow-sm'
        )}
      >
        <HorizontalScrollRow
          isDark={isDark}
          className={cn('p-1 rounded-xl border w-fit max-w-full self-start',
            isDark ? 'bg-[#0a0a0c] border-white/[0.08]' : 'bg-slate-100 border-slate-200'
          )}
          innerClassName="gap-1"
        >
          {[
            { id: 'all', label: 'All Services', count: customerStats.totalServices },
            { id: 'running', label: 'Running', count: customerStats.runningCount },
            { id: 'suspended', label: 'Suspended', count: customerStats.suspendedCount },
            { id: 'high-risk', label: 'Abuse Risk', count: customerStats.highRiskCount },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setStatusFilter(t.id as any);
                setCurrentPage(1);
              }}
              className={cn(
                'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap select-none',
                statusFilter === t.id
                  ? 'bg-cyan-400 text-slate-950 shadow-sm'
                  : isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-white/5'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              )}
            >
              <span>{t.label}</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none',
                  statusFilter === t.id
                    ? 'bg-slate-950/15 text-slate-950'
                    : isDark
                    ? 'bg-white/[0.07] text-zinc-400'
                    : 'bg-slate-200 text-slate-600'
                )}
              >
                {t.count}
              </span>
            </button>
          ))}
        </HorizontalScrollRow>

        <div className="relative w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search service, customer, plan..."
            className={cn(
              'w-full pl-9 pr-3.5 py-2 rounded-xl text-xs border focus:outline-none focus:border-cyan-400',
              isDark ? 'bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500' : 'bg-slate-50 border-slate-200 text-slate-900'
            )}
          />
        </div>
      </div>

      {/* Services Table */}
      <div className={cn('rounded-2xl border overflow-hidden', isDark ? 'bg-[#111115] border-white/[0.08]' : 'bg-white border-slate-200 shadow-sm')}>
        {loading ? (
          <div className="p-12 flex justify-center">
            <RefreshCw className="w-7 h-7 text-cyan-400 animate-spin" />
          </div>
        ) : filteredServices.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-500">
            No Email &amp; SMTP services found.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={cn('border-b text-[11px] uppercase tracking-wider', isDark ? 'border-white/[0.08] bg-white/[0.02] text-zinc-400' : 'border-slate-200 bg-slate-50 text-slate-500')}>
                    <th className="py-3.5 px-4 font-bold">Service &amp; Plan</th>
                    <th className="py-3.5 px-4 font-bold">Customer</th>
                    <th className="py-3.5 px-4 font-bold">Usage</th>
                    <th className="py-3.5 px-4 font-bold">24h Abuse Monitor</th>
                    <th className="py-3.5 px-4 font-bold">Billing</th>
                    <th className="py-3.5 px-4 font-bold">Status</th>
                    <th className="py-3.5 px-4 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={cn('divide-y', isDark ? 'divide-white/[0.06]' : 'divide-slate-100')}>
                  {paginatedServices.map((svc) => {
                    const isSuspended = svc.status === 'SUSPENDED';
                    return (
                      <tr key={svc.id} className={cn('transition-colors', isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/80')}>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-sm">{svc.name}</div>
                          <div className={cn('text-[11px] mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                            {svc.planName} • {formatEmailStorageLabel(svc.planName, svc.storageGb, svc.storageMb)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <Link
                            href={`/admin/customers/${svc.user.id}`}
                            className="font-semibold text-cyan-400 hover:underline inline-flex items-center gap-1"
                          >
                            <span>{svc.user.name}</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                          <div className={cn('text-[11px] mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                            {svc.user.email}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold">
                            {svc.mailboxes?.length || 0}/{svc.maxMailboxes} Mailboxes
                          </div>
                          <div className={cn('text-[11px] mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                            {svc.domains?.length || 0} Custom Dom • {Number(svc.dailySendLimit || 0).toLocaleString()}/d
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {(() => {
                            const t = svc.telemetry24h || { delivered: 0, bounced: 0, deferred: 0, bounceRate: 0, abuseRisk: 'LOW' };
                            const riskCls =
                              t.abuseRisk === 'HIGH'
                                ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                                : t.abuseRisk === 'MEDIUM'
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
                            return (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-bold border', riskCls)}>
                                    {t.abuseRisk} RISK
                                  </span>
                                  {t.bounced > 0 && (
                                    <span className="text-[11px] font-mono text-rose-400 font-semibold">
                                      {t.bounceRate}% bounce
                                    </span>
                                  )}
                                </div>
                                <div className={cn('text-[11px] font-mono', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                                  {t.delivered} sent • {t.bounced} bounce • {t.deferred} defer
                                </div>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="font-bold text-cyan-400">{formatRupiah(svc.hourlyRate)}/hr</div>
                          <div className={cn('text-[11px] mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                            {svc.billingMode}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={cn(
                              'px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border',
                              isSuspended
                                ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                                : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            )}
                          >
                            {svc.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openWorkspace(svc, 'mailboxes')}
                              className={cn(
                                'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 cursor-pointer',
                                isDark
                                  ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20'
                                  : 'border-cyan-200 bg-cyan-50 text-cyan-700 hover:bg-cyan-100'
                              )}
                            >
                              <Inbox className="w-3 h-3" /> Manage &amp; Webmail
                            </button>
                            <button
                              type="button"
                              disabled={actingId === svc.id}
                              onClick={() => {
                                setSuspendTarget(svc);
                                setSuspendReason(svc.suspendReason || 'Suspended by Administrator');
                              }}
                              className={cn(
                                'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 cursor-pointer disabled:opacity-50',
                                isSuspended
                                  ? 'border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10'
                                  : 'border-amber-500/30 text-amber-400 hover:bg-amber-500/10'
                              )}
                            >
                              {isSuspended ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                              {isSuspended ? 'Unsuspend' : 'Suspend'}
                            </button>
                            <button
                              type="button"
                              disabled={actingId === svc.id}
                              onClick={() => setTerminateTarget(svc)}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" /> Terminate
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className={cn('md:hidden divide-y', isDark ? 'divide-white/[0.06]' : 'divide-slate-100')}>
              {paginatedServices.map((svc) => {
                const isSuspended = svc.status === 'SUSPENDED';
                return (
                  <div key={`${svc.id}-mob`} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm">{svc.name}</div>
                        <div className={cn('text-[11px]', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                          {svc.planName} • {formatEmailStorageLabel(svc.planName, svc.storageGb, svc.storageMb)}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border shrink-0',
                          isSuspended
                            ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        )}
                      >
                        {svc.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <Link href={`/admin/customers/${svc.user.id}`} className="font-semibold text-cyan-400 hover:underline truncate">
                        {svc.user.name} ({svc.user.email})
                      </Link>
                      <span className="font-mono font-bold text-cyan-400 shrink-0">{formatRupiah(svc.hourlyRate)}/hr</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className={isDark ? 'text-zinc-400' : 'text-slate-500'}>
                        {svc.mailboxes?.length || 0}/{svc.maxMailboxes} MBX • {svc.domains?.length || 0} Dom
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openWorkspace(svc, 'mailboxes')}
                          className={cn(
                            'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 cursor-pointer',
                            isDark ? 'border-cyan-500/30 text-cyan-400' : 'border-cyan-200 text-cyan-700'
                          )}
                        >
                          <Inbox className="w-3 h-3" /> Webmail
                        </button>
                        <button
                          type="button"
                          disabled={actingId === svc.id}
                          onClick={() => {
                            setSuspendTarget(svc);
                            setSuspendReason(svc.suspendReason || 'Suspended by Administrator');
                          }}
                          className={cn(
                            'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 cursor-pointer disabled:opacity-50',
                            isSuspended ? 'border-emerald-500/30 text-emerald-400' : 'border-amber-500/30 text-amber-400'
                          )}
                        >
                          {isSuspended ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                          {isSuspended ? 'Unsuspend' : 'Suspend'}
                        </button>
                        <button
                          type="button"
                          disabled={actingId === svc.id}
                          onClick={() => setTerminateTarget(svc)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-rose-500/30 text-rose-400 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            <div className={cn('px-4 py-3 border-t flex flex-col sm:flex-row items-center justify-between gap-3', isDark ? 'bg-[#0c0c0e] border-white/[0.08]' : 'bg-slate-50/80 border-slate-200')}>
              <span className={cn('text-xs font-medium', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                Showing {filteredServices.length === 0 ? '0 of 0' : `${(currentPage - 1) * ITEMS_PER_PAGE + 1}-${Math.min(currentPage * ITEMS_PER_PAGE, filteredServices.length)} of ${filteredServices.length}`} services
              </span>
              <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
            </div>
          </>
        )}
      </div>

      {/* 24h Outbound Abuse & Bounce Log Monitor */}
      <div className={cn('rounded-2xl border overflow-hidden', isDark ? 'bg-[#111115] border-white/[0.08]' : 'bg-white border-slate-200 shadow-sm')}>
        <div className={cn('px-5 py-4 border-b flex items-center justify-between gap-3', isDark ? 'border-white/[0.08]' : 'border-slate-200')}>
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
              <ShieldAlert className="w-4 h-4 shrink-0" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold">24h Abuse &amp; Bounce Telemetry</h2>
              <p className={cn('text-[11px] leading-relaxed mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                Monitor recent SMTP bounces, spam rejections, and transient deferrals across all customers ({stats.totalDelivered24h ?? 0} sent • {stats.totalBounced24h ?? 0} bounced • {stats.totalDeferred24h ?? 0} deferred in 24h).
              </p>
            </div>
          </div>
        </div>
        {recentIssueLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            No bounces or SMTP rejections recorded in the last 24 hours.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className={cn('border-b text-[11px] uppercase tracking-wider', isDark ? 'border-white/[0.08] bg-white/[0.02] text-zinc-400' : 'border-slate-200 bg-slate-50 text-slate-500')}>
                  <th className="py-3 px-4 font-bold">Time</th>
                  <th className="py-3 px-4 font-bold">Service</th>
                  <th className="py-3 px-4 font-bold">Type</th>
                  <th className="py-3 px-4 font-bold">Sender → Recipient</th>
                  <th className="py-3 px-4 font-bold">SMTP Response</th>
                  <th className="py-3 px-4 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className={cn('divide-y', isDark ? 'divide-white/[0.06]' : 'divide-slate-100')}>
                {recentIssueLogs.map((log: any) => {
                  const svc = services.find((s) => s.id === log.serviceId);
                  const isSvcSuspended = svc?.status === 'SUSPENDED';
                  return (
                    <tr key={log.id} className={cn(isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/80')}>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        {new Date(log.eventTime).toLocaleTimeString()}
                      </td>
                      <td className="py-2.5 px-4 font-semibold whitespace-nowrap">
                        {log.service?.name || `#${log.serviceId}`}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[10px] font-bold border',
                            log.type === 'BOUNCE'
                              ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          )}
                        >
                          {log.type} {log.code ? `(${log.code})` : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        <div className="truncate max-w-[220px]">{log.sender}</div>
                        <div className="text-zinc-400 truncate max-w-[220px]">→ {log.recipient}</div>
                      </td>
                      <td className="py-2.5 px-4 text-[11px] text-zinc-400 max-w-xs truncate" title={log.message || ''}>
                        {log.message || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {svc && !isSvcSuspended && (
                          <button
                            type="button"
                            onClick={() => {
                              setSuspendTarget(svc);
                              setSuspendReason('Suspended due to outbound SMTP abuse / high bounce rate');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 cursor-pointer"
                          >
                            <Pause className="w-3 h-3" /> Suspend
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

      <ConfirmModal
        isOpen={!!suspendTarget}
        onClose={() => setSuspendTarget(null)}
        onConfirm={executeSuspend}
        title={suspendTarget?.status === 'SUSPENDED' ? `Unsuspend "${suspendTarget?.name}"?` : `Suspend "${suspendTarget?.name}"?`}
        description={
          suspendTarget?.status === 'SUSPENDED'
            ? 'This will reactivate mailboxes, re-enable SMTP authentication and outbound relaying for this customer.'
            : 'This will immediately disable all customer mailboxes and outbound SMTP relaying without deleting any data.'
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
        onConfirm={handleTerminate}
        title={`Terminate "${terminateTarget?.name}"?`}
        description="This will permanently delete all customer mailboxes, custom domains, cryptographic DKIM signing keys, and settle PAYG invoices. This action cannot be undone."
        confirmText={actingId === terminateTarget?.id ? 'Terminating...' : 'Yes, Terminate'}
        cancelText="Cancel"
        variant="danger"
        isLoading={actingId === terminateTarget?.id}
      />

      {/* Create Unlimited Admin Email Service Modal */}
      {showCreateUnlimited && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !creatingUnlimited && setShowCreateUnlimited(false)}>
          <div
            className={cn('w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden', isDark ? 'bg-[#09090b] border-white/[0.1]' : 'bg-white border-slate-200')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={cn('px-5 py-4 border-b flex items-center justify-between', isDark ? 'bg-[#121216] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-cyan-400" />
                <h3 className={cn('text-sm font-bold', isDark ? 'text-white' : 'text-slate-900')}>Create Unlimited Admin Email</h3>
              </div>
              <button type="button" onClick={() => setShowCreateUnlimited(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUnlimitedService} className="p-5 space-y-4 text-xs">
              <div>
                <label className={cn('font-semibold block mb-1.5', isDark ? 'text-zinc-300' : 'text-slate-700')}>Service Label</label>
                <input
                  type="text"
                  required
                  value={newUnlimitedName}
                  onChange={(e) => setNewUnlimitedName(e.target.value)}
                  placeholder="e.g. Masdika Official Mail"
                  className={cn(
                    'w-full h-10 rounded-xl px-3 border focus:outline-none focus:border-cyan-400 text-xs',
                    isDark ? 'bg-[#0a0a0c] border-white/[0.08] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  )}
                />
              </div>
              <div className={cn('rounded-xl border p-3 space-y-1', isDark ? 'bg-cyan-500/[0.05] border-cyan-500/20 text-zinc-300' : 'bg-cyan-50 border-cyan-200 text-slate-700')}>
                <div className="font-bold text-cyan-400">Admin Unlimited Plan (Rp 0/hr)</div>
                <div>• No billing deduction &amp; never auto-suspended</div>
                <div>• Unlimited mailboxes, custom domains &amp; Webmail included</div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setShowCreateUnlimited(false)} className="px-4 py-2 rounded-xl border border-white/10 text-zinc-400 hover:text-white cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingUnlimited}
                  className="px-4 py-2 rounded-md bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                >
                  {creatingUnlimited ? 'Creating...' : 'Create Service'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Email & Webmail Workspace Modal (No Limitations) */}
      {managingService && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5" onClick={() => setManagingServiceId(null)}>
          <div
            className={cn('w-full max-w-6xl rounded-2xl border shadow-2xl flex flex-col max-h-[92vh] overflow-hidden', isDark ? 'bg-[#09090b] border-white/[0.1] text-white' : 'bg-white border-slate-200 text-slate-900')}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Workspace Header */}
            <div className={cn('px-5 py-4 border-b space-y-3', isDark ? 'bg-[#111116] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
              {managingService.planName === 'MAIL-UNLIMITED' && adminEmailServices.length > 1 && (
                <HorizontalScrollRow isDark={isDark} className="pb-1" innerClassName="gap-1.5">
                  {adminEmailServices.map((admSvc) => (
                    <button
                      key={admSvc.id}
                      type="button"
                      onClick={() => openWorkspace(admSvc, workspaceTab)}
                      className={cn(
                        'px-3 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        admSvc.id === managingService.id
                          ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                          : isDark
                          ? 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {admSvc.name} ({admSvc.mailboxes?.length || 0})
                    </button>
                  ))}
                </HorizontalScrollRow>
              )}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start justify-between gap-3 min-w-0 flex-1">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-bold truncate">{managingService.name}</h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                          {managingService.planName} • No Limit Mode
                        </span>
                      </div>
                      <p className={cn('text-xs truncate mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                        {managingService.user?.name} ({managingService.user?.email}) • {managingService.mailboxes?.length || 0} Mailboxes
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManagingServiceId(null)}
                    aria-label="Close"
                    className={cn('sm:hidden p-2 rounded-xl border cursor-pointer shrink-0', isDark ? 'border-white/10 text-zinc-400 hover:text-white' : 'border-slate-200 text-slate-500 hover:text-slate-900')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className={cn('p-1 rounded-xl border grid grid-cols-2 sm:flex items-center gap-1 w-full sm:w-auto', isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-slate-200')}>
                    <button
                      type="button"
                      onClick={() => setWorkspaceTab('mailboxes')}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors text-center',
                        workspaceTab === 'mailboxes' ? 'bg-cyan-400 text-slate-950' : isDark ? 'text-zinc-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      Mailboxes ({managingService.mailboxes?.length || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWorkspaceTab('webmail');
                        if (!selectedWebmailMailboxId && managingService.mailboxes?.length > 0) {
                          setSelectedWebmailMailboxId(managingService.mailboxes[0].id);
                        }
                      }}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors flex items-center justify-center gap-1.5',
                        workspaceTab === 'webmail' ? 'bg-cyan-400 text-slate-950' : isDark ? 'text-zinc-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      <Inbox className="w-3.5 h-3.5" /> Webmail
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManagingServiceId(null)}
                    aria-label="Close"
                    className={cn('hidden sm:flex p-2 rounded-xl border cursor-pointer shrink-0', isDark ? 'border-white/10 text-zinc-400 hover:text-white' : 'border-slate-200 text-slate-500 hover:text-slate-900')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Workspace Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-5">
              {workspaceTab === 'mailboxes' && (
                <>
                  {/* Admin Create Mailbox Form (Unlimited) */}
                  <form
                    onSubmit={handleAdminCreateMailbox}
                    className={cn('rounded-2xl border p-4 space-y-3', isDark ? 'bg-[#0d0e13] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold">Create Mailbox (Unlimited Quota &amp; Count)</div>
                      <button
                        type="button"
                        onClick={() => setMbUseCustomDomain((v) => !v)}
                        className="inline-flex items-center gap-2 text-[11px] font-semibold cursor-pointer text-cyan-400 select-none"
                      >
                        <span
                          className={cn(
                            'w-4 h-4 rounded-md border flex items-center justify-center transition-colors',
                            mbUseCustomDomain
                              ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                              : isDark
                              ? 'bg-[#09090b] border-white/20'
                              : 'bg-white border-slate-300'
                          )}
                        >
                          {mbUseCustomDomain && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </span>
                        <span>Use new custom domain</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        required
                        value={mbLocalPart}
                        onChange={(e) => setMbLocalPart(e.target.value)}
                        placeholder="username (e.g. admin)"
                        className={cn(
                          'h-10 rounded-xl px-3 border text-xs font-mono focus:outline-none focus:border-cyan-400',
                          isDark ? 'bg-[#09090b] border-white/[0.08] text-white' : 'bg-white border-slate-200 text-slate-900'
                        )}
                      />
                      {mbUseCustomDomain ? (
                        <input
                          type="text"
                          required
                          value={mbCustomDomain}
                          onChange={(e) => setMbCustomDomain(e.target.value)}
                          placeholder="domain (e.g. mail.masdika.id)"
                          className={cn(
                            'h-10 rounded-xl px-3 border text-xs font-mono focus:outline-none focus:border-cyan-400',
                            isDark ? 'bg-[#09090b] border-white/[0.08] text-white' : 'bg-white border-slate-200 text-slate-900'
                          )}
                        />
                      ) : (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setMbDomainOpen((v) => !v)}
                            className={cn(
                              'w-full h-10 rounded-xl px-3 border text-xs font-mono flex items-center justify-between gap-2 cursor-pointer transition-all focus:outline-none',
                              mbDomainOpen && 'border-cyan-400',
                              isDark ? 'bg-[#09090b] border-white/[0.08] text-white' : 'bg-white border-slate-200 text-slate-900'
                            )}
                          >
                            <span className="truncate">
                              @{((managingService.domains || []).find((d: any) => d.id === Number(mbDomainId)) || managingService.domains?.[0])?.domain || 'select-domain'}
                            </span>
                            <ChevronDown className={cn('w-3.5 h-3.5 shrink-0 transition-transform', mbDomainOpen && 'rotate-180', isDark ? 'text-zinc-400' : 'text-slate-500')} />
                          </button>
                          {mbDomainOpen && (
                            <>
                              <div className="fixed inset-0 z-20" onClick={() => setMbDomainOpen(false)} />
                              <div
                                className={cn(
                                  'absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl border shadow-2xl py-1.5 max-h-56 overflow-y-auto',
                                  isDark ? 'bg-[#0b0d13] border-white/[0.12]' : 'bg-white border-slate-200'
                                )}
                              >
                                {(managingService.domains || []).map((d: any) => {
                                  const selected = d.id === Number(mbDomainId);
                                  return (
                                    <button
                                      key={d.id}
                                      type="button"
                                      onClick={() => {
                                        setMbDomainId(d.id);
                                        setMbDomainOpen(false);
                                      }}
                                      className={cn(
                                        'w-full px-3.5 py-2 text-left text-xs font-mono flex items-center justify-between gap-2 cursor-pointer transition-colors',
                                        selected
                                          ? isDark
                                            ? 'bg-cyan-500/15 text-cyan-400 font-semibold'
                                            : 'bg-cyan-50 text-cyan-700 font-semibold'
                                          : isDark
                                          ? 'text-zinc-200 hover:bg-white/[0.06]'
                                          : 'text-slate-700 hover:bg-slate-100'
                                      )}
                                    >
                                      <span className="truncate">@{d.domain}</span>
                                      {selected && <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      <input
                        type="text"
                        required
                        minLength={8}
                        value={mbPassword}
                        onChange={(e) => setMbPassword(e.target.value)}
                        placeholder="Password (min 8 chars)"
                        className={cn(
                          'h-10 rounded-xl px-3 border text-xs font-mono focus:outline-none focus:border-cyan-400',
                          isDark ? 'bg-[#09090b] border-white/[0.08] text-white' : 'bg-white border-slate-200 text-slate-900'
                        )}
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={50}
                          value={mbQuotaMb}
                          onChange={(e) => setMbQuotaMb(e.target.value)}
                          placeholder="Quota MB"
                          title="Quota in MB (default 10240 MB = 10 GB)"
                          className={cn(
                            'w-28 h-10 rounded-xl px-3 border text-xs font-mono focus:outline-none focus:border-cyan-400',
                            isDark ? 'bg-[#09090b] border-white/[0.08] text-white' : 'bg-white border-slate-200 text-slate-900'
                          )}
                        />
                        <button
                          type="submit"
                          disabled={creatingMailbox}
                          className="flex-1 h-10 px-3 rounded-md bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {creatingMailbox ? 'Creating...' : 'Create'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setMbDisableStrictFromCheck((v) => !v)}
                        className={cn('inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none', isDark ? 'text-zinc-300' : 'text-slate-700')}
                      >
                        <span
                          className={cn(
                            'w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0',
                            mbDisableStrictFromCheck
                              ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                              : isDark
                              ? 'bg-[#09090b] border-white/20'
                              : 'bg-white border-slate-300'
                          )}
                        >
                          {mbDisableStrictFromCheck && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </span>
                        <span>Disable strict &quot;From&quot; header check</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMbDiscardIncoming((v) => !v)}
                        className={cn('inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none', isDark ? 'text-zinc-300' : 'text-slate-700')}
                      >
                        <span
                          className={cn(
                            'w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0',
                            mbDiscardIncoming
                              ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                              : isDark
                              ? 'bg-[#09090b] border-white/20'
                              : 'bg-white border-slate-300'
                          )}
                        >
                          {mbDiscardIncoming && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          Discard all incoming email
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        </span>
                      </button>
                    </div>
                  </form>

                  {/* Mailboxes List */}
                  <div className="space-y-2.5">
                    {(managingService.mailboxes || []).length === 0 ? (
                      <div className={cn('rounded-2xl border p-8 text-center text-xs', isDark ? 'border-white/[0.08] text-zinc-500' : 'border-slate-200 text-slate-500')}>
                        No mailboxes yet. Create your first mailbox above.
                      </div>
                    ) : (
                      managingService.mailboxes.map((mb: any) => (
                        <div
                          key={mb.id}
                          className={cn(
                            'p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                            isDark ? 'bg-[#0d0e13] border-white/[0.08]' : 'bg-white border-slate-200'
                          )}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
                              <span className="text-sm font-bold font-mono">{mb.email}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(mb.email);
                                  toast.success('Email copied');
                                }}
                                className="text-cyan-400 hover:text-cyan-300 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              {mb.disableStrictFromCheck && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                                  Flexible From
                                </span>
                              )}
                              {mb.discardIncoming && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" /> Discard Incoming
                                </span>
                              )}
                            </div>
                            <div className={cn('text-xs font-mono flex items-center gap-2 flex-wrap', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                              <span>Quota: {mb.quotaMb || 10240} MB</span>
                              <span>•</span>
                              <span>Password: {revealedPasswords[mb.id] || '••••••••••••'}</span>
                              <button type="button" onClick={() => handleRevealAdminPassword(mb.id)} className="text-cyan-400 hover:text-cyan-300 cursor-pointer">
                                {revealedPasswords[mb.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMailbox(mb);
                                setEditMbPassword('');
                                setEditMbQuota(String(mb.quotaMb || 10240));
                                setEditMbDisableStrictFrom(Boolean(mb.disableStrictFromCheck));
                                setEditMbDiscardIncoming(Boolean(mb.discardIncoming));
                              }}
                              className={cn(
                                'h-9 px-3 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer',
                                isDark ? 'border-white/10 text-zinc-300 hover:text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                              )}
                            >
                              <KeyRound className="w-3.5 h-3.5 text-cyan-400" /> Settings
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWebmailMailboxId(mb.id);
                                setWorkspaceTab('webmail');
                              }}
                              className={cn(
                                'h-9 px-3 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer',
                                isDark ? 'bg-cyan-500/10 border-cyan-500/25 text-cyan-400 hover:bg-cyan-500/20' : 'bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100'
                              )}
                            >
                              <Inbox className="w-3.5 h-3.5" /> Open Webmail
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteMailboxTarget(mb)}
                              className="h-9 px-3 rounded-xl text-xs font-bold border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {workspaceTab === 'webmail' && (
                <WebmailClient
                  serviceId={String(managingService.id)}
                  mailboxes={managingService.mailboxes || []}
                  selectedMailboxId={selectedWebmailMailboxId}
                  onSelectMailbox={(id) => setSelectedWebmailMailboxId(id)}
                  isDark={isDark}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Admin Mailbox Settings Modal */}
      {editingMailbox && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !savingMailboxEdit && setEditingMailbox(null)}>
          <div
            className={cn('w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden', isDark ? 'bg-[#09090b] border-white/[0.12] text-white' : 'bg-white border-slate-200 text-slate-900')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={cn('px-5 py-4 border-b flex items-center justify-between', isDark ? 'bg-[#121216] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-bold">Mailbox Settings</h3>
              </div>
              <button type="button" onClick={() => setEditingMailbox(null)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMailboxEdit} className="p-5 space-y-4 text-xs">
              <div>
                <div className="text-[11px] text-zinc-400">Mailbox</div>
                <div className="text-sm font-bold font-mono">{editingMailbox.email}</div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">New Password (optional)</label>
                  <input
                    type="password"
                    minLength={8}
                    value={editMbPassword}
                    onChange={(e) => setEditMbPassword(e.target.value)}
                    placeholder="Keep current"
                    className={cn('w-full h-10 rounded-xl px-3 border text-xs font-mono', isDark ? 'bg-[#0a0a0c] border-white/[0.08] text-white' : 'bg-slate-50 border-slate-200')}
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Quota (MB)</label>
                  <input
                    type="number"
                    min={50}
                    value={editMbQuota}
                    onChange={(e) => setEditMbQuota(e.target.value)}
                    className={cn('w-full h-10 rounded-xl px-3 border text-xs font-mono', isDark ? 'bg-[#0a0a0c] border-white/[0.08] text-white' : 'bg-slate-50 border-slate-200')}
                  />
                </div>
              </div>
              <div className={cn('rounded-xl border p-3.5 space-y-2.5', isDark ? 'bg-[#0a0a0c] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                <button
                  type="button"
                  onClick={() => setEditMbDisableStrictFrom((v) => !v)}
                  className="flex items-center gap-2.5 font-medium cursor-pointer select-none w-full text-left"
                >
                  <span
                    className={cn(
                      'w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0',
                      editMbDisableStrictFrom
                        ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                        : isDark
                        ? 'bg-[#09090b] border-white/20'
                        : 'bg-white border-slate-300'
                    )}
                  >
                    {editMbDisableStrictFrom && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </span>
                  <span>Disable strict &quot;From&quot; header check</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditMbDiscardIncoming((v) => !v)}
                  className="flex items-center gap-2.5 font-medium cursor-pointer select-none w-full text-left"
                >
                  <span
                    className={cn(
                      'w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0',
                      editMbDiscardIncoming
                        ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                        : isDark
                        ? 'bg-[#09090b] border-white/20'
                        : 'bg-white border-slate-300'
                    )}
                  >
                    {editMbDiscardIncoming && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    Discard all incoming email
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  </span>
                </button>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setEditingMailbox(null)} className="px-4 py-2 rounded-xl border border-white/10 text-zinc-400 hover:text-white cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMailboxEdit}
                  className="px-4 py-2 rounded-md bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingMailboxEdit ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteMailboxTarget}
        onClose={() => !deletingMailbox && setDeleteMailboxTarget(null)}
        onConfirm={handleDeleteAdminMailbox}
        title="Delete Mailbox?"
        description={
          deleteMailboxTarget
            ? `This will permanently delete ${deleteMailboxTarget.email} and all stored emails in this mailbox. This action cannot be undone.`
            : ''
        }
        confirmText={deletingMailbox ? 'Deleting...' : 'Delete Mailbox'}
        cancelText="Cancel"
        variant="danger"
        isLoading={deletingMailbox}
      />
    </div>
  );
}
