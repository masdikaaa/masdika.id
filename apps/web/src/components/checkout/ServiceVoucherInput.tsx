"use client";

import { useState, useEffect, useRef } from "react";
import { Ticket, X, Loader2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import type { VoucherServiceType } from "@/lib/voucher-catalog";

export interface AppliedServiceVoucher {
  code: string;
  description?: string | null;
  targetSummary?: string;
  durationMode?: "FIRST_MONTH" | "RECURRING";
  discountType: "PERCENTAGE" | "FIXED";
  discountPercent: number;
  discountAmount: number;
  discountMonthly: number;
  discountHourly: number;
  discountedMonthlyPrice: number;
  discountedHourlyRate: number;
  discountLabel: string;
}

interface ServiceVoucherInputProps {
  serviceType: VoucherServiceType;
  planName?: string | null;
  baseMonthlyPrice: number;
  baseHourlyRate: number;
  appliedVoucher: AppliedServiceVoucher | null;
  onApply: (voucher: AppliedServiceVoucher) => void;
  onRemove: () => void;
  className?: string;
}

export function ServiceVoucherInput({
  serviceType,
  planName,
  baseMonthlyPrice,
  baseHourlyRate,
  appliedVoucher,
  onApply,
  onRemove,
  className,
}: ServiceVoucherInputProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [code, setCode] = useState(appliedVoucher?.code || "");
  const [checking, setChecking] = useState(false);

  const onApplyRef = useRef(onApply);
  const onRemoveRef = useRef(onRemove);
  useEffect(() => {
    onApplyRef.current = onApply;
    onRemoveRef.current = onRemove;
  }, [onApply, onRemove]);

  useEffect(() => {
    if (!appliedVoucher?.code) return;

    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/user/vouchers/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: appliedVoucher.code,
            serviceType,
            planName: planName || undefined,
            baseMonthlyPrice,
            baseHourlyRate,
          }),
        });
        const json = await res.json();
        if (res.ok && json.success && json.data) {
          onApplyRef.current(json.data);
        } else {
          onRemoveRef.current();
          toast.error(json.error || `Voucher ${appliedVoucher.code} is not eligible for the selected configuration.`);
        }
      } catch {
        // Silent network transient during live slider adjustment
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [appliedVoucher?.code, serviceType, planName, baseMonthlyPrice, baseHourlyRate]);

  const handleApply = async () => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      toast.error("Please enter a voucher code.");
      return;
    }

    setChecking(true);
    try {
      const res = await fetch("/api/user/vouchers/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: cleanCode,
          serviceType,
          planName: planName || undefined,
          baseMonthlyPrice,
          baseHourlyRate,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        onApply(json.data);
        toast.success(`Voucher ${json.data.code} applied (-${json.data.discountLabel})!`);
      } else {
        toast.error(json.error || "Invalid or ineligible voucher code.");
      }
    } catch {
      toast.error("Failed to validate voucher code.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className={cn("space-y-2", className)}>
      <label
        className={cn(
          "flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider",
          isDark ? "text-zinc-400" : "text-slate-600"
        )}
      >
        <Ticket className="w-3.5 h-3.5 text-cyan-400" />
        Promo / Voucher Code (Optional)
      </label>

      {appliedVoucher ? (
        <div
          className={cn(
            "flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs",
            isDark
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <div className="font-bold font-mono truncate">
                {appliedVoucher.code} · Save{" "}
                {appliedVoucher.discountType === "PERCENTAGE"
                  ? `${appliedVoucher.discountPercent}%`
                  : `Rp ${appliedVoucher.discountMonthly.toLocaleString("id-ID")}`}
                <span className="ml-1.5 font-sans font-semibold text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20">
                  {appliedVoucher.durationMode === "FIRST_MONTH" ? "1st Month Only" : "Recurring"}
                </span>
              </div>
              {appliedVoucher.description && (
                <div className="text-[11px] opacity-85 truncate">{appliedVoucher.description}</div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onRemove();
              setCode("");
            }}
            className={cn(
              "p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0",
              isDark
                ? "border-emerald-500/30 hover:bg-red-500/20 hover:border-red-500/40 text-emerald-200 hover:text-red-300"
                : "border-emerald-200 hover:bg-red-50 text-emerald-700 hover:text-red-700"
            )}
            title="Remove voucher"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleApply();
              }
            }}
            placeholder="Enter promo code..."
            disabled={checking}
            className={cn(
              "flex-1 min-w-0 border rounded-xl px-3 py-2 text-xs font-mono uppercase focus:outline-none transition-all disabled:opacity-50",
              isDark
                ? "bg-[#09090b] border-white/[0.08] text-white placeholder:text-zinc-500 focus:border-cyan-500/50"
                : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-500"
            )}
          />
          <button
            type="button"
            onClick={handleApply}
            disabled={!code.trim() || checking}
            className="px-3.5 py-2 rounded-xl font-bold text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 flex items-center justify-center min-w-[70px] cursor-pointer"
          >
            {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Apply"}
          </button>
        </div>
      )}
    </div>
  );
}
