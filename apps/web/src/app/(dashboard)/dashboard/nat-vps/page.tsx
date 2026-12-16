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
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { NatVpsKpiGrid } from "@/components/nat-vps/NatVpsKpiGrid";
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
    totalBandwidthBytes: number;
    totalBandwidthGb: number;
    bandwidthSeries: Array<{ label: string; gb: number; mb?: number }>;
    totalCpuShares: number;
    avgCpuPercent: number;
    totalMemoryMb: number;
    usedMemoryMb: number;
    totalStorageGb: number;
    usedStorageGb: number;
    liveUplinkKbps?: number;
    uplinkPercent?: number;
  }>({
    totalBandwidthBytes: 0,
    totalBandwidthGb: 0,
    bandwidthSeries: [],
    totalCpuShares: 0,
    avgCpuPercent: 0,
    totalMemoryMb: 0,
    usedMemoryMb: 0,
    totalStorageGb: 0,
    usedStorageGb: 0,
  });
  const [overviewById, setOverviewById] = useState<Record<number, typeof overview>>({});
  const [selectedOverviewVpsId, setSelectedOverviewVpsId] = useState<number | null>(null);
  const [overviewRange, setOverviewRange] = useState<"live" | "12h" | "24h" | "30d">("live");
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
  const [currentPage, setCurrentPage] = useState(1);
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

  const fetchList = async (
    rangeOverride?: "live" | "12h" | "24h" | "30d",
    silent = false,
    vpsIdOverride?: number | null
  ) => {
    if (!silent) setRefreshing(true);
    const activeRange = rangeOverride || overviewRange;
    const targetVpsId = vpsIdOverride !== undefined ? vpsIdOverride : selectedOverviewVpsId;
    try {
      const vpsQuery = targetVpsId ? `&vpsId=${targetVpsId}` : "";
      const res = await fetch(`/api/user/nat-vps?range=${activeRange}${vpsQuery}`, { cache: "no-store" });
      const json = await res.json();
      if (json.success) {
        const list = json.data.services || [];
        setServices(list);
        if (json.data.accountStatus) setAccountStatus(json.data.accountStatus);
        if (json.data.overview) setOverview(json.data.overview);
        if (json.data.overviewById) setOverviewById(json.data.overviewById);
        if (list.length > 0) {
          setSelectedOverviewVpsId((prev) => {
            if (prev && list.some((s: any) => s.id === prev)) return prev;
            const firstRunning = list.find((s: any) => s.status === "RUNNING");
            return (firstRunning || list[0]).id;
          });
        }
        if (Array.isArray(json.data.recentActivity)) setRecentActivity(json.data.recentActivity);
      } else if (!silent) {
        toast.error(json.error || "Failed to load NAT VPS instances");
      }
    } catch {
      if (!silent) toast.error("Failed to fetch NAT VPS data");
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchList();
  }, []);

  useEffect(() => {
    const hasBuilding = services.some((s) => s.status === "PROVISIONING" || (s.status === "RUNNING" && s.podReady === false));
    if (!hasBuilding && overviewRange !== "live") return;
    const intervalMs = hasBuilding ? 5000 : 10000;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchList(overviewRange, true);
      }
    }, intervalMs);
    return () => clearInterval(t);
  }, [services, overviewRange]);

  const runningCount = services.filter((s) => s.status === "RUNNING").length;
  const stoppedCount = services.filter((s) => s.status === "STOPPED" || s.status === "SUSPENDED").length;
  const filteredServices = services.filter((s) => {
    if (statusFilter === "RUNNING") return s.status === "RUNNING";
    if (statusFilter === "STOPPED") return s.status === "STOPPED" || s.status === "SUSPENDED";
    return true;
  });

  const ITEMS_PER_PAGE = 6;
  const totalPages = Math.max(1, Math.ceil(filteredServices.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedServices = filteredServices.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE
  );

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (paginatedServices.length > 0 && paginatedServices.every((s) => selectedIds.includes(s.id))) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedServices.map((s) => s.id));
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

  const formatBandwidthShort = (bytes: number) => {
    if (!bytes || bytes <= 0) return { val: "0", unit: "GB" };
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return { val: gb.toFixed(2), unit: "GB" };
    const mb = bytes / (1024 * 1024);
    if (mb >= 0.1) return { val: mb.toFixed(1), unit: "MB" };
    const kb = bytes / 1024;
    return { val: Math.max(1, Math.round(kb)).toString(), unit: "KB" };
  };
  const bwDisplay = formatBandwidthShort(overview.totalBandwidthBytes);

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
            onClick={() => fetchList()}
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

      {/* Summary Stat Cards - Standard 4-KPI Grid (Matches Managed Database) */}
      <NatVpsKpiGrid
        isDark={isDark}
        items={[
          { label: "NAT VPS", value: services.length, suffix: "Instances", icon: Server },
          { label: "Running Status", value: runningCount, suffix: "Online", icon: Terminal },
          { label: "Bandwidth Used", value: bwDisplay.val, suffix: bwDisplay.unit, icon: Gauge },
          {
            label: "Monthly Cost",
            value: totalMonthlySpend > 0 ? formatRupiah(totalMonthlySpend) : "Rp 0",
            suffix: "/mo",
            icon: CreditCard,
          },
        ]}
      />

      {/* Resource Overview + Quick Actions */}
      {!loading && services.length > 0 && (() => {
        const activeVps =
          services.find((s) => s.id === selectedOverviewVpsId) ||
          services.find((s) => s.status === "RUNNING") ||
          services[0];
        const vmOverview = (activeVps && overviewById[activeVps.id]) || overview;
        const vmBwBytes = vmOverview.totalBandwidthBytes || 0;
        const vmBwDisplay =
          vmBwBytes === 0
            ? { val: "0", unit: "GB" }
            : vmBwBytes < 1024 * 1024 * 1024
            ? { val: (vmBwBytes / (1024 * 1024)).toFixed(1), unit: "MB" }
            : { val: (vmBwBytes / (1024 * 1024 * 1024)).toFixed(2), unit: "GB" };
        const totalRamGb = vmOverview.totalMemoryMb >= 1024
          ? `${(vmOverview.totalMemoryMb / 1024).toFixed(1).replace(/\.0$/, "")} GB`
          : `${vmOverview.totalMemoryMb} MB`;
        const usedRamPct = vmOverview.totalMemoryMb > 0 ? Math.min(100, Math.round((vmOverview.usedMemoryMb / vmOverview.totalMemoryMb) * 100)) : 0;
        const usedStoragePct = vmOverview.totalStorageGb > 0 ? Math.min(100, Math.round((vmOverview.usedStorageGb / vmOverview.totalStorageGb) * 100)) : 0;
        const cpuPct = Math.min(100, Math.round(vmOverview.avgCpuPercent || 0));
        const liveKbps = Number(vmOverview.liveUplinkKbps || 0);
        const uplinkPct = Math.min(100, Number(vmOverview.uplinkPercent || 0));
        const uplinkThroughputLabel =
          liveKbps >= 1000
            ? `${(liveKbps / 1000).toFixed(2)} Mbps`
            : `${liveKbps} Kbps`;

        const masdikaIconTone = isDark
          ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400"
          : "bg-cyan-50 border-cyan-200 text-cyan-700";

        const quickActions = [
          {
            label: "Firewall",
            href: activeVps ? `/dashboard/nat-vps/${activeVps.id}?tab=firewall` : "/dashboard/nat-vps",
            icon: Shield,
            tone: masdikaIconTone,
          },
          {
            label: "Domains",
            href: activeVps ? `/dashboard/nat-vps/${activeVps.id}?tab=domains` : "/dashboard/nat-vps",
            icon: Globe,
            tone: masdikaIconTone,
          },
          {
            label: "Port Forward",
            href: activeVps ? `/dashboard/nat-vps/${activeVps.id}?tab=ports` : "/dashboard/nat-vps",
            icon: Network,
            tone: masdikaIconTone,
          },
          {
            label: "Web Terminal",
            href: activeVps ? `/dashboard/nat-vps/${activeVps.id}?tab=terminal` : "/dashboard/nat-vps",
            icon: Terminal,
            tone: masdikaIconTone,
          },
          {
            label: "Activity Logs",
            href: activeVps ? `/dashboard/nat-vps/${activeVps.id}?tab=logs` : "/dashboard/nat-vps",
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Resource Overview (Per Selected VM) */}
            <div className={cn(cardClass, "lg:col-span-8 p-4 sm:p-5 flex flex-col justify-between gap-4")}>
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                    Resource Overview
                  </h2>
                  {activeVps && (
                    <Select
                      value={activeVps.id}
                      onChange={(val) => {
                        const nextId = Number(val);
                        setSelectedOverviewVpsId(nextId);
                        fetchList(overviewRange, true, nextId);
                      }}
                      options={services.map((s) => ({
                        value: s.id,
                        label: `${s.name} · ${s.status}`,
                      }))}
                      className="min-w-[170px] [&_button]:!py-1.5 [&_button]:!px-3 [&_button]:!text-xs [&_button]:!rounded-lg"
                    />
                  )}
                </div>
                <div className={cn("inline-flex items-center gap-0.5 p-0.5 rounded-lg border", isDark ? "bg-black/40 border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                  {(
                    [
                      { key: "live", label: "Live" },
                      { key: "12h", label: "12h" },
                      { key: "24h", label: "24h" },
                      { key: "30d", label: "30d" },
                    ] as const
                  ).map((opt) => {
                    const active = overviewRange === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setOverviewRange(opt.key);
                          fetchList(opt.key, true);
                        }}
                        className={cn(
                          "px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1.5",
                          active
                            ? isDark
                              ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                              : "bg-white text-cyan-700 shadow-2xs border border-slate-200"
                            : isDark
                            ? "text-zinc-400 hover:text-zinc-200 border border-transparent"
                            : "text-slate-600 hover:text-slate-900 border border-transparent"
                        )}
                      >
                        {opt.key === "live" && (
                          <span className={cn("w-1.5 h-1.5 rounded-full", active ? "bg-emerald-400 animate-pulse" : "bg-zinc-500")} />
                        )}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                {/* Bandwidth Area Chart */}
                <div className={cn("md:col-span-7 rounded-xl border p-3 sm:p-3.5 flex flex-col justify-between gap-2.5", isDark ? "bg-white/[0.015] border-white/[0.06]" : "bg-slate-50/60 border-slate-200/80")}>
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    <span className={cn("inline-flex items-center gap-1.5 font-semibold whitespace-nowrap", isDark ? "text-zinc-300" : "text-slate-700")}>
                      <span className="w-2 h-2 rounded-full bg-cyan-400" />
                      Bandwidth Usage
                    </span>
                    <span className={cn("font-mono font-bold whitespace-nowrap", isDark ? "text-cyan-400" : "text-cyan-700")}>
                      {vmBwDisplay.val} {vmBwDisplay.unit}{" "}
                      <span className={cn("font-normal", isDark ? "text-zinc-500" : "text-slate-500")}>/ Unmetered</span>
                    </span>
                  </div>
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={vmOverview.bandwidthSeries} margin={{ top: 12, right: 12, left: 4, bottom: 2 }}>
                        <defs>
                          <linearGradient id="natVpsBwGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={isDark ? "#22d3ee" : "#0891b2"} stopOpacity={0.32} />
                            <stop offset="95%" stopColor={isDark ? "#22d3ee" : "#0891b2"} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)"} vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10, fill: isDark ? "#a1a1aa" : "#475569" }}
                          tickLine={false}
                          axisLine={false}
                          tickMargin={8}
                          interval={overviewRange === "24h" ? 5 : overviewRange === "30d" ? 6 : 2}
                          padding={{ left: 10, right: 10 }}
                        />
                        <YAxis
                          width={58}
                          tickLine={false}
                          axisLine={false}
                          tick={(props: any) => {
                            const { x, y, payload } = props;
                            const v = Number(payload?.value || 0);
                            const label =
                              v === 0
                                ? "0 GB"
                                : v < 0.1
                                ? `${(v * 1024).toFixed(1)} MB`
                                : v < 1
                                ? `${v.toFixed(2)} GB`
                                : `${v.toFixed(1)} GB`;
                            return (
                              <text
                                x={x}
                                y={y}
                                dy={3}
                                textAnchor="end"
                                fontSize={10}
                                fill={isDark ? "#a1a1aa" : "#475569"}
                              >
                                {label}
                              </text>
                            );
                          }}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: isDark ? "#09090b" : "#ffffff",
                            borderColor: isDark ? "rgba(255,255,255,0.1)" : "#cbd5e1",
                            color: isDark ? "#ffffff" : "#0f172a",
                            borderRadius: "0.75rem",
                            fontSize: "11px",
                          }}
                          formatter={(val: any) => {
                            const gbVal = Number(val || 0);
                            if (gbVal === 0) return ["0 GB", "Bandwidth"];
                            if (gbVal < 0.1) return [`${(gbVal * 1024).toFixed(2)} MB`, "Bandwidth"];
                            return [`${gbVal.toFixed(2)} GB`, "Bandwidth"];
                          }}
                        />
                        <Area type="monotone" dataKey="gb" stroke={isDark ? "#22d3ee" : "#0891b2"} strokeWidth={2} fillOpacity={1} fill="url(#natVpsBwGrad)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* 2x2 Per-VM Resource Allocation Cards */}
                <div className="md:col-span-5 grid grid-cols-2 gap-3">
                  {/* vCPU */}
                  <div className={cn("rounded-xl border p-3.5 flex flex-col justify-between gap-2.5", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/70 border-slate-200/80")}>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
                        <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                        vCPU
                      </span>
                      <span className={cn("text-[10px] font-mono font-bold", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        {cpuPct}%
                      </span>
                    </div>
                    <div>
                      <div className={cn("text-sm font-extrabold font-mono", isDark ? "text-white" : "text-slate-900")}>
                        {vmOverview.totalCpuShares} cores
                      </div>
                      <div className={cn("h-1.5 rounded-full overflow-hidden mt-2", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                        <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${Math.max(4, cpuPct)}%` }} />
                      </div>
                      <div className={cn("text-[10px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                        {cpuPct}% live load
                      </div>
                    </div>
                  </div>

                  {/* Memory */}
                  <div className={cn("rounded-xl border p-3.5 flex flex-col justify-between gap-2.5", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/70 border-slate-200/80")}>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
                        <Activity className="w-3.5 h-3.5 text-cyan-400" />
                        Memory
                      </span>
                      <span className={cn("text-[10px] font-mono font-bold", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        {usedRamPct}%
                      </span>
                    </div>
                    <div>
                      <div className={cn("text-sm font-extrabold font-mono", isDark ? "text-white" : "text-slate-900")}>
                        {totalRamGb}
                      </div>
                      <div className={cn("h-1.5 rounded-full overflow-hidden mt-2", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                        <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${Math.max(4, usedRamPct)}%` }} />
                      </div>
                      <div className={cn("text-[10px] mt-1.5 truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                        {vmOverview.usedMemoryMb} / {vmOverview.totalMemoryMb} MB
                      </div>
                    </div>
                  </div>

                  {/* Storage */}
                  <div className={cn("rounded-xl border p-3.5 flex flex-col justify-between gap-2.5", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/70 border-slate-200/80")}>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
                        <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                        Storage
                      </span>
                      <span className={cn("text-[10px] font-mono font-bold", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        {usedStoragePct}%
                      </span>
                    </div>
                    <div>
                      <div className={cn("text-sm font-extrabold font-mono", isDark ? "text-white" : "text-slate-900")}>
                        {vmOverview.totalStorageGb} GB
                      </div>
                      <div className={cn("h-1.5 rounded-full overflow-hidden mt-2", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                        <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${Math.max(4, usedStoragePct)}%` }} />
                      </div>
                      <div className={cn("text-[10px] mt-1.5 truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                        {vmOverview.usedStorageGb} / {vmOverview.totalStorageGb} GB XFS
                      </div>
                    </div>
                  </div>

                  {/* Uplink */}
                  <div className={cn("rounded-xl border p-3.5 flex flex-col justify-between gap-2.5", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/70 border-slate-200/80")}>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
                        <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                        Uplink
                      </span>
                      <span className={cn("text-[10px] font-mono font-bold", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        {activeVps?.status === "RUNNING" ? `${uplinkPct}%` : "IDLE"}
                      </span>
                    </div>
                    <div>
                      <div className={cn("text-sm font-extrabold font-mono", isDark ? "text-white" : "text-slate-900")}>
                        {activeVps?.bandwidthMbps || 100} Mbps
                      </div>
                      <div className={cn("h-1.5 rounded-full overflow-hidden mt-2", isDark ? "bg-white/[0.06]" : "bg-slate-200")}>
                        <div
                          className="h-full rounded-full bg-cyan-400 transition-all"
                          style={{ width: activeVps?.status === "RUNNING" ? `${Math.max(3, uplinkPct)}%` : "0%" }}
                        />
                      </div>
                      <div className={cn("text-[10px] mt-1.5 truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                        {activeVps?.status === "RUNNING" ? `${uplinkThroughputLabel} live throughput` : "Container stopped"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className={cn(cardClass, "lg:col-span-4 p-5 flex flex-col justify-between gap-4")}>
              <div className="flex items-center justify-between gap-2">
                <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Quick Actions
                </h2>
                {activeVps && (
                  <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md border truncate max-w-[145px]", isDark ? "bg-white/[0.03] border-white/[0.08] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                    <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", activeVps.status === "RUNNING" ? "bg-emerald-400" : "bg-zinc-400")} />
                    {activeVps.name}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5 flex-1">
                {quickActions.map((qa) => {
                  const Icon = qa.icon;
                  return (
                    <Link
                      key={qa.label}
                      href={qa.href}
                      className={cn(
                        "p-3 rounded-xl border flex flex-col items-center justify-center gap-2 text-center transition-all hover:scale-[1.02]",
                        isDark
                          ? "bg-white/[0.02] border-white/[0.06] hover:border-cyan-500/35 hover:bg-cyan-500/[0.04]"
                          : "bg-slate-50/70 border-slate-200/80 hover:border-cyan-400 hover:bg-cyan-50/50"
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
                      setCurrentPage(1);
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
                Showing {paginatedServices.length} of {filteredServices.length} instances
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
                        filteredServices.length > 0 && paginatedServices.every((s) => selectedIds.includes(s.id))
                          ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-2xs shadow-cyan-500/20"
                          : isDark
                          ? "bg-white/[0.02] border-white/[0.15] hover:border-cyan-400/60"
                          : "bg-white border-slate-300 hover:border-cyan-500"
                      )}
                    >
                      {paginatedServices.length > 0 && paginatedServices.every((s) => selectedIds.includes(s.id)) && (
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
                {paginatedServices.map((nv) => {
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
            {paginatedServices.map((nv) => {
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

          {totalPages > 1 && (
            <div className={cn("px-4 py-3 border-t flex items-center justify-between gap-3", isDark ? "border-white/[0.06]" : "border-slate-200")}>
              <span className={cn("text-xs font-mono", isDark ? "text-zinc-400" : "text-slate-500")}>
                Page {safePage} / {totalPages}
              </span>
              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                onPageChange={(p) => {
                  setCurrentPage(p);
                  setSelectedIds([]);
                }}
                compact
              />
            </div>
          )}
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
                  className={cn("text-xs font-semibold hover:underline", isDark ? "text-cyan-400" : "text-cyan-700")}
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
              <div className="space-y-2.5">
                {recentActivity.slice(0, 4).map((act) => {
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
                      <span className={cn("text-[10px] font-mono shrink-0", isDark ? "text-zinc-400" : "text-slate-600")}>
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
