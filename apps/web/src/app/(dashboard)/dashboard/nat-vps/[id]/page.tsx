"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";

const PodInteractiveTerminal = dynamic(
  () => import("@/components/app-platform/PodInteractiveTerminal"),
  { ssr: false }
);
import {
  ChevronLeft,
  Server,
  Play,
  Square,
  RotateCw,
  Trash2,
  Terminal,
  Globe,
  Network,
  Activity,
  Cpu,
  Layers,
  HardDrive,
  Gauge,
  CreditCard,
  ArrowUpCircle,
  RefreshCw,
  Copy,
  Check,
  Eye,
  EyeOff,
  Plus,
  KeyRound,
  AlertTriangle,
  ExternalLink,
  Loader2,
  X,
  CheckCircle2,
  Shield,
  ShieldCheck,
  FileText,
  Download,
  Sparkles,
  Pencil,
  Search,
  Calendar,
  Clock,
  Bell,
} from "lucide-react";
import { SiUbuntu, SiDebian, SiRockylinux, SiArchlinux, SiFedora, SiOpensuse, SiManjaro, SiRedhat } from "react-icons/si";
import { Select } from "@/components/ui/Select";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import NatVpsFirewallPanel from "@/components/nat-vps/NatVpsFirewallPanel";
import { NatVpsKpiGrid } from "@/components/nat-vps/NatVpsKpiGrid";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { toast } from "sonner";

type TabId = "overview" | "monitoring" | "domains" | "ports" | "firewall" | "security" | "logs" | "terminal";
const VALID_TABS: readonly TabId[] = ["overview", "monitoring", "domains", "ports", "firewall", "security", "logs", "terminal"];

function formatBitrate(kbps: number): string {
  if (!Number.isFinite(kbps) || kbps <= 0) return "0 Kbps";
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(2)} Mbps`;
  return `${kbps.toFixed(1)} Kbps`;
}

function formatTransferBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

function resolveUpgradeModalDefaults(item: any) {
  const preferNextTier = Boolean(
    item?.isResourceSuspended ||
      Number(item?.metrics?.cpuPercent || 0) >= 95 ||
      Number(item?.metrics?.memoryPercent || 0) >= 90
  );
  const nextPlan = preferNextTier && item?.recommendedUpgradePlan ? item.recommendedUpgradePlan : null;
  return {
    planId: String(nextPlan?.code || item?.planName || ""),
    storageGb: Math.max(Number(item?.storageGb || 10), Number(nextPlan?.storageGb || 10)),
    bandwidthMbps: Number(item?.bandwidthMbps || 100),
  };
}

const getNowMs = () => Date.now();

export default function NatVpsDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const vpsId = params?.id as string;

  const requestedTab = searchParams?.get("tab") as TabId | null;
  const initialTab: TabId = requestedTab && VALID_TABS.includes(requestedTab) ? requestedTab : "overview";

  const [loading, setLoading] = useState(true);
  const [vps, setVps] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [terminalKeepAlive, setTerminalKeepAlive] = useState(false);

  useEffect(() => {
    const nextTab = searchParams?.get("tab") as TabId | null;
    if (nextTab && VALID_TABS.includes(nextTab)) {
      setActiveTab(nextTab);
    }
  }, [searchParams]);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [renaming, setRenaming] = useState(false);

  // Custom resource alert settings (opt-in: disabled by default)
  const [alertEnabled, setAlertEnabled] = useState(false);
  const [alertThreshold, setAlertThreshold] = useState("85");
  const [alertCooldownHours, setAlertCooldownHours] = useState("24");
  const [alertPrefsLoaded, setAlertPrefsLoaded] = useState(false);
  const [savingAlertPrefs, setSavingAlertPrefs] = useState(false);

  // Metrics history for graphs
  const [metricsRange, setMetricsRange] = useState<"live" | "1h" | "12h" | "24h">("live");
  const [metricsHistory, setMetricsHistory] = useState<any[]>([]);
  const [historicalMetrics, setHistoricalMetrics] = useState<any[]>([]);
  const [historicalLoading, setHistoricalLoading] = useState(false);
  const latestSample = metricsHistory[metricsHistory.length - 1];
  const liveNetRate = {
    rxKbps: Number(latestSample?.rxKbps || 0),
    txKbps: Number(latestSample?.txKbps || 0),
  };

  // Domains form
  const [newDomain, setNewDomain] = useState("");
  const [newDomainPort, setNewDomainPort] = useState("80");

  // Port forward form
  const [newPortInternal, setNewPortInternal] = useState("8080");
  const [newPortProtocol, setNewPortProtocol] = useState<"TCP" | "UDP">("TCP");
  const [newPortLabel, setNewPortLabel] = useState("");

  // Security & SSH Keys form
  const [sshKeyName, setSshKeyName] = useState("");
  const [sshKeyPublic, setSshKeyPublic] = useState("");
  const [sshKeyAlg, setSshKeyAlg] = useState<"ed25519" | "rsa" | "ecdsa">("ed25519");
  const [generatedPrivateKey, setGeneratedPrivateKey] = useState<{
    name: string;
    algorithm: string;
    privateKey: string;
  } | null>(null);

  // Activity Logs Pagination
  const [logsPage, setLogsPage] = useState(1);
  const [logsPerPage, setLogsPerPage] = useState(10);
  const [logsSearch, setLogsSearch] = useState("");
  const [logsStatusFilter, setLogsStatusFilter] = useState<"ALL" | "SUCCESS" | "FAILED">("ALL");
  const [logsDateFrom, setLogsDateFrom] = useState("");
  const [logsDateTo, setLogsDateTo] = useState("");

  // Modals
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [autoOpenedUpgrade, setAutoOpenedUpgrade] = useState(false);
  const [upgradePlanId, setUpgradePlanId] = useState("");
  const [upgradeStorageGb, setUpgradeStorageGb] = useState(10);
  const [upgradeBandwidthMbps, setUpgradeBandwidthMbps] = useState(100);

  const openUpgradeModal = (target?: any) => {
    const item = target || vps;
    if (!item) return;
    const defaults = resolveUpgradeModalDefaults(item);
    setUpgradePlanId(defaults.planId);
    setUpgradeStorageGb(defaults.storageGb);
    setUpgradeBandwidthMbps(defaults.bandwidthMbps);
    setShowUpgradeModal(true);
  };

  useEffect(() => {
    if (searchParams?.get("upgrade") === "1" && vps && !autoOpenedUpgrade) {
      setAutoOpenedUpgrade(true);
      const defaults = resolveUpgradeModalDefaults(vps);
      setUpgradePlanId(defaults.planId);
      setUpgradeStorageGb(defaults.storageGb);
      setUpgradeBandwidthMbps(defaults.bandwidthMbps);
      setShowUpgradeModal(true);
    }
  }, [searchParams, vps, autoOpenedUpgrade]);
  const [showReinstallModal, setShowReinstallModal] = useState(false);
  const [reinstallOsId, setReinstallOsId] = useState("");
  const [reinstallPassword, setReinstallPassword] = useState("");
  const [showReinstallPassword, setShowReinstallPassword] = useState(false);
  const [showChangePwdModal, setShowChangePwdModal] = useState(false);
  const [newRootPassword, setNewRootPassword] = useState("");
  const [showNewRootPassword, setShowNewRootPassword] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: "danger" | "warning" | "success";
    confirmText?: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmModalLoading, setConfirmModalLoading] = useState(false);
  const [readyPopup, setReadyPopup] = useState<{
    open: boolean;
    title: string;
    message: string;
  } | null>(null);
  const [wasBuilding, setWasBuilding] = useState(false);
  const [sawServerBuilding, setSawServerBuilding] = useState(false);
  const [rebuildStartedAt, setRebuildStartedAt] = useState(0);
  const [rebuildGuardUntil, setRebuildGuardUntil] = useState(0);
  const [lastRebuildAction, setLastRebuildAction] = useState<string | null>(null);

  const fetchDetail = useCallback(async (opts?: { force?: boolean; rebuildUntil?: number }) => {
    if (!opts?.force && actionLoading && ["reinstall", "restart", "scale", "start"].includes(actionLoading)) {
      return;
    }
    try {
      const monitoringQuery = activeTab === "monitoring" ? "?monitoring=1" : "";
      const res = await fetch(`/api/user/nat-vps/${vpsId}${monitoringQuery}`);
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to load NAT VPS details");
        return;
      }
      const data = json.data;
      const serverBuilding = Boolean(data && (data.status === "PROVISIONING" || (data.status === "RUNNING" && data.podReady === false)));
      if (serverBuilding) {
        setSawServerBuilding(true);
        setRebuildGuardUntil(0);
      }
      const guardUntil = opts?.rebuildUntil ?? rebuildGuardUntil;
      if (!serverBuilding && guardUntil > 0 && Date.now() < guardUntil) {
        // Kubernetes is still terminating the old pod before starting clean-pvc/rootfs-init
        return;
      }
      setVps(data);
      if (data.resourceAlertConfig && !alertPrefsLoaded) {
        setAlertEnabled(Boolean(data.resourceAlertConfig.enabled));
        setAlertThreshold(String(data.resourceAlertConfig.thresholdPercent ?? 85));
        setAlertCooldownHours(String(data.resourceAlertConfig.cooldownHours ?? 24));
        setAlertPrefsLoaded(true);
      }

      if (data.metrics) {
        const nowTs = Date.now();
        const curRx = Number(data.metrics.rxBytes || 0);
        const curTx = Number(data.metrics.txBytes || 0);
        const curKernelMs = Number(data.metrics.kernelTimeMs || 0);
        const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        setMetricsHistory((prev) => {
          const last = prev[prev.length - 1];
          let rxKbps = Number(data.metrics.networkRxKbps || 0);
          let txKbps = Number(data.metrics.networkTxKbps || 0);
          const countersContinuous =
            Boolean(last) &&
            curRx >= Number(last?._rx || 0) &&
            curTx >= Number(last?._tx || 0);
          if (countersContinuous && last) {
            const hasKernelDelta = curKernelMs > 0 && Number(last._kernelMs || 0) > 0 && curKernelMs > Number(last._kernelMs);
            if (hasKernelDelta) {
              const secs = Math.max(0.25, (curKernelMs - Number(last._kernelMs)) / 1000);
              rxKbps = Number((((curRx - Number(last._rx || 0)) * 8) / 1000 / secs).toFixed(1));
              txKbps = Number((((curTx - Number(last._tx || 0)) * 8) / 1000 / secs).toFixed(1));
            } else if (last._ts && nowTs > last._ts) {
              const secs = Math.max(1, (nowTs - last._ts) / 1000);
              rxKbps = Number((((curRx - Number(last._rx || 0)) * 8) / 1000 / secs).toFixed(1));
              txKbps = Number((((curTx - Number(last._tx || 0)) * 8) / 1000 / secs).toFixed(1));
            }
          }
          const next = [
            ...prev,
            {
              time: nowLabel,
              fullTime: new Date().toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hour12: false,
              }),
              cpuPct: data.metrics.cpuPercent ?? 0,
              ramMb: data.metrics.memoryUsedMb ?? 0,
              ramPct: data.metrics.memoryPercent ?? 0,
              diskPct: data.metrics.diskPercent ?? 0,
              rxKbps,
              txKbps,
              rxMbps: Number((rxKbps / 1000).toFixed(2)),
              txMbps: Number((txKbps / 1000).toFixed(2)),
              _rx: curRx,
              _tx: curTx,
              _kernelMs: curKernelMs,
              _ts: nowTs,
            },
          ];
          return next.slice(-24);
        });
      }
    } catch {
      toast.error("Failed to connect to NAT VPS API");
    } finally {
      setLoading(false);
    }
  }, [vpsId, activeTab, actionLoading, rebuildGuardUntil]);

  const isBuildingState = Boolean(vps && (vps.status === "PROVISIONING" || (vps.status === "RUNNING" && vps.podReady === false)));
  const hasPendingDomains = Boolean(
    activeTab === "domains" &&
      (vps?.domains || []).some((d: any) => d.dnsStatus && d.dnsStatus !== "HTTPS_ACTIVE")
  );

  const ACTION_PROGRESS_META: Record<
    string,
    { badge: string; title: string; subtitle: string; completeTitle: string; completeMessage: (name: string, os: string) => string }
  > = {
    start: {
      badge: "STARTING",
      title: "Starting Container...",
      subtitle: "Scaling up container pod and bringing SSH & forwarded ports back online...",
      completeTitle: "Container Started & Online",
      completeMessage: (name, os) => `Container "${name}" (${os}) is now ONLINE and ready for SSH & service connections.`,
    },
    restart: {
      badge: "RESTARTING",
      title: "Restarting Container...",
      subtitle: "Restarting container process while keeping your persistent storage, installed packages, and ports intact...",
      completeTitle: "Container Restarted & Online",
      completeMessage: (name, os) => `Container "${name}" (${os}) has finished restarting and is now ONLINE.`,
    },
    scale: {
      badge: "UPGRADING",
      title: "Upgrading Container Specifications...",
      subtitle: "Applying new vCPU, RAM, HDD storage, and bandwidth limits with zero data loss...",
      completeTitle: "Spec Upgrade Complete",
      completeMessage: (name) => `Container "${name}" has been upgraded and is now ONLINE.`,
    },
    "reset-password": {
      badge: "UPDATING",
      title: "Updating Root Password...",
      subtitle: "Applying new SSH root credentials to your container...",
      completeTitle: "Root Password Updated",
      completeMessage: (name) => `New SSH root credentials have been applied to "${name}" and the container is ONLINE.`,
    },
    "change-password": {
      badge: "UPDATING",
      title: "Updating Root Password...",
      subtitle: "Applying new SSH root credentials to your container...",
      completeTitle: "Root Password Updated",
      completeMessage: (name) => `New SSH root credentials have been applied to "${name}" and the container is ONLINE.`,
    },
    reinstall: {
      badge: "REINSTALLING",
      title: "Reinstalling Operating System & SSH Access",
      subtitle: "Pulling fresh OS image, resetting rootfs, and configuring OpenSSH server...",
      completeTitle: "OS Reinstall Complete",
      completeMessage: (name, os) => `Container "${name}" has finished reinstalling ${os} and is now ONLINE. Your root password has been reset for the new OS.`,
    },
  };
  const STAGE_TO_REBUILD_ACTION: Record<string, string> = {
    REINSTALLING: "reinstall",
    STARTING: "start",
    RESTARTING: "restart",
    UPGRADING: "scale",
  };
  const effectiveRebuildAction =
    lastRebuildAction ||
    (vps?.transitionStage ? STAGE_TO_REBUILD_ACTION[String(vps.transitionStage).toUpperCase()] : undefined);
  const activeProgressMeta = (effectiveRebuildAction && ACTION_PROGRESS_META[effectiveRebuildAction]) || {
    badge: "BUILDING",
    title: "Building Container & Configuring SSH Access",
    subtitle: "Pulling OS image, mounting HDD volume, and installing OpenSSH server. Status will switch to ONLINE automatically once SSH port 22 is ready.",
    completeTitle: "Container Ready & Online",
    completeMessage: (name: string, os: string) => `Container "${name}" (${os}) is now ONLINE and ready for SSH & service connections.`,
  };

  useEffect(() => {
    if (!vps) return;
    if (isBuildingState) {
      if (!wasBuilding) setWasBuilding(true);
      return;
    }
    const graceElapsed = rebuildStartedAt === 0 || Date.now() - rebuildStartedAt >= 8000;
    if (
      wasBuilding &&
      !actionLoading &&
      vps.status === "RUNNING" &&
      vps.podReady !== false &&
      (sawServerBuilding || graceElapsed)
    ) {
      setWasBuilding(false);
      setSawServerBuilding(false);
      setRebuildStartedAt(0);
      const meta = (lastRebuildAction && ACTION_PROGRESS_META[lastRebuildAction]) || {
        completeTitle: "Container Ready & Online",
        completeMessage: (name: string, os: string) => `Container "${name}" (${os}) is now ONLINE and ready for SSH & service connections.`,
      };
      setLastRebuildAction(null);
      setReadyPopup({
        open: true,
        title: meta.completeTitle,
        message: meta.completeMessage(vps.name, vps.osTemplate),
      });
    }
  }, [vps, isBuildingState, wasBuilding, sawServerBuilding, rebuildStartedAt, actionLoading, lastRebuildAction]);

  useEffect(() => {
    fetchDetail();
    const intervalMs = isBuildingState
      ? 3000
      : activeTab === "monitoring" && metricsRange === "live"
      ? 4000
      : hasPendingDomains
      ? 5000
      : 10000;
    const timer = setInterval(fetchDetail, intervalMs);
    return () => clearInterval(timer);
  }, [fetchDetail, isBuildingState, hasPendingDomains, activeTab, metricsRange]);

  const fetchHistoricalMetrics = useCallback(
    async (range: "1h" | "12h" | "24h", silent = false) => {
      if (!silent) setHistoricalLoading(true);
      try {
        const res = await fetch(`/api/user/nat-vps/${vpsId}/metrics?range=${range}`);
        const json = await res.json();
        if (res.ok && Array.isArray(json.points)) {
          setHistoricalMetrics(json.points);
        }
      } catch {
        // silent background refresh
      } finally {
        if (!silent) setHistoricalLoading(false);
      }
    },
    [vpsId]
  );

  useEffect(() => {
    if (activeTab !== "monitoring" || metricsRange === "live") return;
    fetchHistoricalMetrics(metricsRange, false);
    const timer = setInterval(() => {
      fetchHistoricalMetrics(metricsRange, true);
    }, 60000);
    return () => clearInterval(timer);
  }, [activeTab, metricsRange, fetchHistoricalMetrics]);

  // Grab a second sample quickly on the Monitoring tab so RX/TX Kbps delta and chart lines appear right away
  useEffect(() => {
    if (activeTab !== "monitoring" || isBuildingState || metricsHistory.length !== 1) return;
    const quickTimer = setTimeout(() => {
      fetchDetail();
    }, 1500);
    return () => clearTimeout(quickTimer);
  }, [activeTab, isBuildingState, metricsHistory.length, fetchDetail]);

  // Once Web Terminal is opened while online, keep it mounted across tab switches and transient poll blips
  // unless the container explicitly stops, suspends, reinstalls, or terminates.
  useEffect(() => {
    if (!vps || vps.status !== "RUNNING") {
      if (terminalKeepAlive) setTerminalKeepAlive(false);
      return;
    }
    if (activeTab === "terminal" && !isBuildingState && !terminalKeepAlive) {
      setTerminalKeepAlive(true);
    }
  }, [vps, activeTab, isBuildingState, terminalKeepAlive]);

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const runAction = async (action: string, payload: Record<string, any> = {}, successMsg?: string) => {
    setActionLoading(action);
    const triggersRebuild = ["reinstall", "restart", "scale", "start"].includes(action);
    const nowMs = triggersRebuild ? getNowMs() : 0;
    const nextGuardUntil = triggersRebuild ? nowMs + 8000 : 0;
    if (triggersRebuild) {
      setRebuildGuardUntil(nextGuardUntil);
      setLastRebuildAction(action);
      setWasBuilding(true);
      setSawServerBuilding(false);
      setRebuildStartedAt(nowMs);
      const actionMeta = ACTION_PROGRESS_META[action];
      setVps((prev: any) =>
        prev
          ? {
              ...prev,
              status: "PROVISIONING",
              podReady: false,
              buildStage: "PROVISIONING",
              buildMessage: actionMeta?.subtitle || "Applying configuration & provisioning container on Kubernetes...",
            }
          : prev
      );
    }
    const ACTION_LOADING_LABELS: Record<string, string> = {
      start: "Starting NAT VPS...",
      stop: "Stopping NAT VPS...",
      restart: "Restarting NAT VPS...",
      reinstall: "Starting OS reinstall...",
      scale: "Upgrading NAT VPS specifications...",
      "reset-password": "Resetting root password...",
      "change-password": "Updating root password...",
      "add-port": "Allocating NodePort...",
      "remove-port": "Releasing NodePort...",
      "add-domain": "Adding custom domain...",
      "remove-domain": "Removing custom domain...",
      "add-ssh-key": "Adding & syncing SSH key...",
      "generate-ssh-key": "Generating & syncing SSH key pair...",
      "remove-ssh-key": "Removing SSH key...",
      "toggle-password-auth": "Updating SSH authentication policy...",
    };
    const toastId = toast.loading(ACTION_LOADING_LABELS[action] || `Processing ${action}...`);
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || `Failed to run ${action}`, { id: toastId });
        await fetchDetail();
        return null;
      }
      toast.success(successMsg || json.message || `${action} completed`, { id: toastId });
      await fetchDetail({ force: true, rebuildUntil: nextGuardUntil });
      return json;
    } catch {
      toast.error(`Error executing ${action}`, { id: toastId });
      return null;
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = async () => {
    setConfirmModal({
      open: true,
      title: "Terminate NAT VPS",
      message: `Are you sure you want to permanently terminate "${vps.name}"? All container data, persistent disk, NodePorts, and custom domains will be deleted.`,
      variant: "danger",
      confirmText: "Terminate",
      onConfirm: async () => {
        const toastId = toast.loading("Terminating NAT VPS and cleaning Kubernetes resources...");
        try {
          const res = await fetch(`/api/user/nat-vps/${vpsId}`, { method: "DELETE" });
          const json = await res.json();
          if (!res.ok) {
            toast.error(json.error || "Failed to terminate", { id: toastId });
            return;
          }
          toast.success("NAT VPS terminated", { id: toastId });
          router.push("/dashboard/nat-vps");
        } catch {
          toast.error("Failed to terminate instance", { id: toastId });
        }
      },
    });
  };

  const cardClass = cn(
    "rounded-2xl border p-5 shadow-2xs",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
  );

  const renderDistroBadgeIcon = (osTpl: string) => {
    const lower = (osTpl || "").toLowerCase();
    if (lower.includes("ubuntu")) return <SiUbuntu className="w-6 h-6 text-[#E95420]" />;
    if (lower.includes("debian")) return <SiDebian className="w-6 h-6 text-[#A81D33]" />;
    if (lower.includes("alma")) {
      return (
        <img
          referrerPolicy="no-referrer"
          src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/almalinux/almalinux-original.svg"
          alt="AlmaLinux"
          className="w-6 h-6"
        />
      );
    }
    if (lower.includes("rocky")) return <SiRockylinux className="w-6 h-6 text-[#10B981]" />;
    if (lower.includes("centos")) {
      return (
        <img
          referrerPolicy="no-referrer"
          src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/centos/centos-original.svg"
          alt="CentOS"
          className="w-6 h-6"
        />
      );
    }
    if (lower.includes("mint")) {
      return (
        <img
          referrerPolicy="no-referrer"
          src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/linuxmint/linuxmint-original.svg"
          alt="Linux Mint"
          className="w-6 h-6"
        />
      );
    }
    if (lower.includes("fedora")) return <SiFedora className="w-6 h-6 text-[#3B82F6]" />;
    if (lower.includes("arch")) return <SiArchlinux className="w-6 h-6 text-[#1793D1]" />;
    if (lower.includes("manjaro")) return <SiManjaro className="w-6 h-6 text-[#35BF5C]" />;
    if (lower.includes("opensuse") || lower.includes("suse")) return <SiOpensuse className="w-6 h-6 text-[#73BA25]" />;
    if (lower.includes("rhel") || lower.includes("redhat")) return <SiRedhat className="w-6 h-6 text-[#EE0000]" />;
    if (lower.includes("alpine")) {
      return (
        <img
          referrerPolicy="no-referrer"
          src="https://www.vectorlogo.zone/logos/alpinelinux/alpinelinux-icon.svg"
          alt="Alpine Linux"
          className="w-6 h-6"
        />
      );
    }
    return <Server className="w-6 h-6 text-cyan-400" />;
  };

  if (loading && !vps) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <RefreshCw className="w-8 h-8 animate-[spin_1.6s_linear_infinite] text-cyan-400" />
        <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>Loading NAT VPS console...</p>
      </div>
    );
  }

  if (!vps) {
    return (
      <div className={cn(cardClass, "text-center py-14 space-y-3")}>
        <p className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>NAT VPS Not Found</p>
        <Link href="/dashboard/nat-vps" className="text-xs text-cyan-400 hover:underline inline-flex items-center gap-1">
          <ChevronLeft className="w-3.5 h-3.5" /> Back to NAT VPS List
        </Link>
      </div>
    );
  }

  const isSuspended = vps.status === "SUSPENDED";
  const isResourceSuspended = Boolean(
    isSuspended &&
      (vps.isResourceSuspended ||
        /resource limit|cpu usage >=|ram usage >=|memory usage >=|upgrade your plan|upgrade to a higher plan/i.test(
          String(vps.suspendReason || "")
        ))
  );
  const isProvisioning = vps.status === "PROVISIONING" || (vps.status === "RUNNING" && vps.podReady === false);
  const isBootError = isProvisioning && String(vps.buildStage || "").toUpperCase() === "ERROR";
  const isRunning = vps.status === "RUNNING" && vps.podReady !== false;
  const currentMetrics = vps.metrics || {};
  const isLiveResourceHigh =
    isRunning && (Number(currentMetrics.cpuPercent || 0) >= 95 || Number(currentMetrics.memoryPercent || 0) >= 90);

  return (
    <div className="space-y-6 max-w-full pb-16">
      {/* Back Button (Consistent with App Platform) */}
      <div>
        <Link
          href="/dashboard/nat-vps"
          className={cn(
            "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-xl transition-all border w-fit cursor-pointer",
            isDark
              ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
              : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
          Back to NAT VPS
        </Link>
      </div>

      {/* Hero Header Card (Consistent with App Platform) */}
      <div className={cn(cardClass, "flex flex-col lg:flex-row lg:items-center justify-between gap-4")}>
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className={cn("w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/10 border-cyan-500/20" : "bg-cyan-50 border-cyan-200")}>
            {renderDistroBadgeIcon(vps.osTemplate)}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              {isEditingName ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const cleaned = draftName.trim().replace(/\s+/g, " ");
                    if (cleaned.length < 2 || cleaned.length > 48) {
                      toast.error("Server name must be between 2 and 48 characters.");
                      return;
                    }
                    if (!/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,46}[a-zA-Z0-9]$/.test(cleaned)) {
                      toast.error("Use only letters, numbers, spaces, '-', '_', or '.' (start and end with a letter or number).");
                      return;
                    }
                    if (cleaned === vps.name) {
                      setIsEditingName(false);
                      return;
                    }
                    setRenaming(true);
                    const toastId = toast.loading("Renaming server...");
                    try {
                      const res = await fetch(`/api/user/nat-vps/${vpsId}`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "rename", name: cleaned }),
                      });
                      const json = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        toast.error(json.error || "Failed to rename server", { id: toastId });
                        return;
                      }
                      const finalName = json.data?.name || cleaned;
                      setVps((prev: any) => (prev ? { ...prev, name: finalName } : prev));
                      setIsEditingName(false);
                      toast.success("Server renamed successfully", { id: toastId });
                      fetchDetail();
                    } catch {
                      toast.error("Failed to rename server", { id: toastId });
                    } finally {
                      setRenaming(false);
                    }
                  }}
                  className="flex items-center gap-1.5 flex-wrap"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setIsEditingName(false);
                      }
                    }}
                    maxLength={48}
                    autoFocus
                    disabled={renaming}
                    aria-label="New server name"
                    placeholder="Enter server name"
                    className={cn(
                      "h-8 px-2.5 rounded-lg border text-sm font-bold outline-none transition-colors w-48 sm:w-60",
                      isDark
                        ? "bg-black/60 border-cyan-500/40 text-white focus:border-cyan-400"
                        : "bg-white border-cyan-400 text-slate-900 focus:border-cyan-600"
                    )}
                  />
                  <button
                    type="submit"
                    disabled={renaming}
                    aria-label="Save server name"
                    className="h-8 px-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {renaming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    disabled={renaming}
                    onClick={() => setIsEditingName(false)}
                    aria-label="Cancel rename"
                    className={cn(
                      "h-8 px-2 rounded-lg border text-xs font-semibold inline-flex items-center cursor-pointer disabled:opacity-50",
                      isDark
                        ? "border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
                        : "border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    )}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <>
                  <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight truncate", isDark ? "text-white" : "text-slate-900")}>
                    {vps.name}
                  </h1>
                  {vps.status !== "TERMINATED" && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(vps.name || "");
                        setIsEditingName(true);
                      }}
                      title="Rename server"
                      aria-label="Rename server"
                      className={cn(
                        "p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0",
                        isDark
                          ? "border-white/[0.08] text-zinc-400 hover:text-cyan-400 hover:border-cyan-500/30 hover:bg-cyan-500/10"
                          : "border-slate-200 text-slate-500 hover:text-cyan-700 hover:border-cyan-300 hover:bg-cyan-50"
                      )}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
              <span
                className={cn(
                  "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border inline-flex items-center gap-1.5",
                  isRunning
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                    : isBootError
                    ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                    : isProvisioning
                    ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                    : isSuspended
                    ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                    : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                )}
              >
                {isProvisioning && !isBootError && <Loader2 className="w-3 h-3 animate-spin" />}
                {isBootError && <AlertTriangle className="w-3 h-3" />}
                {isRunning && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
                {isSuspended ? "SUSPENDED (3-Day Grace Period)" : isBootError ? "ERROR" : isProvisioning ? activeProgressMeta.badge : isRunning ? "ONLINE" : vps.status}
              </span>
              <span className={cn("px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border", isDark ? "bg-white/[0.04] border-white/[0.08] text-zinc-300" : "bg-slate-100 border-slate-200 text-slate-700")}>
                {vps.osTemplate}
              </span>
            </div>
            <p className={cn("text-xs truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
              Plan {vps.planName} ({vps.cpuShares} vCPU / {vps.memoryMb} MB RAM / {vps.storageGb} GB HDD / {vps.bandwidthMbps || 100} Mbps) • Port {vps.sshPort}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          {!isSuspended && (
            <>
              <button
                onClick={() =>
                  setConfirmModal({
                    open: true,
                    title: isRunning ? "Stop NAT VPS" : "Start NAT VPS",
                    message: isRunning
                      ? `Stop container "${vps.name}"? Active SSH sessions and services will be paused until you start it again.`
                      : `Start container "${vps.name}" and bring SSH & forwarded services back online?`,
                    variant: isRunning ? "warning" : "success",
                    confirmText: isRunning ? "Stop" : "Start",
                    onConfirm: async () => {
                      await runAction(isRunning ? "stop" : "start");
                    },
                  })
                }
                disabled={!!actionLoading || isProvisioning}
                title={isProvisioning ? "Unavailable while container is building or reinstalling" : undefined}
                className={cn(
                  "h-9 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap",
                  isRunning
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                )}
              >
                {isRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isRunning ? "Stop" : "Start"}</span>
              </button>

              <button
                onClick={() =>
                  setConfirmModal({
                    open: true,
                    title: "Restart NAT VPS",
                    message: `Restart container "${vps.name}"? Your persistent storage, installed packages, and ports remain intact, and SSH will briefly reconnect.`,
                    variant: "warning",
                    confirmText: "Restart",
                    onConfirm: async () => {
                      await runAction("restart");
                    },
                  })
                }
                disabled={!!actionLoading || !isRunning}
                className={cn("h-9 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap", isDark ? "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]" : "border-slate-200 bg-white text-slate-700")}
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Restart</span>
              </button>

              <button
                onClick={() => openUpgradeModal()}
                disabled={!!actionLoading || isProvisioning}
                title={isProvisioning ? "Unavailable while container is building or reinstalling" : undefined}
                className="h-9 px-3.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>Upgrade Spec</span>
              </button>

              <button
                onClick={() => {
                  setReinstallOsId((prev) => prev || vps.osTemplates?.[0]?.id || "");
                  setShowReinstallModal(true);
                }}
                disabled={!!actionLoading || isProvisioning}
                title={isProvisioning ? "Unavailable while container is building or reinstalling" : undefined}
                className={cn("h-9 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap", isDark ? "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]" : "border-slate-200 bg-white text-slate-700")}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reinstall OS</span>
              </button>
            </>
          )}

          {isResourceSuspended && (
            <button
              onClick={() => openUpgradeModal()}
              disabled={!!actionLoading}
              className="h-9 px-3.5 rounded-xl border border-cyan-500/30 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              <span>Upgrade Spec</span>
            </button>
          )}

          <button
            onClick={handleDelete}
            disabled={!!actionLoading || (isProvisioning && !isBootError)}
            title={isProvisioning && !isBootError ? "Unavailable while container is building or reinstalling" : undefined}
            className={cn(
              "h-9 px-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap",
              !isSuspended ? "col-span-2 sm:col-span-1" : "col-span-2 sm:col-span-1"
            )}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Terminate</span>
          </button>
        </div>
      </div>

      {isProvisioning && (() => {
        const stage = String(vps.buildStage || "PROVISIONING").toUpperCase();
        if (stage === "ERROR") {
          return (
            <div className={cn(
              "p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
              isDark ? "border-rose-500/30 bg-rose-500/10" : "border-rose-300 bg-rose-50"
            )}>
              <div className="flex items-center gap-3.5 min-w-0">
                <div className={cn(
                  "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
                  isDark ? "bg-rose-500/15 border-rose-400/30" : "bg-rose-100 border-rose-300"
                )}>
                  <AlertTriangle className={cn("w-5 h-5", isDark ? "text-rose-400" : "text-rose-600")} />
                </div>
                <div className="text-xs space-y-0.5 min-w-0">
                  <p className={cn("font-bold", isDark ? "text-rose-300" : "text-rose-950")}>
                    Container Boot Error Detected
                  </p>
                  <p className={cn("font-mono text-[11px] break-all leading-relaxed", isDark ? "text-rose-200/90" : "text-rose-900")}>
                    {vps.buildMessage || "Container exited with an error during OS provisioning."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReinstallOsId((prev) => prev || vps.osTemplates?.[0]?.id || "");
                  setShowReinstallModal(true);
                }}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs shrink-0 cursor-pointer"
              >
                Reinstall OS
              </button>
            </div>
          );
        }

        const progressMap: Record<string, number> = {
          PROVISIONING: 15,
          SCHEDULING: 30,
          PULLING_IMAGE: 55,
          CONFIGURING_SSH: 80,
          ONLINE: 100,
        };
        const progressPct = progressMap[stage] ?? 20;
        const stageLabelByAction: Record<string, Record<string, string>> = {
          start: {
            PROVISIONING: "Scaling Up Container",
            SCHEDULING: "Scheduling Pod",
            PULLING_IMAGE: "Booting Container",
            CONFIGURING_SSH: "Starting SSH & Services",
            ONLINE: "Online",
          },
          restart: {
            PROVISIONING: "Restarting Container",
            SCHEDULING: "Scheduling Pod",
            PULLING_IMAGE: "Booting Container",
            CONFIGURING_SSH: "Starting SSH & Services",
            ONLINE: "Online",
          },
          scale: {
            PROVISIONING: "Applying Spec Limits",
            SCHEDULING: "Scheduling Pod",
            PULLING_IMAGE: "Booting With New Specs",
            CONFIGURING_SSH: "Starting SSH & Services",
            ONLINE: "Online",
          },
        };
        const stageLabelMap: Record<string, string> =
          (effectiveRebuildAction && stageLabelByAction[effectiveRebuildAction]) || {
            PROVISIONING: "Provisioning Resources",
            SCHEDULING: "Scheduling Pod",
            PULLING_IMAGE: "Pulling OS & Mounting Storage",
            CONFIGURING_SSH: "Configuring OpenSSH",
            ONLINE: "Ready",
          };
        const stageLabel = stageLabelMap[stage] || stage;

        return (
          <div className={cn(
            "p-4 rounded-2xl border space-y-3",
            isDark ? "border-cyan-500/30 bg-cyan-500/10" : "border-cyan-300 bg-cyan-50/90"
          )}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className={cn(
                  "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
                  isDark ? "bg-cyan-500/15 border-cyan-400/30" : "bg-cyan-100 border-cyan-300"
                )}>
                  <Loader2 className={cn("w-5 h-5 animate-spin", isDark ? "text-cyan-400" : "text-cyan-700")} />
                </div>
                <div className="text-xs space-y-0.5 min-w-0">
                  <p className={cn("font-bold", isDark ? "text-cyan-300" : "text-cyan-950")}>
                    {activeProgressMeta.title}
                  </p>
                  <p className={cn("leading-relaxed", isDark ? "text-cyan-200/80" : "text-cyan-900")}>
                    {effectiveRebuildAction ? activeProgressMeta.subtitle : (vps.buildMessage || activeProgressMeta.subtitle)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                <span className={cn(
                  "px-2.5 py-1 rounded-lg border font-mono text-[10px] font-bold",
                  isDark ? "bg-cyan-400/15 border-cyan-400/30 text-cyan-300" : "bg-cyan-100 border-cyan-300 text-cyan-900"
                )}>
                  {stageLabel}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-cyan-500 text-white dark:bg-cyan-400 dark:text-slate-950 font-mono text-[11px] font-extrabold">
                  {progressPct}%
                </span>
              </div>
            </div>
            <div className={cn("w-full h-1.5 rounded-full overflow-hidden", isDark ? "bg-cyan-950/60" : "bg-cyan-200")}>
              <div
                className={cn("h-full rounded-full transition-all duration-500", isDark ? "bg-cyan-400" : "bg-cyan-600")}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        );
      })()}

      {isSuspended && (
        <div className={cn(
          "p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
          isResourceSuspended
            ? isDark ? "border-amber-500/30 bg-amber-500/10" : "border-amber-300 bg-amber-50"
            : isDark ? "border-rose-500/30 bg-rose-500/10" : "border-rose-300 bg-rose-50"
        )}>
          <div className="flex items-start gap-3">
            <AlertTriangle className={cn(
              "w-5 h-5 shrink-0 mt-0.5",
              isResourceSuspended
                ? isDark ? "text-amber-400" : "text-amber-600"
                : isDark ? "text-rose-400" : "text-rose-600"
            )} />
            <div className={cn(
              "text-xs space-y-1",
              isResourceSuspended
                ? isDark ? "text-amber-200" : "text-amber-900"
                : isDark ? "text-rose-200" : "text-rose-900"
            )}>
              <p className={cn(
                "font-bold",
                isResourceSuspended
                  ? isDark ? "text-amber-300" : "text-amber-950"
                  : isDark ? "text-rose-300" : "text-rose-950"
              )}>
                {isResourceSuspended
                  ? "Instance Suspended: Container Resources Full (Upgrade Required)"
                  : "Instance Suspended (3-Day Grace Period Active)"}
              </p>
              <p>
                {vps.suspendReason ||
                  "Insufficient balance for hourly billing. Top up your wallet to auto-reactivate your container without data loss."}
              </p>
            </div>
          </div>
          {isResourceSuspended ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openUpgradeModal()}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>Upgrade Plan Now</span>
              </button>
              <Link
                href="/dashboard/billing"
                className={cn(
                  "px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap",
                  isDark ? "border-white/15 text-zinc-200 hover:bg-white/5" : "border-slate-300 text-slate-700 hover:bg-white"
                )}
              >
                Top Up Balance
              </Link>
            </div>
          ) : (
            <Link href="/dashboard/billing" className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs shrink-0 text-center">
              Top Up Balance
            </Link>
          )}
        </div>
      )}

      {isLiveResourceHigh && (
        <div className={cn(
          "p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
          isDark ? "border-amber-500/30 bg-amber-500/10" : "border-amber-300 bg-amber-50"
        )}>
          <div className="flex items-start gap-3">
            <AlertTriangle className={cn("w-5 h-5 shrink-0 mt-0.5", isDark ? "text-amber-400" : "text-amber-600")} />
            <div className={cn("text-xs space-y-0.5", isDark ? "text-amber-200" : "text-amber-900")}>
              <p className={cn("font-bold", isDark ? "text-amber-300" : "text-amber-950")}>
                High Resource Load Warning (CPU {currentMetrics.cpuPercent ?? 0}% / RAM {currentMetrics.memoryPercent ?? 0}%)
              </p>
              <p>
                Sustained usage at &ge;99% CPU or &ge;99% RAM automatically suspends the container to protect stability. Upgrade to a higher package now to avoid interruption.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openUpgradeModal()}
            className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs shrink-0 cursor-pointer inline-flex items-center gap-1.5"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
            <span>Upgrade Spec</span>
          </button>
        </div>
      )}

      {/* Navigation Tabs - Horizontal Scrollable Strip (Scrollbar Hidden + Arrow & Wheel Scroll) */}
      <HorizontalScrollRow
        isDark={isDark}
        className={cn(
          "w-fit max-w-full rounded-2xl border p-1.5",
          isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-100 border-slate-200"
        )}
        innerClassName="gap-1.5 whitespace-nowrap"
      >
        {[
          { id: "overview" as const, label: "Overview & SSH", icon: Server },
          { id: "monitoring" as const, label: "Monitoring & Bandwidth", icon: Activity },
          { id: "domains" as const, label: `Domains & Web Routes (${vps.domains?.length || 0})`, icon: Globe },
          { id: "ports" as const, label: `Port Forwarding (${vps.portForwards?.length || 0})`, icon: Network },
          { id: "firewall" as const, label: `Firewall (${vps.firewallRules?.length || 0})`, icon: Shield },
          { id: "security" as const, label: `Security & SSH Keys (${vps.sshKeys?.length || 0})`, icon: ShieldCheck },
          { id: "logs" as const, label: `Activity & Logs (${vps.logs?.length || 0})`, icon: FileText },
          { id: "terminal" as const, label: "Web Terminal", icon: Terminal },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={(e) => {
                setActiveTab(tab.id);
                e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
              }}
              className={cn(
                "h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer shrink-0 whitespace-nowrap border",
                active
                  ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/25"
                  : isDark ? "border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.04]" : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </HorizontalScrollRow>

      {/* TAB: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          <div className={cn(cardClass, "flex flex-col justify-between gap-4")}>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                  <div className={cn("w-8 h-8 rounded-lg border flex items-center justify-center", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                    <Terminal className="w-4 h-4" />
                  </div>
                  <span>SSH &amp; Root Credentials</span>
                </h2>
                <span className={cn("text-[10px] font-mono font-semibold px-2.5 py-1 rounded-lg border", isDark ? "bg-white/[0.03] border-white/[0.08] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                  Port {vps.sshPort} → 22
                </span>
              </div>

              <div className="space-y-3">
                <div className={cn("p-3.5 rounded-xl border transition-colors", isDark ? "bg-white/[0.02] border-white/[0.06] hover:border-white/[0.12]" : "bg-slate-50/80 border-slate-200")}>
                  <span className={cn("text-[10px] font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                    SSH Command
                  </span>
                  <div className="flex items-center justify-between gap-2">
                    <code className={cn("text-xs font-mono break-all", isDark ? "text-cyan-400" : "text-cyan-700")}>{vps.sshCommand}</code>
                    <button onClick={() => copyText("ssh", vps.sshCommand, "SSH command")} className={cn("p-1.5 rounded-lg cursor-pointer shrink-0 transition-colors", isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-200 text-slate-500")}>
                      {copiedKey === "ssh" ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className={cn("p-3.5 rounded-xl border transition-colors", isDark ? "bg-white/[0.02] border-white/[0.06] hover:border-white/[0.12]" : "bg-slate-50/80 border-slate-200")}>
                  <span className={cn("text-[10px] font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                    Root Password
                  </span>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                      <code className={cn("text-xs font-mono break-all", isDark ? "text-white" : "text-slate-900")}>
                        {showPassword ? vps.rootPassword : "••••••••••••••••••••"}
                      </code>
                      <div className="flex items-center gap-1 shrink-0 sm:hidden">
                        <button onClick={() => setShowPassword(!showPassword)} className={cn("p-1.5 rounded-lg cursor-pointer", isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-200 text-slate-500")}>
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button onClick={() => copyText("pwd", vps.rootPassword, "Root password")} className={cn("p-1.5 rounded-lg cursor-pointer", isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-200 text-slate-500")}>
                          {copiedKey === "pwd" ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
                      <button onClick={() => setShowPassword(!showPassword)} className={cn("hidden sm:inline-flex p-1.5 rounded-lg cursor-pointer", isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-200 text-slate-500")}>
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button onClick={() => copyText("pwd", vps.rootPassword, "Root password")} className={cn("hidden sm:inline-flex p-1.5 rounded-lg cursor-pointer", isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-200 text-slate-500")}>
                        {copiedKey === "pwd" ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => {
                          setNewRootPassword("");
                          setShowNewRootPassword(false);
                          setShowChangePwdModal(true);
                        }}
                        disabled={!!actionLoading || isProvisioning}
                        className={cn(
                          "px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] sm:text-[10px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1",
                          isDark
                            ? "bg-white/5 hover:bg-white/10 text-zinc-200 border-white/15"
                            : "bg-white hover:bg-slate-100 text-slate-700 border-slate-300"
                        )}
                      >
                        <KeyRound className="w-3 h-3" /> Change
                      </button>
                      <button
                        onClick={() =>
                          setConfirmModal({
                            open: true,
                            title: "Reset Root Password",
                            message: "Generate a new random 16-character root password and apply it to this container? Your current root password will stop working.",
                            variant: "warning",
                            confirmText: "Reset Password",
                            onConfirm: async () => {
                              await runAction("reset-password", {}, "Root password reset and applied");
                            },
                          })
                        }
                        disabled={!!actionLoading || isProvisioning}
                        className="px-2.5 py-1.5 sm:py-1 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/20 text-[11px] sm:text-[10px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1"
                      >
                        <RotateCw className="w-3 h-3" /> Reset
                      </button>
                    </div>
                  </div>
                </div>

                <div className={cn("p-3.5 rounded-xl border transition-colors", isDark ? "bg-white/[0.02] border-white/[0.06] hover:border-white/[0.12]" : "bg-slate-50/80 border-slate-200")}>
                  <span className={cn("text-[10px] font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                    Public IP Address (SSH, TCP Ports &amp; DNS A Record)
                  </span>
                  <div className="flex items-center justify-between gap-2">
                    <code className={cn("text-xs font-mono", isDark ? "text-cyan-400" : "text-cyan-700")}>{vps.publicIp || vps.host}</code>
                    <button onClick={() => copyText("pubip", vps.publicIp || vps.host, "Public IP")} className={cn("p-1.5 rounded-lg cursor-pointer shrink-0 transition-colors", isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-200 text-slate-500")}>
                      {copiedKey === "pubip" ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-center gap-2", isDark ? "bg-white/[0.02] border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>SSH keys and password authentication are synced automatically across container restarts.</span>
            </div>
          </div>

          <div className={cn(cardClass, "flex flex-col justify-between gap-4")}>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                  <div className={cn("w-8 h-8 rounded-lg border flex items-center justify-center", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                    <Cpu className="w-4 h-4" />
                  </div>
                  <span>Resource Allocation &amp; Billing</span>
                </h2>
                <span className={cn("text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg border", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                  {vps.planName}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/80 border-slate-200")}>
                  <div className={cn("flex items-center gap-1.5 text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>
                    <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                    <span>vCPU Shares</span>
                  </div>
                  <p className={cn("text-sm font-extrabold font-mono mt-1.5", isDark ? "text-white" : "text-slate-900")}>{vps.cpuShares} Core(s)</p>
                </div>
                <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/80 border-slate-200")}>
                  <div className={cn("flex items-center gap-1.5 text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>
                    <Layers className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Memory Limit</span>
                  </div>
                  <p className={cn("text-sm font-extrabold font-mono mt-1.5", isDark ? "text-white" : "text-slate-900")}>{vps.memoryMb} MB RAM</p>
                </div>
                <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/80 border-slate-200")}>
                  <div className={cn("flex items-center gap-1.5 text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>
                    <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Persistent Storage</span>
                  </div>
                  <p className={cn("text-sm font-extrabold font-mono mt-1.5", isDark ? "text-white" : "text-slate-900")}>{vps.storageGb} GB XFS</p>
                </div>
                <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/80 border-slate-200")}>
                  <div className={cn("flex items-center gap-1.5 text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>
                    <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Bandwidth Limit</span>
                  </div>
                  <p className={cn("text-sm font-extrabold font-mono mt-1.5", isDark ? "text-cyan-400" : "text-cyan-700")}>{vps.bandwidthMbps || 100} Mbps</p>
                </div>
                <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/80 border-slate-200")}>
                  <div className={cn("flex items-center gap-1.5 text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>
                    <CreditCard className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Billing Rate</span>
                  </div>
                  <p className={cn("text-sm font-extrabold font-mono mt-1.5", isDark ? "text-cyan-400" : "text-cyan-700")}>
                    {vps.billingMode === "MONTHLY" ? `${formatRupiah(vps.monthlyPrice)}/mo` : `${formatRupiah(vps.hourlyRate)}/hr`}
                  </p>
                </div>
                <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50/80 border-slate-200")}>
                  <div className={cn("flex items-center gap-1.5 text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>
                    <Globe className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Billing Mode</span>
                  </div>
                  <p className={cn("text-sm font-extrabold font-mono mt-1.5", isDark ? "text-white" : "text-slate-900")}>
                    {vps.billingMode === "MONTHLY" ? "Monthly" : "Pay-As-You-Go"}
                  </p>
                </div>
              </div>
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-center gap-2", isDark ? "bg-white/[0.02] border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
              <HardDrive className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Spec upgrades preserve your persistent XFS data; OS reinstall keeps your NodePort &amp; domains intact.</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB: MONITORING & BANDWIDTH */}
      {activeTab === "monitoring" && (() => {
        const activeChartData = metricsRange === "live" ? metricsHistory : historicalMetrics;
        const useMbpsChart = activeChartData.some((m) => Number(m.rxKbps || 0) >= 1000 || Number(m.txKbps || 0) >= 1000);
        const planBwMbps = vps.bandwidthMbps || 100;
        const rangeHint =
          metricsRange === "live"
            ? "Live Stream (4s interval)"
            : metricsRange === "1h"
            ? "Last 1 Hour • 1-min resolution"
            : metricsRange === "12h"
            ? "Last 12 Hours • 5-min average"
            : "Last 24 Hours • 10-min average";
        return (
        <div className="space-y-6">
          <NatVpsKpiGrid
            isDark={isDark}
            items={[
              {
                label: "CPU Usage",
                value: `${currentMetrics.cpuPercent ?? 0}%`,
                hint: `${currentMetrics.cpuMillicores ?? 0}m / ${Math.round((vps.cpuShares || 1) * 1000)}m (${vps.cpuShares} vCPU)`,
                icon: Cpu,
              },
              {
                label: "Memory Used",
                value: currentMetrics.memoryUsedMb ?? 0,
                suffix: `/ ${vps.memoryMb} MB`,
                hint: `${currentMetrics.memoryPercent ?? 0}% allocated RAM`,
                icon: Layers,
              },
              {
                label: "Disk Space",
                value: `${currentMetrics.diskPercent ?? 0}%`,
                suffix: `of ${vps.storageGb} GB`,
                hint: `${currentMetrics.diskUsedGb ?? 0} GB used on root volume`,
                icon: HardDrive,
              },
              {
                label: "Bandwidth RX / TX",
                value: `${formatBitrate(liveNetRate.rxKbps)} / ${formatBitrate(liveNetRate.txKbps)}`,
                hint: `Cap: ${planBwMbps} Mbps • Total ${formatTransferBytes(Number(currentMetrics.rxBytes || 0))} / ${formatTransferBytes(Number(currentMetrics.txBytes || 0))}`,
                icon: Activity,
              },
            ]}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border",
                metricsRange === "live"
                  ? isDark ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400" : "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
              )}>
                <span className={cn("w-2 h-2 rounded-full", metricsRange === "live" ? "bg-emerald-400 animate-pulse" : "bg-cyan-400")} />
                {rangeHint}
              </span>
              {metricsRange !== "live" && historicalLoading && (
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              )}
            </div>

            <div className={cn("p-1 rounded-xl border flex items-center gap-1 self-start sm:self-auto", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
              {([
                { id: "live", label: "Live" },
                { id: "1h", label: "1 Hour" },
                { id: "12h", label: "12 Hours" },
                { id: "24h", label: "24 Hours" },
              ] as const).map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setMetricsRange(tf.id)}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                    metricsRange === tf.id
                      ? "bg-cyan-500 text-slate-950 shadow-xs"
                      : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={cardClass}>
              <h3 className={cn("text-sm font-bold mb-4", isDark ? "text-white" : "text-slate-900")}>CPU &amp; Memory Utilization (%)</h3>
              <div className="h-64 relative">
                {metricsRange !== "live" && !historicalLoading && activeChartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center px-6">
                    <p className={cn("text-xs", isDark ? "text-zinc-500" : "text-slate-500")}>
                      No historical data recorded for this window yet. Telemetry is sampled every 1 minute.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                    <AreaChart data={activeChartData} margin={{ top: 5, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#27272a" : "#e2e8f0"} />
                      <XAxis dataKey="time" minTickGap={24} tick={{ fontSize: 10, fill: isDark ? "#a1a1aa" : "#64748b" }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: isDark ? "#a1a1aa" : "#64748b" }} />
                      <Tooltip
                        contentStyle={{ backgroundColor: isDark ? "#18181b" : "#ffffff", borderColor: isDark ? "#27272a" : "#e2e8f0", borderRadius: 12, fontSize: 12 }}
                        labelFormatter={(label, payload) => String(payload?.[0]?.payload?.fullTime || label || "")}
                      />
                      <Area type="monotone" dataKey="cpuPct" name="CPU %" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.2} />
                      <Area type="monotone" dataKey="ramPct" name="RAM %" stroke="#10b981" fill="#10b981" fillOpacity={0.15} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className={cardClass}>
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Network Bandwidth Traffic ({useMbpsChart ? "Mbps" : "Kbps"} RX / TX)
                </h3>
                <span className={cn(
                  "px-2 py-0.5 rounded-md border text-[11px] font-semibold font-mono shrink-0",
                  isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
                )}>
                  Limit: {planBwMbps} Mbps
                </span>
              </div>
              <div className="h-64 relative">
                {metricsRange !== "live" && !historicalLoading && activeChartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center px-6">
                    <p className={cn("text-xs", isDark ? "text-zinc-500" : "text-slate-500")}>
                      No historical bandwidth data recorded for this window yet. Telemetry is sampled every 1 minute.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                    <AreaChart data={activeChartData} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#27272a" : "#e2e8f0"} />
                      <XAxis dataKey="time" minTickGap={24} tick={{ fontSize: 10, fill: isDark ? "#a1a1aa" : "#64748b" }} />
                      <YAxis width={48} tick={{ fontSize: 10, fill: isDark ? "#a1a1aa" : "#64748b" }} />
                      <Tooltip
                        contentStyle={{ backgroundColor: isDark ? "#18181b" : "#ffffff", borderColor: isDark ? "#27272a" : "#e2e8f0", borderRadius: 12, fontSize: 12 }}
                        labelFormatter={(label, payload) => String(payload?.[0]?.payload?.fullTime || label || "")}
                        formatter={(val: any, name: any) => [`${val} ${useMbpsChart ? "Mbps" : "Kbps"}`, String(name || "")]}
                      />
                      <Area
                        type="monotone"
                        dataKey={useMbpsChart ? "rxMbps" : "rxKbps"}
                        name={useMbpsChart ? "Inbound (RX Mbps)" : "Inbound (RX Kbps)"}
                        stroke="#38bdf8"
                        fill="#38bdf8"
                        fillOpacity={0.2}
                      />
                      <Area
                        type="monotone"
                        dataKey={useMbpsChart ? "txMbps" : "txKbps"}
                        name={useMbpsChart ? "Outbound (TX Mbps)" : "Outbound (TX Kbps)"}
                        stroke="#a855f7"
                        fill="#a855f7"
                        fillOpacity={0.15}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                    <Bell className="w-4 h-4 text-cyan-400" />
                    Resource Alert Notifications
                  </h3>
                  <span className={cn(
                    "px-2.5 py-0.5 rounded-full text-[11px] font-bold border",
                    alertEnabled
                      ? isDark
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
                        : "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : isDark
                      ? "bg-zinc-500/10 border-zinc-500/25 text-zinc-400"
                      : "bg-slate-100 border-slate-200 text-slate-600"
                  )}>
                    {alertEnabled
                      ? `Active (>= ${vps.resourceAlertConfig?.thresholdPercent ?? 85}% • ${vps.resourceAlertConfig?.cooldownHours ?? 24}h cooldown)`
                      : "Disabled"}
                  </span>
                </div>
                <p className={cn("text-xs mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Receive an email alert (max 1 per {vps.resourceAlertConfig?.cooldownHours ?? 24}h) when CPU or RAM reaches your custom threshold. Auto-suspension still triggers at 99% sustained load.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-4">
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Email Alert Status
                </label>
                <button
                  type="button"
                  onClick={() => setAlertEnabled((prev) => !prev)}
                  className={cn(
                    "w-full h-[42px] flex items-center justify-between px-3.5 rounded-xl border text-sm font-semibold transition-all cursor-pointer",
                    alertEnabled
                      ? isDark
                        ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                        : "bg-cyan-50 border-cyan-300 text-cyan-800"
                      : isDark
                      ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  <span>{alertEnabled ? "Alerts Enabled" : "Alerts Disabled"}</span>
                  <span className={cn(
                    "w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0",
                    alertEnabled ? "bg-cyan-500 justify-end" : isDark ? "bg-zinc-700 justify-start" : "bg-slate-300 justify-start"
                  )}>
                    <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
                <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-400")}>
                  Optional opt-in email alert (disabled by default).
                </p>
              </div>

              <div className="md:col-span-3">
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Threshold (50% - 98%)
                </label>
                <div className="space-y-1.5">
                  <div className="relative">
                    <input
                      type="number"
                      min={50}
                      max={98}
                      step={1}
                      value={alertThreshold}
                      onChange={(e) => setAlertThreshold(e.target.value)}
                      className={cn(
                        "w-full h-[42px] px-3.5 pr-8 rounded-xl border text-sm font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-cyan-500/40",
                        isDark
                          ? "bg-[#0a0a0c] border-white/[0.1] text-white"
                          : "bg-white border-slate-200 text-slate-900"
                      )}
                    />
                    <span className={cn("absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold", isDark ? "text-zinc-500" : "text-slate-400")}>%</span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {[75, 85, 90, 95].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAlertThreshold(String(preset))}
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer",
                          Number(alertThreshold) === preset
                            ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-400"
                            : isDark
                            ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-white"
                            : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900"
                        )}
                      >
                        {preset}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="md:col-span-3">
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Email Cooldown (1 - 168h)
                </label>
                <div className="space-y-1.5">
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={168}
                      step={1}
                      value={alertCooldownHours}
                      onChange={(e) => setAlertCooldownHours(e.target.value)}
                      className={cn(
                        "w-full h-[42px] px-3.5 pr-12 rounded-xl border text-sm font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-cyan-500/40",
                        isDark
                          ? "bg-[#0a0a0c] border-white/[0.1] text-white"
                          : "bg-white border-slate-200 text-slate-900"
                      )}
                    />
                    <span className={cn("absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold", isDark ? "text-zinc-500" : "text-slate-400")}>hrs</span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {[1, 6, 12, 24].map((presetH) => (
                      <button
                        key={presetH}
                        type="button"
                        onClick={() => setAlertCooldownHours(String(presetH))}
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer",
                          Number(alertCooldownHours) === presetH
                            ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-400"
                            : isDark
                            ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-white"
                            : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900"
                        )}
                      >
                        {presetH}h
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="hidden md:block text-[11px] font-bold uppercase tracking-wider mb-1.5 opacity-0 select-none">
                  Action
                </label>
                <button
                  type="button"
                  disabled={savingAlertPrefs}
                  onClick={async () => {
                    const parsed = Number(alertThreshold);
                    const parsedCooldown = Number(alertCooldownHours);
                    if (!Number.isInteger(parsed) || parsed < 50 || parsed > 98) {
                      toast.error("Alert threshold must be a whole number between 50% and 98%.");
                      return;
                    }
                    if (!Number.isInteger(parsedCooldown) || parsedCooldown < 1 || parsedCooldown > 168) {
                      toast.error("Email cooldown must be a whole number between 1 and 168 hours.");
                      return;
                    }
                    setSavingAlertPrefs(true);
                    try {
                      const res = await fetch(`/api/user/nat-vps/${vps.id}`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "update-resource-alert",
                          enabled: alertEnabled,
                          thresholdPercent: parsed,
                          cooldownHours: parsedCooldown,
                        }),
                      });
                      const json = await res.json();
                      if (!res.ok) {
                        toast.error(json.error || "Failed to save alert settings");
                        return;
                      }
                      setVps((prev: any) => (prev ? { ...prev, resourceAlertConfig: json.data } : prev));
                      setAlertEnabled(Boolean(json.data?.enabled));
                      setAlertThreshold(String(json.data?.thresholdPercent ?? parsed));
                      setAlertCooldownHours(String(json.data?.cooldownHours ?? parsedCooldown));
                      toast.success(json.message || "Resource alert settings saved.");
                    } catch {
                      toast.error("Network error while saving alert settings.");
                    } finally {
                      setSavingAlertPrefs(false);
                    }
                  }}
                  className="w-full h-[42px] inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-base transition-all cursor-pointer"
                >
                  {savingAlertPrefs ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB: DOMAINS & WEB ROUTES */}
      {activeTab === "domains" && (() => {
        const domainList: any[] = Array.isArray(vps.domains) ? vps.domains : [];
        const sslReadyCount = domainList.filter((d) => d.sslReady).length;
        const pendingDnsCount = domainList.filter((d) => !d.dnsResolved).length;
        return (
        <div className="space-y-5">
          <NatVpsKpiGrid
            isDark={isDark}
            items={[
              { label: "Active Domains", value: domainList.length, icon: Globe },
              { label: "Domain Quota", value: `${domainList.length} / ${vps.maxDomains || 5}`, icon: Layers },
              { label: "HTTPS Ready", value: sslReadyCount, icon: ShieldCheck },
              { label: "Pending DNS", value: pendingDnsCount, icon: Clock },
            ]}
          />
          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1">
              <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                <Globe className="w-4 h-4 text-cyan-400" /> Add Custom Domain or Web Route (HTTPS 443)
              </h2>
              <span className={cn(
                "px-2.5 py-1 rounded-lg border text-[11px] font-bold font-mono w-fit shrink-0",
                (vps.domains || []).length >= (vps.maxDomains || 5)
                  ? "bg-rose-500/10 border-rose-500/30 text-rose-400"
                  : isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
              )}>
                {(vps.domains || []).length} / {vps.maxDomains || 5} Domains Used
              </span>
            </div>
            <p className={cn("text-xs mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              Point your custom domain A record to <code className="font-mono text-cyan-400">{vps.publicIp || vps.host}</code>. Our edge gateway automatically terminates SSL via Let&apos;s Encrypt and forwards traffic to your internal container port (up to <strong className={isDark ? "text-zinc-200" : "text-slate-700"}>{vps.maxDomains || 5} domains</strong> for your plan).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-start">
              <div className="sm:col-span-2">
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Custom Domain Name <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="app.yourdomain.com"
                  className={cn("w-full h-10 rounded-xl border px-3.5 text-xs focus:outline-none focus:border-cyan-500", isDark ? "bg-black/50 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Domain or subdomain whose A record points to <code className="font-mono text-cyan-400">{vps.publicIp || vps.host}</code>.
                </p>
              </div>
              <div>
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Internal Container Port <span className="text-rose-400">*</span>
                </label>
                <input
                  type="number"
                  value={newDomainPort}
                  onChange={(e) => setNewDomainPort(e.target.value)}
                  placeholder="e.g. 80 or 3000"
                  className={cn("w-full h-10 rounded-xl border px-3.5 text-xs focus:outline-none focus:border-cyan-500", isDark ? "bg-black/50 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  App port inside container (e.g. 80, not the NodePort).
                </p>
              </div>
              <div className="sm:pt-[22px]">
                <button
                  onClick={async () => {
                    const res = await runAction("add-domain", { domain: newDomain.trim(), targetPort: Number(newDomainPort) || 80 }, "Web route created");
                    if (res) {
                      setNewDomain("");
                      if (res.dnsCheck && !res.dnsCheck.dnsResolved) {
                        toast.warning(res.dnsCheck.dnsMessage, { duration: 7000 });
                      } else if (res.dnsCheck?.dnsStatus === "ISSUING_SSL") {
                        toast.info("DNS resolved! Let's Encrypt HTTPS certificate is being issued automatically.", { duration: 5000 });
                      }
                    }
                  }}
                  disabled={!!actionLoading || isProvisioning || !newDomain.trim() || (vps.domains || []).length >= (vps.maxDomains || 5)}
                  className="w-full h-10 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Domain
                </button>
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <h3 className={cn("text-sm font-bold mb-3", isDark ? "text-white" : "text-slate-900")}>Active Web Routes</h3>
            {(vps.domains || []).length === 0 ? (
              <div className={cn(
                "rounded-xl border border-dashed px-4 py-8 text-center flex flex-col items-center justify-center gap-2.5",
                isDark ? "border-white/[0.08] bg-white/[0.015]" : "border-slate-200 bg-slate-50/70"
              )}>
                <div className={cn(
                  "w-10 h-10 rounded-xl border flex items-center justify-center",
                  isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600"
                )}>
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <p className={cn("text-sm font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                    No Custom Domains Attached Yet
                  </p>
                  <p className={cn("text-xs mt-1 max-w-md mx-auto", isDark ? "text-zinc-500" : "text-slate-500")}>
                    Point your custom domain A record to <span className="font-mono text-cyan-400">{vps.publicIp || vps.host}</span> and add it above for automatic Let&apos;s Encrypt HTTPS.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {(vps.domains || []).map((dom: any) => {
                  const dnsStatus = dom.dnsStatus || "PENDING_DNS";
                  const isHttpsActive = dnsStatus === "HTTPS_ACTIVE";
                  const isIssuingSsl = dnsStatus === "ISSUING_SSL";
                  return (
                    <div
                      key={dom.id}
                      className={cn(
                        "p-3.5 rounded-xl border flex flex-col gap-2.5",
                        isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={`https://${dom.domain}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sm font-bold font-mono text-cyan-400 hover:underline inline-flex items-center gap-1.5"
                            >
                              <span>https://{dom.domain}</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border",
                                isHttpsActive
                                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                  : isIssuingSsl
                                  ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                                  : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                              )}
                            >
                              {isIssuingSsl && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                              {isHttpsActive
                                ? "HTTPS Active (SSL)"
                                : isIssuingSsl
                                ? "Issuing SSL..."
                                : dnsStatus === "WRONG_IP"
                                ? "Wrong DNS IP"
                                : "DNS Not Resolved"}
                            </span>
                          </div>
                          <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                            Forwards HTTPS (443) -&gt; Container Port {dom.targetPort} {dom.isDefault ? "(Default Subdomain)" : "(Custom Domain)"}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                          {!isHttpsActive && (
                            <button
                              type="button"
                              onClick={async () => {
                                await fetchDetail();
                                toast.info("DNS & SSL status refreshed");
                              }}
                              className={cn(
                                "px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer",
                                isDark ? "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10" : "border-slate-200 bg-white text-slate-700"
                              )}
                            >
                              <RefreshCw className="w-3 h-3" /> Check DNS
                            </button>
                          )}
                          {!dom.isDefault && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmModal({
                                  open: true,
                                  title: "Remove Custom Domain",
                                  message: `Remove https://${dom.domain} and delete its HTTPS web route & SSL certificate?`,
                                  variant: "danger",
                                  confirmText: "Remove",
                                  onConfirm: async () => {
                                    await runAction("remove-domain", { domainId: dom.id }, "Domain removed");
                                  },
                                })
                              }
                              disabled={!!actionLoading || isProvisioning}
                              className="px-3 py-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      {!isHttpsActive && dom.dnsMessage && (
                        <div
                          className={cn(
                            "px-3 py-2 rounded-lg border text-[11px] flex items-center gap-2",
                            isIssuingSsl
                              ? isDark
                                ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-300"
                                : "bg-cyan-50 border-cyan-200 text-cyan-800"
                              : isDark
                              ? "bg-amber-500/10 border-amber-500/25 text-amber-300"
                              : "bg-amber-50 border-amber-200 text-amber-800"
                          )}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{dom.dnsMessage}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {/* TAB: PORT FORWARDING */}
      {activeTab === "ports" && (() => {
        const pfList: any[] = Array.isArray(vps.portForwards) ? vps.portForwards : [];
        const tcpCount = pfList.filter((p) => (p.protocol || "TCP").toUpperCase() === "TCP").length;
        const udpCount = pfList.filter((p) => (p.protocol || "").toUpperCase() === "UDP").length;
        return (
        <div className="space-y-5">
          <NatVpsKpiGrid
            isDark={isDark}
            items={[
              { label: "Active Forwards", value: pfList.length, icon: Network },
              { label: "Port Quota", value: `${pfList.length} / ${vps.maxPortForwards || 20}`, icon: Layers },
              { label: "TCP Rules", value: tcpCount, icon: Terminal },
              { label: "UDP Rules", value: udpCount, icon: Activity },
            ]}
          />
          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1">
              <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                <Network className="w-4 h-4 text-cyan-400" /> Add Extra Port Forward (Non-HTTP / TCP &amp; UDP)
              </h2>
              <span className={cn(
                "px-2.5 py-1 rounded-lg border text-[11px] font-bold font-mono w-fit shrink-0",
                (vps.portForwards || []).length >= (vps.maxPortForwards || 20)
                  ? "bg-rose-500/10 border-rose-500/30 text-rose-400"
                  : isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
              )}>
                {(vps.portForwards || []).length} / {vps.maxPortForwards || 20} Ports Used
              </span>
            </div>
            <p className={cn("text-xs mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              Allocate a dedicated external port on <code className="font-mono text-cyan-400">{vps.publicIp || vps.host}</code> mapped directly to an internal port inside your container (up to <strong className={isDark ? "text-zinc-200" : "text-slate-700"}>{vps.maxPortForwards || 20} extra port forwards</strong> per instance).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-start">
              <div>
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Internal Container Port <span className="text-rose-400">*</span>
                </label>
                <input
                  type="number"
                  value={newPortInternal}
                  onChange={(e) => setNewPortInternal(e.target.value)}
                  placeholder="e.g. 8080 or 25565"
                  className={cn("w-full h-10 rounded-xl border px-3.5 text-xs focus:outline-none focus:border-cyan-500", isDark ? "bg-black/50 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Port your service listens on inside the container.
                </p>
              </div>
              <div>
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Protocol
                </label>
                <Select
                  value={newPortProtocol}
                  onChange={(val) => setNewPortProtocol(val as "TCP" | "UDP")}
                  options={[
                    { value: "TCP", label: "TCP" },
                    { value: "UDP", label: "UDP" },
                  ]}
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Use TCP for apps/DBs, UDP for game/VPN.
                </p>
              </div>
              <div>
                <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Label (Optional)
                </label>
                <input
                  type="text"
                  value={newPortLabel}
                  onChange={(e) => setNewPortLabel(e.target.value)}
                  placeholder="e.g. Minecraft, Redis, API"
                  className={cn("w-full h-10 rounded-xl border px-3.5 text-xs focus:outline-none focus:border-cyan-500", isDark ? "bg-black/50 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Friendly note to identify this forward.
                </p>
              </div>
              <div className="sm:pt-[22px]">
                <button
                  type="button"
                  onClick={() => {
                    const portNum = Number(newPortInternal);
                    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
                      toast.error("Please enter a valid internal port (1-65535)");
                      return;
                    }
                    const labelText = newPortLabel.trim();
                    setConfirmModal({
                      open: true,
                      title: "Allocate NodePort",
                      message: `Allocate a dedicated external ${newPortProtocol} port on ${vps.publicIp || vps.host} mapped to internal container port ${portNum}${labelText ? ` (${labelText})` : ""}?`,
                      variant: "success",
                      confirmText: "Allocate Port",
                      onConfirm: async () => {
                        const res = await runAction("add-port", { internalPort: portNum, protocol: newPortProtocol, label: labelText }, "Port forward created");
                        if (res) setNewPortLabel("");
                      },
                    });
                  }}
                  disabled={!!actionLoading || isProvisioning || (vps.portForwards || []).length >= (vps.maxPortForwards || 20)}
                  className="w-full h-10 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Plus className="w-3.5 h-3.5" /> Allocate NodePort
                </button>
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <h3 className={cn("text-sm font-bold mb-3", isDark ? "text-white" : "text-slate-900")}>Allocated Port Forwards</h3>
            <div className="space-y-2.5">
              <div className={cn("p-3.5 rounded-xl border flex items-center justify-between", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <div>
                  <span className="text-sm font-bold font-mono text-cyan-400">{vps.publicIp || vps.host}:{vps.sshPort} -&gt; :22 (TCP)</span>
                  <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>Primary System SSH Port (Reserved)</p>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">SYSTEM</span>
              </div>

              {(vps.portForwards || []).map((pf: any) => (
                <div key={pf.id} className={cn("p-3.5 rounded-xl border flex items-center justify-between gap-3", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                  <div>
                    <span className="text-sm font-bold font-mono text-cyan-400">
                      {vps.publicIp || vps.host}:{pf.publicPort} -&gt; :{pf.internalPort} ({pf.protocol})
                    </span>
                    <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                      {pf.label || "Custom Port Forward"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmModal({
                        open: true,
                        title: "Release Port Forward",
                        message: `Release port forward ${vps.publicIp || vps.host}:${pf.publicPort} -> :${pf.internalPort} (${pf.protocol})? Traffic on this NodePort will stop immediately.`,
                        variant: "danger",
                        confirmText: "Release",
                        onConfirm: async () => {
                          await runAction("remove-port", { portId: pf.id }, "Port forward removed");
                        },
                      })
                    }
                    disabled={!!actionLoading || isProvisioning}
                    className="px-3 py-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Release
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB: FIREWALL */}
      {activeTab === "firewall" && (
        <NatVpsFirewallPanel
          vpsId={vps.id}
          vpsName={vps.name}
          initialFirewallEnabled={Boolean(vps.firewallEnabled)}
          initialRules={vps.firewallRules}
          isSuspendedOrTerminated={isSuspended || vps.status === "TERMINATED"}
          onSyncParent={() => fetchDetail({ force: true })}
        />
      )}

      {/* TAB: WEB TERMINAL (macOS Live PTY — stays mounted across tab switches & theme toggles) */}
      {(activeTab === "terminal" || terminalKeepAlive) && (
        <div className={cn(
          "rounded-2xl border overflow-hidden shadow-sm transition-all",
          isDark ? "bg-[#090d16] border-white/[0.08]" : "bg-white border-slate-200",
          activeTab !== "terminal" && "hidden"
        )}>
          <div className={cn(
            "px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3 select-none",
            isDark ? "bg-[#14161f] border-white/[0.08]" : "bg-slate-50/90 border-slate-200"
          )}>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 shrink-0">
                <span className="w-3 h-3 rounded-full bg-[#ff5f56] inline-block" />
                <span className="w-3 h-3 rounded-full bg-[#ffbd2e] inline-block" />
                <span className="w-3 h-3 rounded-full bg-[#27c93f] inline-block" />
              </div>
              <div className={cn(
                "flex items-center gap-2 pl-2 border-l font-mono text-xs font-bold",
                isDark ? "border-white/10 text-zinc-200" : "border-slate-300 text-slate-800"
              )}>
                <Terminal className="w-3.5 h-3.5 text-cyan-500" />
                <span>pod-shell - bash / sh</span>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-cyan-400 text-slate-950">
              Live PTY
            </span>
          </div>

          <PodInteractiveTerminal
            appId={vpsId}
            subdomain={vps.subdomain || vps.name || "nat-vps"}
            isRunning={isRunning || (terminalKeepAlive && vps.status === "RUNNING")}
            isDark={isDark}
            wsEndpoint={`/api/nat-vps-shell?natVpsId=${encodeURIComponent(String(vpsId))}`}
          />
          <div className={cn(
            "px-4 py-2 border-t text-[11px] font-mono flex flex-wrap items-center justify-between gap-2",
            isDark ? "border-white/[0.08] bg-[#0d111a] text-zinc-400" : "border-slate-200 bg-slate-50 text-slate-600"
          )}>
            <span>
              Interactive root PTY connected directly inside <code className="text-cyan-400">{vps.name}</code>. Supports vim, htop, nano, and SSH troubleshooting.
            </span>
          </div>
        </div>
      )}

      {/* TAB: SECURITY & SSH KEYS */}
      {activeTab === "security" && (() => {
        const keyList: any[] = Array.isArray(vps.sshKeys) ? vps.sshKeys : [];
        return (
        <div className="space-y-5">
          <NatVpsKpiGrid
            isDark={isDark}
            items={[
              { label: "Registered SSH Keys", value: keyList.length, icon: KeyRound },
              { label: "Password Auth", value: vps.disablePasswordAuth ? "Disabled" : "Enabled", icon: Shield },
              { label: "Auth Mode", value: vps.disablePasswordAuth ? "Key-Only" : "Key + Password", icon: ShieldCheck },
              { label: "SSH Port", value: vps.sshPort, icon: Terminal },
            ]}
          />
          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                  <ShieldCheck className="w-4 h-4 text-cyan-400" /> Password SSH Authentication
                </h2>
                <p className={cn("text-xs max-w-2xl", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Disable password-based SSH logins so only authorized SSH public keys in <code className="text-cyan-400">~/.ssh/authorized_keys</code> can connect as <code className="text-cyan-400">root</code>. Requires at least one SSH key below.
                </p>
              </div>
              <button
                type="button"
                disabled={!!actionLoading || isProvisioning || vps.status === "SUSPENDED"}
                onClick={() => {
                  const nextDisable = !vps.disablePasswordAuth;
                  if (nextDisable && (!vps.sshKeys || vps.sshKeys.length === 0)) {
                    toast.error("Add at least one SSH Public Key before disabling Password SSH Login.");
                    return;
                  }
                  setConfirmModal({
                    open: true,
                    title: nextDisable ? "Disable Password SSH Login" : "Enable Password SSH Login",
                    message: nextDisable
                      ? "Only your registered SSH Public Keys will be allowed to connect via SSH. Make sure you have tested key login before proceeding."
                      : "Root password SSH authentication will be re-enabled in OpenSSH.",
                    variant: nextDisable ? "warning" : "success",
                    confirmText: nextDisable ? "Disable" : "Enable",
                    onConfirm: async () => {
                      await runAction(
                        "toggle-password-auth",
                        { disablePasswordAuth: nextDisable },
                        nextDisable ? "Password SSH login disabled" : "Password SSH login enabled"
                      );
                    },
                  });
                }}
                className={cn(
                  "h-10 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 whitespace-nowrap w-full sm:w-auto disabled:opacity-50",
                  vps.disablePasswordAuth
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25"
                    : "bg-cyan-400 hover:bg-cyan-300 border-cyan-400 text-slate-950"
                )}
              >
                {vps.disablePasswordAuth ? "Key-Only Auth Enabled (Allow Password)" : "Disable Password SSH Login"}
              </button>
            </div>
          </div>

          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                  <KeyRound className="w-4 h-4 text-cyan-400" /> Add or Auto-Generate SSH Key
                </h2>
                <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Paste an existing OpenSSH public key or auto-generate a new <code className="text-cyan-400">Ed25519</code>, <code className="text-cyan-400">RSA</code>, or <code className="text-cyan-400">ECDSA</code> key pair.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={cn("block text-xs font-semibold mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>Key Label</label>
                  <input
                    type="text"
                    value={sshKeyName}
                    onChange={(e) => setSshKeyName(e.target.value)}
                    placeholder={`e.g. ${vps.subdomain || "server"}-${sshKeyAlg}`}
                    maxLength={64}
                    className={cn("w-full h-10 px-3 rounded-xl border text-xs outline-none", isDark ? "bg-black/40 border-white/[0.1] text-white" : "bg-slate-50 border-slate-300 text-slate-900")}
                  />
                </div>
                <div>
                  <label className={cn("block text-xs font-semibold mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>Auto-Generate Algorithm</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "ed25519" as const, label: "Ed25519" },
                      { id: "rsa" as const, label: "RSA 4096" },
                      { id: "ecdsa" as const, label: "ECDSA" },
                    ].map((alg) => (
                      <button
                        key={alg.id}
                        type="button"
                        onClick={() => setSshKeyAlg(alg.id)}
                        className={cn(
                          "h-10 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                          sshKeyAlg === alg.id
                            ? "bg-cyan-400/15 border-cyan-400 text-cyan-400"
                            : isDark
                            ? "bg-black/40 border-white/[0.1] text-zinc-400 hover:text-white"
                            : "bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900"
                        )}
                      >
                        {alg.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className={cn("block text-xs font-semibold mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                  Public Key <span className={cn("font-normal", isDark ? "text-zinc-500" : "text-slate-400")}>(leave empty if using Auto-Generate)</span>
                </label>
                <textarea
                  rows={3}
                  value={sshKeyPublic}
                  onChange={(e) => setSshKeyPublic(e.target.value)}
                  placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... user@laptop"
                  className={cn("w-full p-3 rounded-xl border text-xs font-mono outline-none resize-y", isDark ? "bg-black/40 border-white/[0.1] text-white" : "bg-slate-50 border-slate-300 text-slate-900")}
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={!!actionLoading || isProvisioning || vps.status === "SUSPENDED"}
                  onClick={async () => {
                    const effectiveName = (sshKeyName || `${vps.subdomain || "nat-vps"}-${sshKeyAlg}`).trim();
                    const res = await runAction(
                      "generate-ssh-key",
                      { name: effectiveName, algorithm: sshKeyAlg },
                      `Generated ${sshKeyAlg.toUpperCase()} SSH key pair`
                    );
                    if (res?.privateKey) {
                      setGeneratedPrivateKey({
                        name: effectiveName,
                        algorithm: res.algorithm || sshKeyAlg,
                        privateKey: res.privateKey,
                      });
                      setSshKeyName("");
                      setSshKeyPublic("");
                    }
                  }}
                  className={cn(
                    "h-10 px-4 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50",
                    isDark
                      ? "border-cyan-400/40 bg-cyan-400/10 hover:bg-cyan-400/20 text-cyan-300"
                      : "border-cyan-500/40 bg-cyan-50 hover:bg-cyan-100 text-cyan-800"
                  )}
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Auto-Generate ({sshKeyAlg.toUpperCase()})</span>
                </button>
                <button
                  type="button"
                  disabled={!!actionLoading || isProvisioning || !sshKeyName.trim() || !sshKeyPublic.trim()}
                  onClick={async () => {
                    const ok = await runAction(
                      "add-ssh-key",
                      { name: sshKeyName.trim(), publicKey: sshKeyPublic.trim() },
                      "SSH key added and synced"
                    );
                    if (ok) {
                      setSshKeyName("");
                      setSshKeyPublic("");
                    }
                  }}
                  className="h-10 px-5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Add SSH Key</span>
                </button>
              </div>

              {generatedPrivateKey && (
                <div className={cn(
                  "p-4 rounded-xl border space-y-3",
                  isDark ? "bg-cyan-500/[0.06] border-cyan-500/30" : "bg-cyan-50 border-cyan-300"
                )}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className={cn("text-xs font-bold", isDark ? "text-cyan-300" : "text-cyan-900")}>
                        One-Time Private Key ({generatedPrivateKey.name} • {generatedPrivateKey.algorithm.toUpperCase()})
                      </p>
                      <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-600")}>
                        Save this private key now — it is never stored on our servers and will not be shown again.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyText("generated-privkey", generatedPrivateKey.privateKey, "Private key")}
                        className={cn(
                          "h-8 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                          isDark ? "border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                        )}
                      >
                        {copiedKey === "generated-privkey" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>Copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const blob = new Blob([generatedPrivateKey.privateKey], { type: "text/plain;charset=utf-8" });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `${generatedPrivateKey.name}.pem`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="h-8 px-3 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .pem</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGeneratedPrivateKey(null)}
                        className={cn("h-8 w-8 rounded-lg inline-flex items-center justify-center cursor-pointer", isDark ? "text-zinc-400 hover:text-white" : "text-slate-500 hover:text-slate-900")}
                        aria-label="Dismiss private key"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <pre className={cn(
                    "p-3 rounded-lg border text-[11px] font-mono overflow-x-auto max-h-44 whitespace-pre",
                    isDark ? "bg-black/60 border-white/[0.08] text-zinc-200" : "bg-slate-950 border-slate-800 text-slate-200"
                  )}>
                    {generatedPrivateKey.privateKey}
                  </pre>
                </div>
              )}
            </div>
          </div>

          <div className={cn(cardClass, "overflow-hidden")}>
            <h3 className={cn("text-sm font-bold mb-3", isDark ? "text-white" : "text-slate-900")}>
              Authorized SSH Keys ({vps.sshKeys?.length || 0} / 20)
            </h3>
            {!vps.sshKeys || vps.sshKeys.length === 0 ? (
              <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                No SSH public keys registered yet. Add or auto-generate one above to enable passwordless key authentication.
              </p>
            ) : (
              <div className="space-y-2.5">
                {vps.sshKeys.map((k: any) => {
                  const keyStr = String(k.publicKey || "");
                  const algLabel = keyStr.startsWith("ssh-rsa")
                    ? "RSA"
                    : keyStr.startsWith("ecdsa-")
                    ? "ECDSA"
                    : keyStr.startsWith("ssh-ed25519")
                    ? "ED25519"
                    : "SSH";
                  return (
                    <div
                      key={k.id}
                      className={cn(
                        "p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0 overflow-hidden",
                        isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className={cn("text-sm font-bold truncate max-w-full", isDark ? "text-white" : "text-slate-900")}>{k.name}</span>
                          <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-bold border uppercase shrink-0", isDark ? "bg-white/[0.06] border-white/[0.1] text-zinc-300" : "bg-slate-200/80 border-slate-300 text-slate-700")}>
                            {algLabel}
                          </span>
                        </div>
                        <span className="inline-block max-w-full truncate px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                          {k.fingerprint}
                        </span>
                        <p className={cn("text-[11px] font-mono truncate w-full", isDark ? "text-zinc-400" : "text-slate-500")}>
                          {k.publicKey}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!!actionLoading || isProvisioning}
                        onClick={() =>
                          setConfirmModal({
                            open: true,
                            title: "Remove SSH Key",
                            message: `Remove "${k.name}" from authorized_keys? Connections using this key will immediately stop working.`,
                            variant: "danger",
                            confirmText: "Remove Key",
                            onConfirm: async () => {
                              await runAction("remove-ssh-key", { keyId: k.id }, "SSH key removed");
                            },
                          })
                        }
                        className="px-3 py-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold cursor-pointer shrink-0 w-full sm:w-auto text-center whitespace-nowrap"
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {/* TAB: ACTIVITY LOGS */}
      {activeTab === "logs" && (() => {
        const allLogs: any[] = Array.isArray(vps.logs) ? vps.logs : [];
        const todayStr = new Date().toISOString().slice(0, 10);
        const todayCount = allLogs.filter((l) => new Date(l.createdAt).toISOString().slice(0, 10) === todayStr).length;
        const successCount = allLogs.filter((l) => l.status !== "FAILED").length;
        const failedCount = allLogs.filter((l) => l.status === "FAILED").length;
        const successRate = allLogs.length > 0 ? Math.round((successCount / allLogs.length) * 100) : 100;
        const latestLogAt = allLogs[0]?.createdAt
          ? new Date(allLogs[0].createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
          : "—";

        const q = logsSearch.trim().toLowerCase();
        const filteredLogs = allLogs.filter((l) => {
          if (logsStatusFilter === "SUCCESS" && l.status === "FAILED") return false;
          if (logsStatusFilter === "FAILED" && l.status !== "FAILED") return false;
          if (logsDateFrom) {
            const d = new Date(l.createdAt).toISOString().slice(0, 10);
            if (d < logsDateFrom) return false;
          }
          if (logsDateTo) {
            const d = new Date(l.createdAt).toISOString().slice(0, 10);
            if (d > logsDateTo) return false;
          }
          if (q) {
            const hay = `${l.id} ${l.action} ${l.actor} ${l.detail || ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const totalLogs = filteredLogs.length;
        const totalPages = Math.max(1, Math.ceil(totalLogs / logsPerPage));
        const safePage = Math.min(logsPage, totalPages);
        const startIdx = (safePage - 1) * logsPerPage;
        const pageLogs = filteredLogs.slice(startIdx, startIdx + logsPerPage);
        const hasFilters = Boolean(q || logsStatusFilter !== "ALL" || logsDateFrom || logsDateTo);

        const getActionIcon = (action: string) => {
          if (action === "START" || action === "UNSUSPEND" || action === "CREATE") return <Play className="w-3 h-3" />;
          if (action === "STOP" || action === "SUSPEND") return <Square className="w-3 h-3" />;
          if (action === "RESTART" || action === "REINSTALL") return <RotateCw className="w-3 h-3" />;
          if (action === "RENAME") return <Pencil className="w-3 h-3" />;
          if (action.startsWith("SSH_") || action === "PASSWORD_CHANGE") return <KeyRound className="w-3 h-3" />;
          if (action === "FIREWALL_UPDATE") return <Shield className="w-3 h-3" />;
          return <Activity className="w-3 h-3" />;
        };

        const ACTION_BADGE_MAP: Record<string, { dark: string; light: string }> = {
          CREATE: { dark: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25", light: "bg-emerald-50 text-emerald-700 border-emerald-200" },
          START: { dark: "bg-teal-500/15 text-teal-400 border-teal-500/25", light: "bg-teal-50 text-teal-700 border-teal-200" },
          UNSUSPEND: { dark: "bg-green-500/15 text-green-400 border-green-500/25", light: "bg-green-50 text-green-700 border-green-200" },
          STOP: { dark: "bg-amber-500/15 text-amber-400 border-amber-500/25", light: "bg-amber-50 text-amber-700 border-amber-200" },
          RESTART: { dark: "bg-sky-500/15 text-sky-400 border-sky-500/25", light: "bg-sky-50 text-sky-700 border-sky-200" },
          REINSTALL: { dark: "bg-orange-500/15 text-orange-400 border-orange-500/25", light: "bg-orange-50 text-orange-700 border-orange-200" },
          SCALE: { dark: "bg-violet-500/15 text-violet-400 border-violet-500/25", light: "bg-violet-50 text-violet-700 border-violet-200" },
          SUSPEND: { dark: "bg-rose-500/15 text-rose-400 border-rose-500/25", light: "bg-rose-50 text-rose-700 border-rose-200" },
          RENAME: { dark: "bg-cyan-500/15 text-cyan-400 border-cyan-500/25", light: "bg-cyan-50 text-cyan-700 border-cyan-200" },
          PASSWORD_CHANGE: { dark: "bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/25", light: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200" },
          SSH_KEY_ADD: { dark: "bg-indigo-500/15 text-indigo-400 border-indigo-500/25", light: "bg-indigo-50 text-indigo-700 border-indigo-200" },
          SSH_KEY_REMOVE: { dark: "bg-pink-500/15 text-pink-400 border-pink-500/25", light: "bg-pink-50 text-pink-700 border-pink-200" },
          SSH_AUTH_MODE: { dark: "bg-purple-500/15 text-purple-400 border-purple-500/25", light: "bg-purple-50 text-purple-700 border-purple-200" },
          FIREWALL_UPDATE: { dark: "bg-blue-500/15 text-blue-400 border-blue-500/25", light: "bg-blue-50 text-blue-700 border-blue-200" },
          RESOURCE_WARNING: { dark: "bg-amber-500/15 text-amber-400 border-amber-500/25", light: "bg-amber-50 text-amber-700 border-amber-200" },
          RESOURCE_ALERT_CONFIG: { dark: "bg-cyan-500/15 text-cyan-400 border-cyan-500/25", light: "bg-cyan-50 text-cyan-700 border-cyan-200" },
        };
        const getActionBadgeClass = (action: string) => {
          const entry = ACTION_BADGE_MAP[action];
          if (entry) return isDark ? entry.dark : entry.light;
          return isDark ? "bg-slate-500/15 text-slate-300 border-slate-500/25" : "bg-slate-100 text-slate-700 border-slate-200";
        };

        return (
          <div className="space-y-4">
            {/* Top 4 KPI Summary Cards */}
            <NatVpsKpiGrid
              isDark={isDark}
              items={[
                { label: "Total Operations", value: allLogs.length, icon: Activity },
                { label: "Operations Today", value: todayCount, icon: Calendar },
                { label: "Success Rate", value: `${successRate}%`, icon: CheckCircle2 },
                { label: "Latest Activity", value: latestLogAt, icon: Clock },
              ]}
            />

            <div className={cn(cardClass, "overflow-hidden space-y-4")}>
              {/* Header & Search Controls */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                    <FileText className="w-4 h-4 text-cyan-400 shrink-0" /> Power &amp; Lifecycle Activity Logs
                  </h2>
                  <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Audit trail of Start, Stop, Restart, Rename, Reinstall, Upgrade, and SSH security events (30-day retention).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fetchDetail({ force: true })}
                  className={cn(
                    "h-9 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 w-full sm:w-auto",
                    isDark ? "border-white/[0.1] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07]" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" /> Refresh
                </button>
              </div>

              {/* Search + Date Filters */}
              <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search className={cn("w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2", isDark ? "text-zinc-500" : "text-slate-400")} />
                  <input
                    type="text"
                    value={logsSearch}
                    onChange={(e) => {
                      setLogsSearch(e.target.value);
                      setLogsPage(1);
                    }}
                    placeholder="Search action, actor, or details..."
                    className={cn(
                      "w-full h-9 pl-9 pr-3 rounded-xl border text-xs outline-none transition-colors",
                      isDark ? "bg-black/40 border-white/[0.08] text-white placeholder:text-zinc-500 focus:border-cyan-500/40" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-400"
                    )}
                  />
                </div>
                <div className="grid grid-cols-1 sm:flex items-center gap-2 w-full md:w-auto min-w-0">
                  {[
                    { label: "From", val: logsDateFrom, setVal: setLogsDateFrom, aria: "From date" },
                    { label: "To", val: logsDateTo, setVal: setLogsDateTo, aria: "To date" },
                  ].map((df) => (
                    <div key={df.label} className="flex items-center gap-2 w-full sm:w-auto min-w-0">
                      <span className={cn("text-[11px] font-semibold w-9 sm:w-auto shrink-0", isDark ? "text-zinc-400" : "text-slate-500")}>
                        {df.label}
                      </span>
                      <div className="relative flex-1 sm:flex-initial sm:w-36 min-w-0">
                        <input
                          type="date"
                          value={df.val}
                          onChange={(e) => {
                            df.setVal(e.target.value);
                            setLogsPage(1);
                          }}
                          aria-label={df.aria}
                          className={cn(
                            "w-full max-w-full min-w-0 appearance-none h-9 pl-2.5 pr-8 rounded-xl border text-xs outline-none relative z-10 bg-transparent",
                            "[&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:cursor-pointer",
                            !df.val && "[&::-webkit-datetime-edit]:text-transparent",
                            isDark
                              ? "bg-black/40 border-white/[0.08] text-zinc-200 [color-scheme:dark]"
                              : "bg-slate-50 border-slate-200 text-slate-700"
                          )}
                        />
                        {!df.val && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs z-20",
                              isDark ? "text-zinc-400" : "text-slate-500"
                            )}
                          >
                            dd/mm/yyyy
                          </span>
                        )}
                        <Calendar
                          aria-hidden="true"
                          className={cn(
                            "pointer-events-none w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 z-20",
                            isDark ? "text-zinc-400" : "text-slate-500"
                          )}
                        />
                      </div>
                    </div>
                  ))}
                  {hasFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogsSearch("");
                        setLogsStatusFilter("ALL");
                        setLogsDateFrom("");
                        setLogsDateTo("");
                        setLogsPage(1);
                      }}
                      className={cn(
                        "h-9 px-3 rounded-xl border text-xs font-semibold cursor-pointer w-full sm:w-auto",
                        isDark ? "border-white/[0.1] text-zinc-300 hover:bg-white/[0.06]" : "border-slate-200 text-slate-600 hover:bg-slate-100"
                      )}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* Status Filter Pills */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className={cn("inline-flex items-center gap-1 p-1 rounded-xl border", isDark ? "bg-black/40 border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                  {[
                    { id: "ALL" as const, label: "All", count: allLogs.length },
                    { id: "SUCCESS" as const, label: "Completed", count: successCount },
                    { id: "FAILED" as const, label: "Failed", count: failedCount },
                  ].map((pill) => {
                    const active = logsStatusFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          setLogsStatusFilter(pill.id);
                          setLogsPage(1);
                        }}
                        className={cn(
                          "px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all",
                          active
                            ? "bg-cyan-500/15 text-cyan-400 border border-cyan-500/30"
                            : isDark ? "text-zinc-400 hover:text-white border border-transparent" : "text-slate-600 hover:text-slate-900 border border-transparent"
                        )}
                      >
                        <span>{pill.label}</span>
                        <span className={cn("px-1.5 py-0.2 rounded text-[10px] font-mono", active ? "bg-cyan-500/20 text-cyan-300" : isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-200 text-slate-600")}>
                          {pill.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <span className={cn("text-xs font-mono", isDark ? "text-zinc-500" : "text-slate-400")}>
                  Page {safePage} of {totalPages}
                </span>
              </div>

              {totalLogs === 0 ? (
                <div className={cn("py-10 text-center text-xs rounded-xl border border-dashed", isDark ? "border-white/[0.08] text-zinc-400" : "border-slate-200 text-slate-500")}>
                  {hasFilters
                    ? "No activity logs match your current search or filters."
                    : "No lifecycle events recorded in the last 30 days. Actions like Start, Stop, Restart, Rename, and SSH changes will appear here."}
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto rounded-xl border border-white/[0.06]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className={cn("border-b text-[10px] font-bold uppercase tracking-wider", isDark ? "bg-white/[0.02] border-white/[0.06] text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-500")}>
                          <th className="py-2.5 px-3">ID</th>
                          <th className="py-2.5 px-3">ACTOR</th>
                          <th className="py-2.5 px-3">ACTION</th>
                          <th className="py-2.5 px-3">DETAILS</th>
                          <th className="py-2.5 px-3">STATUS</th>
                          <th className="py-2.5 px-3 text-right">TIMESTAMP</th>
                        </tr>
                      </thead>
                      <tbody className={cn("divide-y", isDark ? "divide-white/[0.05]" : "divide-slate-200")}>
                        {pageLogs.map((log: any) => {
                          const isFailed = log.status === "FAILED";
                          const badgeColor = getActionBadgeClass(log.action);
                          return (
                            <tr key={log.id} className={isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50"}>
                              <td className="py-3 px-3 font-mono text-[11px] text-zinc-500">#{log.id}</td>
                              <td className="py-3 px-3">
                                <span className={cn("px-2 py-0.5 rounded text-[10px] font-mono font-semibold", isDark ? "bg-white/[0.06] text-zinc-300" : "bg-slate-100 text-slate-700")}>
                                  {log.actor}
                                </span>
                              </td>
                              <td className="py-3 px-3">
                                <span className={cn("px-2 py-0.5 rounded-md text-[10px] font-bold border uppercase inline-flex items-center gap-1.5 whitespace-nowrap", badgeColor)}>
                                  {getActionIcon(log.action)}
                                  <span>{log.action.replace(/_/g, " ")}</span>
                                </span>
                              </td>
                              <td className={cn("py-3 px-3 max-w-md truncate", isDark ? "text-zinc-200" : "text-slate-700")} title={log.detail || log.action}>
                                {log.detail || log.action}
                              </td>
                              <td className="py-3 px-3">
                                <span className={cn(
                                  "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border",
                                  isFailed
                                    ? "bg-rose-500/10 text-rose-400 border-rose-500/25"
                                    : "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                                )}>
                                  <span className={cn("w-1.5 h-1.5 rounded-full", isFailed ? "bg-rose-400" : "bg-emerald-400")} />
                                  {isFailed ? "Failed" : "Completed"}
                                </span>
                              </td>
                              <td className={cn("py-3 px-3 text-right font-mono text-[11px] whitespace-nowrap", isDark ? "text-zinc-400" : "text-slate-500")}>
                                {new Date(log.createdAt).toLocaleString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden space-y-2">
                    {pageLogs.map((log: any) => {
                      const isFailed = log.status === "FAILED";
                      return (
                        <div
                          key={log.id}
                          className={cn(
                            "p-3 rounded-xl border space-y-2",
                            isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={cn("px-2 py-0.5 rounded-md text-[10px] font-bold border uppercase inline-flex items-center gap-1.5 whitespace-nowrap", getActionBadgeClass(log.action))}>
                              {getActionIcon(log.action)}
                              <span>{log.action.replace(/_/g, " ")}</span>
                            </span>
                            <span className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border",
                              isFailed ? "bg-rose-500/10 text-rose-400 border-rose-500/25" : "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                            )}>
                              {isFailed ? "Failed" : "Completed"}
                            </span>
                          </div>
                          <p className={cn("text-xs break-words", isDark ? "text-zinc-200" : "text-slate-800")}>
                            {log.detail || log.action}
                          </p>
                          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                            <span>#{log.id} • {log.actor}</span>
                            <span>{new Date(log.createdAt).toLocaleString()}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination Footer */}
                  <div className={cn(
                    "pt-3 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs",
                    isDark ? "border-white/[0.08] text-zinc-400" : "border-slate-200 text-slate-600"
                  )}>
                    <div className="flex items-center gap-2">
                      <span>Show</span>
                      <select
                        value={logsPerPage}
                        onChange={(e) => {
                          setLogsPerPage(Number(e.target.value));
                          setLogsPage(1);
                        }}
                        aria-label="Entries per page"
                        className={cn(
                          "h-8 px-2 rounded-lg border text-xs font-semibold outline-none cursor-pointer",
                          isDark ? "bg-black/40 border-white/[0.1] text-white" : "bg-white border-slate-300 text-slate-700"
                        )}
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                      </select>
                      <span>entries • Showing {startIdx + 1}–{Math.min(startIdx + logsPerPage, totalLogs)} of {totalLogs}</span>
                    </div>
                    {totalPages > 1 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                          className={cn(
                            "h-8 px-3 rounded-lg border font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                            isDark ? "border-white/[0.1] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.08]" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          )}
                        >
                          Previous
                        </button>
                        <span className="font-mono text-[11px] px-2">
                          {safePage} / {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setLogsPage((p) => Math.min(totalPages, p + 1))}
                          className={cn(
                            "h-8 px-3 rounded-lg border font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                            isDark ? "border-white/[0.1] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.08]" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          )}
                        >
                          Next
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* UPGRADE MODAL (Consistent Commitment Summary + Bandwidth Upgrade) */}
      {showUpgradeModal && (() => {
        const upgPlan = (vps.plans || []).find((p: any) => p.code === upgradePlanId) || (vps.plans || [])[0];
        const cap = vps.capacity || null;
        const remainingCpu = cap ? Math.max(0, Number(cap.maxCpu) - Number(cap.allocatedCpu)) : Infinity;
        const remainingRamMb = cap ? Math.max(0, Number(cap.maxRamMb) - Number(cap.allocatedRamMb)) : Infinity;
        const remainingDiskGb = cap ? Math.max(0, Number(cap.maxDiskGb) - Number(cap.allocatedDiskGb)) : null;
        const currentDisk = Number(vps.storageGb || 10);
        const minDisk = Math.max(currentDisk, upgPlan?.storageGb || 10);
        const maxDisk =
          remainingDiskGb !== null
            ? Math.max(currentDisk, Math.floor(currentDisk + remainingDiskGb))
            : Math.max(minDisk, 200);
        const effDisk = Math.min(maxDisk, Math.max(minDisk, upgradeStorageGb));
        const minBw = Math.max(100, Number(vps.bandwidthMbps || 100));
        const effBw = Math.max(minBw, upgradeBandwidthMbps);
        const bwOptions: number[] = Array.isArray(vps.bandwidthOptions) && vps.bandwidthOptions.length > 0
          ? vps.bandwidthOptions
          : [100, 150, 200, 250, 300];
        const extraDiskCost = Math.max(0, effDisk - (upgPlan?.storageGb || 10)) * 4000;
        const extraBwCost = Math.max(0, Math.round((effBw - 100) / 50)) * 50000;
        const estMonthly = (upgPlan?.monthlyPrice || vps.monthlyPrice) + extraDiskCost + extraBwCost;
        const estHourly = Math.max(14, Math.ceil(estMonthly / 720));
        const userBal = Number(vps.userBalance || 0);
        const curCommit = Number(vps.servicesCommitment || 0);
        const totalReq = Math.max(0, curCommit - Number(vps.monthlyPrice || 0) + estMonthly);
        const planFitsHost = upgPlan
          ? Math.max(0, upgPlan.cpuShares - vps.cpuShares) <= remainingCpu &&
            Math.max(0, upgPlan.memoryMb - vps.memoryMb) <= remainingRamMb &&
            (remainingDiskGb === null || Math.max(0, effDisk - currentDisk) <= remainingDiskGb)
          : true;
        const hasHigherComputeTier = Boolean(
          upgPlan && (upgPlan.cpuShares > vps.cpuShares || upgPlan.memoryMb > vps.memoryMb)
        );
        const hasUpgradeChange = isResourceSuspended
          ? hasHigherComputeTier
          : upgradePlanId !== vps.planName ||
            effDisk > currentDisk ||
            effBw > minBw;
        const hasEnoughBalance = userBal >= totalReq;
        const canUpgrade = hasUpgradeChange && hasEnoughBalance && planFitsHost;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <div className={cn("w-full max-w-xl rounded-2xl border p-6 space-y-4 max-h-[90vh] overflow-y-auto", isDark ? "bg-[#09090b] border-white/[0.1]" : "bg-white border-slate-200")}>
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                <div>
                  <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>Upgrade Spec (Zero Data Loss)</h3>
                  <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Scale CPU, RAM, and persistent HDD capacity without wiping your files or installed packages.
                  </p>
                </div>
                <button onClick={() => setShowUpgradeModal(false)} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {isResourceSuspended && (
                  <div className={cn("p-3 rounded-xl border text-xs", isDark ? "bg-amber-500/10 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-300 text-amber-900")}>
                    Your container reached full CPU (&ge;99%) or RAM (&ge;99%) capacity. Select a higher tier below to upgrade resources and reactivate immediately with zero data loss.
                  </div>
                )}
                {(vps.plans || []).map((p: any) => {
                  const isCurrentPlan = p.code === vps.planName;
                  const disabledDowngrade =
                    p.cpuShares < vps.cpuShares ||
                    p.memoryMb < vps.memoryMb ||
                    (isResourceSuspended && p.cpuShares <= vps.cpuShares && p.memoryMb <= vps.memoryMb);
                  const active = upgradePlanId === p.code;
                  return (
                    <button
                      key={p.code}
                      type="button"
                      disabled={disabledDowngrade}
                      onClick={() => {
                        setUpgradePlanId(p.code);
                        setUpgradeStorageGb(Math.max(currentDisk, p.storageGb));
                      }}
                      className={cn(
                        "w-full p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-3",
                        disabledDowngrade
                          ? "opacity-40 cursor-not-allowed border-white/[0.05]"
                          : active
                          ? "border-cyan-400 bg-cyan-500/10 cursor-pointer"
                          : isDark ? "border-white/[0.08] bg-white/[0.02] cursor-pointer hover:border-white/20" : "border-slate-200 bg-slate-50 cursor-pointer"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn("w-9 h-9 rounded-lg border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                          <Server className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={cn("text-xs font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{p.name}</span>
                            {isCurrentPlan && (
                              <span className="px-1.5 py-0.5 rounded bg-white/10 border border-white/15 text-[9px] font-bold uppercase text-zinc-300 shrink-0">
                                Current
                              </span>
                            )}
                          </div>
                          <p className={cn("text-[11px] mt-0.5 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                            {p.cpuShares} vCPU • {p.memoryMb >= 1024 ? `${p.memoryMb / 1024} GB` : `${p.memoryMb} MB`} RAM • {p.storageGb} GB HDD
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-cyan-400 shrink-0">{formatRupiah(p.monthlyPrice)}/mo</span>
                    </button>
                  );
                })}
              </div>

              <div className={cn("p-3.5 rounded-xl border space-y-2", isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={cn("font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Storage Size: <span className="text-cyan-400 font-bold">{effDisk} GB HDD</span>
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    Min {minDisk} GB &bull; Max {maxDisk} GB{remainingDiskGb !== null ? ` (${Math.floor(remainingDiskGb)} GB Free)` : ""}
                  </span>
                </div>
                <input
                  type="range"
                  min={minDisk}
                  max={Math.max(minDisk, maxDisk)}
                  step={minDisk % 5 === 0 ? 5 : 1}
                  disabled={maxDisk <= minDisk}
                  value={effDisk}
                  onChange={(e) => setUpgradeStorageGb(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer disabled:opacity-50"
                />
              </div>

              <div className={cn("p-3.5 rounded-xl border space-y-2", isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center justify-between text-xs">
                  <span className={cn("font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Bandwidth Limit: <span className="text-cyan-400 font-bold">{effBw} Mbps</span>
                  </span>
                  <span className="text-[11px] text-zinc-500">+Rp 50.000 / 50 Mbps</span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {bwOptions.map((bw) => {
                    const disabledBw = bw < minBw;
                    const active = effBw === bw;
                    return (
                      <button
                        key={bw}
                        type="button"
                        disabled={disabledBw}
                        onClick={() => setUpgradeBandwidthMbps(bw)}
                        className={cn(
                          "py-1.5 px-2 rounded-lg border text-xs font-bold transition-all",
                          disabledBw
                            ? "opacity-35 cursor-not-allowed border-white/[0.05]"
                            : active
                            ? "border-cyan-400 bg-cyan-500/15 text-cyan-400 cursor-pointer"
                            : isDark ? "border-white/[0.08] bg-black/30 text-zinc-300 cursor-pointer" : "border-slate-200 bg-white text-slate-700 cursor-pointer"
                        )}
                      >
                        {bw}M
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={cn("p-4 rounded-xl border space-y-2 text-xs", isDark ? "bg-black/40 border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-baseline justify-between pb-2 border-b border-white/[0.06]">
                  <span className="font-bold">New Monthly Estimate</span>
                  <div className="text-right">
                    <div className="text-base font-extrabold text-cyan-400">{formatRupiah(estMonthly)}/month</div>
                    <div className="text-[10px] text-zinc-500">~{formatRupiah(estHourly)} / hr (PAYG)</div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Account Balance:</span>
                  <span className="font-bold text-emerald-400">{formatRupiah(userBal)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Active Services Commitment:</span>
                  <span className="font-semibold">{formatRupiah(curCommit)}/mo</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold">Total Required Balance:</span>
                  <span className="font-bold text-cyan-400">{formatRupiah(totalReq)}</span>
                </div>
              </div>

              {!hasUpgradeChange ? (
                <p className="text-[11px] text-amber-400 text-right">
                  {isResourceSuspended
                    ? "Select a higher vCPU/RAM tier above to expand capacity and reactivate."
                    : "Select a higher tier, increase storage, or increase bandwidth to apply an upgrade."}
                </p>
              ) : !planFitsHost ? (
                <p className="text-[11px] text-rose-400 text-right">
                  Not enough free capacity on the NAT VPS host cluster for this spec upgrade.
                </p>
              ) : !hasEnoughBalance ? (
                <p className="text-[11px] text-rose-400 text-right">
                  Insufficient balance for this upgrade. Please top up first.
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setShowUpgradeModal(false)} className="px-4 py-2 rounded-xl border border-white/10 text-xs font-bold text-zinc-400 cursor-pointer">Cancel</button>
                <button
                  onClick={async () => {
                    const msg = isResourceSuspended
                      ? "NAT VPS upgraded & reactivated with zero data loss"
                      : "NAT VPS upgraded with zero data loss";
                    const res = await runAction("scale", { planCode: upgradePlanId, storageGb: effDisk, bandwidthMbps: effBw }, msg);
                    if (res) setShowUpgradeModal(false);
                  }}
                  disabled={!!actionLoading || !upgradePlanId || !canUpgrade}
                  className="px-5 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isResourceSuspended ? "Upgrade & Reactivate" : "Apply Upgrade"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* REINSTALL OS MODAL */}
      {showReinstallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={cn("w-full max-w-3xl rounded-2xl border p-6 space-y-4", isDark ? "bg-[#0c0c0e] border-white/[0.1]" : "bg-white border-slate-200 shadow-xl")}>
            <div className="flex items-center justify-between">
              <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>Reinstall Operating System</h3>
              <button onClick={() => setShowReinstallModal(false)} className="text-zinc-400 hover:text-cyan-400 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-600")}>
              Reinstalling replaces the container root OS image and resets your root password. Your NodePort and custom HTTPS domains remain configured.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
              {Object.entries(
                ((vps.osTemplates || []) as any[]).reduce<Record<string, any[]>>((acc, os) => {
                  const key = os.family || "linux";
                  if (!acc[key]) acc[key] = [];
                  acc[key].push(os);
                  return acc;
                }, {})
              ).map(([family, versions]) => {
                const isGroupActive = versions.some((v) => v.id === reinstallOsId);
                const currentInGroup = versions.find((v) => v.id === reinstallOsId) || versions[0];
                const renderIcon = () => {
                  if (family.includes("ubuntu")) return <SiUbuntu className="w-5 h-5 text-[#E95420]" />;
                  if (family.includes("debian")) return <SiDebian className="w-5 h-5 text-[#A81D33]" />;
                  if (family.includes("alma")) {
                    return <img referrerPolicy="no-referrer" src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/almalinux/almalinux-original.svg" alt="AlmaLinux" className="w-5 h-5" />;
                  }
                  if (family.includes("rocky")) return <SiRockylinux className="w-5 h-5 text-[#10B981]" />;
                  if (family.includes("centos")) {
                    return <img referrerPolicy="no-referrer" src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/centos/centos-original.svg" alt="CentOS" className="w-5 h-5" />;
                  }
                  if (family.includes("mint")) {
                    return <img referrerPolicy="no-referrer" src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/linuxmint/linuxmint-original.svg" alt="Linux Mint" className="w-5 h-5" />;
                  }
                  if (family.includes("fedora")) return <SiFedora className="w-5 h-5 text-[#3B82F6]" />;
                  if (family.includes("arch")) return <SiArchlinux className="w-5 h-5 text-[#1793D1]" />;
                  if (family.includes("manjaro")) return <SiManjaro className="w-5 h-5 text-[#35BF5C]" />;
                  if (family.includes("opensuse") || family.includes("suse")) return <SiOpensuse className="w-5 h-5 text-[#73BA25]" />;
                  if (family.includes("rhel") || family.includes("redhat")) return <SiRedhat className="w-5 h-5 text-[#EE0000]" />;
                  if (family.includes("alpine")) {
                    return <img referrerPolicy="no-referrer" src="https://www.vectorlogo.zone/logos/alpinelinux/alpinelinux-icon.svg" alt="Alpine Linux" className="w-5 h-5" />;
                  }
                  return <Server className="w-5 h-5 text-cyan-400" />;
                };
                return (
                  <div
                    key={family}
                    onClick={() => setReinstallOsId(currentInGroup.id)}
                    className={cn(
                      "p-3 rounded-xl border cursor-pointer space-y-2",
                      isGroupActive ? "border-cyan-400 bg-cyan-500/10" : isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {renderIcon()}
                      <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                        {({
                          ubuntu: "Ubuntu",
                          debian: "Debian",
                          almalinux: "AlmaLinux",
                          rockylinux: "Rocky Linux",
                          centos: "CentOS Stream",
                          fedora: "Fedora",
                          linuxmint: "Linux Mint",
                          alpine: "Alpine Linux",
                          archlinux: "Arch Linux",
                          manjaro: "Manjaro Linux",
                          opensuse: "openSUSE",
                          rhel: "Red Hat (RHEL)",
                        } as Record<string, string>)[family] || family}
                      </span>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={currentInGroup.id}
                        onChange={(val) => setReinstallOsId(String(val))}
                        options={versions.map((v) => ({
                          value: v.id,
                          label: v.label,
                        }))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div>
              <label className={cn("block text-[11px] font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                New Root Password (Optional)
              </label>
              <div className="relative">
                <input
                  type={showReinstallPassword ? "text" : "password"}
                  value={reinstallPassword}
                  onChange={(e) => setReinstallPassword(e.target.value)}
                  placeholder="Leave blank to auto-generate a new 16-char password"
                  className={cn(
                    "w-full h-10 rounded-xl border px-3.5 pr-10 text-xs font-mono focus:outline-none focus:border-cyan-500",
                    isDark ? "bg-black/50 border-white/[0.1] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
                <button
                  type="button"
                  onClick={() => setShowReinstallPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-cyan-400 cursor-pointer"
                >
                  {showReinstallPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 mt-1">
                Enter 8–64 characters or leave blank to auto-generate a secure root password.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setShowReinstallModal(false);
                  setReinstallPassword("");
                }}
                className={cn("px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-slate-50")}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (reinstallPassword.length > 0 && (reinstallPassword.length < 8 || reinstallPassword.length > 64)) {
                    toast.error("Password must be between 8 and 64 characters");
                    return;
                  }
                  const selectedOs = (vps?.osTemplates || []).find((o: any) => o.id === reinstallOsId);
                  const osLabel = selectedOs?.label || reinstallOsId;
                  const pwdToSend = reinstallPassword;
                  setConfirmModal({
                    open: true,
                    title: "Confirm OS Reinstall",
                    message: `Are you sure you want to reinstall "${vps.name}" with ${osLabel}? The container root OS and system packages will be replaced, and your root password will be reset.`,
                    variant: "danger",
                    confirmText: "Yes, Reinstall OS",
                    onConfirm: async () => {
                      setShowReinstallModal(false);
                      setReinstallPassword("");
                      await runAction(
                        "reinstall",
                        {
                          osId: reinstallOsId,
                          ...(pwdToSend ? { password: pwdToSend } : { resetPassword: true }),
                        },
                        "OS reinstall started. Provisioning new container..."
                      );
                    },
                  });
                }}
                disabled={!!actionLoading || !reinstallOsId}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Reinstall Now
              </button>
            </div>
          </div>
        </div>
      )}

      {showChangePwdModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={cn("w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl", isDark ? "bg-[#0c0c0e] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900")}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                <span>Change Root Password</span>
              </h3>
              <button onClick={() => setShowChangePwdModal(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-600")}>
              Set a custom SSH root password (8–64 characters). If the container is running, it will be applied immediately.
            </p>
            <div className="relative">
              <input
                type={showNewRootPassword ? "text" : "password"}
                value={newRootPassword}
                onChange={(e) => setNewRootPassword(e.target.value)}
                placeholder="Enter new root password (min 8 chars)"
                minLength={8}
                maxLength={64}
                className={cn(
                  "w-full rounded-xl border px-3.5 py-2.5 pr-10 text-xs font-mono focus:outline-none focus:border-cyan-500",
                  isDark ? "bg-black/40 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
              />
              <button
                type="button"
                onClick={() => setShowNewRootPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                {showNewRootPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowChangePwdModal(false)}
                className={cn("px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer", isDark ? "border-white/10 text-zinc-300" : "border-slate-200 text-slate-700")}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!!actionLoading || newRootPassword.length < 8}
                onClick={async () => {
                  const res = await runAction("change-password", { password: newRootPassword }, "Root password updated");
                  if (res) {
                    setShowChangePwdModal(false);
                    setNewRootPassword("");
                  }
                }}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Update Password
              </button>
            </div>
          </div>
        </div>
      )}

      {readyPopup?.open && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={cn("w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl", isDark ? "bg-[#09090b] border-white/[0.1]" : "bg-white border-slate-200")}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>{readyPopup.title}</h3>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    ONLINE • {vps.osTemplate}
                  </span>
                </div>
              </div>
              <button onClick={() => setReadyPopup(null)} className="text-zinc-400 hover:text-cyan-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-300" : "text-slate-600")}>
              {readyPopup.message}
            </p>

            {vps.sshCommand && (
              <div className={cn("p-3 rounded-xl border flex items-center justify-between gap-2", isDark ? "bg-black/50 border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <code className="text-xs font-mono text-cyan-400 truncate">{vps.sshCommand}</code>
                <button
                  type="button"
                  onClick={() => copyText("ready-ssh", vps.sshCommand, "SSH command")}
                  className="p-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-cyan-400 cursor-pointer shrink-0"
                >
                  {copiedKey === "ready-ssh" ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("overview");
                  setReadyPopup(null);
                }}
                className={cn("px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer", isDark ? "border-white/[0.1] text-zinc-300 hover:bg-white/[0.04]" : "border-slate-200 text-slate-700")}
              >
                View SSH Credentials
              </button>
              <button
                type="button"
                onClick={() => setReadyPopup(null)}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Got it
              </button>
            </div>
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
            } finally {
              setConfirmModalLoading(false);
              setConfirmModal(null);
            }
          }}
          isLoading={confirmModalLoading}
          title={confirmModal.title}
          description={confirmModal.message}
          variant={confirmModal.variant}
          confirmText={confirmModal.confirmText}
        />
      )}
    </div>
  );
}
