"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Server,
  Plus,
  Terminal,
  Cpu,
  HardDrive,
  Globe,
  RefreshCw,
  Copy,
  Check,
  CheckCircle,
  AlertTriangle,
  ShieldCheck,
  Play,
  Square,
  RotateCw,
  Settings,
  Activity,
  Gauge,
  CreditCard,
  Shield,
  Network,
  ListTodo,
  Clock,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { SiUbuntu, SiDebian, SiRockylinux, SiArchlinux } from "react-icons/si";
import { useTheme } from "@/components/ThemeProvider";
import { getOsIconUrl } from "@/lib/vps-os";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { toast } from "sonner";

interface NatVpsPlan {
  code: string;
  name: string;
  cpuShares: number;
  memoryMb: number;
  storageGb: number;
  storageType: string;
  monthlyPrice: number;
  hourlyRate: number;
  maxPortForwards: number;
  maxDomains: number;
  popular?: boolean;
}

interface NatVpsOsTemplate {
  id: string;
  label: string;
  family: string;
  version: string;
  image: string;
}

export default function NatVpsDashboardPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [services, setServices] = useState<any[]>([]);
  const [accountStatus, setAccountStatus] = useState<"Active" | "Suspended">("Active");
  const [overview, setOverview] = useState<{
    totalBandwidthGb: number;
    bandwidthSeries: Array<{ label: string; gb: number }>;
    totalCpuShares: number;
    avgCpuPercent: number;
    totalMemoryMb: number;
    usedMemoryMb: number;
    totalStorageGb: number;
    usedStorageGb: number;
  }>({
    totalBandwidthGb: 0,
    bandwidthSeries: [],
    totalCpuShares: 0,
    avgCpuPercent: 0,
    totalMemoryMb: 0,
    usedMemoryMb: 0,
    totalStorageGb: 0,
    usedStorageGb: 0,
  });
  const [recentActivity, setRecentActivity] = useState<
    Array<{
      id: number;
      natVpsId: number;
      serverName: string;
      action: string;
      status: string;
      detail?: string | null;
      createdAt: string;
    }>
  >([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "RUNNING" | "STOPPED">("ALL");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmModalLoading, setConfirmModalLoading] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: "danger" | "warning" | "success";
    confirmText: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const fetchList = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/user/nat-vps");
      const json = await res.json();
      if (json.success) {
        setServices(json.data.services || []);
        if (json.data.accountStatus) setAccountStatus(json.data.accountStatus);
        if (json.data.overview) setOverview(json.data.overview);
        if (Array.isArray(json.data.recentActivity)) setRecentActivity(json.data.recentActivity);
      } else {
        toast.error(json.error || "Failed to load NAT VPS instances");
      }
    } catch {
      toast.error("Failed to fetch NAT VPS data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchList();
  }, []);

  useEffect(() => {
    const hasBuilding = services.some((s) => s.status === "PROVISIONING" || (s.status === "RUNNING" && s.podReady === false));
    if (!hasBuilding) return;
    const t = setInterval(fetchList, 5000);
    return () => clearInterval(t);
  }, [services]);

  const runningCount = services.filter((s) => s.status === "RUNNING").length;
  const stoppedCount = services.filter((s) => s.status === "STOPPED" || s.status === "SUSPENDED").length;
  const filteredServices = services.filter((s) => {
    if (statusFilter === "RUNNING") return s.status === "RUNNING";
    if (statusFilter === "STOPPED") return s.status === "STOPPED" || s.status === "SUSPENDED";
    return true;
  });

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (filteredServices.length > 0 && selectedIds.length === filteredServices.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredServices.map((s) => s.id));
    }
  };

  type PowerAction = "start" | "stop" | "restart";

  const POWER_ACTION_META: Record<
    PowerAction,
    {
      loadingVerb: string;
      pastVerb: string;
      title: string;
      bulkTitle: (count: number) => string;
      message: (name: string) => string;
      bulkMessage: (count: number) => string;
      variant: "success" | "warning";
      confirmText: string;
      bulkConfirmText: string;
    }
  > = {
    start: {
      loadingVerb: "Starting",
      pastVerb: "started",
      title: "Start NAT VPS",
      bulkTitle: (n) => `Start ${n} NAT VPS Instance(s)`,
      message: (name) => `Start container "${name}" and bring SSH & forwarded services back online?`,
      bulkMessage: (n) => `Start ${n} selected container(s) and bring SSH & forwarded services back online?`,
      variant: "success",
      confirmText: "Start",
      bulkConfirmText: "Start All",
    },
    stop: {
      loadingVerb: "Stopping",
      pastVerb: "stopped",
      title: "Stop NAT VPS",
      bulkTitle: (n) => `Stop ${n} NAT VPS Instance(s)`,
      message: (name) => `Stop container "${name}"? Active SSH sessions and services will be paused until you start it again.`,
      bulkMessage: (n) => `Stop ${n} selected container(s)? Active SSH sessions and forwarded services will be paused until started again.`,
      variant: "warning",
      confirmText: "Stop",
      bulkConfirmText: "Stop All",
    },
    restart: {
      loadingVerb: "Restarting",
      pastVerb: "restarted",
      title: "Restart NAT VPS",
      bulkTitle: (n) => `Restart ${n} NAT VPS Instance(s)`,
      message: (name) => `Restart container "${name}"? Your persistent storage, installed packages, and ports remain intact, and SSH will briefly reconnect.`,
      bulkMessage: (n) => `Restart ${n} selected running container(s)? Persistent storage, packages, and ports remain intact while SSH briefly reconnects.`,
      variant: "warning",
      confirmText: "Restart",
      bulkConfirmText: "Restart All",
    },
  };

  const handlePowerAction = async (id: number, action: PowerAction) => {
    const meta = POWER_ACTION_META[action];
    setBusyAction(`${id}-${action}`);
    const toastId = toast.loading(`${meta.loadingVerb} NAT VPS #${id}...`);
    try {
      const res = await fetch(`/api/user/nat-vps/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || `Failed to ${action}`, { id: toastId });
        return;
      }
      toast.success(json.message || `Instance ${meta.pastVerb}`, { id: toastId });
      await fetchList();
    } catch {
      toast.error(`Failed to ${action} instance`, { id: toastId });
    } finally {
      setBusyAction(null);
    }
  };

  const requestPowerConfirm = (nv: { id: number; name: string }, action: PowerAction) => {
    const meta = POWER_ACTION_META[action];
    setConfirmModal({
      open: true,
      title: meta.title,
      message: meta.message(nv.name),
      variant: meta.variant,
      confirmText: meta.confirmText,
      onConfirm: async () => {
        await handlePowerAction(nv.id, action);
      },
    });
  };

  const handleBulkAction = async (action: PowerAction, eligibleIds: number[]) => {
    if (eligibleIds.length === 0) return;
    const meta = POWER_ACTION_META[action];
    setBusyAction(`bulk-${action}`);
    const toastId = toast.loading(`${meta.loadingVerb} ${eligibleIds.length} instance(s)...`);
    try {
      await Promise.all(
        eligibleIds.map((id) =>
          fetch(`/api/user/nat-vps/${id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          })
        )
      );
      toast.success(`Bulk ${action} completed`, { id: toastId });
      setSelectedIds([]);
      await fetchList();
    } catch {
      toast.error("Some instances failed to update", { id: toastId });
    } finally {
      setBusyAction(null);
    }
  };

  const requestBulkPowerConfirm = (action: PowerAction) => {
    const eligibleIds = selectedIds.filter((id) => {
      const svc = services.find((s) => s.id === id);
      if (!svc) return false;
      const busyTransitional = svc.status === "PROVISIONING" || (svc.status === "RUNNING" && svc.podReady === false);
      if (busyTransitional || svc.status === "SUSPENDED") return false;
      if (action === "restart") return svc.status === "RUNNING" && svc.podReady !== false;
      return true;
    });
    if (eligibleIds.length === 0) {
      toast.info(action === "restart" ? "Select at least one online instance to restart." : "No eligible instances to update right now.");
      return;
    }
    const meta = POWER_ACTION_META[action];
    setConfirmModal({
      open: true,
      title: meta.bulkTitle(eligibleIds.length),
      message: meta.bulkMessage(eligibleIds.length),
      variant: meta.variant,
      confirmText: meta.bulkConfirmText,
      onConfirm: async () => {
        await handleBulkAction(action, eligibleIds);
      },
    });
  };

  const renderOsIcon = (osTemplate: string) => {
    const iconUrl = getOsIconUrl(osTemplate, isDark);
    if (iconUrl) {
      return (
        <img
          src={iconUrl}
          alt={osTemplate || "Linux"}
          className="w-6 h-6 object-contain"
          loading="lazy"
          decoding="async"
        />
      );
    }
    return <Server className="w-5 h-5 text-cyan-400" />;
  };

  const totalMonthlySpend = services.reduce((sum, s) => {
    if (s.status === "TERMINATED") return sum;
    return sum + (s.billingMode === "MONTHLY" ? Number(s.monthlyPrice || 0) : Number(s.hourlyRate || 0) * 720);
  }, 0);

  const handleCopySsh = (id: number, cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopiedId(id);
    toast.success("SSH command copied to clipboard");
    setTimeout(() => setCopiedId(null), 1800);
  };

  const cardClass = cn(
    "rounded-2xl border transition-all shadow-2xs",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs"
  );

  return (
    <div className="space-y-6 max-w-full pb-16">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              NAT VPS
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold border whitespace-nowrap shrink-0", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
              <Server className="w-3 h-3 shrink-0" />
              Container VPS
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm font-medium mt-1.5 max-w-2xl leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
            Lightweight Kubernetes container VPS starting from {formatRupiah(10000)}/mo with automated SSH access, Web Terminal, and automatic HTTPS custom domains.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            onClick={fetchList}
            disabled={refreshing || loading}
            className={cn(
              "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 border cursor-pointer",
              isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", (refreshing || loading) && "animate-spin text-cyan-400")} />
            <span>Refresh</span>
          </button>
          <Link
            href="/dashboard/nat-vps/new"
            className="h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs sm:text-sm font-bold transition-all shrink-0 flex items-center justify-center gap-2 bg-cyan-400 hover:bg-cyan-300 active:scale-95 text-slate-950 shadow-md cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Deploy NAT VPS</span>
          </Link>
        </div>
      </div>

      {/* Summary Stat Cards - 5-KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className={cn("rounded-2xl border p-4 transition-all shadow-2xs flex items-center gap-3.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
          <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
            <Play className="w-4 h-4 fill-current" />
          </div>
          <div className="min-w-0">
            <div className={cn("text-xl font-black tracking-tight leading-none", isDark ? "text-white" : "text-slate-900")}>
              {runningCount}
            </div>
            <div className={cn("text-[11px] font-medium mt-1 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              Running VPS
            </div>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-4 transition-all shadow-2xs flex items-center gap-3.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
          <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
            <Server className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className={cn("text-xl font-black tracking-tight leading-none", isDark ? "text-white" : "text-slate-900")}>
              {services.length}
            </div>
            <div className={cn("text-[11px] font-medium mt-1 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              Total VPS
            </div>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-4 transition-all shadow-2xs flex items-center gap-3.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
          <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
            <Gauge className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className={cn("text-xl font-black tracking-tight leading-none", isDark ? "text-white" : "text-slate-900")}>
              {overview.totalBandwidthGb} <span className="text-xs font-bold text-cyan-400">GB</span>
            </div>
            <div className={cn("text-[11px] font-medium mt-1 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              Bandwidth Used
            </div>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-4 transition-all shadow-2xs flex items-center gap-3.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
          <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
            <CreditCard className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className={cn("text-lg font-black tracking-tight leading-none truncate", isDark ? "text-white" : "text-slate-900")}>
              {totalMonthlySpend > 0 ? formatRupiah(totalMonthlySpend) : "—"}
            </div>
            <div className={cn("text-[11px] font-medium mt-1 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              Monthly Cost
            </div>
          </div>
        </div>

        <div className={cn("col-span-2 sm:col-span-1 rounded-2xl border p-4 transition-all shadow-2xs flex items-center gap-3.5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
          <div className={cn(
            "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
            accountStatus === "Active"
              ? isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
              : isDark ? "bg-rose-500/15 border-rose-500/25 text-rose-400" : "bg-rose-50 border-rose-200 text-rose-600"
          )}>
            <Shield className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className={cn(
              "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border",
              accountStatus === "Active"
                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                : "bg-rose-500/10 text-rose-400 border-rose-500/25"
            )}>
              <span className={cn("w-1.5 h-1.5 rounded-full", accountStatus === "Active" ? "bg-emerald-400" : "bg-rose-400")} />
              {accountStatus}
            </span>
            <div className={cn("text-[11px] font-medium mt-1 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              Account Status
            </div>
          </div>
        </div>
      </div>

      {/* Resource Overview + Quick Actions */}
      {!loading && services.length > 0 && (() => {
        const primaryVps = services.find((s) => s.status === "RUNNING") || services[0];
        const totalRamGb = overview.totalMemoryMb >= 1024
          ? `${(overview.totalMemoryMb / 1024).toFixed(1).replace(/\.0$/, "")} GB`
          : `${overview.totalMemoryMb} MB`;
        const usedRamPct = overview.totalMemoryMb > 0 ? Math.min(100, Math.round((overview.usedMemoryMb / overview.totalMemoryMb) * 100)) : 0;
        const usedStoragePct = overview.totalStorageGb > 0 ? Math.min(100, Math.round((overview.usedStorageGb / overview.totalStorageGb) * 100)) : 0;
        const cpuPct = Math.min(100, Math.round(overview.avgCpuPercent || 0));

        const masdikaIconTone = isDark
          ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400"
          : "bg-cyan-50 border-cyan-200 text-cyan-700";

        const quickActions = [
          {
            label: "Firewall",
            href: primaryVps ? `/dashboard/nat-vps/${primaryVps.id}?tab=firewall` : "/dashboard/nat-vps",
            icon: Shield,
            tone: masdikaIconTone,
          },
          {
            label: "Domains",
            href: primaryVps ? `/dashboard/nat-vps/${primaryVps.id}?tab=domains` : "/dashboard/nat-vps",
            icon: Globe,
            tone: masdikaIconTone,
          },
          {
            label: "Port Forward",
            href: primaryVps ? `/dashboard/nat-vps/${primaryVps.id}?tab=ports` : "/dashboard/nat-vps",
            icon: Network,
            tone: masdikaIconTone,
          },
          {
            label: "Web Terminal",
            href: primaryVps ? `/dashboard/nat-vps/${primaryVps.id}?tab=terminal` : "/dashboard/nat-vps",
            icon: Terminal,
            tone: masdikaIconTone,
          },
          {
            label: "Activity Logs",
            href: primaryVps ? `/dashboard/nat-vps/${primaryVps.id}?tab=logs` : "/dashboard/nat-vps",
            icon: ListTodo,
            tone: masdikaIconTone,
          },
          {
            label: "Deploy New",
            href: "/dashboard/nat-vps/new",
            icon: Plus,
            tone: masdikaIconTone,
          },
        ];

        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Resource Overview */}
            <div className={cn(cardClass, "lg:col-span-8 p-5 space-y-4")}>
              <div className="flex items-center justify-between gap-2">
                <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Resource Overview
                </h2>
                <span className={cn("text-[11px] font-semibold px-2.5 py-1 rounded-lg border", isDark ? "bg-white/[0.03] border-white/[0.08] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                  Last 14 Days
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                {/* Bandwidth Area Chart */}
                <div className="md:col-span-7 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className={cn("inline-flex items-center gap-1.5 font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                      <span className="w-2 h-2 rounded-full bg-cyan-400" />
                      Bandwidth Usage
                    </span>
                    <span className="font-mono font-bold text-cyan-400">
                      {overview.totalBandwidthGb} GB <span className={cn("font-normal", isDark ? "text-zinc-500" : "text-slate-400")}>/ Unmetered</span>
                    </span>
                  </div>
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={overview.bandwidthSeries} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                        <defs>
                          <linearGradient id="natVpsBwGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.32} />
                            <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)"} vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: isDark ? "#71717a" : "#64748b" }} tickLine={false} axisLine={false} minTickGap={20} />
                        <YAxis
                          width={54}
                          tick={{ fontSize: 10, fill: isDark ? "#71717a" : "#64748b" }}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v: number) => {
                            if (v === 0) return "0 GB";
                            if (v < 0.01) return `${(v * 1024).toFixed(1)} MB`;
                            if (v < 1) return `${v.toFixed(2)} GB`;
                            return `${v.toFixed(1)} GB`;
                          }}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: isDark ? "#09090b" : "#ffffff",
                            borderColor: isDark ? "rgba(255,255,255,0.1)" : "#e2e8f0",
                            borderRadius: "0.75rem",
                            fontSize: "11px",
                          }}
                          formatter={(val: any) => [`${val} GB`, "Bandwidth"]}
                        />
                        <Area type="monotone" dataKey="gb" stroke="#22d3ee" strokeWidth={2} fillOpacity={1} fill="url(#natVpsBwGrad)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Resource Allocation Bars */}
                <div className="md:col-span-5 space-y-3.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className={cn("inline-flex items-center gap-1.5 font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                        vCPU
                      </span>
                      <span className={cn("font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>
                        {overview.totalCpuShares} cores
                      </span>
                    </div>
                    <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                      <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${Math.max(4, cpuPct)}%` }} />
                    </div>
                    <div className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                      {cpuPct}% average load
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className={cn("inline-flex items-center gap-1.5 font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                        Memory
                      </span>
                      <span className={cn("font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>
                        {totalRamGb}
                      </span>
                    </div>
                    <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                      <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${Math.max(4, usedRamPct)}%` }} />
                    </div>
                    <div className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                      {overview.usedMemoryMb} MB / {overview.totalMemoryMb} MB used
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className={cn("inline-flex items-center gap-1.5 font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                        Storage
                      </span>
                      <span className={cn("font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>
                        {overview.totalStorageGb} GB
                      </span>
                    </div>
                    <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                      <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${Math.max(4, usedStoragePct)}%` }} />
                    </div>
                    <div className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                      {overview.usedStorageGb} GB / {overview.totalStorageGb} GB XFS quota
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className={cn("inline-flex items-center gap-1.5 font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                        Bandwidth
                      </span>
                      <span className={cn("font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>
                        {overview.totalBandwidthGb} GB / ∞
                      </span>
                    </div>
                    <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                      <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: overview.totalBandwidthGb > 0 ? "35%" : "6%" }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className={cn(cardClass, "lg:col-span-4 p-5 flex flex-col justify-between gap-4")}>
              <div className="flex items-center justify-between">
                <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Quick Actions
                </h2>
                {primaryVps && (
                  <span className={cn("text-[11px] font-mono truncate max-w-[130px]", isDark ? "text-zinc-500" : "text-slate-400")}>
                    {primaryVps.name}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3 my-auto">
                {quickActions.map((qa) => {
                  const Icon = qa.icon;
                  return (
                    <Link
                      key={qa.label}
                      href={qa.href}
                      className={cn(
                        "p-3 rounded-xl border flex flex-col items-center justify-center gap-2 text-center transition-all hover:scale-[1.02]",
                        isDark ? "bg-white/[0.02] border-white/[0.06] hover:border-white/[0.15]" : "bg-slate-50/70 border-slate-200/80 hover:border-slate-300"
                      )}
                    >
                      <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", qa.tone)}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className={cn("text-[11px] font-semibold leading-tight", isDark ? "text-zinc-300" : "text-slate-700")}>
                        {qa.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Instance List */}
      {loading ? (
        <div className="min-h-[350px] w-full flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
          <p className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
            Loading NAT VPS instances...
          </p>
        </div>
      ) : services.length === 0 ? (
        <div className={cn("rounded-2xl border p-10 sm:p-14 text-center shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className={cn("w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 border", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
            <Server className="w-8 h-8" />
          </div>
          <h2 className={cn("text-lg font-bold mb-1.5", isDark ? "text-white" : "text-slate-900")}>
            No NAT VPS Instances Deployed
          </h2>
          <p className={cn("text-xs sm:text-sm max-w-md mx-auto mb-6 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
            Launch a container-based NAT VPS starting at {formatRupiah(10000)}/mo (1 vCPU, 512 MB RAM, 10 GB HDD) with instant SSH, Web Terminal, and automatic HTTPS domains.
          </p>
          <Link
            href="/dashboard/nat-vps/new"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all shadow-md cursor-pointer active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Deploy Your First NAT VPS</span>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className={cn("lg:col-span-8 rounded-2xl border overflow-hidden shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
          {/* Filter Tabs & Selection Bar */}
          <div className={cn("p-4 border-b flex flex-wrap items-center justify-between gap-3", isDark ? "border-white/[0.06]" : "border-slate-200")}>
            <div className={cn("inline-flex items-center gap-1 p-1 rounded-xl border", isDark ? "bg-black/40 border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
              {[
                { key: "ALL" as const, label: "All", count: services.length },
                { key: "RUNNING" as const, label: "Running", count: runningCount },
                { key: "STOPPED" as const, label: "Stopped", count: stoppedCount },
              ].map((tab) => {
                const active = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => {
                      setStatusFilter(tab.key);
                      setSelectedIds([]);
                    }}
                    className={cn(
                      "px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer",
                      active
                        ? isDark ? "bg-white/[0.1] text-white" : "bg-white text-slate-900 shadow-xs"
                        : isDark ? "text-zinc-400 hover:text-zinc-200" : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className={cn("px-1.5 py-0.2 rounded text-[10px] font-bold", active ? "bg-cyan-500/20 text-cyan-400" : "text-zinc-500")}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {selectedIds.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-cyan-400">{selectedIds.length} selected</span>
                  <button
                    onClick={() => requestBulkPowerConfirm("start")}
                    disabled={!!busyAction}
                    className="px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Start
                  </button>
                  <button
                    onClick={() => requestBulkPowerConfirm("stop")}
                    disabled={!!busyAction}
                    className="px-2.5 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Stop
                  </button>
                  <button
                    onClick={() => requestBulkPowerConfirm("restart")}
                    disabled={!!busyAction}
                    className={cn(
                      "px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50",
                      isDark ? "border-white/[0.12] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    )}
                  >
                    Restart
                  </button>
                </div>
              )}
              <span className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                Showing {filteredServices.length} of {services.length} instances
              </span>
            </div>
          </div>

          {/* Desktop Table View */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={cn("border-b text-[10px] font-bold uppercase tracking-wider", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                  <th className="py-3 px-4 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      aria-label="Select all instances"
                      className={cn(
                        "w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all border cursor-pointer",
                        filteredServices.length > 0 && selectedIds.length === filteredServices.length
                          ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-2xs shadow-cyan-500/20"
                          : isDark
                          ? "bg-white/[0.02] border-white/[0.15] hover:border-cyan-400/60"
                          : "bg-white border-slate-300 hover:border-cyan-500"
                      )}
                    >
                      {filteredServices.length > 0 && selectedIds.length === filteredServices.length && (
                        <CheckCircle className="w-3.5 h-3.5 text-slate-950" strokeWidth={3} />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">INSTANCE &amp; NETWORK</th>
                  <th className="py-3 px-3">HARDWARE ALLOCATION</th>
                  <th className="py-3 px-3">NODE</th>
                  <th className="py-3 px-3">STATUS</th>
                  <th className="py-3 px-4 text-right">CONTROLS &amp; CONSOLE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {filteredServices.map((nv) => {
                  const isSuspended = nv.status === "SUSPENDED";
                  const isProvisioning = nv.status === "PROVISIONING" || (nv.status === "RUNNING" && nv.podReady === false);
                  const transitionStage: string =
                    nv.transitionStage ||
                    (nv.status === "RUNNING" && nv.podReady === false ? "STARTING" : "BUILDING");
                  const transitionBtnLabel =
                    transitionStage === "STARTING"
                      ? "Starting"
                      : transitionStage === "RESTARTING"
                      ? "Restarting"
                      : transitionStage === "REINSTALLING"
                      ? "Reinstalling"
                      : transitionStage === "UPGRADING"
                      ? "Upgrading"
                      : "Building";
                  const isRunning = nv.status === "RUNNING" && nv.podReady !== false;
                  const canConsole = isRunning && !isProvisioning && !isSuspended;
                  const isChecked = selectedIds.includes(nv.id);
                  const endpoint = `${nv.publicIp || nv.host}:${nv.sshPort}`;
                  return (
                    <tr key={nv.id} className={cn(isChecked ? "bg-cyan-500/[0.04]" : "", isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50")}>
                      <td className="py-4 px-4">
                        <button
                          type="button"
                          onClick={() => toggleSelect(nv.id)}
                          aria-label={`Select ${nv.name}`}
                          className={cn(
                            "w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all border cursor-pointer",
                            isChecked
                              ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-2xs shadow-cyan-500/20"
                              : isDark
                              ? "bg-white/[0.02] border-white/[0.15] hover:border-cyan-400/60"
                              : "bg-white border-slate-300 hover:border-cyan-500"
                          )}
                        >
                          {isChecked && <CheckCircle className="w-3.5 h-3.5 text-slate-950" strokeWidth={3} />}
                        </button>
                      </td>
                      <td className="py-4 px-3">
                        <div className="flex items-center gap-3">
                          <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-white/[0.03] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                            {renderOsIcon(nv.osTemplate)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className={cn("font-bold text-sm truncate", isDark ? "text-white" : "text-slate-900")}>{nv.name}</span>
                              <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-mono", isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-100 text-slate-600")}>
                                #{nv.id}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono text-zinc-400">
                              <span>{endpoint}</span>
                              <button
                                onClick={() => handleCopySsh(nv.id, nv.sshCommand)}
                                className="hover:text-cyan-400 cursor-pointer"
                                title="Copy SSH Command"
                              >
                                {copiedId === nv.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-3">
                        <div className="flex flex-wrap gap-1.5 max-w-xs">
                          <span className={cn("px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                            <Cpu className="w-3 h-3 text-cyan-400" /> {nv.cpuShares} vCPU
                          </span>
                          <span className={cn("px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                            <Activity className="w-3 h-3 text-cyan-400" /> {nv.memoryMb >= 1024 ? `${(nv.memoryMb / 1024).toFixed(0)} GB` : `${nv.memoryMb} MB`} RAM
                          </span>
                          <span className={cn("px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                            <HardDrive className="w-3 h-3 text-cyan-400" /> {nv.storageGb} GB HDD
                          </span>
                          <span className={cn("px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                            <Globe className="w-3 h-3 text-cyan-400" /> {nv.bandwidthMbps || 100} Mbps
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                          {nv.node || "ID-SDA"}
                        </span>
                      </td>
                      <td className="py-4 px-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border inline-flex items-center gap-1.5 whitespace-nowrap",
                            isRunning
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                              : isProvisioning
                              ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                              : isSuspended
                              ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                              : "bg-white/[0.04] text-zinc-400 border-white/[0.1]"
                          )}
                        >
                          <span className={cn("w-1.5 h-1.5 rounded-full", isRunning ? "bg-emerald-400 animate-pulse" : isProvisioning ? "bg-cyan-400 animate-ping" : isSuspended ? "bg-rose-400" : "bg-zinc-500")} />
                          {isSuspended ? "SUSPENDED (3-Day Grace)" : isProvisioning ? transitionStage : isRunning ? "ONLINE" : nv.status}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                          {!isSuspended && (
                            <>
                              <button
                                onClick={() => requestPowerConfirm(nv, isRunning ? "stop" : "start")}
                                disabled={!!busyAction || isProvisioning}
                                title={isProvisioning ? `Unavailable while ${transitionBtnLabel.toLowerCase()}` : undefined}
                                className={cn(
                                  "px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors",
                                  isRunning
                                    ? "border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                                    : isProvisioning
                                    ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-400"
                                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                                )}
                              >
                                {isRunning ? <Square className="w-3 h-3" /> : isProvisioning ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                                <span>{isRunning ? "Stop" : isProvisioning ? transitionBtnLabel : "Start"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => requestPowerConfirm(nv, "restart")}
                                disabled={!!busyAction || !isRunning}
                                title={!isRunning ? (isProvisioning ? `Unavailable while ${transitionBtnLabel.toLowerCase()}` : "Container must be online") : "Restart Container"}
                                className={cn(
                                  "px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors",
                                  isDark
                                    ? "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                )}
                              >
                                <RotateCw className={cn("w-3 h-3", transitionStage === "RESTARTING" && isProvisioning ? "animate-spin" : "")} />
                                <span>Restart</span>
                              </button>
                            </>
                          )}
                          {canConsole ? (
                            <Link
                              href={`/dashboard/nat-vps/${nv.id}?tab=terminal`}
                              className="px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Terminal className="w-3.5 h-3.5" />
                              <span>Console</span>
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled
                              title={isProvisioning ? `Unavailable while ${transitionBtnLabel.toLowerCase()}` : "Container must be online"}
                              className="px-2.5 py-1.5 rounded-lg border border-cyan-500/20 bg-cyan-500/5 text-cyan-400/50 text-xs font-bold inline-flex items-center justify-center gap-1.5 opacity-50 cursor-not-allowed"
                            >
                              <Terminal className="w-3.5 h-3.5" />
                              <span>Console</span>
                            </button>
                          )}
                          <Link
                            href={`/dashboard/nat-vps/${nv.id}`}
                            className={cn("px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors", isDark ? "border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
                          >
                            <Settings className="w-3.5 h-3.5" />
                            <span>Manage</span>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive Card View */}
          <div className="lg:hidden divide-y divide-white/[0.06]">
            {filteredServices.map((nv) => {
              const isSuspended = nv.status === "SUSPENDED";
              const isProvisioning = nv.status === "PROVISIONING" || (nv.status === "RUNNING" && nv.podReady === false);
              const transitionStage: string =
                nv.transitionStage ||
                (nv.status === "RUNNING" && nv.podReady === false ? "STARTING" : "BUILDING");
              const transitionBtnLabel =
                transitionStage === "STARTING"
                  ? "Starting"
                  : transitionStage === "RESTARTING"
                  ? "Restarting"
                  : transitionStage === "REINSTALLING"
                  ? "Reinstalling"
                  : transitionStage === "UPGRADING"
                  ? "Upgrading"
                  : "Building";
              const isRunning = nv.status === "RUNNING" && nv.podReady !== false;
              const canConsole = isRunning && !isProvisioning && !isSuspended;
              const isChecked = selectedIds.includes(nv.id);
              const endpoint = `${nv.host}:${nv.sshPort}`;
              return (
                <div key={nv.id} className="p-4 space-y-3.5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleSelect(nv.id)}
                        aria-label={`Select ${nv.name}`}
                        className={cn(
                          "mt-2 w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all border cursor-pointer",
                          isChecked
                            ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-2xs shadow-cyan-500/20"
                            : isDark
                            ? "bg-white/[0.02] border-white/[0.15] hover:border-cyan-400/60"
                            : "bg-white border-slate-300 hover:border-cyan-500"
                        )}
                      >
                        {isChecked && <CheckCircle className="w-3.5 h-3.5 text-slate-950" strokeWidth={3} />}
                      </button>
                      <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-white/[0.03] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                        {renderOsIcon(nv.osTemplate)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{nv.name}</span>
                          <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-mono", isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-100 text-slate-600")}>
                            #{nv.id}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 mt-0.5">
                          <span className="truncate">{endpoint}</span>
                          <button onClick={() => handleCopySsh(nv.id, nv.sshCommand)} className="hover:text-cyan-400 cursor-pointer shrink-0">
                            {copiedId === nv.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">{nv.osTemplate}</div>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border inline-flex items-center gap-1.5 shrink-0",
                        isRunning
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                          : isProvisioning
                          ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                          : isSuspended
                          ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          : "bg-white/[0.04] text-zinc-400 border-white/[0.1]"
                      )}
                    >
                      <span className={cn("w-1.5 h-1.5 rounded-full", isRunning ? "bg-emerald-400 animate-pulse" : isProvisioning ? "bg-cyan-400 animate-ping" : isSuspended ? "bg-rose-400" : "bg-zinc-500")} />
                      {isSuspended ? "SUSPENDED" : isProvisioning ? transitionStage : isRunning ? "ONLINE" : nv.status}
                    </span>
                  </div>

                  {isSuspended && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-2 text-[11px] text-rose-300">
                      <span className="flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Grace Period 3 Days</span>
                      <Link href="/dashboard/billing" className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold text-[10px]">Top Up</Link>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className={cn("px-3 py-2 rounded-xl border flex items-center gap-2", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                      <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="font-semibold">{nv.cpuShares} vCPU</span>
                    </div>
                    <div className={cn("px-3 py-2 rounded-xl border flex items-center gap-2", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                      <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="font-semibold">{nv.memoryMb >= 1024 ? `${(nv.memoryMb / 1024).toFixed(0)} GB` : `${nv.memoryMb} MB`} RAM</span>
                    </div>
                    <div className={cn("px-3 py-2 rounded-xl border flex items-center gap-2", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                      <HardDrive className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="font-semibold">{nv.storageGb} GB HDD</span>
                    </div>
                    <div className={cn("px-3 py-2 rounded-xl border flex items-center gap-2", isDark ? "bg-black/40 border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-700")}>
                      <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="font-semibold truncate">{nv.bandwidthMbps || 100} Mbps</span>
                    </div>
                  </div>

                  <div className={cn("grid gap-2 w-full", !isSuspended ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2")}>
                    {!isSuspended && (
                      <>
                        <button
                          onClick={() => requestPowerConfirm(nv, isRunning ? "stop" : "start")}
                          disabled={!!busyAction || isProvisioning}
                          title={isProvisioning ? `Unavailable while ${transitionBtnLabel.toLowerCase()}` : undefined}
                          className={cn(
                            "w-full h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors",
                            isRunning
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                              : isProvisioning
                              ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-400"
                              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                          )}
                        >
                          {isRunning ? <Square className="w-3.5 h-3.5 shrink-0" /> : isProvisioning ? <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Play className="w-3.5 h-3.5 shrink-0" />}
                          <span className="truncate">{isRunning ? "Stop" : isProvisioning ? transitionBtnLabel : "Start"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => requestPowerConfirm(nv, "restart")}
                          disabled={!!busyAction || !isRunning}
                          title={!isRunning ? (isProvisioning ? `Unavailable while ${transitionBtnLabel.toLowerCase()}` : "Container must be online") : "Restart Container"}
                          className={cn(
                            "w-full h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors",
                            isDark
                              ? "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          )}
                        >
                          <RotateCw className={cn("w-3.5 h-3.5 shrink-0", transitionStage === "RESTARTING" && isProvisioning ? "animate-spin" : "")} />
                          <span className="truncate">Restart</span>
                        </button>
                      </>
                    )}
                    {canConsole ? (
                      <Link
                        href={`/dashboard/nat-vps/${nv.id}?tab=terminal`}
                        className="w-full h-10 px-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Terminal className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Console</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title={isProvisioning ? `Unavailable while ${transitionBtnLabel.toLowerCase()}` : "Container must be online"}
                        className="w-full h-10 px-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5 text-cyan-400/50 text-xs font-bold inline-flex items-center justify-center gap-1.5 opacity-50 cursor-not-allowed"
                      >
                        <Terminal className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Console</span>
                      </button>
                    )}
                    <Link
                      href={`/dashboard/nat-vps/${nv.id}`}
                      className={cn("w-full h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors", isDark ? "border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Manage</span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

          {/* Recent Activity Feed */}
          <div className={cn(cardClass, "lg:col-span-4 p-5 space-y-4")}>
            <div className="flex items-center justify-between">
              <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                Recent Activity
              </h2>
              {services[0] && (
                <Link
                  href={`/dashboard/nat-vps/${services[0].id}?tab=logs`}
                  className="text-xs font-semibold text-cyan-400 hover:underline"
                >
                  View All
                </Link>
              )}
            </div>

            {recentActivity.length === 0 ? (
              <div className={cn("py-8 text-center text-xs", isDark ? "text-zinc-500" : "text-slate-400")}>
                No recent container activity yet.
              </div>
            ) : (
              <div className="space-y-3">
                {recentActivity.slice(0, 6).map((act) => {
                  const isFailed = act.status === "FAILED";
                  const dateLabel = new Date(act.createdAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  });
                  const timeLabel = new Date(act.createdAt).toLocaleTimeString("en-US", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  });
                  return (
                    <Link
                      key={act.id}
                      href={`/dashboard/nat-vps/${act.natVpsId}?tab=logs`}
                      className={cn(
                        "flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-colors",
                        isDark ? "bg-white/[0.02] border-white/[0.05] hover:border-white/[0.12]" : "bg-slate-50/70 border-slate-200/70 hover:border-slate-300"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={cn(
                          "w-8 h-8 rounded-lg border flex items-center justify-center shrink-0",
                          isFailed
                            ? "bg-rose-500/10 border-rose-500/20 text-rose-400"
                            : isDark ? "bg-white/[0.04] border-white/[0.08] text-cyan-400" : "bg-white border-slate-200 text-cyan-600"
                        )}>
                          <Clock className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className={cn("text-xs font-bold truncate capitalize", isDark ? "text-zinc-100" : "text-slate-900")}>
                            {act.action.toLowerCase().replace(/_/g, " ")}
                          </div>
                          <div className={cn("text-[11px] truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                            {act.serverName}
                          </div>
                        </div>
                      </div>
                      <span className={cn("text-[10px] font-mono shrink-0", isDark ? "text-zinc-500" : "text-slate-400")}>
                        {dateLabel}, {timeLabel}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmModal && (
        <ConfirmModal
          isOpen={confirmModal.open}
          onClose={() => {
            if (!confirmModalLoading) setConfirmModal(null);
          }}
          onConfirm={async () => {
            setConfirmModalLoading(true);
            try {
              await confirmModal.onConfirm();
              setConfirmModal(null);
            } finally {
              setConfirmModalLoading(false);
            }
          }}
          title={confirmModal.title}
          description={confirmModal.message}
          confirmText={confirmModal.confirmText}
          variant={confirmModal.variant}
          isLoading={confirmModalLoading}
        />
      )}
    </div>
  );
}
