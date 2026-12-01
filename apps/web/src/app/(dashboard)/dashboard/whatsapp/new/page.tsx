"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Loader2, ShieldCheck, Smartphone, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import { WA_GATEWAY_PLANS } from "@/lib/wa-gateway";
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

  const activePlan = WA_GATEWAY_PLANS.find((p) => p.id === selectedPlanId) || WA_GATEWAY_PLANS[0];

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
      <div className="flex items-center justify-between gap-4">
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
            <Smartphone className="w-6 h-6 text-emerald-400" />
            Deploy WhatsApp OTP Gateway
          </h1>
          <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-600")}>
            Choose a plan starting from Rp 5.000/month. Instant activation on our Go whatsmeow multi-session cluster.
          </p>
        </div>
      </div>

      <form onSubmit={handleOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Plan Selection & Name */}
        <div className="lg:col-span-8 space-y-6">
          {/* Service Name */}
          <div className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <label className={cn("block text-xs font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              1. Gateway Instance Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Store OTP Sender or Production Auth WA"
              className={cn(
                "w-full rounded-xl px-4 py-2.5 text-sm border focus:outline-none focus:border-cyan-400",
                isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
              )}
            />
          </div>

          {/* Plans Grid */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={cn("text-xs font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
                2. Select Plan
              </span>
              <div className={cn("inline-flex rounded-xl p-1 border", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                {(["PAYG", "MONTHLY"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBillingMode(m)}
                    className={cn(
                      "px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors",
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {WA_GATEWAY_PLANS.map((plan) => {
                const selected = plan.id === selectedPlanId;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={cn(
                      "p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 relative",
                      selected
                        ? isDark
                          ? "bg-cyan-500/10 border-cyan-400 shadow-lg shadow-cyan-500/10"
                          : "bg-cyan-50 border-cyan-500 shadow-sm"
                        : isDark
                        ? "bg-[#09090b] border-white/[0.08] hover:border-white/20"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    )}
                  >
                    {plan.popular && (
                      <span className="absolute -top-2.5 right-4 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-cyan-400 text-slate-950">
                        Popular
                      </span>
                    )}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                          {plan.name}
                        </h3>
                        <span className={cn("text-sm font-black font-mono", selected ? "text-cyan-400" : isDark ? "text-emerald-400" : "text-emerald-600")}>
                          {billingMode === "PAYG"
                            ? `${formatRupiah(plan.hourlyRate)}/hr`
                            : `${formatRupiah(plan.monthlyPrice)}/mo`}
                        </span>
                      </div>
                      <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-600")}>{plan.tagline}</p>
                    </div>

                    <ul className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                      {plan.features.map((f) => (
                        <li key={f} className={cn("text-xs flex items-start gap-2", isDark ? "text-zinc-300" : "text-slate-700")}>
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Order Summary */}
        <div className="lg:col-span-4 lg:sticky lg:top-4">
          <div className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <h3 className={cn("text-sm font-bold uppercase tracking-wider", isDark ? "text-white" : "text-slate-900")}>
              Order Summary
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500">Plan</span>
                <span className={cn("font-bold", isDark ? "text-white" : "text-slate-900")}>{activePlan.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Device Quota</span>
                <span className={cn("font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>{activePlan.maxDevices} Devices</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Daily Limit</span>
                <span className={cn("font-mono font-bold", isDark ? "text-white" : "text-slate-900")}>{activePlan.dailySendLimit.toLocaleString("id-ID")} msgs/day</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Billing Mode</span>
                <span className="font-bold text-cyan-400">{billingMode === "PAYG" ? "Pay-As-You-Go" : "Monthly"}</span>
              </div>
              <div className={cn("pt-3 border-t flex justify-between items-baseline", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <span className="font-bold text-zinc-400">Due Now</span>
                <span className={cn("text-lg font-black font-mono", isDark ? "text-white" : "text-slate-900")}>
                  {formatRupiah(billingMode === "PAYG" ? activePlan.hourlyRate : activePlan.monthlyPrice)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              <span>{submitting ? "Provisioning..." : "Deploy Instant Gateway"}</span>
            </button>

            <div className={cn("p-3 rounded-xl border text-[11px] flex items-start gap-2", isDark ? "bg-white/[0.02] border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>Instant activation. Connect your own WhatsApp number via QR or 8-digit Pairing Code right after deployment.</span>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
