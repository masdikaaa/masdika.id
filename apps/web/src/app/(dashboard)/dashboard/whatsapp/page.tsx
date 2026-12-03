"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BookOpen,
  ChevronRight,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import { formatRupiah } from "@/lib/billing";
import { formatWaPlanName } from "@/lib/wa-plans";

export default function WhatsAppListPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [gatewayReady, setGatewayReady] = useState(true);

  const loadServices = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/user/whatsapp", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setServices(json.services || []);
        setGatewayReady(Boolean(json.gatewayReady));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServices();
  }, []);

  const runningCount = services.filter((s) => s.status === "RUNNING").length;
  const totalMonthlyCommitment = services.reduce(
    (sum, s) => sum + (s.monthlyPrice || Math.round((s.hourlyRate || 0) * 730)),
    0
  );

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header matching Email & SMTP Relay */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              WhatsApp OTP Gateway
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 inline-flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5" />
              Multi-Session Gateway
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm mt-1", isDark ? "text-zinc-400" : "text-slate-600")}>
            Connect your own WhatsApp numbers via QR or 8-digit Pairing Code, send branded OTP cards, run GUI Media &amp; Group Broadcasts, and automate replies with AI Chat Bot (RAG) &amp; multi-model fallback.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <Link
            href="/dashboard/whatsapp/docs"
            className={cn(
              "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold border transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap",
              isDark
                ? "border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            )}
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>API Docs</span>
          </Link>
          <button
            type="button"
            onClick={loadServices}
            className={cn(
              "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap",
              isDark
                ? "border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5 shrink-0", loading && "animate-spin")} />
            <span>Refresh</span>
          </button>
          <Link
            href="/dashboard/whatsapp/new"
            className="col-span-2 sm:col-span-1 h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="col-span-2 sm:col-span-1 w-4 h-4 shrink-0" />
            <span>Deploy WA Gateway</span>
          </Link>
        </div>
      </div>

      {/* 4 KPI Cards matching Email & SMTP Relay */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: "WA GATEWAYS",
            value: String(services.length),
            sub: "Instances",
            icon: Smartphone,
          },
          {
            label: "RUNNING STATUS",
            value: String(runningCount),
            sub: "Online",
            icon: Activity,
          },
          {
            label: "REGION & CLUSTER",
            value: "Sidoarjo",
            sub: "ID-SDA",
            icon: Server,
          },
          {
            label: "MONTHLY COMMITMENT",
            value: formatRupiah(totalMonthlyCommitment),
            sub: "/mo",
            icon: ShieldCheck,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={cn(
                "rounded-2xl border p-5 transition-all shadow-2xs",
                isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs"
              )}
            >
              <div className="flex items-center justify-between mb-3">
                <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
                  {kpi.label}
                </span>
                <div
                  className={cn(
                    "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                    isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
                  )}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
                  {kpi.value}
                </span>
                <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
                  {kpi.sub}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {!gatewayReady && (
        <div className={cn("p-4 rounded-2xl border flex items-start gap-3 text-xs", isDark ? "bg-amber-500/10 border-amber-500/25 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Gateway Engine Notice:</span> WhatsApp Gateway node is currently disabled or unconfigured in Admin Settings.
          </div>
        </div>
      )}

      {/* Services Grid + Dashed Deploy Card matching Email & SMTP */}
      {loading ? (
        <div className="py-20 flex items-center justify-center">
          <RefreshCw className="w-7 h-7 text-cyan-400 animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {services.map((svc) => {
            const connectedCount = (svc.sessions || []).filter((s: any) => s.status === "CONNECTED").length;
            const isSuspended = svc.status === "SUSPENDED";
            return (
              <div
                key={svc.id}
                className={cn(
                  "rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all",
                  isDark
                    ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/35"
                    : "bg-white border-slate-200 hover:border-cyan-400 shadow-2xs"
                )}
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
                          isDark ? "bg-white/[0.04] border-white/[0.08]" : "bg-slate-50 border-slate-200"
                        )}
                      >
                        <img src="/images/apps/whatsapp.svg?v=2" alt="WhatsApp" className="w-6 h-6" />
                      </div>
                      <div className="min-w-0">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/25 mb-1">
                          {formatWaPlanName(svc.planName)}
                        </span>
                        <h3 className={cn("text-base font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                          {svc.name}
                        </h3>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border shrink-0",
                        isSuspended
                          ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          : "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                      )}
                    >
                      {svc.status}
                    </span>
                  </div>

                  <div className={cn("px-3 py-2 rounded-xl border text-xs font-mono flex items-center justify-between gap-2", isDark ? "bg-[#0a0a0c] border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                    <span className="truncate">OTP Gateway • {svc.defaultBrandName || "Masdika Cloud"}</span>
                    <span className="text-[10px] text-cyan-400 shrink-0">{connectedCount} online</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">DEVICES</div>
                      <div className={cn("font-mono font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {svc._count?.sessions || 0} / {svc.maxDevices} Slots
                      </div>
                    </div>
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">TODAY&apos;S USAGE</div>
                      <div className={cn("font-mono font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {(svc.dailyUsedToday ?? 0).toLocaleString("id-ID")} / {svc.dailySendLimit.toLocaleString("id-ID")}
                      </div>
                    </div>
                  </div>
                </div>

                <div className={cn("pt-3 border-t flex items-center justify-between gap-2", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                  <div>
                    <div className="text-[10px] text-zinc-500">Commitment</div>
                    <div className="text-xs font-bold font-mono text-cyan-400">
                      {formatRupiah(svc.monthlyPrice)}
                      <span className="text-[10px] text-zinc-500">/mo</span>
                    </div>
                  </div>
                  <Link
                    href={`/dashboard/whatsapp/${svc.id}`}
                    className={cn(
                      "px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-1",
                      isDark
                        ? "bg-white/[0.04] border-white/[0.1] text-white hover:bg-cyan-500/15 hover:border-cyan-500/35 hover:text-cyan-400"
                        : "bg-slate-100 border-slate-200 text-slate-800 hover:bg-cyan-50 hover:text-cyan-700"
                    )}
                  >
                    <span>Manage</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}

          {/* Dashed Deploy Card matching Email & SMTP */}
          <Link
            href="/dashboard/whatsapp/new"
            className={cn(
              "rounded-2xl border-2 border-dashed p-8 flex flex-col items-center justify-center text-center gap-3 min-h-[240px] transition-all group",
              isDark
                ? "border-white/[0.1] hover:border-cyan-400/50 hover:bg-cyan-500/[0.03]"
                : "border-slate-300 hover:border-cyan-500 hover:bg-cyan-50/40"
            )}
          >
            <div className="w-11 h-11 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-400 group-hover:scale-105 transition-transform">
              <Plus className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                Deploy WA Gateway
              </div>
              <p className="text-xs text-zinc-500 max-w-[240px]">
                Multi-session WhatsApp OTP, Media Broadcast &amp; AI Chat Bot (RAG) starting from Rp 5.000/mo
              </p>
            </div>
          </Link>
        </div>
      )}
    </div>
  );
}
