"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Globe,
  HardDrive,
  Mail,
  MapPin,
  RefreshCw,
  Rocket,
  Send,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { toast } from "sonner";
import { ServiceVoucherInput, type AppliedServiceVoucher } from "@/components/checkout/ServiceVoucherInput";
import { ServiceTermsCheckbox } from "@/components/checkout/ServiceTermsCheckbox";

interface EmailClusterCapacity {
  available: boolean;
  totalPoolGb: number;
  allocatedGb: number;
  freeGb: number;
  reason?: string;
}

function NewEmailServiceContent() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const router = useRouter();
  const searchParams = useSearchParams();
  const planParam = searchParams.get("plan");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [plans, setPlans] = useState<any[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [accountBalance, setAccountBalance] = useState(0);
  const [activeCommitment, setActiveCommitment] = useState(0);
  const [capacity, setCapacity] = useState<EmailClusterCapacity | null>(null);
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedServiceVoucher | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch("/api/user/email", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/user/billing", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/user/email/capacity", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ])
      .then(([emailJson, billingJson, capJson]) => {
        const capData: EmailClusterCapacity | null = capJson?.data || null;
        if (capData) setCapacity(capData);

        const fitsCapacity = (plan: any) => {
          if (!capData) return true;
          const reqGb = plan.storageMb ? Number(plan.storageMb) / 1024 : Number(plan.storageGb || 1);
          return capData.available && capData.freeGb >= reqGb;
        };

        if (emailJson.success) {
          setEnabled(emailJson.enabled !== false);
          if (Array.isArray(emailJson.plans)) {
            setPlans(emailJson.plans);
            const matchedPlan = planParam
              ? emailJson.plans.find((p: any) => p.name.toLowerCase() === planParam.toLowerCase())
              : null;
            const pop =
              matchedPlan ||
              emailJson.plans.find((p: any) => p.isPopular && fitsCapacity(p)) ||
              emailJson.plans.find((p: any) => fitsCapacity(p)) ||
              emailJson.plans.find((p: any) => p.isPopular) ||
              emailJson.plans[0];
            if (pop) setSelectedPlanId(pop.id);
          }
        }
        if (billingJson.success && billingJson.data) {
          setAccountBalance(Number(billingJson.data.balance || 0));
          setActiveCommitment(Number(billingJson.data.activeMonthlyCommitment || 0));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || null;
  const selectedRequiredGb = selectedPlan
    ? selectedPlan.storageMb
      ? Number(selectedPlan.storageMb) / 1024
      : Number(selectedPlan.storageGb || 1)
    : 0;
  const isSelectedPlanFull = Boolean(
    capacity && (!capacity.available || (selectedPlan && capacity.freeGb < selectedRequiredGb))
  );
  const newServiceEstimate = selectedPlan ? selectedPlan.monthlyPrice : 0;
  const newServiceHourly = selectedPlan ? (selectedPlan.hourlyRate || Math.max(1, Math.ceil(newServiceEstimate / 720))) : 0;
  const effectiveServiceEstimate = appliedVoucher ? appliedVoucher.discountedMonthlyPrice : newServiceEstimate;
  const totalRequiredBalance = activeCommitment + effectiveServiceEstimate;
  const shortfall = Math.max(0, totalRequiredBalance - accountBalance);
  const hasInsufficientBalance = shortfall > 0;

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlanId || !enabled) return;
    if (!name.trim()) {
      toast.error("Please enter a service name.");
      return;
    }
    if (!termsAccepted) {
      toast.error("Please agree to the Terms of Service and Privacy Policy.");
      return;
    }

    setSubmitting(true);
    const toastId = toast.loading("Provisioning Email & SMTP Relay service...");
    try {
      const res = await fetch("/api/user/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          planId: selectedPlanId,
          billingMode: "PAYG",
          voucherCode: appliedVoucher?.code || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to deploy Email & SMTP service.", { id: toastId });
        return;
      }
      toast.success("Email & SMTP Relay deployed!", { id: toastId });
      router.push(`/dashboard/email/${json.data.id}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to deploy service.", { id: toastId });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
      </div>
    );
  }

  return (
    <form onSubmit={handleDeploy} className="space-y-6 w-full">
      {/* Top Bar matching Deploy Managed Application */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <Link
            href="/dashboard/email"
            className={cn(
              "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-xl transition-all border w-fit cursor-pointer",
              isDark
                ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
                : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
            )}
          >
            <ChevronLeft className="w-4 h-4" />
            Back to Email &amp; SMTP
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn("text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Deploy Email &amp; SMTP Relay
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              Dedicated SMTP &amp; Webmail
            </span>
          </div>
          <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
            Deploy transactional SMTP relay &amp; IMAP mailboxes on Masdika Cloud high-deliverability infrastructure.
          </p>
        </div>

        <div className={cn("px-3.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-2 self-start", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-300" : "bg-white border-slate-200 text-slate-700")}>
          <span className={cn("w-2 h-2 rounded-full", capacity && !capacity.available ? "bg-red-400" : "bg-emerald-400 animate-pulse")} />
          <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>Region: <strong className={isDark ? "text-white" : "text-slate-900"}>Sidoarjo (ID-SDA)</strong></span>
        </div>
      </div>

      {!enabled && (
        <div className={cn("p-4 rounded-2xl border flex items-center gap-3 text-xs", isDark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Email &amp; SMTP Relay provisioning is currently disabled by Administrator.</span>
        </div>
      )}

      {enabled && capacity && !capacity.available && (
        <div className={cn("p-4 rounded-2xl border flex items-center gap-3 text-xs", isDark ? "bg-red-500/10 border-red-500/30 text-red-300" : "bg-red-50 border-red-200 text-red-800")}>
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          <div>
            <p className="font-bold">Mail Server Capacity Full</p>
            <p className="text-[11px] opacity-90 mt-0.5">
              {capacity.reason || `All mail storage pool (${capacity.allocatedGb} / ${capacity.totalPoolGb} GB) is currently allocated. New deployments are temporarily unavailable.`}
            </p>
          </div>
        </div>
      )}

      {/* 2-Column Layout matching Object Storage & Managed Applications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Plan List + Configuration */}
        <div className="lg:col-span-8 space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>1. Select Mail Plan</span>
              </h2>
              <span className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                {plans.length} Official Tiers (500 MB - 100 GB)
              </span>
            </div>

            <div className="space-y-2.5">
              {plans.map((plan) => {
                const active = selectedPlanId === plan.id;
                const storageLabel = plan.storage || `${plan.storageGb} GB`;
                const requiredGb = plan.storageMb ? Number(plan.storageMb) / 1024 : Number(plan.storageGb || 1);
                const isPlanFull = Boolean(capacity && (!capacity.available || capacity.freeGb < requiredGb));
                return (
                  <button
                    key={plan.id}
                    type="button"
                    disabled={isPlanFull}
                    onClick={() => {
                      if (!isPlanFull) setSelectedPlanId(plan.id);
                    }}
                    className={cn(
                      "w-full text-left p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4",
                      isPlanFull
                        ? isDark
                          ? "bg-[#09090b]/60 border-white/[0.05] opacity-60 cursor-not-allowed"
                          : "bg-slate-50 border-slate-200/70 opacity-60 cursor-not-allowed"
                        : active
                        ? isDark
                          ? "bg-cyan-500/[0.06] border-cyan-500/60 shadow-[0_0_0_1px_rgba(6,182,212,0.2)] cursor-pointer"
                          : "bg-cyan-50/70 border-cyan-500 shadow-2xs cursor-pointer"
                        : isDark
                        ? "bg-[#09090b] border-white/[0.08] hover:border-white/20 cursor-pointer"
                        : "bg-white border-slate-200/90 hover:border-cyan-300 shadow-2xs cursor-pointer"
                    )}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={cn(
                          "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors",
                          active
                            ? isDark
                              ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400"
                              : "bg-cyan-100 border-cyan-300 text-cyan-700"
                            : isDark
                            ? "bg-white/[0.04] border-white/[0.08] text-zinc-400"
                            : "bg-slate-50 border-slate-200 text-slate-500"
                        )}
                      >
                        <Mail className="w-5 h-5" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                            {plan.name}
                          </span>
                          <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-md border", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
                            {storageLabel}
                          </span>
                          {plan.isPopular && (
                            <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full border", isDark ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                              Popular
                            </span>
                          )}
                        </div>
                        {plan.description && (
                          <p className={cn("text-xs mt-0.5 line-clamp-2 sm:line-clamp-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                            {plan.description}
                          </p>
                        )}
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-3 gap-y-1.5 mt-2.5 text-xs">
                          <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", isDark ? "text-zinc-300" : "text-slate-700")}>
                            <HardDrive className={cn("w-3.5 h-3.5 shrink-0", isDark ? "text-cyan-400" : "text-cyan-600")} />
                            {storageLabel} SSD
                          </span>
                          <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", isDark ? "text-zinc-300" : "text-slate-700")}>
                            <Globe className={cn("w-3.5 h-3.5 shrink-0", isDark ? "text-cyan-400" : "text-cyan-600")} />
                            {plan.maxDomains} {plan.maxDomains === 1 ? "Domain" : "Domains"}
                          </span>
                          <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", isDark ? "text-zinc-300" : "text-slate-700")}>
                            <Users className={cn("w-3.5 h-3.5 shrink-0", isDark ? "text-cyan-400" : "text-cyan-600")} />
                            {plan.maxMailboxes} Mailboxes
                          </span>
                          <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", isDark ? "text-zinc-300" : "text-slate-700")}>
                            <Send className={cn("w-3.5 h-3.5 shrink-0", isDark ? "text-cyan-400" : "text-cyan-600")} />
                            {Number(plan.dailySendLimit || 500).toLocaleString("id-ID")}/day
                          </span>
                          <span className={cn("hidden sm:inline font-bold whitespace-nowrap", isDark ? "text-white" : "text-slate-900")}>
                            • {formatRupiah(plan.monthlyPrice)}/month
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className={cn("flex items-center justify-between sm:justify-end gap-3 shrink-0 w-full sm:w-auto pt-3 sm:pt-0 border-t sm:border-0", isDark ? "border-white/[0.06]" : "border-slate-100")}>
                      <div className="flex sm:hidden items-baseline gap-1">
                        <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                          {formatRupiah(plan.monthlyPrice)}
                        </span>
                        <span className={cn("text-[10px] font-normal", isDark ? "text-zinc-400" : "text-slate-500")}>/month</span>
                      </div>
                      <div className="flex items-center gap-3 ml-auto">
                        {isPlanFull ? (
                          <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border", isDark ? "bg-red-500/10 border-red-500/25 text-red-400" : "bg-red-50 border-red-200 text-red-700")}>
                            <span className={cn("w-1.5 h-1.5 rounded-full", isDark ? "bg-red-400" : "bg-red-600")} />
                            Full Capacity
                          </span>
                        ) : (
                          <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border", isDark ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border-emerald-200 text-emerald-700")}>
                            <span className={cn("w-1.5 h-1.5 rounded-full", isDark ? "bg-emerald-400" : "bg-emerald-600")} />
                            Available
                          </span>
                        )}
                        <div
                          className={cn(
                            "w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all",
                            active && !isPlanFull
                              ? "border-cyan-400 bg-cyan-400 text-slate-950"
                              : isDark
                              ? "border-zinc-600"
                              : "border-slate-300"
                          )}
                        >
                          {active && !isPlanFull && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Configuration */}
          <div className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
            <h2 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Settings2 className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>2. Configuration</span>
            </h2>
            <div>
              <label className={cn("block text-xs font-bold mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                Service Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Masdika Production Mail"
                required
                className={cn(
                  "w-full rounded-xl px-4 py-2.5 text-xs sm:text-sm border focus:outline-none focus:border-cyan-500",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder-zinc-600" : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                )}
              />
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Used to identify this SMTP relay &amp; webmail instance in your dashboard and invoices.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Sticky Deployment Summary matching Object Storage & Managed Applications */}
        <div className="lg:col-span-4 lg:sticky lg:top-6 space-y-4">
          <div className={cn("p-6 rounded-2xl border space-y-6 transition-all", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
            <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>Deployment Summary</h3>

            <div className="space-y-4 text-xs">
              <div>
                <div className={cn("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>MAIL PLAN</div>
                <div className={cn("font-bold text-sm flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                  <Mail className={cn("w-4 h-4", isDark ? "text-cyan-400" : "text-cyan-600")} />
                  {selectedPlan?.name || "Select Plan"}
                </div>
              </div>
              <div>
                <div className={cn("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>SERVICE NAME</div>
                <div className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>{name.trim() || "-"}</div>
              </div>
              <div>
                <div className={cn("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>QUOTAS &amp; ACCESS</div>
                <div className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                  {selectedPlan ? `${selectedPlan.storage || `${selectedPlan.storageGb} GB`} • ${selectedPlan.maxDomains} Domains • ${selectedPlan.maxMailboxes} Mailboxes` : "-"}
                </div>
              </div>

              <div className={cn("pt-4 border-t space-y-2", isDark ? "border-white/[0.08]" : "border-slate-100")}>
                <div className="flex items-center justify-between">
                  <span className={cn("text-sm font-bold", isDark ? "text-zinc-400" : "text-slate-500")}>Estimated Cost</span>
                  <span className="text-xl sm:text-2xl font-black text-cyan-400 font-mono tracking-tight">
                    {formatRupiah(newServiceEstimate)}/month
                  </span>
                </div>
                {selectedPlan && (
                  <p className={cn("text-[11px]", isDark ? "text-zinc-500" : "text-slate-400")}>
                    Billed hourly · ~{formatRupiah(selectedPlan.hourlyRate)}/hr (PAYG)
                  </p>
                )}
              </div>

              <div className={cn("pt-3 border-t space-y-2", isDark ? "border-white/[0.08]" : "border-slate-100")}>
                <ServiceVoucherInput
                  serviceType="EMAIL_SMTP"
                  planName={selectedPlan?.name}
                  baseMonthlyPrice={newServiceEstimate}
                  baseHourlyRate={newServiceHourly}
                  appliedVoucher={appliedVoucher}
                  onApply={setAppliedVoucher}
                  onRemove={() => setAppliedVoucher(null)}
                />

                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className={isDark ? "text-zinc-400" : "text-slate-600"}>Account Balance:</span>
                    <span className={cn("font-bold font-mono", hasInsufficientBalance ? "text-rose-400" : "text-emerald-400")}>{formatRupiah(accountBalance)}</span>
                  </div>
                  {activeCommitment > 0 && (
                    <div className={cn("flex justify-between text-[11px]", isDark ? "text-zinc-400" : "text-slate-600")}>
                      <span>Active Services Commitment:</span>
                      <span className={cn("font-mono font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>{formatRupiah(activeCommitment)}/mo</span>
                    </div>
                  )}
                  <div className={cn("flex justify-between text-[11px]", isDark ? "text-zinc-400" : "text-slate-600")}>
                    <span>New Mail Estimate:</span>
                    <span className={cn("font-mono font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>{formatRupiah(newServiceEstimate)}/mo</span>
                  </div>
                  {appliedVoucher && appliedVoucher.discountMonthly > 0 && (
                    <div className="flex justify-between text-[11px] text-emerald-400 font-semibold">
                      <span>Promo Discount ({appliedVoucher.code}):</span>
                      <span className="font-mono">- {formatRupiah(appliedVoucher.discountMonthly)}/mo</span>
                    </div>
                  )}
                  <div className={cn("flex justify-between text-xs pt-1.5 border-t font-semibold", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                    <span className={isDark ? "text-zinc-300" : "text-slate-700"}>Total Required Balance:</span>
                    <span className={cn("font-mono font-bold", hasInsufficientBalance ? "text-rose-400" : "text-cyan-400")}>{formatRupiah(totalRequiredBalance)}</span>
                  </div>
                </div>
              </div>
            </div>

            {hasInsufficientBalance && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs space-y-2">
                <div className="font-bold flex items-center gap-1.5 text-rose-400">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Insufficient Account Balance
                </div>
                <p className="text-[11px] leading-relaxed text-rose-300/90">
                  Orders require sufficient balance to cover the accumulated monthly commitment of your active services plus this mail service.
                </p>
                <div className="flex items-center justify-between pt-1">
                  <span className="font-bold text-rose-400">Shortfall: {formatRupiah(shortfall)}</span>
                  <Link href="/dashboard/billing" className="font-bold text-rose-300 underline hover:text-white">
                    Top Up Balance →
                  </Link>
                </div>
              </div>
            )}

            {isSelectedPlanFull && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-red-400">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Full Capacity
                </div>
                <p className="text-[11px] leading-relaxed text-red-300/90">
                  {capacity?.reason || "Selected mail plan exceeds remaining server storage capacity. Please choose a smaller plan or try again later."}
                </p>
              </div>
            )}

            <ServiceTermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />

            <button
              type="submit"
              disabled={submitting || !termsAccepted || !selectedPlanId || !enabled || hasInsufficientBalance || isSelectedPlanFull}
              className="w-full py-3 rounded-xl font-bold text-sm bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all shadow-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <Rocket className="w-4 h-4" />
              {submitting ? "Deploying..." : isSelectedPlanFull ? "Full Capacity" : "Deploy Mail Service"}
            </button>

            <p className={cn("text-[11px] flex items-center justify-center gap-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Automated Let&apos;s Encrypt TLS &amp; 2048-bit DKIM
            </p>
          </div>
        </div>
      </div>
    </form>
  );
}

export default function NewEmailServicePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[50vh] flex items-center justify-center">
          <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
        </div>
      }
    >
      <NewEmailServiceContent />
    </Suspense>
  );
}
