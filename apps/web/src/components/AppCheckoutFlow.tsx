"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MANAGED_APPS_CATALOG,
  MANAGED_APP_PLANS,
  ManagedAppDefinition,
  ManagedAppPlanDefinition,
  formatRupiah,
} from "@/lib/app-catalog";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import {
  Rocket,
  Zap,
  Check,
  AlertTriangle,
  Cpu,
  HardDrive,
  Globe,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  Lock,
  Terminal,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { ServiceVoucherInput, type AppliedServiceVoucher } from "@/components/checkout/ServiceVoucherInput";
import { ServiceTermsCheckbox } from "@/components/checkout/ServiceTermsCheckbox";

interface UserProfile {
  id: number;
  balance: number;
  role: string;
}

function generateRandomSuffix(): string {
  return Math.random().toString(36).substring(2, 6);
}

export default function AppCheckoutFlow() {
  const router = useRouter();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [selectedApp, setSelectedApp] = useState<ManagedAppDefinition>(MANAGED_APPS_CATALOG[0]);
  const [selectedVersion, setSelectedVersion] = useState<string>(
    MANAGED_APPS_CATALOG[0].versions.find((v) => v.isLatest)?.version || MANAGED_APPS_CATALOG[0].versions[0]?.version || ""
  );
  const [availablePlans, setAvailablePlans] = useState<ManagedAppPlanDefinition[]>(MANAGED_APP_PLANS);
  const [selectedPlan, setSelectedPlan] = useState<ManagedAppPlanDefinition>(MANAGED_APP_PLANS[1]); // Default 1C2G
  const [appName, setAppName] = useState(`${MANAGED_APPS_CATALOG[0].name} Instance`);
  const [customSubdomain, setCustomSubdomain] = useState("");
  const billingCycle = "PAYG" as const;
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedServiceVoucher | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [userBalance, setUserBalance] = useState<number>(0);
  const [activeCommitment, setActiveCommitment] = useState<number>(0);
  const [loadingBalance, setLoadingBalance] = useState<boolean>(true);
  const [clusterCapacity, setClusterCapacity] = useState<{
    available: boolean;
    status: string;
    capacityPercent: number;
    allocatedCpu: number;
    totalCpu: number;
    cpuPercent: number;
    allocatedMemoryMb: number;
    totalMemoryMb: number;
    memoryPercent: number;
    publicDomain?: string;
    publicIp?: string;
    userMessage?: string;
  } | null>(null);
  const [deploying, setDeploying] = useState(false);

  // Fetch user balance and active services commitment (Identical to DatabaseCheckoutFlow)
  useEffect(() => {
    fetch("/api/user/billing")
      .then((res) => res.json())
      .then((data) => {
        if (data.data?.balance !== undefined) {
          setUserBalance(data.data.balance);
        }
        if (data.data?.commitment?.totalMonthly !== undefined) {
          setActiveCommitment(data.data.commitment.totalMonthly);
        } else if (data.data?.activeMonthlyCommitment !== undefined) {
          setActiveCommitment(data.data.activeMonthlyCommitment);
        }
      })
      .catch(() => { })
      .finally(() => setLoadingBalance(false));

    // Fetch cluster resource capacity (Dedicated specs: 8 Core CPU / 16 GB RAM / 60 GB Disk)
    fetch("/api/user/apps/capacity")
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setClusterCapacity(json.data);
        }
      })
      .catch(() => { });

    // Fetch dynamic app plans from DB (Admin editable in /admin/plans)
    fetch("/api/public/plans")
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.data)) {
          const appDbPlans = data.data.filter((p: any) => p.service === "APP" && p.isActive);
          if (appDbPlans.length > 0) {
            const mapped: ManagedAppPlanDefinition[] = appDbPlans.map((p: any) => {
              let parsed: any = {};
              try { parsed = JSON.parse(p.limits); } catch { parsed = {}; }
              const planCode = parsed.planCode || p.name.replace(/[^0-9a-zA-Z]/g, '').slice(-4).toUpperCase() || 'CUSTOM';
              const cpuVal = Number(parsed.cpuShares) || parseFloat(parsed.cpu || "1") || 1.0;
              const memMb = Number(parsed.memoryMb) || (parsed.ram?.includes("GB") ? parseFloat(parsed.ram) * 1024 : 1024);
              const storageGb = Number(parsed.storageGb) || (parsed.storage ? parseInt(parsed.storage, 10) : 10);
              return {
                id: planCode.toLowerCase(),
                planCode,
                cpuLabel: parsed.cpu || `${cpuVal} CPU`,
                cpuShares: cpuVal,
                ramLabel: parsed.ram || `${(memMb / 1024).toFixed(1)} GB RAM`,
                memoryMb: memMb,
                storageGb,
                monthlyPrice: p.price,
                hourlyPrice: p.hourlyPrice || Math.round(p.price / 720),
                remainingStock: 25,
                isPopular: Boolean(p.isPopular),
              };
            });
            setAvailablePlans(mapped);
            // Default select popular or second plan from live DB
            const popular = mapped.find((pl) => pl.isPopular) || mapped[1] || mapped[0];
            setSelectedPlan(popular);
          }
        }
      })
      .catch(() => { });
  }, []);

  // Update instance name default and enforce app minimum RAM when app changes
  const handleSelectApp = (app: ManagedAppDefinition) => {
    setSelectedApp(app);
    setSelectedVersion(app.versions.find((v) => v.isLatest)?.version || app.versions[0]?.version || "");
    setAppName(`${app.name} Instance`);
    // auto-suggest subdomain using pure module-scoped generator
    const randomSuffix = generateRandomSuffix();
    setCustomSubdomain(`${app.id}-${randomSuffix}`);
    if (app.minMemoryMb && selectedPlan.memoryMb < app.minMemoryMb) {
      const eligible = availablePlans.find((pl) => pl.memoryMb >= app.minMemoryMb!);
      if (eligible) setSelectedPlan(eligible);
    }
  };

  const currentCost = selectedPlan.monthlyPrice;
  const currentHourlyRate = selectedPlan.hourlyPrice || Math.max(1, Math.ceil(currentCost / 730));
  const effectiveCost = appliedVoucher ? appliedVoucher.discountedMonthlyPrice : currentCost;
  const effectiveHourlyRate = appliedVoucher ? appliedVoucher.discountedHourlyRate : currentHourlyRate;
  const totalRequiredBalance = activeCommitment + effectiveCost;
  const isBalanceInsufficient = !loadingBalance && userBalance < totalRequiredBalance;
  const shortfall = Math.max(0, totalRequiredBalance - userBalance);

  const isClusterFull = Boolean(
    clusterCapacity && (!clusterCapacity.available || clusterCapacity.status === "FULL" || clusterCapacity.status === "OFFLINE")
  );
  const isPlanExceedsCapacity = Boolean(
    clusterCapacity &&
    clusterCapacity.totalMemoryMb > 0 &&
    (clusterCapacity.totalMemoryMb - clusterCapacity.allocatedMemoryMb < selectedPlan.memoryMb)
  );

  const cleanSubdomain = customSubdomain
    ? customSubdomain.toLowerCase().trim().replace(/[^a-z0-9-]/g, "")
    : `${selectedApp.id}-abc`;

  const handleDeploy = async () => {
    if (!appName.trim()) {
      toast.error("Please enter a name for your application.");
      return;
    }

    if (isClusterFull || isPlanExceedsCapacity) {
      toast.error(
        clusterCapacity?.userMessage || "The Managed Applications cluster is currently at full capacity. Deployments are temporarily paused."
      );
      return;
    }

    if (!termsAccepted) {
      toast.error("Please agree to the Terms of Service and Privacy Policy.");
      return;
    }

    if (isBalanceInsufficient) {
      toast.error(
        `Insufficient account balance. You need at least ${formatRupiah(totalRequiredBalance)} to deploy this application.`
      );
      return;
    }

    setDeploying(true);
    const toastId = toast.loading(`Deploying ${selectedApp.name} (${selectedPlan.planCode}) to Kubernetes cluster...`);

    try {
      const res = await fetch("/api/user/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: appName.trim(),
          appType: selectedApp.id,
          version: selectedVersion || undefined,
          planCode: selectedPlan.planCode,
          billingMode: billingCycle,
          customSubdomain: customSubdomain.trim() || undefined,
          voucherCode: appliedVoucher?.code || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to deploy application");
      }

      toast.success(`Successfully deployed ${selectedApp.name}!`, { id: toastId });
      router.push(`/dashboard/apps/${data.data.id}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to deploy application", { id: toastId });
      setDeploying(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Main Flow: 8 Cols */}
      <div className="lg:col-span-8 space-y-8">
        {/* Step 1: Choose Application */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className={cn("text-base font-bold tracking-tight flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <span>1. Choose Application</span>
            </h2>
            <span className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
              6 Official AI & Automation Engines
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
            {MANAGED_APPS_CATALOG.map((app, idx) => {
              const isSelected = selectedApp.id === app.id;
              const isLastOdd = idx === MANAGED_APPS_CATALOG.length - 1 && MANAGED_APPS_CATALOG.length % 2 === 1;
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => handleSelectApp(app)}
                  className={cn(
                    "relative p-4 rounded-2xl border text-left transition-all flex flex-col justify-between cursor-pointer group text-left",
                    isLastOdd && "sm:col-span-2 md:col-span-1",
                    isSelected
                      ? isDark
                        ? "bg-cyan-500/10 border-cyan-400 ring-2 ring-cyan-400/20 shadow-lg shadow-cyan-500/10"
                        : "bg-cyan-50/80 border-cyan-500 ring-2 ring-cyan-500/20 shadow-sm"
                      : isDark
                        ? "bg-[#111115] border-white/[0.08] hover:border-white/[0.18] hover:bg-white/[0.02]"
                        : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/80 shadow-2xs"
                  )}
                >
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 p-1.5 bg-black/40 border border-white/10 relative overflow-hidden">
                      <Image
                        src={app.icon}
                        alt={app.name}
                        width={40}
                        height={40}
                        className="object-contain w-full h-full"
                        unoptimized
                      />
                    </div>
                    <span className={cn(
                      "text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0",
                      isSelected
                        ? isDark ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/30" : "bg-cyan-100 text-cyan-800 border-cyan-200"
                        : isDark ? "bg-white/5 text-zinc-400 border-white/10" : "bg-slate-100 text-slate-600 border-slate-200"
                    )}>
                      {app.badge}
                    </span>
                  </div>

                  <div>
                    <h3 className={cn("text-sm font-bold tracking-tight mb-1", isDark ? "text-white" : "text-slate-900")}>
                      {app.name}
                    </h3>
                    <p className={cn("text-xs leading-relaxed line-clamp-2", isDark ? "text-zinc-400" : "text-slate-500")}>
                      {app.tagline}
                    </p>
                  </div>

                  <div className={cn("mt-3 pt-3 border-t text-[11px] flex items-center justify-between", isDark ? "border-white/5" : "border-slate-100")}>
                    <span className={cn("font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                      Access: <strong className={isDark ? "text-zinc-200" : "text-slate-700"}>{app.accessProtocol === "BOTH" ? "Web + SSH" : app.accessProtocol === "SSH" ? "SSH Terminal" : "Web UI"}</strong>
                    </span>
                    {app.accessProtocol === "BOTH" ? (
                      <span className={cn("font-semibold flex items-center gap-1", isDark ? "text-emerald-400" : "text-emerald-700")}>
                        Web + SSH <Check className="w-3 h-3" />
                      </span>
                    ) : app.accessProtocol === "SSH" ? (
                      <span className={cn("font-semibold flex items-center gap-1", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        <Terminal className="w-3 h-3" /> Direct SSH
                      </span>
                    ) : (
                      <span className={cn("font-semibold flex items-center gap-1", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        Auto SSL <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Choose Template / Compute Tier (Matching Gambar 1 & 2) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className={cn("text-base font-bold tracking-tight flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <span>2. Choose Template</span>
            </h2>
            <span className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
              Dedicated vCPU & RAM Flavors
            </span>
          </div>

          <div className="space-y-2.5">
            {availablePlans.map((plan) => {
              const isSelected = selectedPlan.id === plan.id;
              const templateTitle = `${selectedApp.name} (${plan.planCode})`;
              const templateDesc = `${selectedApp.name} with ${plan.cpuShares} CPU and ${plan.memoryMb >= 1024 ? `${plan.memoryMb / 1024}GB` : `${plan.memoryMb}MB`} RAM`;
              const isBelowAppMin = Boolean(selectedApp.minMemoryMb && plan.memoryMb < selectedApp.minMemoryMb);
              const isPlanExceeds = Boolean(
                clusterCapacity &&
                clusterCapacity.totalMemoryMb > 0 &&
                (clusterCapacity.totalMemoryMb - clusterCapacity.allocatedMemoryMb < plan.memoryMb)
              );
              const isPlanDisabled = isClusterFull || isPlanExceeds || isBelowAppMin;

              return (
                <div
                  key={plan.id}
                  onClick={() => {
                    if (!isPlanDisabled) setSelectedPlan(plan);
                  }}
                  className={cn(
                    "relative p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4",
                    isPlanDisabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
                    isSelected && !isPlanDisabled
                      ? isDark
                        ? "bg-cyan-500/10 border-cyan-400 ring-1 ring-cyan-400/40 shadow-md"
                        : "bg-cyan-50/90 border-cyan-500 ring-1 ring-cyan-500/30 shadow-xs"
                      : isDark
                        ? "bg-[#111115] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.02]"
                        : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 shadow-2xs"
                  )}
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    {/* Cloud Icon container matching Gambar 1 */}
                    <div className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors",
                      isSelected && !isPlanDisabled
                        ? isDark ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400" : "bg-cyan-100 border-cyan-300 text-cyan-700"
                        : isDark ? "bg-white/[0.03] border-white/[0.08] text-zinc-400" : "bg-slate-100 border-slate-200 text-slate-500"
                    )}>
                      <Image
                        src={selectedApp.icon}
                        alt={selectedApp.name}
                        width={22}
                        height={22}
                        className="object-contain"
                        unoptimized
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className={cn("text-sm font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
                          {templateTitle}
                        </h4>
                      </div>
                      <p className={cn("text-xs leading-relaxed line-clamp-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                        {templateDesc}
                      </p>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-[var(--text-muted)] font-medium flex-wrap">
                        <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                          <Cpu className="w-3 h-3 text-cyan-400" />
                          {plan.cpuLabel}
                        </span>
                        <span className="shrink-0">•</span>
                        <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                          <Zap className="w-3 h-3 text-cyan-400" />
                          {plan.ramLabel}
                        </span>
                        <span className="shrink-0">•</span>
                        <span className={cn("font-bold whitespace-nowrap shrink-0", isDark ? "text-zinc-200" : "text-slate-800")}>
                          {formatRupiah(plan.monthlyPrice)}/month
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 self-stretch sm:self-auto pt-2 sm:pt-0 border-t sm:border-0 border-inherit">
                    {/* Stock / Capacity Status Badge */}
                    <span className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border",
                      isPlanDisabled
                        ? isDark
                          ? "bg-red-500/10 text-red-400 border-red-500/20"
                          : "bg-red-50 text-red-700 border-red-200"
                        : isDark
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200"
                    )}>
                      <span className={cn("w-1.5 h-1.5 rounded-full", isPlanDisabled ? "bg-red-400" : "bg-emerald-400 animate-pulse")} />
                      {isBelowAppMin
                        ? `Requires ≥ ${Math.ceil((selectedApp.minMemoryMb || 2048) / 1024)} GB RAM`
                        : isPlanDisabled
                          ? "Full Capacity"
                          : "Available"}
                    </span>

                    {/* Radio circle indicator */}
                    <div className={cn(
                      "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all",
                      isSelected && !isPlanDisabled
                        ? "border-cyan-400 bg-cyan-400/20 shadow-xs"
                        : isDark ? "border-zinc-600" : "border-slate-300"
                    )}>
                      {isSelected && !isPlanDisabled && (
                        <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-xs shadow-cyan-400/60" />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Step 3: Application Configuration */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className={cn("text-base font-bold tracking-tight flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <span>3. Instance Configuration</span>
            </h2>
          </div>

          <div className={cn(
            "p-5 rounded-2xl border space-y-4",
            isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
          )}>
            {selectedApp.accessProtocol === "SSH" ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className={cn("text-xs font-bold uppercase tracking-wider block", isDark ? "text-zinc-400" : "text-slate-600")}>
                    App Instance Name *
                  </label>
                  <input
                    type="text"
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="e.g. My OpenCode Environment"
                    className={cn(
                      "w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-cyan-400/20 focus:border-cyan-400",
                      isDark
                        ? "bg-[#09090b] border-white/10 text-white placeholder-zinc-500"
                        : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                    )}
                  />
                </div>

                <div className={cn(
                  "p-4 rounded-xl border space-y-3",
                  isDark ? "bg-[#09090b] border-white/10" : "bg-slate-50 border-slate-200"
                )}>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-400">
                      <Terminal className="w-4 h-4 text-cyan-400" />
                      <span>Direct SSH Terminal Access</span>
                    </span>
                    <span className={cn(
                      "text-[10px] font-bold px-2 py-0.5 rounded-full border",
                      isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200"
                    )}>
                      Dedicated Instance
                    </span>
                  </div>
                  <p className={cn("text-xs leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                    This application operates as a headless CLI / SSH developer container. A dedicated direct SSH connection will be dynamically assigned upon deployment - no public web domain or HTTPS ingress is assigned.
                  </p>
                  <div className={cn(
                    "p-2.5 rounded-lg border font-mono text-xs flex items-center justify-between",
                    isDark ? "bg-black/60 border-white/5 text-zinc-300" : "bg-white border-slate-200 text-slate-800"
                  )}>
                    <span className="text-zinc-500">Access Mode:</span>
                    <span className="font-semibold text-cyan-400">Direct High-Speed SSH (CLI)</span>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {selectedApp.versions && selectedApp.versions.length > 0 && (
                  <div className="space-y-2 mb-4">
                    <label className={cn("text-xs font-bold uppercase tracking-wider block", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Release Version
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {selectedApp.versions.map((ver) => {
                        const isVerSelected = selectedVersion === ver.version;
                        return (
                          <button
                            key={ver.version}
                            type="button"
                            onClick={() => setSelectedVersion(ver.version)}
                            className={cn(
                              "px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2",
                              isVerSelected
                                ? isDark
                                  ? "bg-cyan-500/15 border-cyan-400 text-white shadow-sm"
                                  : "bg-cyan-50 border-cyan-500 text-slate-900 shadow-xs"
                                : isDark
                                  ? "bg-[#09090b] border-white/10 text-zinc-300 hover:border-white/25"
                                  : "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300"
                            )}
                          >
                            <span className="font-mono text-xs font-bold truncate">{ver.version}</span>
                            {ver.isLatest && (
                              <span className={cn(
                                "text-[10px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0",
                                isVerSelected
                                  ? "bg-cyan-400 text-slate-950"
                                  : isDark ? "bg-white/10 text-zinc-400" : "bg-slate-200 text-slate-600"
                              )}>
                                Latest
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className={cn("text-xs font-bold uppercase tracking-wider block", isDark ? "text-zinc-400" : "text-slate-600")}>
                      App Instance Name *
                    </label>
                    <input
                      type="text"
                      value={appName}
                      onChange={(e) => setAppName(e.target.value)}
                      placeholder="e.g. My Hermes Agent"
                      className={cn(
                        "w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-cyan-400/20 focus:border-cyan-400",
                        isDark
                          ? "bg-[#09090b] border-white/10 text-white placeholder-zinc-500"
                          : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                      )}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className={cn("text-xs font-bold uppercase tracking-wider block", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Custom Subdomain (Optional)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={customSubdomain}
                        onChange={(e) => setCustomSubdomain(e.target.value)}
                        placeholder={`${selectedApp.id}-production`}
                        className={cn(
                          "w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-cyan-400/20 focus:border-cyan-400 font-mono",
                          isDark
                            ? "bg-[#09090b] border-white/10 text-white placeholder-zinc-500"
                            : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                        )}
                      />
                    </div>
                    <p className={cn("text-[11px] leading-tight mt-1", isDark ? "text-zinc-500" : "text-slate-500")}>
                      Smart conflict resolver: If taken, a unique suffix is automatically assigned.
                    </p>
                  </div>
                </div>

                <div className={cn(
                  "p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5",
                  isDark ? "bg-white/[0.02] border-white/5 text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600"
                )}>
                  <span className="flex items-center gap-2 shrink-0">
                    <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="whitespace-nowrap font-medium">Target HTTPS URL:</span>
                  </span>
                  <strong className={cn("font-mono font-bold break-all sm:text-right text-xs", isDark ? "text-cyan-400" : "text-cyan-700")}>
                    https://{cleanSubdomain}.{clusterCapacity?.publicDomain || 'app.masdika.id'}
                  </strong>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right Sidebar: Deployment Summary (Exact match of Gambar 1 & 2) */}
      <div className="lg:col-span-4 sticky top-6 space-y-4">
        <div className={cn(
          "p-6 rounded-2xl border space-y-6 transition-all",
          isDark
            ? "bg-[#111115] border-white/[0.08] shadow-xl"
            : "bg-white border-slate-200 shadow-sm"
        )}>
          <h3 className={cn("text-base font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            Deployment Summary
          </h3>

          <div className="space-y-4 text-xs">
            <div>
              <p className={cn("text-[11px] font-semibold uppercase tracking-wider mb-1.5", isDark ? "text-zinc-500" : "text-slate-400")}>
                App Type
              </p>
              <div className={cn("flex items-center gap-2 font-bold text-sm", isDark ? "text-white" : "text-slate-900")}>
                <span className={cn(
                  "w-6 h-6 rounded-lg flex items-center justify-center shrink-0 p-1 border",
                  isDark ? "bg-white/[0.04] border-white/[0.1]" : "bg-slate-50 border-slate-200"
                )}>
                  <Image
                    src={selectedApp.icon}
                    alt={selectedApp.name}
                    width={16}
                    height={16}
                    className="object-contain w-full h-full"
                    unoptimized
                  />
                </span>
                <span>{selectedApp.name}</span>
              </div>
            </div>

            <div>
              <p className={cn("text-[11px] font-semibold uppercase tracking-wider mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>
                Template
              </p>
              <p className={cn("font-bold text-sm", isDark ? "text-white" : "text-slate-900")}>
                {selectedApp.name} ({selectedPlan.planCode})
              </p>
            </div>

            <div>
              <p className={cn("text-[11px] font-semibold uppercase tracking-wider mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>
                Connection Mode
              </p>
              <p className={cn("font-bold text-sm", isDark ? "text-white" : "text-slate-900")}>
                {selectedApp.accessProtocol === "BOTH" ? "Web Dashboard + SSH (Dual)" : selectedApp.accessProtocol === "SSH" ? "Direct SSH (CLI)" : "HTTPS Web (Auto SSL)"}
              </p>
            </div>

            <div className={cn("pt-4 border-t space-y-2", isDark ? "border-white/[0.08]" : "border-slate-100")}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={cn("text-sm font-bold", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Total
                </span>
                <div className="text-right">
                  {appliedVoucher && effectiveCost !== currentCost && (
                    <div className={cn("text-xs font-mono line-through", isDark ? "text-zinc-500" : "text-slate-400")}>
                      {formatRupiah(currentCost)}/month
                    </div>
                  )}
                  <span className="text-xl sm:text-2xl font-black text-cyan-400 font-mono tracking-tight">
                    {formatRupiah(effectiveCost)}/month
                  </span>
                </div>
              </div>
              <div className={cn("text-[11px] text-right font-mono", isDark ? "text-zinc-500" : "text-slate-400")}>
                ~{formatRupiah(effectiveHourlyRate)} / hr (PAYG)
              </div>
            </div>

            {/* Balance check & Commitment Breakdown (Exact match of DatabaseCheckoutFlow) */}
            <div className={cn("pt-3 border-t space-y-2", isDark ? "border-white/[0.08]" : "border-slate-100")}>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className={isDark ? "text-zinc-400" : "text-slate-600"}>Account Balance:</span>
                  <span className={cn("font-bold font-mono", !isBalanceInsufficient ? (isDark ? "text-emerald-400" : "text-emerald-600") : (isDark ? "text-red-400" : "text-red-600"))}>
                    {loadingBalance ? "..." : formatRupiah(userBalance)}
                  </span>
                </div>
                {activeCommitment > 0 && (
                  <div className={cn("flex items-center justify-between text-[11px]", isDark ? "text-zinc-400" : "text-slate-600")}>
                    <span>Active Services Commitment:</span>
                    <span className={cn("font-mono font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>{formatRupiah(activeCommitment)}/mo</span>
                  </div>
                )}
                <div className={cn("flex items-center justify-between text-[11px]", isDark ? "text-zinc-400" : "text-slate-600")}>
                  <span>New App Estimate:</span>
                  <span className={cn("font-mono font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>{formatRupiah(currentCost)}/mo</span>
                </div>
                {appliedVoucher && appliedVoucher.discountMonthly > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-emerald-400 font-semibold">
                    <span>Promo Discount ({appliedVoucher.code}):</span>
                    <span className="font-mono">- {formatRupiah(appliedVoucher.discountMonthly)}/mo</span>
                  </div>
                )}
                <div className={cn("flex items-center justify-between text-xs pt-1.5 border-t font-semibold", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                  <span className={isDark ? "text-zinc-300" : "text-slate-700"}>Total Required Balance:</span>
                  <span className={cn("font-mono font-bold", !isBalanceInsufficient ? (isDark ? "text-cyan-400" : "text-cyan-600") : (isDark ? "text-red-400" : "text-red-600"))}>
                    {formatRupiah(totalRequiredBalance)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mb-4">
            <ServiceVoucherInput
              serviceType="APP"
              planName={selectedPlan.planCode}
              baseMonthlyPrice={currentCost}
              baseHourlyRate={currentHourlyRate}
              appliedVoucher={appliedVoucher}
              onApply={setAppliedVoucher}
              onRemove={() => setAppliedVoucher(null)}
            />
          </div>

          <div className="mb-4">
            <ServiceTermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />
          </div>

          {/* Insufficient Balance Alert (Matching user request with high-contrast text in light and dark mode) */}
          {isBalanceInsufficient && (
            <div className={cn(
              "p-3.5 rounded-xl border text-xs space-y-2 transition-colors",
              isDark
                ? "bg-red-500/15 border-red-500/35 text-red-200"
                : "bg-red-50 border-red-300 text-red-950 shadow-xs"
            )}>
              <div className="flex items-start gap-2.5">
                <AlertTriangle className={cn("w-4 h-4 shrink-0 mt-0.5", isDark ? "text-red-400" : "text-red-600")} />
                <div>
                  <p className={cn("font-bold tracking-tight text-xs", isDark ? "text-red-300" : "text-red-900")}>
                    Insufficient Account Balance
                  </p>
                  <p className={cn("text-[11px] mt-0.5 leading-relaxed", isDark ? "text-red-200/90" : "text-red-800")}>
                    Orders require sufficient balance to cover the accumulated monthly commitment of your active services plus this app.
                  </p>
                </div>
              </div>
              <div className={cn("pl-6.5 pt-2 flex items-center justify-between border-t", isDark ? "border-red-500/25" : "border-red-200")}>
                <span className={cn("text-[11px] font-semibold", isDark ? "text-red-200" : "text-red-900")}>
                  Shortfall: <strong className={cn(isDark ? "text-red-300 font-extrabold" : "text-red-700 font-extrabold")}>{formatRupiah(shortfall)}</strong>
                </span>
                <Link
                  href="/dashboard/topup"
                  className={cn(
                    "font-bold underline transition-colors text-xs inline-flex items-center gap-1",
                    isDark ? "text-red-300 hover:text-white" : "text-red-700 hover:text-red-950"
                  )}
                >
                  Top Up Balance →
                </Link>
              </div>
            </div>
          )}

          {/* Cluster Full / Capacity Alert */}
          {(isClusterFull || isPlanExceedsCapacity) && (
            <div className={cn(
              "rounded-xl p-3.5 mb-5 border text-xs space-y-1.5",
              isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800"
            )}>
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>{isClusterFull ? "Cluster at Full Capacity" : "Plan Exceeds Server Capacity"}</span>
              </div>
              <p className="text-[11px] leading-relaxed opacity-90">
                {clusterCapacity?.userMessage || "Server resources (8 Core CPU / 16 GB RAM / 60 GB Disk) are fully allocated. Please choose a smaller flavor or wait until resources are freed."}
              </p>
            </div>
          )}

          {/* Deploy Button (Matching Masdika Cyan Brand Theme & VPS Standard) */}
          <button
            type="button"
            onClick={handleDeploy}
            disabled={deploying || !termsAccepted || isBalanceInsufficient || isClusterFull || isPlanExceedsCapacity}
            className={cn(
              "w-full py-3.5 px-5 rounded-xl font-bold text-sm text-slate-950 transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]",
              "bg-cyan-400 hover:bg-cyan-300 shadow-cyan-400/25"
            )}
          >
            <Rocket className={cn("w-4 h-4", deploying && "animate-spin")} />
            <span>
              {deploying
                ? "Deploying App..."
                : isClusterFull
                  ? "Cluster at Full Capacity"
                  : isPlanExceedsCapacity
                    ? "Selected Plan Exceeds Capacity"
                    : "Deploy App"}
            </span>
          </button>

          {selectedApp.accessProtocol === "BOTH" ? (
            <div className="space-y-2 pt-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Web Dashboard with Automated Let&apos;s Encrypt SSL</span>
              </div>
              <div className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Direct High-Speed SSH Terminal Access</span>
              </div>
            </div>
          ) : selectedApp.accessProtocol === "SSH" ? (
            <div className="space-y-2 pt-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
              <div className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Direct High-Speed SSH Access</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Isolated Container Pod &amp; Persistent Runtime</span>
              </div>
            </div>
          ) : (
            <div className="space-y-2 pt-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Automated Let&apos;s Encrypt SSL on Ingress</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Dedicated Isolated Container Pod</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Animated Deployment Modal Overlay */}
      {deploying && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-3xl border p-6 sm:p-8 text-center space-y-6 shadow-2xl relative overflow-hidden animate-in fade-in zoom-in-95 duration-200",
              isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            {/* Icon Animation */}
            <div className="relative mx-auto w-20 h-20 flex items-center justify-center">
              <div
                className={cn(
                  "w-20 h-20 rounded-2xl border flex items-center justify-center relative",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="absolute inset-1.5 rounded-full border-2 border-cyan-400/15 border-t-cyan-400 animate-spin" />
                <Image
                  src={selectedApp.icon}
                  alt={selectedApp.name}
                  width={36}
                  height={36}
                  className="w-9 h-9 object-contain select-none pointer-events-none relative z-10"
                />
              </div>
            </div>

            <div>
              <h3 className={cn("text-lg font-extrabold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
                Deploying {selectedApp.name}
              </h3>
              <p className={cn("text-xs mt-1 break-words [word-break:normal]", isDark ? "text-zinc-400" : "text-slate-500")}>
                Please wait, allocating container pod and Kubernetes resources...
              </p>
            </div>

            {/* Multi-step progress pipeline */}
            <div className="space-y-3 text-left">
              <div className={cn("flex items-center gap-3 p-2.5 rounded-xl border text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200/80")}>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className={cn("break-words [word-break:normal]", isDark ? "text-zinc-200" : "text-slate-700")}>
                  Account authorization &amp; PAYG commitment allocation
                </span>
              </div>
              <div className={cn("flex items-center gap-3 p-2.5 rounded-xl border text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200/80")}>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className={cn("break-words [word-break:normal]", isDark ? "text-zinc-200" : "text-slate-700")}>
                  Cluster quota verification ({selectedPlan.cpuLabel} / {selectedPlan.ramLabel} / {selectedPlan.storageGb} GB SSD)
                </span>
              </div>
              <div className={cn("flex items-center gap-3 p-2.5 rounded-xl border text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200/80")}>
                <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                <span className="text-cyan-400 font-semibold break-words [word-break:normal]">
                  Scheduling Pod, NodePort &amp; Routing
                </span>
              </div>
              <div className={cn("flex items-center gap-3 p-2.5 rounded-xl border text-xs opacity-60", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200/80")}>
                <div className="w-4 h-4 rounded-full border border-dashed border-zinc-500 shrink-0" />
                <span className={cn("break-words [word-break:normal]", isDark ? "text-zinc-500" : "text-slate-400")}>
                  Redirecting to Application Console...
                </span>
              </div>
            </div>

            <div className="pt-2 text-[11px] text-zinc-500 flex items-center justify-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              <span>Do not close or refresh this page</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
