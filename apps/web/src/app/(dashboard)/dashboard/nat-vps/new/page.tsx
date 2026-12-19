"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Rocket, Server, Loader2, RefreshCw, AlertTriangle, HardDrive, Gauge, Cpu, Disc3 } from "lucide-react";
import { SiUbuntu, SiDebian, SiRockylinux, SiArchlinux, SiFedora, SiOpensuse, SiManjaro, SiRedhat } from "react-icons/si";
import { Select } from "@/components/ui/Select";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { toast } from "sonner";
import { ServiceVoucherInput, type AppliedServiceVoucher } from "@/components/checkout/ServiceVoucherInput";
import { ServiceTermsCheckbox } from "@/components/checkout/ServiceTermsCheckbox";

interface NatVpsPlan {
  code: string;
  name: string;
  description: string;
  cpuShares: number;
  memoryMb: number;
  storageGb: number;
  storageType: "HDD";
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

const EXTRA_HDD_PRICE_PER_GB_MO = 4000;
const EXTRA_BW_PRICE_PER_50MBPS_MO = 50000;

const DISTRO_META: Record<string, { label: string }> = {
  ubuntu: { label: "Ubuntu" },
  debian: { label: "Debian" },
  almalinux: { label: "AlmaLinux" },
  rockylinux: { label: "Rocky Linux" },
  centos: { label: "CentOS Stream" },
  fedora: { label: "Fedora" },
  linuxmint: { label: "Linux Mint" },
  alpine: { label: "Alpine Linux" },
  archlinux: { label: "Arch Linux" },
  manjaro: { label: "Manjaro Linux" },
  opensuse: { label: "openSUSE" },
  rhel: { label: "Red Hat (RHEL)" },
};

function renderDistroIcon(family: string, className = "w-6 h-6") {
  const f = (family || "").toLowerCase();
  if (f.includes("ubuntu")) return <SiUbuntu className={cn(className, "text-[#E95420]")} />;
  if (f.includes("debian")) return <SiDebian className={cn(className, "text-[#A81D33]")} />;
  if (f.includes("alma")) {
    return (
      <img
        referrerPolicy="no-referrer"
        src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/almalinux/almalinux-original.svg"
        alt="AlmaLinux"
        className={className}
        loading="lazy"
        decoding="async"
      />
    );
  }
  if (f.includes("rocky")) return <SiRockylinux className={cn(className, "text-[#10B981]")} />;
  if (f.includes("centos")) {
    return (
      <img
        referrerPolicy="no-referrer"
        src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/centos/centos-original.svg"
        alt="CentOS"
        className={className}
        loading="lazy"
        decoding="async"
      />
    );
  }
  if (f.includes("mint")) {
    return (
      <img
        referrerPolicy="no-referrer"
        src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/linuxmint/linuxmint-original.svg"
        alt="Linux Mint"
        className={className}
        loading="lazy"
        decoding="async"
      />
    );
  }
  if (f.includes("fedora")) return <SiFedora className={cn(className, "text-[#3B82F6]")} />;
  if (f.includes("arch")) return <SiArchlinux className={cn(className, "text-[#1793D1]")} />;
  if (f.includes("manjaro")) return <SiManjaro className={cn(className, "text-[#35BF5C]")} />;
  if (f.includes("opensuse") || f.includes("suse")) return <SiOpensuse className={cn(className, "text-[#73BA25]")} />;
  if (f.includes("rhel") || f.includes("redhat")) return <SiRedhat className={cn(className, "text-[#EE0000]")} />;
  if (f.includes("alpine")) {
    return (
      <img
        referrerPolicy="no-referrer"
        src="https://www.vectorlogo.zone/logos/alpinelinux/alpinelinux-icon.svg"
        alt="Alpine Linux"
        className={className}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return <Server className={cn(className, "text-cyan-400")} />;
}

export default function NewNatVpsPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [plans, setPlans] = useState<NatVpsPlan[]>([]);
  const [osTemplates, setOsTemplates] = useState<NatVpsOsTemplate[]>([]);
  const [userBalance, setUserBalance] = useState(0);
  const [servicesCommitment, setServicesCommitment] = useState(0);
  const [capacity, setCapacity] = useState<any>(null);
  const [serviceEnabled, setServiceEnabled] = useState(true);
  const [bandwidthOptions, setBandwidthOptions] = useState<number[]>([100, 150, 200, 250, 300]);

  const [name, setName] = useState("");
  const [selectedPlanCode, setSelectedPlanCode] = useState("NAT-1C512M");
  const [selectedOsId, setSelectedOsId] = useState("ubuntu-24.04");
  const [storageGb, setStorageGb] = useState(10);
  const [bandwidthMbps, setBandwidthMbps] = useState(100);

  useEffect(() => {
    const loadConfig = async () => {
      try {
        const res = await fetch("/api/user/nat-vps");
        const json = await res.json();
        if (json.success) {
          const loadedPlans: NatVpsPlan[] = json.data.plans || [];
          const cap = json.data.capacity || null;
          setPlans(loadedPlans);
          setOsTemplates(json.data.osTemplates || []);
          setUserBalance(Number(json.data.userBalance || 0));
          setServicesCommitment(Number(json.data.servicesCommitment || 0));
          setCapacity(cap);
          setServiceEnabled(json.data.serviceEnabled !== false);
          if (Array.isArray(json.data.bandwidthOptions) && json.data.bandwidthOptions.length > 0) {
            setBandwidthOptions(json.data.bandwidthOptions);
          }

          if (cap && loadedPlans.length > 0) {
            const remCpu = Math.max(0, Number(cap.maxCpu) - Number(cap.allocatedCpu));
            const remRam = Math.max(0, Number(cap.maxRamMb) - Number(cap.allocatedRamMb));
            const remDisk = Math.max(0, Number(cap.maxDiskGb) - Number(cap.allocatedDiskGb));
            const hasSlot = Number(cap.activeInstances) < Number(cap.maxInstances) && Number(cap.availablePorts) > 0;
            const firstFit = loadedPlans.find(
              (p) => hasSlot && p.cpuShares <= remCpu && p.memoryMb <= remRam && p.storageGb <= remDisk
            );
            if (firstFit) {
              setSelectedPlanCode(firstFit.code);
              setStorageGb(firstFit.storageGb);
            }
          }
        } else {
          toast.error(json.error || "Failed to load NAT VPS configuration");
        }
      } catch {
        toast.error("Failed to fetch NAT VPS configuration");
      } finally {
        setLoading(false);
      }
    };
    loadConfig();
  }, []);

  const [appliedVoucher, setAppliedVoucher] = useState<AppliedServiceVoucher | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);

  const remainingCpu = capacity ? Math.max(0, Number(capacity.maxCpu) - Number(capacity.allocatedCpu)) : Infinity;
  const remainingRamMb = capacity ? Math.max(0, Number(capacity.maxRamMb) - Number(capacity.allocatedRamMb)) : Infinity;
  const remainingDiskGb = capacity ? Math.max(0, Number(capacity.maxDiskGb) - Number(capacity.allocatedDiskGb)) : Infinity;

  const selectedPlan = plans.find((p) => p.code === selectedPlanCode) || plans[0];
  const selectedOs = osTemplates.find((o) => o.id === selectedOsId) || osTemplates[0];
  const baseStorage = selectedPlan?.storageGb || 10;
  const maxStorageSlider = capacity
    ? Math.max(baseStorage, Math.floor(remainingDiskGb))
    : Math.max(baseStorage, 100);
  const effectiveStorageGb = Math.min(maxStorageSlider, Math.max(baseStorage, storageGb));
  const extraStorageGb = Math.max(0, effectiveStorageGb - baseStorage);
  const extraStorageCost = extraStorageGb * EXTRA_HDD_PRICE_PER_GB_MO;
  const effectiveBandwidth = Math.max(100, bandwidthMbps);
  const extraBandwidthSteps = Math.max(0, Math.round((effectiveBandwidth - 100) / 50));
  const extraBandwidthCost = extraBandwidthSteps * EXTRA_BW_PRICE_PER_50MBPS_MO;
  const totalMonthly = (selectedPlan?.monthlyPrice || 10000) + extraStorageCost + extraBandwidthCost;
  const estimatedHourly = Math.max(14, Math.ceil(totalMonthly / 720));
  const effectiveMonthlyTotal = appliedVoucher ? appliedVoucher.discountedMonthlyPrice : totalMonthly;
  const effectiveHourlyRate = appliedVoucher ? appliedVoucher.discountedHourlyRate : estimatedHourly;
  const totalRequiredBalance = servicesCommitment + effectiveMonthlyTotal;
  const hasSufficientBalance = userBalance >= totalRequiredBalance;

  const hasClusterSlot = capacity ? Number(capacity.activeInstances) < Number(capacity.maxInstances) && Number(capacity.availablePorts) > 0 : true;
  const canFitPlan = (p: NatVpsPlan) =>
    hasClusterSlot && p.cpuShares <= remainingCpu && p.memoryMb <= remainingRamMb && p.storageGb <= remainingDiskGb;
  const selectedPlanFits = selectedPlan ? canFitPlan(selectedPlan) : true;
  const storageFits = effectiveStorageGb <= remainingDiskGb;
  const canDeployCapacity = selectedPlanFits && storageFits;

  const handleSelectPlan = (plan: NatVpsPlan) => {
    if (!canFitPlan(plan)) return;
    setSelectedPlanCode(plan.code);
    if (storageGb < plan.storageGb) {
      setStorageGb(plan.storageGb);
    }
  };

  const handleDeploy = async () => {
    if (!canDeployCapacity) {
      toast.error("Cluster capacity is full for the selected specification.");
      return;
    }
    if (!name.trim()) {
      toast.error("Please enter an instance hostname");
      return;
    }
    if (!termsAccepted) {
      toast.error("Please agree to the Terms of Service and Privacy Policy.");
      return;
    }
    if (!hasSufficientBalance) {
      toast.error("Insufficient balance for monthly commitment. Please top up first.");
      return;
    }

    setSubmitting(true);
    const toastId = toast.loading("Provisioning NAT VPS container...");
    try {
      const res = await fetch("/api/user/nat-vps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          planCode: selectedPlanCode,
          osTemplate: selectedOsId,
          storageGb: effectiveStorageGb,
          bandwidthMbps: effectiveBandwidth,
          billingMode: "PAYG",
          voucherCode: appliedVoucher?.code || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to deploy NAT VPS", { id: toastId });
        return;
      }
      toast.success("NAT VPS deployed successfully!", { id: toastId });
      if (json.data?.id) {
        router.push(`/dashboard/nat-vps/${json.data.id}`);
      } else {
        router.push("/dashboard/nat-vps");
      }
    } catch {
      toast.error("Deployment request failed", { id: toastId });
    } finally {
      setSubmitting(false);
    }
  };

  const panelClass = cn(
    "rounded-2xl border p-6 shadow-2xs",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
  );

  if (loading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center gap-3">
        <RefreshCw className="w-8 h-8 text-cyan-400 animate-[spin_1.6s_linear_infinite]" />
        <p className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
          Loading NAT VPS configurator...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16 max-w-full">
      {/* Back Navigation */}
      <div>
        <Link
          href="/dashboard/nat-vps"
          className={cn(
            "inline-flex items-center gap-2 text-xs sm:text-xs font-medium px-3.5 py-2 rounded-md transition-all border w-fit",
            isDark
              ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
              : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
          Back to NAT VPS
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-col gap-2">
        <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
          Deploy Container NAT VPS
        </h1>
        <p className={cn("text-xs sm:text-sm font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
          Configure your Linux container flavor, persistent HDD storage, and OS image on Sidoarjo (ID-SDA).
        </p>
      </div>

      {/* 2-Column Configurator Grid (Consistent with Managed DB & App) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Selectors */}
        <div className="lg:col-span-8 space-y-6">
          {/* Instance Hostname */}
          <div className={panelClass}>
            <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Server className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Instance Details</span>
            </h2>
            <p className={cn("text-xs mt-0.5 mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              Choose a unique hostname identifier for your container VPS.
            </p>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. my-nat-server"
              className={cn(
                "w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:border-cyan-500 transition-colors",
                isDark ? "bg-[#050507] border-white/[0.1] text-white placeholder-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
              )}
            />
          </div>

          {/* Select Flavor Table */}
          <div className={panelClass}>
            <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Select Flavor</span>
            </h2>
            <p className={cn("text-xs mt-0.5 mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              Reserved vCPU &amp; RAM for this container instance. Additional HDD storage can be adjusted below.
            </p>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left border-collapse">
                <thead>
                  <tr className={cn("border-b text-[10px] font-bold uppercase tracking-wider whitespace-nowrap", isDark ? "border-white/[0.08] text-zinc-500" : "border-slate-200 text-slate-500")}>
                    <th className="py-2.5 px-3 w-10"></th>
                    <th className="py-2.5 px-3">Flavor</th>
                    <th className="py-2.5 px-3">vCPU</th>
                    <th className="py-2.5 px-3">RAM</th>
                    <th className="py-2.5 px-3">Base HDD</th>
                    <th className="py-2.5 px-3 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {plans.map((p) => {
                    const fits = canFitPlan(p);
                    const active = selectedPlanCode === p.code && fits;
                    return (
                      <tr
                        key={p.code}
                        onClick={() => handleSelectPlan(p)}
                        className={cn(
                          "transition-colors whitespace-nowrap",
                          !fits
                            ? "opacity-45 cursor-not-allowed"
                            : active
                            ? isDark ? "bg-cyan-500/10 cursor-pointer" : "bg-cyan-50 cursor-pointer"
                            : isDark ? "hover:bg-white/[0.03] cursor-pointer" : "hover:bg-slate-50 cursor-pointer"
                        )}
                      >
                        <td className="py-3.5 px-3">
                          <span
                            className={cn(
                              "w-4 h-4 rounded-full border flex items-center justify-center",
                              active ? "border-cyan-400" : "border-zinc-600"
                            )}
                          >
                            {active && <span className="w-2 h-2 rounded-full bg-cyan-400" />}
                          </span>
                        </td>
                        <td className={cn("py-3.5 px-3 font-bold whitespace-nowrap", isDark ? "text-white" : "text-slate-900")}>
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <Server className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span>{p.name}</span>
                            {!fits && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                Full Capacity
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className={cn("px-2 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap inline-block", isDark ? "bg-white/[0.04] border-white/[0.08] text-zinc-200" : "bg-slate-100 border-slate-200 text-slate-700")}>
                            {p.cpuShares} vCPU
                          </span>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className={cn("px-2 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap inline-block", isDark ? "bg-white/[0.04] border-white/[0.08] text-zinc-200" : "bg-slate-100 border-slate-200 text-slate-700")}>
                            {p.memoryMb >= 1024 ? `${p.memoryMb / 1024} GB` : `${p.memoryMb} MB`}
                          </span>
                        </td>
                        <td className={cn("py-3.5 px-3 font-medium whitespace-nowrap", isDark ? "text-zinc-300" : "text-slate-700")}>
                          {p.storageGb} GB HDD
                        </td>
                        <td className={cn("py-3.5 px-3 text-right font-bold whitespace-nowrap", active ? "text-cyan-400" : isDark ? "text-white" : "text-slate-900")}>
                          {formatRupiah(p.monthlyPrice)}/mo
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Storage Size Slider */}
          <div className={panelClass}>
            <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <HardDrive className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Storage Size (HDD)</span>
            </h2>
            <p className={cn("text-xs mt-0.5 mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              Freely adjustable persistent HDD storage (+{formatRupiah(EXTRA_HDD_PRICE_PER_GB_MO)}/GB/mo above base flavor disk).
            </p>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className={cn("font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                Storage: <span className="text-cyan-400 font-bold text-sm">{effectiveStorageGb} GB HDD</span>
              </span>
              <span className={cn("text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                Max: {maxStorageSlider} GB (Host Free: {capacity ? `${Math.floor(remainingDiskGb)} GB` : "Dynamic"})
              </span>
            </div>
            <input
              type="range"
              min={baseStorage}
              max={maxStorageSlider}
              step={5}
              value={effectiveStorageGb}
              onChange={(e) => setStorageGb(Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          {/* Bandwidth Limit Selector (100 Mbps Free + 50 Mbps steps) */}
          <div className={panelClass}>
            <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Gauge className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Network Bandwidth Limit</span>
            </h2>
            <p className={cn("text-xs mt-0.5 mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              100 Mbps is included free with every plan. Upgrade in 50 Mbps increments (+{formatRupiah(EXTRA_BW_PRICE_PER_50MBPS_MO)}/50 Mbps/mo), enforced via Kubernetes CNI shaping.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
              {bandwidthOptions.map((bw) => {
                const active = effectiveBandwidth === bw;
                const extraCost = Math.max(0, (bw - 100) / 50) * EXTRA_BW_PRICE_PER_50MBPS_MO;
                return (
                  <button
                    key={bw}
                    type="button"
                    onClick={() => setBandwidthMbps(bw)}
                    className={cn(
                      "p-3 rounded-xl border text-left transition-all cursor-pointer",
                      active
                        ? "border-cyan-400 bg-cyan-500/10"
                        : isDark ? "border-white/[0.08] bg-white/[0.02] hover:border-white/20" : "border-slate-200 bg-slate-50 hover:border-slate-300"
                    )}
                  >
                    <div className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                      {bw} Mbps
                    </div>
                    <div className={cn("text-[11px] font-semibold mt-0.5", extraCost === 0 ? "text-emerald-400" : "text-cyan-400")}>
                      {extraCost === 0 ? "Included Free" : `+${formatRupiah(extraCost)}/mo`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* OS Template (Grouped by Distro with Version Dropdown) */}
          <div className={panelClass}>
            <h2 className={cn("text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Disc3 className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Operating System Template</span>
            </h2>
            <p className={cn("text-xs mt-0.5 mb-4", isDark ? "text-zinc-400" : "text-slate-500")}>
              Select a Linux distribution and pick the exact version from the dropdown.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(
                osTemplates.reduce((acc: Record<string, NatVpsOsTemplate[]>, os) => {
                  const key = os.family || "linux";
                  if (!acc[key]) acc[key] = [];
                  acc[key].push(os);
                  return acc;
                }, {})
              ).map(([family, versions]) => {
                const isGroupActive = versions.some((v) => v.id === selectedOsId);
                const currentInGroup = versions.find((v) => v.id === selectedOsId) || versions[0];
                return (
                  <div
                    key={family}
                    onClick={() => setSelectedOsId(currentInGroup.id)}
                    className={cn(
                      "p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-3",
                      isGroupActive
                        ? "border-cyan-400 bg-cyan-500/10"
                        : isDark
                        ? "border-white/[0.08] bg-white/[0.02] hover:border-white/20"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300"
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={cn("w-9 h-9 rounded-lg border flex items-center justify-center shrink-0", isDark ? "bg-black/40 border-white/[0.08]" : "bg-white border-slate-200")}>
                        {renderDistroIcon(family, "w-5 h-5")}
                      </div>
                      <div className="min-w-0">
                        <div className={cn("text-xs font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                          {DISTRO_META[family]?.label || family}
                        </div>
                        <div className={cn("text-[10px] truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                          {versions.length} {versions.length > 1 ? "versions" : "version"}
                        </div>
                      </div>
                    </div>

                    <div onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={currentInGroup.id}
                        onChange={(val) => setSelectedOsId(String(val))}
                        options={versions.map((ver) => ({
                          value: ver.id,
                          label: ver.label,
                        }))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Sticky Summary & Commitment Card */}
        <div className="lg:col-span-4 lg:sticky lg:top-6">
          <div className={cn(panelClass, "space-y-4")}>
            <div className="space-y-3 pb-4 border-b border-white/[0.08]">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">OS &amp; VERSION</span>
                <div className="flex items-center gap-2 mt-1">
                  {renderDistroIcon(selectedOs?.family || "ubuntu", "w-5 h-5")}
                  <p className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                    {selectedOs?.label || "Ubuntu 24.04 LTS"}
                  </p>
                </div>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">FLAVOR</span>
                <p className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                  {selectedPlan?.cpuShares || 1} vCPU / {selectedPlan && selectedPlan.memoryMb >= 1024 ? `${selectedPlan.memoryMb / 1024} GB RAM` : `${selectedPlan?.memoryMb || 512} MB RAM`}
                </p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">STORAGE SIZE</span>
                <p className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                  {effectiveStorageGb} GB HDD
                </p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">BANDWIDTH</span>
                <p className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                  {effectiveBandwidth} Mbps (Ingress/Egress)
                </p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">REGION</span>
                <p className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                  Sidoarjo (ID-SDA)
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs pb-4 border-b border-white/[0.08]">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">
                  Flavor ({selectedPlan?.cpuShares || 1} vCPU / {selectedPlan && selectedPlan.memoryMb >= 1024 ? `${selectedPlan.memoryMb / 1024} GB` : `${selectedPlan?.memoryMb || 512} MB`})
                </span>
                <span className={cn("font-semibold", isDark ? "text-white" : "text-slate-900")}>
                  {formatRupiah(selectedPlan?.monthlyPrice || 10000)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">
                  Extra Storage ({extraStorageGb} GB × {formatRupiah(EXTRA_HDD_PRICE_PER_GB_MO)})
                </span>
                <span className={cn("font-semibold", isDark ? "text-white" : "text-slate-900")}>
                  {formatRupiah(extraStorageCost)}
                </span>
              </div>
              {extraBandwidthCost > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">
                    Extra Bandwidth (+{effectiveBandwidth - 100} Mbps)
                  </span>
                  <span className={cn("font-semibold", isDark ? "text-white" : "text-slate-900")}>
                    {formatRupiah(extraBandwidthCost)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-baseline justify-between pb-4 border-b border-white/[0.08]">
              <span className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>Total</span>
              <div className="text-right">
                {appliedVoucher && effectiveMonthlyTotal !== totalMonthly && (
                  <div className={cn("text-xs line-through opacity-70", isDark ? "text-zinc-500" : "text-slate-400")}>
                    {formatRupiah(totalMonthly)}/month
                  </div>
                )}
                <div className="text-xl font-extrabold text-cyan-400">
                  {formatRupiah(effectiveMonthlyTotal)}/month
                </div>
                <div className="text-[11px] text-zinc-500">
                  ~{formatRupiah(effectiveHourlyRate)} / hr (PAYG)
                </div>
              </div>
            </div>

            <ServiceVoucherInput
              serviceType="NAT_VPS"
              planName={selectedPlan?.code}
              baseMonthlyPrice={totalMonthly}
              baseHourlyRate={estimatedHourly}
              appliedVoucher={appliedVoucher}
              onApply={setAppliedVoucher}
              onRemove={() => setAppliedVoucher(null)}
            />

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Account Balance:</span>
                <span className="font-bold text-emerald-400">{formatRupiah(userBalance)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Active Services Commitment:</span>
                <span className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-700")}>
                  {formatRupiah(servicesCommitment)}/mo
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">New NAT VPS Estimate:</span>
                <span className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-700")}>
                  {formatRupiah(totalMonthly)}/mo
                </span>
              </div>
              {appliedVoucher && appliedVoucher.discountMonthly > 0 && (
                <div className="flex items-center justify-between text-emerald-400 font-semibold">
                  <span>Promo Discount ({appliedVoucher.code}):</span>
                  <span>- {formatRupiah(appliedVoucher.discountMonthly)}/mo</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06]">
                <span className={cn("font-bold", isDark ? "text-white" : "text-slate-900")}>Total Required Balance:</span>
                <span className="font-bold text-cyan-400">{formatRupiah(totalRequiredBalance)}</span>
              </div>
            </div>

            {!serviceEnabled && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  NAT VPS provisioning is currently disabled by administrator.
                </span>
              </div>
            )}

            {!canDeployCapacity && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>
                  Cluster capacity is full for this specification. Please choose a smaller flavor/storage or contact support.
                </span>
              </div>
            )}

            {!hasSufficientBalance && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>
                  Insufficient balance to cover monthly commitment. Please{" "}
                  <Link href="/dashboard/billing" className="underline font-bold text-amber-300">
                    Top Up Balance
                  </Link>{" "}
                  first.
                </span>
              </div>
            )}

            <ServiceTermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />

            <button
              type="button"
              onClick={handleDeploy}
              disabled={submitting || !termsAccepted || !serviceEnabled || !hasSufficientBalance || !canDeployCapacity}
              className="w-full h-11 rounded-md bg-cyan-400 hover:bg-cyan-300 active:scale-[0.99] text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
              <span>
                {submitting ? "Deploying NAT VPS..." : !serviceEnabled ? "Service Temporarily Disabled" : !canDeployCapacity ? "Cluster Capacity Full" : "Create NAT VPS"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
