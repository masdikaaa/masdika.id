"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface NatVpsKpiItem {
  label: string;
  value: React.ReactNode;
  suffix?: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  tone?: "cyan" | "danger";
}

interface NatVpsKpiGridProps {
  items: NatVpsKpiItem[];
  isDark: boolean;
}

/**
 * Shared 4-card Masdika Cyan KPI summary strip matching the standard Masdika Cloud card layout.
 */
export function NatVpsKpiGrid({ items, isDark }: NatVpsKpiGridProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {items.map((item) => {
        const Icon = item.icon;
        const isDanger = item.tone === "danger";
        return (
          <div
            key={item.label}
            className={cn(
              "rounded-2xl border p-5 transition-all shadow-2xs min-w-0",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            <div className="flex items-center justify-between mb-3 gap-2">
              <span
                className={cn(
                  "text-[11px] font-bold uppercase tracking-wider truncate",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                {item.label}
              </span>
              <div
                className={cn(
                  "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                  isDanger
                    ? "bg-rose-500/15 border-rose-500/25 text-rose-400"
                    : isDark
                    ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400"
                    : "bg-cyan-50 border-cyan-200 text-cyan-700"
                )}
              >
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 min-w-0">
              <span
                className={cn(
                  "text-2xl font-black tracking-tight truncate",
                  isDark ? "text-white" : "text-slate-900"
                )}
              >
                {item.value}
              </span>
              {item.suffix && (
                <span
                  className={cn(
                    "text-xs font-semibold shrink-0",
                    isDark ? "text-cyan-400" : "text-cyan-700"
                  )}
                >
                  {item.suffix}
                </span>
              )}
            </div>
            {item.hint && (
              <p className={cn("text-[11px] mt-1 truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                {item.hint}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
