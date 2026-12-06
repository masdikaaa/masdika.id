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
  ArrowRight,
  Copy,
  Check,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  X,
  Zap,
  Layers,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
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
  const [plans, setPlans] = useState<NatVpsPlan[]>([]);
  const [osTemplates, setOsTemplates] = useState<NatVpsOsTemplate[]>([]);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState("NAT-1C512M");
  const [selectedOsId, setSelectedOsId] = useState("ubuntu-24.04");
  const [billingMode, setBillingMode] = useState<"PAYG" | "MONTHLY">("PAYG");
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const fetchList = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/user/nat-vps");
      const json = await res.json();
      if (json.success) {
        setServices(json.data.services || []);
        setPlans(json.data.plans || []);
        setOsTemplates(json.data.osTemplates || []);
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

  const selectedPlan = plans.find((p) => p.code === selectedPlanId) || plans[0];
  const runningCount = services.filter((s) => s.status === "RUNNING").length;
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter an instance name");
      return;
    }

    setSubmitting(true);
    const toastId = toast.loading("Provisioning container-based NAT VPS on Kubernetes...");
    try {
      const res = await fetch("/api/user/nat-vps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          planId: selectedPlanId,
          osId: selectedOsId,
          billingMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to deploy NAT VPS", { id: toastId });
        return;
      }
      toast.success("NAT VPS deployed successfully!", { id: toastId });
      setShowCreateModal(false);
      setName("");
      if (json.data?.id) {
        router.push(`/dashboard/nat-vps/${json.data.id}`);
      } else {
        fetchList();
      }
    } catch {
      toast.error("Deployment request failed", { id: toastId });
    } finally {
      setSubmitting(false);
    }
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
            Lightweight Kubernetes container VPS starting from {formatRupiah(10000)}/mo with automated SSH access, Web Terminal, and Traefik HTTPS custom domains.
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
          <button
            onClick={() => setShowCreateModal(true)}
            className="h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs sm:text-sm font-bold transition-all shrink-0 flex items-center justify-center gap-2 bg-cyan-400 hover:bg-cyan-300 active:scale-95 text-slate-950 shadow-md cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Deploy NAT VPS</span>
          </button>
        </div>
      </div>

      {/* Summary Stat Cards - Consistent 4-KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              NAT VPS
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {services.length}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Instances
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              RUNNING STATUS
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Terminal className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {runningCount}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Online
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              CLUSTER &amp; REGION
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Globe className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Sidoarjo
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              ID-SDA
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              MONTHLY COMMITMENT
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {formatRupiah(totalMonthlySpend)}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              /mo
            </span>
          </div>
        </div>
      </div>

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
            Launch a container-based NAT VPS starting at {formatRupiah(10000)}/mo (1 vCPU, 512 MB RAM, 10 GB HDD) with instant SSH, Web Terminal, and Traefik HTTPS domains.
          </p>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all shadow-md cursor-pointer active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Deploy Your First NAT VPS</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {services.map((nv) => {
            const isSuspended = nv.status === "SUSPENDED";
            const isRunning = nv.status === "RUNNING";
            return (
              <div key={nv.id} className={cn(cardClass, "p-5 space-y-4 hover:border-cyan-500/30")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className={cn("text-base font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                        {nv.name}
                      </h3>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border",
                          isRunning
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                            : isSuspended
                            ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                            : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                        )}
                      >
                        {isSuspended ? "SUSPENDED (3-Day Grace Period)" : nv.status}
                      </span>
                    </div>
                    <p className={cn("text-xs mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                      {nv.osTemplate} • Plan {nv.planName} • {nv.billingMode === "MONTHLY" ? `${formatRupiah(nv.monthlyPrice)}/mo` : `${formatRupiah(nv.hourlyRate)}/hr PAYG`}
                    </p>
                  </div>

                  <Link
                    href={`/dashboard/nat-vps/${nv.id}`}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/20 text-xs font-bold flex items-center gap-1.5 shrink-0"
                  >
                    <span>Manage</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                {isSuspended && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-rose-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{nv.suspendReason || "Suspended due to insufficient balance. Top up within 3 days to avoid termination."}</span>
                    </div>
                    <Link href="/dashboard/billing" className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[10px] shrink-0">
                      Top Up
                    </Link>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                    <span className={cn("text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>CPU</span>
                    <p className={cn("font-bold mt-0.5 flex items-center gap-1", isDark ? "text-white" : "text-slate-900")}>
                      <Cpu className="w-3.5 h-3.5 text-cyan-400" /> {nv.cpuShares} vCPU
                    </p>
                  </div>
                  <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                    <span className={cn("text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>Memory</span>
                    <p className={cn("font-bold mt-0.5 flex items-center gap-1", isDark ? "text-white" : "text-slate-900")}>
                      <Layers className="w-3.5 h-3.5 text-cyan-400" /> {nv.memoryMb >= 1024 ? `${(nv.memoryMb / 1024).toFixed(1)} GB` : `${nv.memoryMb} MB`}
                    </p>
                  </div>
                  <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                    <span className={cn("text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>Storage</span>
                    <p className={cn("font-bold mt-0.5 flex items-center gap-1", isDark ? "text-white" : "text-slate-900")}>
                      <HardDrive className="w-3.5 h-3.5 text-cyan-400" /> {nv.storageGb} GB HDD
                    </p>
                  </div>
                </div>

                <div className={cn("p-3 rounded-xl border flex items-center justify-between gap-2", isDark ? "bg-black/40 border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                  <div className="min-w-0">
                    <span className={cn("text-[10px] font-bold uppercase tracking-wider block", isDark ? "text-zinc-500" : "text-slate-500")}>
                      SSH Access (NodePort {nv.sshPort})
                    </span>
                    <code className={cn("text-xs font-mono truncate block", isDark ? "text-cyan-400" : "text-cyan-700")}>
                      {nv.sshCommand}
                    </code>
                  </div>
                  <button
                    onClick={() => handleCopySsh(nv.id, nv.sshCommand)}
                    className={cn("p-2 rounded-lg border cursor-pointer transition-colors shrink-0", isDark ? "border-white/[0.08] hover:bg-white/[0.06] text-zinc-300" : "border-slate-200 hover:bg-white text-slate-600")}
                  >
                    {copiedId === nv.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create NAT VPS Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={cn("w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 space-y-5", isDark ? "bg-[#111116] border-white/[0.1]" : "bg-white border-slate-200 shadow-2xl")}>
            <div className="flex items-center justify-between border-b border-inherit pb-4">
              <div>
                <h2 className={cn("text-lg font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                  <Zap className="w-5 h-5 text-cyan-400" /> Deploy Container NAT VPS
                </h2>
                <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Persistent HDD volume with SSH NodePort, Web Terminal, Traefik HTTPS domains, and extra port forwards.
                </p>
              </div>
              <button onClick={() => setShowCreateModal(false)} className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-5">
              {/* Instance Name */}
              <div>
                <label className={cn("block text-xs font-bold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Instance Hostname *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. my-nat-server"
                  required
                  className={cn("w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:border-cyan-500", isDark ? "bg-black/50 border-white/[0.1] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
              </div>

              {/* Plan Selection */}
              <div>
                <label className={cn("block text-xs font-bold uppercase tracking-wider mb-2", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Select Compute &amp; HDD Plan
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {plans.map((p) => {
                    const active = selectedPlanId === p.code;
                    return (
                      <button
                        type="button"
                        key={p.code}
                        onClick={() => setSelectedPlanId(p.code)}
                        className={cn(
                          "p-3.5 rounded-xl border text-left transition-all cursor-pointer",
                          active
                            ? "border-cyan-400 bg-cyan-500/10"
                            : isDark
                            ? "border-white/[0.08] bg-white/[0.02] hover:border-white/20"
                            : "border-slate-200 bg-slate-50 hover:border-slate-300"
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>{p.name}</span>
                          {p.popular && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-400 text-slate-950">
                              Popular
                            </span>
                          )}
                        </div>
                        <p className={cn("text-xs mt-1", isDark ? "text-zinc-400" : "text-slate-600")}>
                          {p.cpuShares} vCPU • {p.memoryMb >= 1024 ? `${p.memoryMb / 1024} GB` : `${p.memoryMb} MB`} RAM • {p.storageGb} GB {p.storageType}
                        </p>
                        <div className="mt-2 flex items-baseline gap-2">
                          <span className="text-sm font-bold text-cyan-400">{formatRupiah(p.monthlyPrice)}/mo</span>
                          <span className={cn("text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                            ({formatRupiah(p.hourlyRate)}/hr PAYG)
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* OS Selection */}
              <div>
                <label className={cn("block text-xs font-bold uppercase tracking-wider mb-2", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Operating System Template
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
                  {osTemplates.map((os) => {
                    const active = selectedOsId === os.id;
                    return (
                      <button
                        type="button"
                        key={os.id}
                        onClick={() => setSelectedOsId(os.id)}
                        className={cn(
                          "p-2.5 rounded-xl border text-left transition-all cursor-pointer",
                          active
                            ? "border-cyan-400 bg-cyan-500/10"
                            : isDark
                            ? "border-white/[0.08] bg-white/[0.02] hover:border-white/20"
                            : "border-slate-200 bg-slate-50 hover:border-slate-300"
                        )}
                      >
                        <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>{os.label}</div>
                        <div className={cn("text-[10px] mt-0.5", isDark ? "text-zinc-500" : "text-slate-500")}>{os.family} {os.version}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Billing Mode */}
              <div>
                <label className={cn("block text-xs font-bold uppercase tracking-wider mb-2", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Billing Cycle
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setBillingMode("PAYG")}
                    className={cn(
                      "p-3 rounded-xl border text-left cursor-pointer transition-all",
                      billingMode === "PAYG"
                        ? "border-cyan-400 bg-cyan-500/10"
                        : isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                    )}
                  >
                    <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>Pay-As-You-Go (Hourly)</div>
                    <div className="text-xs text-cyan-400 font-semibold mt-0.5">
                      {selectedPlan ? `${formatRupiah(selectedPlan.hourlyRate)}/hour` : ""}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingMode("MONTHLY")}
                    className={cn(
                      "p-3 rounded-xl border text-left cursor-pointer transition-all",
                      billingMode === "MONTHLY"
                        ? "border-cyan-400 bg-cyan-500/10"
                        : isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"
                    )}
                  >
                    <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>Monthly Upfront</div>
                    <div className="text-xs text-cyan-400 font-semibold mt-0.5">
                      {selectedPlan ? `${formatRupiah(selectedPlan.monthlyPrice)}/month` : ""}
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className={cn("px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer", isDark ? "border-white/[0.1] text-zinc-300" : "border-slate-200 text-slate-600")}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{submitting ? "Deploying..." : "Deploy NAT VPS Now"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
