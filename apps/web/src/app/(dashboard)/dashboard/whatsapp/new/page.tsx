"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Loader2, Rocket, ShieldCheck, Smartphone, Terminal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import { WA_GATEWAY_PLANS } from "@/lib/wa-plans";
import { formatRupiah } from "@/lib/billing";
import { toast } from "sonner";

export default function NewWhatsAppGatewayPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const router = useRouter();
  const [name, setName] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState(WA_GATEWAY_PLANS[0].id);
  const [billingMode, setBillingMode] = useState<"PAYG" | "MONTHLY">("PAYG");
  const [submitting, setSubmitting] = useState(false);

  const [accountBalance, setAccountBalance] = useState<number>(0);
  const [activeCommitment, setActiveCommitment] = useState<number>(0);
  const [gatewayReady, setGatewayReady] = useState<boolean>(true);

  useEffect(() => {
    fetch("/api/user/whatsapp", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success) {
          setAccountBalance(Number(json.balance || 0));
          setActiveCommitment(Number(json.activeCommitment || 0));
          setGatewayReady(Boolean(json.gatewayReady));
        }
      })
      .catch(() => {});
  }, []);

  const activePlan = WA_GATEWAY_PLANS.find((p) => p.id === selectedPlanId) || WA_GATEWAY_PLANS[0];
  const totalRequiredBalance = activeCommitment + activePlan.monthlyPrice;
  const hasSufficientBalance = accountBalance >= totalRequiredBalance;

  const handleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      return toast.error("Please enter a service name (at least 2 characters).");
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/user/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          planId: selectedPlanId,
          billingMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to deploy WhatsApp OTP Gateway");
        return;
      }
      toast.success("WhatsApp OTP Gateway deployed!");
      router.push(`/dashboard/whatsapp/${json.data.id}`);
    } catch {
      toast.error("Network error while creating service.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 w-full pb-12">
      <div className="space-y-1">
        <Link
          href="/dashboard/whatsapp"
          className={cn(
            "inline-flex items-center gap-1.5 text-xs font-bold hover:underline",
            isDark ? "text-zinc-400 hover:text-cyan-400" : "text-slate-500 hover:text-cyan-700"
          )}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to WhatsApp OTP
        </Link>
        <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2.5", isDark ? "text-white" : "text-slate-900")}>
          <img src="/images/apps/whatsapp.svg" alt="WhatsApp" className="w-6 h-6 shrink-0" />
          Deploy WhatsApp OTP Gateway
        </h1>
        <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-600")}>
          Select a plan starting from Rp 5.000/month. Instant activation on our Go whatsmeow multi-session cluster.
        </p>
      </div>

      <form onSubmit={handleOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Managed App-Style Configuration */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Instance Name */}
          <div className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center justify-between">
              <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                1. Gateway Instance Name
              </h2>
              <span className="text-[11px] font-mono text-zinc-500">Multi-Session Cluster</span>
            </div>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Store OTP Sender or Auth Production"
              className={cn(
                "w-full rounded-xl px-4 py-2.5 text-sm border focus:outline-none focus:border-cyan-400",
                isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
              )}
            />
          </div>

          {/* 2. Choose Plan (Managed App Vertical Radio Row Style) */}
          <div className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                2. Choose Plan
              </h2>
              <div className={cn("inline-flex rounded-xl p-1 border", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                {(["PAYG", "MONTHLY"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBillingMode(m)}
                    className={cn(
                      "px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors",
                      billingMode === m
                        ? "bg-cyan-400 text-slate-950"
                        : isDark
                          ? "text-zinc-400 hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    {m === "PAYG" ? "Pay-As-You-Go (Hourly)" : "Monthly Cycle"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {WA_GATEWAY_PLANS.map((plan) => {
                const selected = plan.id === selectedPlanId;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={cn(
                      "w-full p-4 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3",
                      selected
                        ? isDark
                          ? "bg-cyan-500/10 border-cyan-400 shadow-sm shadow-cyan-500/10"
                          : "bg-cyan-50 border-cyan-500"
                        : isDark
                        ? "bg-[#0a0a0c] border-white/[0.08] hover:border-white/20"
                        : "bg-slate-50/60 border-slate-200 hover:border-slate-300"
                    )}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={cn(
                          "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                          isDark ? "bg-white/[0.04] border-white/[0.08]" : "bg-white border-slate-200"
                        )}
                      >
                        <img src="/images/apps/whatsapp.svg" alt="WhatsApp" className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                            {plan.name}
                          </span>
                          {plan.popular && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-cyan-400 text-slate-950">
                              Popular
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">{plan.tagline}</p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-zinc-400 mt-1">
                          <span className="text-cyan-400 font-bold">{plan.maxDevices} Devices</span>
                          <span>•</span>
                          <span className="text-cyan-400 font-bold">{plan.dailySendLimit.toLocaleString("id-ID")} msgs/day</span>
                          <span>•</span>
                          <span className={cn("font-bold", isDark ? "text-white" : "text-slate-900")}>
                            {formatRupiah(plan.monthlyPrice)}/month ({formatRupiah(plan.hourlyRate)}/hr)
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={cn(
                          "px-2.5 py-1 rounded-full text-[10px] font-bold border",
                          gatewayReady
                            ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-400"
                            : "bg-rose-500/10 border-rose-500/25 text-rose-400"
                        )}
                      >
                        • {gatewayReady ? "Available" : "Unavailable"}
                      </span>
                      <div
                        className={cn(
                          "w-4 h-4 rounded-full border-2 flex items-center justify-center",
                          selected ? "border-cyan-400" : "border-zinc-600"
                        )}
                      >
                        {selected && <div className="w-2 h-2 rounded-full bg-cyan-400" />}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Deployment Summary matching Managed App Screenshot */}
        <div className="lg:col-span-4 lg:sticky lg:top-4">
          <div className={cn("p-5 rounded-2xl border space-y-5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
              Deployment Summary
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-zinc-500">SERVICE TYPE</div>
                <div className="flex items-center gap-2 mt-1 font-bold text-sm">
                  <img src="/images/apps/whatsapp.svg" alt="WhatsApp" className="w-4 h-4 shrink-0" />
                  <span className={isDark ? "text-white" : "text-slate-900"}>WhatsApp OTP Gateway</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-zinc-500">SELECTED PLAN</div>
                <div className={cn("font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                  {activePlan.name} ({activePlan.maxDevices} Devices • {activePlan.dailySendLimit.toLocaleString("id-ID")}/day)
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-zinc-500">BILLING MODE</div>
                <div className="font-bold text-cyan-400 mt-0.5">
                  {billingMode === "PAYG" ? "Pay-As-You-Go (Hourly Metered)" : "Monthly Subscription"}
                </div>
              </div>
            </div>

            <div className={cn("pt-4 border-t space-y-1", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-zinc-400">Estimated Cost</span>
                <span className="text-xl font-black font-mono text-cyan-400">
                  {formatRupiah(activePlan.monthlyPrice)}/month
                </span>
              </div>
              <div className="text-[11px] font-mono text-zinc-500">
                {billingMode === "PAYG"
                  ? `Billed hourly ~${formatRupiah(activePlan.hourlyRate)}/hr (PAYG)`
                  : `Billed upfront ${formatRupiah(activePlan.monthlyPrice)} for 30 days`}
              </div>
            </div>

            {/* Commitment Breakdown matching Managed App */}
            <div className={cn("p-3.5 rounded-xl border space-y-2 text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
              <div className="flex justify-between">
                <span className="text-zinc-400">Account Balance:</span>
                <span className={cn("font-mono font-bold", hasSufficientBalance ? "text-cyan-400" : "text-rose-400")}>
                  {formatRupiah(accountBalance)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Active Services Commitment:</span>
                <span className={cn("font-mono font-bold", isDark ? "text-zinc-200" : "text-slate-700")}>
                  {formatRupiah(activeCommitment)}/mo
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">New Gateway Estimate:</span>
                <span className={cn("font-mono font-bold", isDark ? "text-zinc-200" : "text-slate-700")}>
                  {formatRupiah(activePlan.monthlyPrice)}/mo
                </span>
              </div>
              <div className={cn("pt-2 border-t flex justify-between font-bold", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <span className={isDark ? "text-white" : "text-slate-900"}>Total Required Balance:</span>
                <span className="font-mono text-cyan-400">{formatRupiah(totalRequiredBalance)}</span>
              </div>
            </div>

            {!hasSufficientBalance && (
              <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-300">
                Insufficient balance to cover your total commitment ({formatRupiah(totalRequiredBalance)}). Please{" "}
                <Link href="/dashboard/topup" className="underline font-bold text-cyan-400">
                  Top Up
                </Link>{" "}
                first.
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !gatewayReady || !hasSufficientBalance}
              className="w-full py-3 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
              <span>{submitting ? "Deploying..." : "Deploy Gateway"}</span>
            </button>

            <div className="space-y-1.5 text-[11px] text-zinc-500">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>QR &amp; 8-Digit Pairing Code Ready Instantly</span>
              </div>
              <div className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Zero-Downtime Plan Upgrade Anytime</span>
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
