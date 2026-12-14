"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface NatVpsKpiItem {
  label: string;
  value: React.ReactNode;
  icon: LucideIcon;
  tone?: "cyan" | "danger";
}

interface NatVpsKpiGridProps {
  items: NatVpsKpiItem[];
  isDark: boolean;
}

/**
 * Shared 4-card Masdika Cyan KPI summary strip for NAT VPS management tabs.
 */
export function NatVpsKpiGrid({ items, isDark }: NatVpsKpiGridProps) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      {items.map((item) => {
        const Icon = item.icon;
        const isDanger = item.tone === "danger";
        return (
          <div
            key={item.label}
            className={cn(
              "rounded-2xl border p-4 flex items-center gap-3 min-w-0 transition-all shadow-2xs",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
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
            <div className="min-w-0">
              <div
                className={cn(
                  "text-base sm:text-lg font-black leading-tight truncate",
                  isDark ? "text-white" : "text-slate-900"
                )}
              >
                {item.value}
              </div>
              <div
                className={cn(
                  "text-[11px] mt-0.5 truncate",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                {item.label}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
