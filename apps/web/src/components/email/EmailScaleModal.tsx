"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Globe,
  HardDrive,
  Loader2,
  Mail,
  Rocket,
  Send,
  ShieldCheck,
  TrendingUp,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { formatRupiah } from "@/lib/billing";
import { OFFICIAL_EMAIL_SERVICE_PLANS } from "@/lib/email-service-plans";

interface EmailScaleModalProps {
  isOpen: boolean;
  onClose: () => void;
  service: {
    id: number;
    name: string;
    planName: string;
    storageGb: number;
    maxDomains: number;
    maxMailboxes: number;
    dailySendLimit: number;
    monthlyPrice: number;
    hourlyRate: number;
  };
  onSuccess: () => void;
  isDark: boolean;
}

export function EmailScaleModal({
  isOpen,
  onClose,
  service,
  onSuccess,
  isDark,
}: EmailScaleModalProps) {
  const [selectedPlanName, setSelectedPlanName] = useState<string>(service?.planName || "MAIL-STARTER");
  const [submitting, setSubmitting] = useState(false);
  const [userBalance, setUserBalance] = useState<number>(0);
  const [activeCommitment, setActiveCommitment] = useState<number>(0);
  const [loadingBilling, setLoadingBilling] = useState(true);
  const [clusterCapacity, setClusterCapacity] = useState<{
    available: boolean;
    freeGb: number;
    totalPoolGb: number;
    allocatedGb: number;
    reason?: string;
  } | null>(null);
  const [loadingCapacity, setLoadingCapacity] = useState(true);

  // Sync selected plan when service changes
  useEffect(() => {
    if (service?.planName) {
      setSelectedPlanName(service.planName);
    }
  }, [service?.planName]);

  // Fetch billing commitment & account balance on modal open
  useEffect(() => {
    if (!isOpen) return;
    setLoadingBilling(true);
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
      .catch(() => {})
      .finally(() => setLoadingBilling(false));

    // Fetch live email cluster capacity (pre-flight upgrade check)
    setLoadingCapacity(true);
    fetch("/api/user/email/capacity")
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.data) {
          setClusterCapacity(data.data);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingCapacity(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const currentPlan =
    OFFICIAL_EMAIL_SERVICE_PLANS.find(
      (p) => p.name.toLowerCase() === (service.planName || "").toLowerCase()
    ) || OFFICIAL_EMAIL_SERVICE_PLANS[0];

  const targetPlan =
    OFFICIAL_EMAIL_SERVICE_PLANS.find(
      (p) => p.name.toLowerCase() === selectedPlanName.toLowerCase()
    ) || currentPlan;

  const currentMonthly = service.monthlyPrice || currentPlan.price;
  const newMonthly = targetPlan.price;
  const diffMonthly = newMonthly - currentMonthly;

  const isIdentical =
    targetPlan.name.toLowerCase() === (service.planName || "").toLowerCase();

  const currentServiceStorageGb = Number(service.storageGb || 0.5);
  const targetPlanStorageGb = Number(targetPlan.limits.storageGb || 1);
  const targetAdditionalGb = Math.max(0, targetPlanStorageGb - currentServiceStorageGb);
  const isTargetOutOfCapacity =
    !loadingCapacity &&
    clusterCapacity !== null &&
    (!clusterCapacity.available || (targetAdditionalGb > 0 && clusterCapacity.freeGb < targetAdditionalGb));

  // Total required balance to maintain commitment
  const requiredBalance = activeCommitment - currentMonthly + newMonthly;
  const isBalanceInsufficient =
    !loadingBilling && diffMonthly > 0 && userBalance < requiredBalance;
  const shortfall = Math.max(0, requiredBalance - userBalance);

  const handleScaleSubmit = async () => {
    if (isIdentical) {
      toast.info("Target tier is identical to your current plan.");
      return;
    }

    if (isTargetOutOfCapacity) {
      toast.error(
        `Cannot upgrade: Email cluster capacity limit reached (${clusterCapacity?.freeGb.toFixed(1) || 0} GB available).`
      );
      return;
    }

    if (isBalanceInsufficient) {
      toast.error(
        `Insufficient balance. Please top up at least ${formatRupiah(shortfall)} before upgrading.`
      );
      return;
    }

    setSubmitting(true);
    const toastId = toast.loading(
      `Scaling ${service.name} to ${targetPlan.name} (${targetPlan.limits.storage}, ${targetPlan.limits.dailySendLimit.toLocaleString()} emails/day)...`
    );

    try {
      const res = await fetch(`/api/user/email/${service.id}/upgrade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planName: targetPlan.name,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to scale email service.");
      }

      toast.success(
        `Successfully scaled ${service.name} to ${targetPlan.name}! Zero data loss applied.`,
        { id: toastId }
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Scale operation failed.", { id: toastId });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className={cn(
          "w-full max-w-2xl rounded-2xl border p-5 sm:p-6 space-y-5 shadow-2xl relative max-h-[92vh] overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700",
          isDark
            ? "bg-[#101014] border-white/[0.08] text-white"
            : "bg-white border-slate-200 text-slate-900 shadow-xl"
        )}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          disabled={submitting}
          className={cn(
            "absolute top-5 right-5 p-2 rounded-xl transition-colors cursor-pointer",
            isDark
              ? "text-zinc-400 hover:text-white hover:bg-white/5"
              : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          )}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight">
              Scale Email &amp; SMTP Resources
            </h2>
            <p className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
              Seamlessly upgrade storage, sending limits, and mailbox capacity for <strong>{service.name}</strong> without data loss.
            </p>
          </div>
        </div>

        {/* Zero Data Loss Guarantee Banner */}
        <div
          className={cn(
            "p-3.5 rounded-xl border text-xs flex items-start gap-2.5",
            isDark
              ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-300"
              : "bg-cyan-50 border-cyan-200 text-cyan-900"
          )}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
          <div className="space-y-0.5">
            <p className="font-bold">Zero-Data-Loss Rolling Upgrade</p>
            <p className="text-[11px] opacity-90 leading-relaxed">
              Your mailboxes, existing emails, custom DNS domains, and cryptographic DKIM signing keys are 100% preserved. Storage quotas and daily limits are updated dynamically on the cluster.
            </p>
          </div>
        </div>

        {/* Plan Flavors Selection List (Matching Managed App's sleek vertical cards) */}
        <div className="space-y-2.5">
          <label className={cn("text-xs font-bold uppercase tracking-wider block", isDark ? "text-zinc-400" : "text-slate-600")}>
            Select Target Resource Tier
          </label>

          <div className="space-y-2">
            {OFFICIAL_EMAIL_SERVICE_PLANS.map((plan) => {
              const isSelected = selectedPlanName.toLowerCase() === plan.name.toLowerCase();
              const isCurrent = (service.planName || "").toLowerCase() === plan.name.toLowerCase();
              const currentStorageGb = Number(service.storageGb || 0.5);
              const planStorageGb = Number(plan.limits.storageGb || 1);
              const additionalGb = Math.max(0, planStorageGb - currentStorageGb);
              const isOutOfCapacity =
                !loadingCapacity &&
                clusterCapacity !== null &&
                (!clusterCapacity.available || (additionalGb > 0 && clusterCapacity.freeGb < additionalGb));

              return (
                <div
                  key={plan.name}
                  onClick={() => {
                    if (isOutOfCapacity) {
                      toast.error(
                        `Plan unavailable: Cluster capacity limit reached (${clusterCapacity?.freeGb.toFixed(1) || 0} GB free).`
                      );
                      return;
                    }
                    setSelectedPlanName(plan.name);
                  }}
                  className={cn(
                    "p-3.5 rounded-xl border transition-all flex items-center justify-between gap-4 relative",
                    isOutOfCapacity
                      ? "opacity-50 cursor-not-allowed bg-black/20 border-white/[0.04]"
                      : isSelected
                      ? isDark
                        ? "cursor-pointer bg-cyan-500/10 border-cyan-400 ring-1 ring-cyan-400/30"
                        : "cursor-pointer bg-cyan-50/90 border-cyan-500 ring-1 ring-cyan-500/30"
                      : isDark
                      ? "cursor-pointer bg-[#141419] border-white/5 hover:border-white/10 hover:bg-white/[0.02]"
                      : "cursor-pointer bg-slate-50 border-slate-200 hover:border-slate-300 hover:bg-white"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={cn(
                        "w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0",
                        isSelected
                          ? "border-cyan-400 bg-cyan-400/20"
                          : isDark
                          ? "border-zinc-600"
                          : "border-slate-300"
                      )}
                    >
                      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">
                          {plan.name}
                        </span>
                        {isCurrent && (
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-full text-[10px] font-bold border",
                              isDark
                                ? "bg-white/10 text-zinc-300 border-white/10"
                                : "bg-slate-200 text-slate-700 border-slate-300"
                            )}
                          >
                            Current Tier
                          </span>
                        )}
                        {plan.isPopular && !isCurrent && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            Popular
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 mt-1 text-[11px] text-[var(--text-muted)] font-medium flex-wrap">
                        <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                          <HardDrive className="w-3 h-3 text-cyan-400" />
                          {plan.limits.storage} Storage
                        </span>
                        <span className="shrink-0">•</span>
                        <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                          <Send className="w-3 h-3 text-cyan-400" />
                          {plan.limits.dailySendLimit.toLocaleString("en-US")} emails/day
                        </span>
                        <span className="shrink-0">•</span>
                        <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                          <Globe className="w-3 h-3 text-cyan-400" />
                          {plan.limits.maxDomains} Domains / {plan.limits.maxMailboxes} Mailboxes
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="font-bold text-sm">
                      {formatRupiah(plan.price)}
                      <span className="text-[11px] font-normal text-[var(--text-muted)]">/mo</span>
                    </p>
                    <p
                      className={cn(
                        "text-[10px] font-semibold flex items-center justify-end gap-1",
                        isOutOfCapacity
                          ? isDark
                            ? "text-rose-400 font-bold"
                            : "text-rose-600 font-bold"
                          : isDark
                          ? "text-emerald-400"
                          : "text-emerald-700"
                      )}
                    >
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full",
                          isOutOfCapacity ? "bg-rose-500" : "bg-emerald-400 animate-pulse"
                        )}
                      />
                      {isOutOfCapacity ? "Full Capacity" : "Available"}
                    </p>
                    {isOutOfCapacity && additionalGb > 0 && clusterCapacity && (
                      <p className="text-[9px] text-zinc-500 font-mono mt-0.5">
                        Free: {clusterCapacity.freeGb.toFixed(1)} GB
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Price Difference Summary Card */}
        <div
          className={cn(
            "p-4 rounded-xl border space-y-2 text-xs",
            isDark ? "bg-[#141419] border-white/5" : "bg-slate-50 border-slate-200"
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn(isDark ? "text-zinc-400" : "text-slate-500")}>
              Current Tier ({currentPlan.name}):
            </span>
            <span className="font-semibold">{formatRupiah(currentMonthly)}/month</span>
          </div>
          <div className="flex items-center justify-between">
            <span className={cn(isDark ? "text-zinc-400" : "text-slate-500")}>
              Target Tier ({targetPlan.name}):
            </span>
            <span className="font-semibold">{formatRupiah(newMonthly)}/month</span>
          </div>
          <div
            className={cn(
              "pt-2 border-t flex items-center justify-between font-bold text-sm",
              isDark ? "border-white/5" : "border-slate-200"
            )}
          >
            <span>Net Price Adjustment:</span>
            <span
              className={cn(
                diffMonthly > 0
                  ? isDark
                    ? "text-cyan-400"
                    : "text-cyan-700"
                  : diffMonthly < 0
                  ? isDark
                    ? "text-emerald-400"
                    : "text-emerald-600"
                  : isDark
                  ? "text-zinc-400"
                  : "text-slate-600"
              )}
            >
              {diffMonthly > 0
                ? `+${formatRupiah(diffMonthly)}/month`
                : diffMonthly < 0
                ? `-${formatRupiah(Math.abs(diffMonthly))}/month`
                : "No Change"}
            </span>
          </div>
        </div>

        {/* Insufficient Account Balance Alert */}
        {isBalanceInsufficient && (
          <div
            className={cn(
              "p-3.5 rounded-xl border text-xs space-y-2 transition-colors",
              isDark
                ? "bg-red-500/15 border-red-500/35 text-red-200"
                : "bg-red-50 border-red-300 text-red-950 shadow-xs"
            )}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className={cn("w-4 h-4 shrink-0 mt-0.5", isDark ? "text-red-400" : "text-red-600")} />
              <div>
                <p className={cn("font-bold tracking-tight text-xs", isDark ? "text-red-300" : "text-red-900")}>
                  Insufficient Account Balance
                </p>
                <p className={cn("text-[11px] mt-0.5 leading-relaxed", isDark ? "text-red-200/90" : "text-red-800")}>
                  Upgrading requires sufficient balance to cover your active monthly services commitment.
                </p>
              </div>
            </div>
            <div className={cn("pl-6.5 pt-2 flex items-center justify-between border-t", isDark ? "border-red-500/25" : "border-red-200")}>
              <span className={cn("text-[11px] font-semibold", isDark ? "text-red-200" : "text-red-900")}>
                Shortfall:{" "}
                <strong className={cn(isDark ? "text-red-300 font-extrabold" : "text-red-700 font-extrabold")}>
                  {formatRupiah(shortfall)}
                </strong>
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

        {/* Out of Capacity Alert */}
        {isTargetOutOfCapacity && (
          <div
            className={cn(
              "p-3.5 rounded-xl border text-xs space-y-1 transition-colors",
              isDark
                ? "bg-rose-500/15 border-rose-500/35 text-rose-200"
                : "bg-rose-50 border-rose-300 text-rose-950 shadow-xs"
            )}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className={cn("w-4 h-4 shrink-0 mt-0.5", isDark ? "text-rose-400" : "text-rose-600")} />
              <div>
                <p className={cn("font-bold tracking-tight text-xs", isDark ? "text-rose-300" : "text-rose-900")}>
                  Cluster Capacity Limit Reached
                </p>
                <p className={cn("text-[11px] mt-0.5 leading-relaxed", isDark ? "text-rose-200/90" : "text-rose-800")}>
                  The selected plan ({targetPlan.name}) requires {targetAdditionalGb} GB additional storage, but only {clusterCapacity?.freeGb.toFixed(1) || 0} GB is available in the email cluster. Please choose a smaller tier.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className={cn(
              "px-4 py-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer disabled:opacity-50",
              isDark
                ? "border-white/10 hover:bg-white/5 text-zinc-300"
                : "border-slate-300 hover:bg-slate-100 text-slate-700"
            )}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleScaleSubmit}
            disabled={submitting || isIdentical || isBalanceInsufficient || isTargetOutOfCapacity}
            className={cn(
              "px-6 py-2.5 rounded-xl text-xs font-bold text-slate-950 transition-all shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95",
              "bg-cyan-400 hover:bg-cyan-300 shadow-cyan-400/20"
            )}
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Applying Scale...</span>
              </>
            ) : (
              <>
                <Rocket className="w-3.5 h-3.5" />
                <span>Confirm &amp; Scale Plan</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
