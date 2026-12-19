"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Server,
  RefreshCw,
  Search,
  Play,
  Square,
  RotateCw,
  Trash2,
  ExternalLink,
  Settings,
  Cpu,
  Activity,
  Copy,
  Check,
  ShieldAlert,
  ShieldCheck,
  User,
  Flame,
  Gauge,
  AlertTriangle,
  X,
  Terminal,
  Shield,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { toast } from "sonner";

interface AdminNatVpsItem {
  id: number;
  userId: number;
  name: string;
  subdomain: string;
  host: string;
  publicIp: string;
  sshPort: number;
  osTemplate: string;
  planName: string;
  cpuShares: number;
  memoryMb: number;
  storageGb: number;
  bandwidthMbps?: number | null;
  billingMode: string;
  monthlyPrice: number;
  hourlyRate: number;
  accumulatedCost: number;
  status: string;
  suspendReason: string | null;
  customerName: string;
  customerEmail: string;
  podPhase: string;
  podReady: boolean;
  cpuMillicores: number;
  cpuLimitMillicores: number;
  cpuPercent: number;
  memoryUsedMb: number;
  memoryLimitMb: number;
  memoryPercent: number;
  rxKbps?: number;
  txKbps?: number;
  rxBytes?: number;
  txBytes?: number;
  bandwidthPercent?: number;
  isHighUsage: boolean;
  cpuStreakMinutes?: number;
  ramStreakMinutes?: number;
  abuseStreakMinutes?: number;
  portForwards?: Array<{ id: number; publicPort: number; internalPort: number; protocol: string }>;
  domains?: Array<{ id: number; domain: string; targetPort: number; isDefault: boolean }>;
  createdAt: string;
}

interface NatVpsClusterStats {
  totalInstances: number;
  runningCount: number;
  buildingCount: number;
  stoppedCount: number;
  suspendedCount: number;
  highUsageCount: number;
  totalCpu: number;
  totalMemoryGb: number;
  totalStorageGb: number;
  totalMonthlyRunRate: number;
  liveCpuCores: number;
  liveMemoryGb: number;
  maxInstances: number;
  maxCpu: number;
  maxRamGb: number;
  maxDiskGb: number;
  maxBandwidthMbps: number;
  publicIp: string;
  autoSuspendEnabled?: boolean;
}

const SUSPEND_REASON_PRESETS = [
  "High CPU / Memory Abuse (Protecting Neighboring Pods)",
  "Crypto Mining / Unauthorized Stress Testing",
  "Excessive Network Flood / DDoS Activity",
  "Suspended by Administrator",
];

function getUsageTone(percent: number) {
  if (percent >= 80) {
    return {
      bar: "bg-rose-500",
      text: "text-rose-400",
      badge: "bg-rose-500/15 text-rose-400 border-rose-500/30",
    };
  }
  if (percent >= 60) {
    return {
      bar: "bg-amber-400",
      text: "text-amber-400",
      badge: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    };
  }
  return {
    bar: "bg-emerald-400",
    text: "text-emerald-400",
    badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  };
}

export default function AdminNatVpsPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [services, setServices] = useState<AdminNatVpsItem[]>([]);
  const [stats, setStats] = useState<NatVpsClusterStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveAutoRefresh, setLiveAutoRefresh] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"newest" | "cpu" | "ram" | "bw">("newest");

  const [poweringId, setPoweringId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [actionModal, setActionModal] = useState<{
    svc: AdminNatVpsItem;
    action: "start" | "stop" | "restart" | "unsuspend";
  } | null>(null);

  const [suspendTarget, setSuspendTarget] = useState<AdminNatVpsItem | null>(null);
  const [suspendReason, setSuspendReason] = useState(SUSPEND_REASON_PRESETS[0]);
  const [suspending, setSuspending] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminNatVpsItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [inspectTarget, setInspectTarget] = useState<AdminNatVpsItem | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectData, setInspectData] = useState<{
    sockets: Array<{ proto: string; state: string; localAddr: string; process: string }>;
    processes: Array<{ pid: string; cpu: string; mem: string; comm: string; args: string }>;
    rawSs: string;
    rawPs: string;
    topOffender: string | null;
  } | null>(null);
  const [showRawInspect, setShowRawInspect] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [procPage, setProcPage] = useState(1);
  const [socketPage, setSocketPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const INSPECT_PAGE_SIZE = 10;

  const handleInspectPod = async (svc: AdminNatVpsItem) => {
    setInspectTarget(svc);
    setInspectLoading(true);
    setInspectData(null);
    setShowRawInspect(false);
    setProcPage(1);
    setSocketPage(1);
    try {
      const res = await fetch("/api/admin/nat-vps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: svc.id, action: "inspect" }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setInspectData(json.data);
      } else {
        toast.error(json.error || "Failed to inspect pod");
      }
    } catch {
      toast.error("Failed to inspect pod");
    } finally {
      setInspectLoading(false);
    }
  };

  const handleToggleAutoSuspend = async () => {
    const nextVal = !(stats?.autoSuspendEnabled ?? true);
    try {
      const res = await fetch("/api/admin/nat-vps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle-auto-suspend", enabled: nextVal }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message);
        fetchAll(true);
      } else {
        toast.error(json.error || "Failed to update setting");
      }
    } catch {
      toast.error("Failed to update auto-suspend setting");
    }
  };

  const fetchAll = useCallback(async (silent = false) => {
    try {
      if (!silent) setRefreshing(true);
      const res = await fetch("/api/admin/nat-vps");
      const json = await res.json();
      if (res.ok && json.success) {
        setServices(json.services || json.data || []);
        setStats(json.stats || null);
      } else if (!silent) {
        toast.error(json.error || "Failed to load NAT VPS cluster instances");
      }
    } catch {
      if (!silent) toast.error("Failed to connect to NAT VPS admin API");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (!liveAutoRefresh) return;
    const timer = setInterval(() => {
      fetchAll(true);
    }, 10000);
    return () => clearInterval(timer);
  }, [liveAutoRefresh, fetchAll]);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePowerAction = async (
    id: number,
    action: "start" | "stop" | "restart" | "unsuspend"
  ) => {
    setPoweringId(id);
    const labelMap = {
      start: "Starting",
      stop: "Stopping",
      restart: "Restarting",
      unsuspend: "Unsuspending",
    };
    const toastId = toast.loading(`${labelMap[action]} NAT VPS...`);
    try {
      const res = await fetch("/api/admin/nat-vps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || "Operation completed", { id: toastId });
        fetchAll(true);
      } else {
        toast.error(json.error || "Operation failed", { id: toastId });
      }
    } catch {
      toast.error("Failed to execute action", { id: toastId });
    } finally {
      setPoweringId(null);
      setActionModal(null);
    }
  };

  const handleConfirmSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suspendTarget) return;
    setSuspending(true);
    const toastId = toast.loading(`Suspending ${suspendTarget.name}...`);
    try {
      const res = await fetch("/api/admin/nat-vps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: suspendTarget.id,
          action: "suspend",
          reason: suspendReason.trim() || "Suspended due to high resource usage",
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || "NAT VPS suspended & scaled to 0", { id: toastId });
        setSuspendTarget(null);
        fetchAll(true);
      } else {
        toast.error(json.error || "Failed to suspend NAT VPS", { id: toastId });
      }
    } catch {
      toast.error("Request failed", { id: toastId });
    } finally {
      setSuspending(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const toastId = toast.loading(`Terminating ${deleteTarget.name}...`);
    try {
      const res = await fetch(`/api/admin/services/nat-vps/${deleteTarget.id}?hard=true`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (res.ok) {
        toast.success("NAT VPS permanently deleted from cluster", { id: toastId });
        setDeleteTarget(null);
        fetchAll(true);
      } else {
        toast.error(json.error || "Failed to delete NAT VPS", { id: toastId });
      }
    } catch {
      toast.error("Request failed", { id: toastId });
    } finally {
      setDeleting(false);
    }
  };

  const filtered = services
    .filter((svc) => {
      if (selectedStatus === "HIGH_USAGE") {
        if (!svc.isHighUsage) return false;
      } else if (selectedStatus !== "ALL") {
        if (svc.status !== selectedStatus) return false;
      }

      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.subdomain.toLowerCase().includes(q) ||
        svc.customerName.toLowerCase().includes(q) ||
        svc.customerEmail.toLowerCase().includes(q) ||
        svc.osTemplate.toLowerCase().includes(q) ||
        svc.planName.toLowerCase().includes(q) ||
        String(svc.sshPort).includes(q) ||
        (svc.publicIp || "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === "cpu") return b.cpuPercent - a.cpuPercent || b.cpuMillicores - a.cpuMillicores;
      if (sortBy === "ram") return b.memoryPercent - a.memoryPercent || b.memoryUsedMb - a.memoryUsedMb;
      if (sortBy === "bw") return (b.bandwidthPercent || 0) - (a.bandwidthPercent || 0) || Math.max(b.rxKbps || 0, b.txKbps || 0) - Math.max(a.rxKbps || 0, a.txKbps || 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  const renderStatusBadge = (svc: AdminNatVpsItem) => {
    const status = svc.status;
    const badgeStyles =
      status === "RUNNING"
        ? isDark
          ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
          : "bg-emerald-50 text-emerald-700 border-emerald-200"
        : status === "BUILDING" || status === "PROVISIONING"
          ? isDark
            ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
            : "bg-cyan-50 text-cyan-700 border-cyan-200"
          : status === "SUSPENDED"
            ? isDark
              ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
              : "bg-rose-50 text-rose-700 border-rose-200"
            : isDark
              ? "bg-zinc-500/15 text-zinc-400 border-zinc-500/30"
              : "bg-slate-100 text-slate-600 border-slate-200";

    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border shrink-0 uppercase",
          badgeStyles
        )}
      >
        {status === "RUNNING" && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
        {(status === "BUILDING" || status === "PROVISIONING") && (
          <RefreshCw className="w-2.5 h-2.5 animate-spin" />
        )}
        {status}
      </span>
    );
  };

  const formatBwRate = (kbps: number) => {
    if (!kbps || kbps < 1) return "0 Kbps";
    if (kbps >= 1000) return `${(kbps / 1000).toFixed(1)} Mbps`;
    return `${Math.round(kbps)} Kbps`;
  };

  const renderResourceMeters = (svc: AdminNatVpsItem) => {
    const cpuTone = getUsageTone(svc.cpuPercent);
    const ramTone = getUsageTone(svc.memoryPercent);
    const bwPercent = Number(svc.bandwidthPercent || 0);
    const bwTone = getUsageTone(bwPercent);
    const peakKbps = Math.max(Number(svc.rxKbps || 0), Number(svc.txKbps || 0));

    if (svc.status !== "RUNNING") {
      return (
        <div className="text-[11px] text-zinc-500 italic">
          Pod inactive ({svc.podPhase || svc.status})
        </div>
      );
    }

    return (
      <div className="space-y-2 min-w-[165px]">
        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className={cn("font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
              CPU ({svc.cpuMillicores}m / {svc.cpuLimitMillicores}m)
            </span>
            <span className={cn("font-bold font-mono", cpuTone.text)}>{svc.cpuPercent}%</span>
          </div>
          <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.07]" : "bg-slate-200")}>
            <div
              className={cn("h-full rounded-full transition-all duration-500", cpuTone.bar)}
              style={{ width: `${Math.min(100, Math.max(2, svc.cpuPercent))}%` }}
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className={cn("font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
              RAM ({svc.memoryUsedMb} / {svc.memoryLimitMb} MB)
            </span>
            <span className={cn("font-bold font-mono", ramTone.text)}>{svc.memoryPercent}%</span>
          </div>
          <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.07]" : "bg-slate-200")}>
            <div
              className={cn("h-full rounded-full transition-all duration-500", ramTone.bar)}
              style={{ width: `${Math.min(100, Math.max(2, svc.memoryPercent))}%` }}
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className={cn("font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
              BW ({formatBwRate(peakKbps)} / {svc.bandwidthMbps || 100} Mbps)
            </span>
            <span className={cn("font-bold font-mono", bwTone.text)}>{bwPercent}%</span>
          </div>
          <div className={cn("h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/[0.07]" : "bg-slate-200")}>
            <div
              className={cn("h-full rounded-full transition-all duration-500", bwTone.bar)}
              style={{ width: `${Math.min(100, Math.max(2, bwPercent))}%` }}
            />
          </div>
        </div>
        {(svc.cpuPercent >= 99 || (svc.cpuStreakMinutes ?? 0) > 0) && (
          <div className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] font-bold text-rose-400 inline-flex items-center gap-1 mr-1">
            <Flame className="w-3 h-3" />
            <span>CPU &ge;99%: {svc.cpuStreakMinutes ?? svc.abuseStreakMinutes ?? 0}m / 10m suspend</span>
          </div>
        )}
        {(svc.memoryPercent >= 99 || (svc.ramStreakMinutes ?? 0) > 0) && (
          <div className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-400 inline-flex items-center gap-1">
            <Flame className="w-3 h-3" />
            <span>RAM &ge;99%: {svc.ramStreakMinutes ?? 0}m / 5m suspend</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 max-w-full pb-16">
      {/* Top Banner Header (Consistent with App Platform Admin) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1
            className={cn(
              "text-xl sm:text-2xl font-bold mb-1 tracking-tight",
              isDark ? "text-white" : "text-slate-900"
            )}
          >
            NAT VPS Clusters
          </h1>
          <p className={cn("text-sm font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
            Monitor live CPU &amp; RAM consumption, detect abusive workloads, and manage Kubernetes NAT VPS pods.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={handleToggleAutoSuspend}
            className={cn(
              "h-10 px-3.5 rounded-md justify-center text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 border cursor-pointer",
              (stats?.autoSuspendEnabled ?? true)
                ? isDark
                  ? "bg-rose-500/10 border-rose-500/30 text-rose-400"
                  : "bg-rose-50 border-rose-200 text-rose-700"
                : isDark
                  ? "border-white/10 bg-white/5 text-zinc-400"
                  : "border-slate-200 bg-white text-slate-600"
            )}
            title="Auto-suspend pods running >=99% CPU (10m) or >=99% RAM (5m)"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>{(stats?.autoSuspendEnabled ?? true) ? "Auto-Guard: ON" : "Auto-Guard: OFF"}</span>
          </button>

          <button
            type="button"
            onClick={() => setLiveAutoRefresh((v) => !v)}
            className={cn(
              "h-10 px-3.5 rounded-xl justify-center text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 border cursor-pointer",
              liveAutoRefresh
                ? isDark
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
                : isDark
                  ? "border-white/10 bg-white/5 text-zinc-400"
                  : "border-slate-200 bg-white text-slate-600"
            )}
          >
            <span className={cn("w-2 h-2 rounded-full", liveAutoRefresh ? "bg-emerald-400 animate-pulse" : "bg-zinc-500")} />
            <span>{liveAutoRefresh ? "Live 10s" : "Paused"}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchAll()}
            disabled={refreshing || loading}
            className={cn(
              "h-10 px-3.5 rounded-xl justify-center text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 border cursor-pointer",
              isDark
                ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white"
                : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", (refreshing || loading) && "animate-spin text-cyan-400")} />
            <span>Refresh</span>
          </button>

          <Link
            href="/admin/resource-finding"
            className={cn(
              "h-10 px-3.5 rounded-xl justify-center text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 border",
              isDark
                ? "bg-cyan-950/40 hover:bg-cyan-900/60 text-cyan-400 border-cyan-500/20"
                : "bg-cyan-50 hover:bg-cyan-100 text-cyan-700 border-cyan-200"
            )}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Node Monitor</span>
          </Link>

          <Link
            href="/admin/settings?tab=nat-vps"
            className="h-10 px-3.5 rounded-xl justify-center text-xs sm:text-sm font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </Link>
        </div>
      </div>

      {/* Stats Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={cn(
            "rounded-2xl border p-5 transition-all",
            isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-xs"
          )}
        >
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <span className={cn("text-[10px] sm:text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              TOTAL INSTANCES
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {stats?.totalInstances ?? services.length}
            </span>
            <span className={cn("text-xs font-medium", isDark ? "text-zinc-500" : "text-slate-400")}>
              / {stats?.maxInstances ?? 100} max
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span className="text-emerald-400">{stats?.runningCount ?? 0} Running</span>
            <span className="text-zinc-500">•</span>
            <span className="text-zinc-400">{stats?.stoppedCount ?? 0} Stopped</span>
            <span className="text-zinc-500">•</span>
            <span className="text-rose-400">{stats?.suspendedCount ?? 0} Suspended</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSelectedStatus(selectedStatus === "HIGH_USAGE" ? "ALL" : "HIGH_USAGE")}
          className={cn(
            "rounded-2xl border p-5 transition-all text-left cursor-pointer",
            (stats?.highUsageCount ?? 0) > 0
              ? isDark
                ? "bg-rose-950/20 border-rose-500/30 hover:border-rose-400/50"
                : "bg-rose-50/70 border-rose-200 hover:border-rose-300"
              : isDark
                ? "bg-[#0c0c0e] border-white/[0.08] hover:border-white/20"
                : "bg-white border-slate-200 shadow-xs"
          )}
        >
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <span className={cn("text-[10px] sm:text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              LIVE USAGE &amp; ABUSE
            </span>
            <div className={cn(
              "w-9 h-9 rounded-xl border flex items-center justify-center",
              (stats?.highUsageCount ?? 0) > 0
                ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                : isDark ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border-emerald-200 text-emerald-700"
            )}>
              <Flame className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", (stats?.highUsageCount ?? 0) > 0 ? "text-rose-400" : isDark ? "text-white" : "text-slate-900")}>
              {stats?.highUsageCount ?? 0}
            </span>
            <span className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
              pods &ge; 80% load
            </span>
          </div>
          <div className="mt-2 text-[11px] font-semibold text-zinc-400">
            Live Cluster: <span className="text-cyan-400">{stats?.liveCpuCores ?? 0} vCPU</span> • <span className="text-cyan-400">{stats?.liveMemoryGb ?? 0} GB RAM</span>
          </div>
        </button>

        <div
          className={cn(
            "rounded-2xl border p-5 transition-all",
            isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-xs"
          )}
        >
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <span className={cn("text-[10px] sm:text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              CLUSTER ALLOCATION
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-indigo-500/15 border-indigo-500/25 text-indigo-400" : "bg-indigo-50 border-indigo-200 text-indigo-700")}>
              <Cpu className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {stats?.totalCpu ?? 0}
            </span>
            <span className={cn("text-xs font-medium", isDark ? "text-zinc-500" : "text-slate-400")}>
              / {stats?.maxCpu ?? 32} vCPU
            </span>
          </div>
          <div className="mt-2 text-[11px] font-semibold text-zinc-400">
            RAM {stats?.totalMemoryGb ?? 0}/{stats?.maxRamGb ?? 31} GB • Disk {stats?.totalStorageGb ?? 0}/{stats?.maxDiskGb ?? 145} GB
          </div>
        </div>

        <div
          className={cn(
            "rounded-2xl border p-5 transition-all",
            isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-xs"
          )}
        >
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <span className={cn("text-[10px] sm:text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              MONTHLY RUN RATE
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border-emerald-200 text-emerald-700")}>
              <Gauge className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl sm:text-2xl font-black tracking-tight truncate", isDark ? "text-white" : "text-slate-900")}>
              {formatRupiah(stats?.totalMonthlyRunRate ?? 0)}
            </span>
          </div>
          <div className="mt-2 text-[11px] font-semibold text-zinc-400">
            Public NAT IP: <span className="font-mono text-cyan-400">{stats?.publicIp || "-"}</span>
          </div>
        </div>
      </div>

      {/* Filter, Search & Sort Controls */}
      <div
        className={cn(
          "rounded-2xl border p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3",
          isDark ? "bg-[#0c0c0e] border-white/[0.08]" : "bg-white border-slate-200 shadow-xs"
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "ALL", label: `All (${services.length})` },
            { id: "HIGH_USAGE", label: `High Usage (${stats?.highUsageCount ?? 0})` },
            { id: "RUNNING", label: `Running (${stats?.runningCount ?? 0})` },
            { id: "STOPPED", label: `Stopped (${stats?.stoppedCount ?? 0})` },
            { id: "SUSPENDED", label: `Suspended (${stats?.suspendedCount ?? 0})` },
          ].map((tab) => {
            const active = selectedStatus === tab.id;
            const isAlertTab = tab.id === "HIGH_USAGE";
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSelectedStatus(tab.id);
                  setCurrentPage(1);
                }}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border cursor-pointer",
                  active
                    ? isAlertTab
                      ? "bg-rose-500 text-white border-rose-500"
                      : "bg-cyan-400 text-slate-950 border-cyan-400"
                    : isAlertTab && (stats?.highUsageCount ?? 0) > 0
                      ? "bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20"
                      : isDark
                        ? "bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            {[
              { id: "newest" as const, label: "Newest" },
              { id: "cpu" as const, label: "Top CPU" },
              { id: "ram" as const, label: "Top RAM" },
              { id: "bw" as const, label: "Top BW" },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSortBy(s.id);
                  setCurrentPage(1);
                }}
                className={cn(
                  "px-2.5 py-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer",
                  sortBy === s.id
                    ? isDark
                      ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400"
                      : "bg-cyan-50 border-cyan-200 text-cyan-700"
                    : isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                )}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search instance, customer, IP, port..."
              className={cn(
                "w-full rounded-xl border pl-10 pr-4 py-2 text-xs focus:outline-none focus:border-cyan-500",
                isDark ? "bg-black/40 border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
              )}
            />
          </div>
        </div>
      </div>

      {/* Main Instances List */}
      <div
        className={cn(
          "rounded-2xl border overflow-hidden",
          isDark ? "bg-[#0c0c0e] border-white/[0.08]" : "bg-white border-slate-200 shadow-xs"
        )}
      >
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2.5 text-xs text-zinc-400">
            <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
            <span>Loading NAT VPS cluster instances &amp; live pod metrics...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Server className="w-8 h-8 text-zinc-500 mx-auto mb-2.5 opacity-60" />
            <p className={cn("text-sm font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
              No NAT VPS Instances Found
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Try adjusting your status filter or search query.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr
                    className={cn(
                      "border-b text-[11px] font-bold uppercase tracking-wider",
                      isDark ? "border-white/[0.06] text-zinc-500 bg-white/[0.015]" : "border-slate-200 text-slate-500 bg-slate-50"
                    )}
                  >
                    <th className="p-4">Instance &amp; Endpoint</th>
                    <th className="p-4">Customer</th>
                    <th className="p-4">Specs &amp; Network</th>
                    <th className="p-4">Live Resource Usage</th>
                    <th className="p-4">Status &amp; Billing</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={cn("divide-y text-xs", isDark ? "divide-white/[0.05]" : "divide-slate-100")}>
                  {paginated.map((svc) => {
                    const endpoint = `${svc.publicIp || svc.host}:${svc.sshPort}`;
                    const busy = poweringId === svc.id;
                    return (
                      <tr
                        key={svc.id}
                        className={cn(
                          "transition-colors",
                          svc.isHighUsage
                            ? isDark
                              ? "bg-rose-950/10 hover:bg-rose-950/20"
                              : "bg-rose-50/40 hover:bg-rose-50"
                            : isDark
                              ? "hover:bg-white/[0.02]"
                              : "hover:bg-slate-50"
                        )}
                      >
                        <td className="p-4">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={cn(
                                "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                                svc.isHighUsage
                                  ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                                  : isDark
                                    ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                                    : "bg-cyan-50 border-cyan-200 text-cyan-700"
                              )}
                            >
                              <Server className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className={cn("font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                                  {svc.name}
                                </span>
                                <span className="text-[10px] font-mono text-zinc-500">#{svc.id}</span>
                                {svc.isHighUsage && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[9px] font-extrabold uppercase">
                                    HIGH LOAD
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[11px] text-cyan-400">
                                <span>{endpoint}</span>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(endpoint, `ep-${svc.id}`)}
                                  className="text-zinc-500 hover:text-cyan-400 cursor-pointer"
                                  title="Copy IP:Port"
                                >
                                  {copiedId === `ep-${svc.id}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                </button>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="p-4">
                          <Link
                            href={`/admin/customers/${svc.userId}`}
                            className="inline-flex items-center gap-1.5 text-cyan-400 hover:underline font-semibold"
                          >
                            <User className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[160px]">{svc.customerName}</span>
                          </Link>
                          <div className="text-[11px] text-zinc-500 truncate max-w-[180px]">{svc.customerEmail}</div>
                        </td>

                        <td className="p-4">
                          <div className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                            {svc.osTemplate} • {svc.planName}
                          </div>
                          <div className="text-[11px] text-zinc-500 mt-0.5">
                            {svc.cpuShares} vCPU • {svc.memoryMb} MB • {svc.storageGb} GB •{" "}
                            <span className="text-cyan-400 font-semibold">{svc.bandwidthMbps || 100} Mbps</span>
                          </div>
                        </td>

                        <td className="p-4">{renderResourceMeters(svc)}</td>

                        <td className="p-4">
                          <div className="flex flex-col items-start gap-1">
                            {renderStatusBadge(svc)}
                            <span className={cn("text-[11px] font-semibold mt-0.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                              {svc.billingMode === "MONTHLY"
                                ? `${formatRupiah(svc.monthlyPrice)}/mo`
                                : `${formatRupiah(svc.hourlyRate)}/hr`}
                            </span>
                            {svc.suspendReason && svc.status === "SUSPENDED" && (
                              <span className="text-[10px] text-rose-400 truncate max-w-[160px]" title={svc.suspendReason}>
                                {svc.suspendReason}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {svc.status === "STOPPED" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setActionModal({ svc, action: "start" })}
                                className="p-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 cursor-pointer disabled:opacity-50"
                                title="Start Instance"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {svc.status === "RUNNING" && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleInspectPod(svc)}
                                  className="p-2 rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 cursor-pointer disabled:opacity-50"
                                  title="Inspect Processes & ss -tulpn"
                                >
                                  <Terminal className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setActionModal({ svc, action: "restart" })}
                                  className={cn(
                                    "p-2 rounded-xl border cursor-pointer disabled:opacity-50",
                                    isDark ? "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10" : "border-slate-200 bg-slate-50 text-slate-700"
                                  )}
                                  title="Restart Pod"
                                >
                                  <RotateCw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setActionModal({ svc, action: "stop" })}
                                  className="p-2 rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 cursor-pointer disabled:opacity-50"
                                  title="Stop Instance"
                                >
                                  <Square className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {svc.status === "SUSPENDED" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setActionModal({ svc, action: "unsuspend" })}
                                className="p-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 cursor-pointer disabled:opacity-50"
                                title="Unsuspend Instance"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setSuspendReason(
                                    svc.isHighUsage ? SUSPEND_REASON_PRESETS[0] : SUSPEND_REASON_PRESETS[3]
                                  );
                                  setSuspendTarget(svc);
                                }}
                                className="p-2 rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
                                title="Suspend Instance (Abuse / Billing)"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <Link
                              href={`/dashboard/nat-vps/${svc.id}`}
                              className="p-2 rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20"
                              title="Open Customer Console"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeleteTarget(svc)}
                              className="p-2 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
                              title="Terminate & Delete Permanently"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Responsive Cards */}
            <div className="lg:hidden divide-y divide-white/[0.06]">
              {paginated.map((svc) => {
                const endpoint = `${svc.publicIp || svc.host}:${svc.sshPort}`;
                const busy = poweringId === svc.id;
                return (
                  <div
                    key={svc.id}
                    className={cn(
                      "p-4 space-y-3.5",
                      svc.isHighUsage && (isDark ? "bg-rose-950/15" : "bg-rose-50/40")
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn("font-bold text-sm", isDark ? "text-white" : "text-slate-900")}>
                            {svc.name}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">#{svc.id}</span>
                          {svc.isHighUsage && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[9px] font-extrabold uppercase">
                              HIGH LOAD
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 font-mono text-xs text-cyan-400">
                          <span>{endpoint}</span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(endpoint, `m-ep-${svc.id}`)}
                            className="text-zinc-500 hover:text-cyan-400 cursor-pointer"
                          >
                            {copiedId === `m-ep-${svc.id}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      {renderStatusBadge(svc)}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                        <span className="text-[10px] uppercase font-bold text-zinc-500 block">Customer</span>
                        <Link href={`/admin/customers/${svc.userId}`} className="text-cyan-400 font-semibold truncate block mt-0.5">
                          {svc.customerName}
                        </Link>
                      </div>
                      <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                        <span className="text-[10px] uppercase font-bold text-zinc-500 block">Specs &amp; Rate</span>
                        <span className={cn("font-semibold block mt-0.5 truncate", isDark ? "text-zinc-200" : "text-slate-800")}>
                          {svc.cpuShares}C / {svc.memoryMb}M • {svc.bandwidthMbps || 100} Mbps
                        </span>
                      </div>
                    </div>

                    <div className={cn("p-3 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      {renderResourceMeters(svc)}
                    </div>

                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                      {svc.status === "RUNNING" && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleInspectPod(svc)}
                            className="px-3 py-2 rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Terminal className="w-3.5 h-3.5" /> Inspect (ss)
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setActionModal({ svc, action: "restart" })}
                            className={cn(
                              "px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer",
                              isDark ? "border-white/10 bg-white/5 text-zinc-200" : "border-slate-200 bg-white text-slate-700"
                            )}
                          >
                            <RotateCw className="w-3.5 h-3.5" /> Restart
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setActionModal({ svc, action: "stop" })}
                            className="px-3 py-2 rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5" /> Stop
                          </button>
                        </>
                      )}
                      {svc.status === "STOPPED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionModal({ svc, action: "start" })}
                          className="px-3 py-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Start
                        </button>
                      )}
                      {svc.status === "SUSPENDED" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionModal({ svc, action: "unsuspend" })}
                          className="px-3 py-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" /> Unsuspend
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setSuspendReason(
                              svc.isHighUsage ? SUSPEND_REASON_PRESETS[0] : SUSPEND_REASON_PRESETS[3]
                            );
                            setSuspendTarget(svc);
                          }}
                          className="px-3 py-2 rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" /> Suspend
                        </button>
                      )}
                      <Link
                        href={`/dashboard/nat-vps/${svc.id}`}
                        className="px-3 py-2 rounded-md border border-cyan-500/20 bg-cyan-500/10 text-cyan-400 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Console
                      </Link>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDeleteTarget(svc)}
                        className="px-3 py-2 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className={cn("px-4 py-3 border-t flex items-center justify-between gap-3 text-xs", isDark ? "border-white/[0.06] text-zinc-400" : "border-slate-200 text-slate-600")}>
                <span>
                  Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filtered.length)} of {filtered.length} instances
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className={cn("px-3 py-1.5 rounded-lg border font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed", isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
                  >
                    Previous
                  </button>
                  <span className="font-mono text-[11px] font-bold px-2">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className={cn("px-3 py-1.5 rounded-lg border font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed", isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Suspend with Abuse Reason Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#0c0c0e] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Suspend NAT VPS Pod</h3>
                  <p className="text-xs text-zinc-400">
                    {suspendTarget.name} ({suspendTarget.customerName})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
              Suspending scales the Kubernetes deployment to <strong className="text-rose-400">0 replicas</strong> immediately to protect neighboring pods, starts the 3-day grace period, and notifies the customer by email.
            </p>

            <form onSubmit={handleConfirmSuspend} className="space-y-3">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block mb-1.5">
                  Quick Reason Presets
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {SUSPEND_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSuspendReason(preset)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg border text-[11px] font-medium text-left cursor-pointer transition-all",
                        suspendReason === preset
                          ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
                          : isDark
                            ? "bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white"
                            : "bg-slate-50 border-slate-200 text-slate-600"
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block mb-1.5">
                  Suspend Reason (Sent to Customer)
                </label>
                <textarea
                  rows={2}
                  value={suspendReason}
                  onChange={(e) => setSuspendReason(e.target.value)}
                  required
                  className={cn(
                    "w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:border-rose-500",
                    isDark ? "bg-black/40 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSuspendTarget(null)}
                  className={cn(
                    "px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer",
                    isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700"
                  )}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={suspending}
                  className="px-4 py-2 rounded-md bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {suspending ? "Suspending..." : "Suspend & Scale to 0"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Power Action Confirm Modal */}
      {actionModal && (
        <ConfirmModal
          isOpen={true}
          onClose={() => setActionModal(null)}
          onConfirm={() => handlePowerAction(actionModal.svc.id, actionModal.action)}
          title={`${actionModal.action.toUpperCase()} NAT VPS`}
          description={`Are you sure you want to ${actionModal.action} "${actionModal.svc.name}" (${actionModal.svc.customerName})?`}
          confirmText={
            actionModal.action.charAt(0).toUpperCase() + actionModal.action.slice(1)
          }
          variant={actionModal.action === "stop" ? "warning" : "success"}
        />
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <ConfirmModal
          isOpen={true}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
          isLoading={deleting}
          title="Permanently Delete NAT VPS"
          description={`Permanently terminate "${deleteTarget.name}" and delete its Kubernetes pod, PVC storage, NodePorts, and Ingress rules?`}
          variant="danger"
        />
      )}

      {/* Pod Process & ss -tulpn Inspector Modal */}
      {inspectTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-3xl rounded-2xl border p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto",
              isDark ? "bg-[#0c0c0e] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
                  <Terminal className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">
                    Pod Inspector (ss -tulpn &amp; Top Processes)
                  </h3>
                  <p className="text-xs text-zinc-400 truncate">
                    {inspectTarget.name} • {inspectTarget.customerName} • Out-of-band K8s Exec (Password-Independent)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Per-VM Customer & Resource Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div
                className={cn(
                  "rounded-xl border px-3 py-2 min-w-0",
                  isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                )}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Customer</div>
                <div className="text-xs font-semibold truncate mt-0.5">{inspectTarget.customerName}</div>
                <div className="text-[11px] text-zinc-400 truncate">{inspectTarget.customerEmail}</div>
              </div>
              <div
                className={cn(
                  "rounded-xl border px-3 py-2 min-w-0",
                  isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                )}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Instance &amp; Plan</div>
                <div className="text-xs font-semibold truncate mt-0.5">
                  {inspectTarget.name} <span className="text-zinc-400 font-normal">({inspectTarget.planName})</span>
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {inspectTarget.osTemplate} • {inspectTarget.cpuShares} vCPU • {(inspectTarget.memoryMb / 1024).toFixed(inspectTarget.memoryMb % 1024 === 0 ? 0 : 1)} GB RAM
                </div>
              </div>
              <div
                className={cn(
                  "rounded-xl border px-3 py-2 min-w-0",
                  isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                )}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Live CPU</div>
                <div className={cn("text-xs font-bold mt-0.5 tabular-nums", getUsageTone(inspectTarget.cpuPercent).text)}>
                  {inspectTarget.cpuPercent.toFixed(1)}%
                </div>
                <div className="text-[11px] text-zinc-400 truncate tabular-nums">
                  {inspectTarget.cpuMillicores}m / {inspectTarget.cpuLimitMillicores}m
                </div>
              </div>
              <div
                className={cn(
                  "rounded-xl border px-3 py-2 min-w-0",
                  isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                )}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Live RAM</div>
                <div className={cn("text-xs font-bold mt-0.5 tabular-nums", getUsageTone(inspectTarget.memoryPercent).text)}>
                  {inspectTarget.memoryPercent.toFixed(1)}%
                </div>
                <div className="text-[11px] text-zinc-400 truncate tabular-nums">
                  {inspectTarget.memoryUsedMb} MB / {inspectTarget.memoryLimitMb} MB
                </div>
              </div>
            </div>

            {inspectLoading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
                <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
                <span>Executing ss -tulpn &amp; ps inside Kubernetes pod...</span>
              </div>
            ) : inspectData ? (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs min-w-0">
                    {inspectData.topOffender ? (
                      <span className="inline-block max-w-full truncate px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-400 font-semibold">
                        Top Process: {inspectData.topOffender}
                      </span>
                    ) : (
                      <span className="text-zinc-400">No heavy processes detected</span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowRawInspect((v) => !v)}
                      className={cn(
                        "h-8 px-3 rounded-lg border text-[11px] font-bold cursor-pointer inline-flex items-center justify-center whitespace-nowrap",
                        isDark ? "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10" : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      )}
                    >
                      {showRawInspect ? "Table View" : "Raw Output"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInspectPod(inspectTarget)}
                      className="h-8 px-3 rounded-lg border border-cyan-500/25 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" /> Refresh
                    </button>
                  </div>
                </div>

                {showRawInspect ? (
                  <div className="space-y-3">
                    <div>
                      <div className="text-[11px] font-bold uppercase text-zinc-400 mb-1">ss -tulpn</div>
                      <pre className="p-3 rounded-xl bg-black/70 border border-white/[0.08] text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-48">
                        {inspectData.rawSs || "(empty)"}
                      </pre>
                    </div>
                    <div>
                      <div className="text-[11px] font-bold uppercase text-zinc-400 mb-1">Top Processes (ps)</div>
                      <pre className="p-3 rounded-xl bg-black/70 border border-white/[0.08] text-[11px] font-mono text-cyan-300 overflow-x-auto max-h-48">
                        {inspectData.rawPs || "(empty)"}
                      </pre>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                          Running Processes (Sorted by CPU) • {inspectData.processes.length}
                        </h4>
                        {inspectData.processes.length > INSPECT_PAGE_SIZE && (
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              disabled={procPage <= 1}
                              onClick={() => setProcPage((p) => Math.max(1, p - 1))}
                              className="px-2 py-0.5 rounded border border-white/10 bg-white/5 text-zinc-300 disabled:opacity-40 cursor-pointer"
                            >
                              Prev
                            </button>
                            <span className="font-mono text-zinc-400">
                              {procPage}/{Math.ceil(inspectData.processes.length / INSPECT_PAGE_SIZE)}
                            </span>
                            <button
                              type="button"
                              disabled={procPage >= Math.ceil(inspectData.processes.length / INSPECT_PAGE_SIZE)}
                              onClick={() => setProcPage((p) => Math.min(Math.ceil(inspectData.processes.length / INSPECT_PAGE_SIZE), p + 1))}
                              className="px-2 py-0.5 rounded border border-white/10 bg-white/5 text-zinc-300 disabled:opacity-40 cursor-pointer"
                            >
                              Next
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="rounded-xl border border-white/[0.08] overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className={cn("text-[10px] uppercase border-b", isDark ? "bg-white/[0.03] border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                            <tr>
                              <th className="p-2.5">PID</th>
                              <th className="p-2.5">App / Binary</th>
                              <th className="p-2.5">CPU</th>
                              <th className="p-2.5">RAM</th>
                              <th className="p-2.5">Command</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.05] font-mono text-[11px]">
                            {inspectData.processes.length === 0 ? (
                              <tr><td colSpan={5} className="p-3 text-center text-zinc-500">No processes returned</td></tr>
                            ) : inspectData.processes.slice((procPage - 1) * INSPECT_PAGE_SIZE, procPage * INSPECT_PAGE_SIZE).map((p, idx) => (
                              <tr key={`${p.pid}-${idx}`}>
                                <td className="p-2.5 text-zinc-400">{p.pid}</td>
                                <td className="p-2.5 font-bold text-cyan-400">{p.comm}</td>
                                <td className="p-2.5 text-amber-400">{p.cpu}</td>
                                <td className="p-2.5 text-zinc-300">{p.mem}</td>
                                <td className="p-2.5 text-zinc-400 truncate max-w-[260px]" title={p.args}>{p.args}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                          Active Listening Sockets (ss -tulpn) • {inspectData.sockets.length}
                        </h4>
                        {inspectData.sockets.length > INSPECT_PAGE_SIZE && (
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              disabled={socketPage <= 1}
                              onClick={() => setSocketPage((p) => Math.max(1, p - 1))}
                              className="px-2 py-0.5 rounded border border-white/10 bg-white/5 text-zinc-300 disabled:opacity-40 cursor-pointer"
                            >
                              Prev
                            </button>
                            <span className="font-mono text-zinc-400">
                              {socketPage}/{Math.ceil(inspectData.sockets.length / INSPECT_PAGE_SIZE)}
                            </span>
                            <button
                              type="button"
                              disabled={socketPage >= Math.ceil(inspectData.sockets.length / INSPECT_PAGE_SIZE)}
                              onClick={() => setSocketPage((p) => Math.min(Math.ceil(inspectData.sockets.length / INSPECT_PAGE_SIZE), p + 1))}
                              className="px-2 py-0.5 rounded border border-white/10 bg-white/5 text-zinc-300 disabled:opacity-40 cursor-pointer"
                            >
                              Next
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="rounded-xl border border-white/[0.08] overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className={cn("text-[10px] uppercase border-b", isDark ? "bg-white/[0.03] border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                            <tr>
                              <th className="p-2.5">Proto</th>
                              <th className="p-2.5">State</th>
                              <th className="p-2.5">Local Address : Port</th>
                              <th className="p-2.5">Process</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.05] font-mono text-[11px]">
                            {inspectData.sockets.length === 0 ? (
                              <tr><td colSpan={4} className="p-3 text-center text-zinc-500">No listening sockets found</td></tr>
                            ) : inspectData.sockets.slice((socketPage - 1) * INSPECT_PAGE_SIZE, socketPage * INSPECT_PAGE_SIZE).map((s, idx) => (
                              <tr key={idx}>
                                <td className="p-2.5 uppercase text-cyan-400 font-bold">{s.proto}</td>
                                <td className="p-2.5 text-emerald-400">{s.state}</td>
                                <td className="p-2.5">{s.localAddr}</td>
                                <td className="p-2.5 text-zinc-300">{s.process}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setInspectTarget(null)}
                    className={cn("px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer", isDark ? "border-white/10 text-zinc-300" : "border-slate-200 text-slate-700")}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectTarget;
                      const offenderNote = inspectData.topOffender
                        ? `High CPU / Resource Abuse — Offending application: ${inspectData.topOffender}`
                        : SUSPEND_REASON_PRESETS[0];
                      setInspectTarget(null);
                      setSuspendReason(offenderNote);
                      setSuspendTarget(target);
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Suspend for Abuse</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-rose-400">
                Could not retrieve live process data from pod.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
