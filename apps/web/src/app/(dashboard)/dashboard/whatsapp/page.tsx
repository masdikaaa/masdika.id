"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import { formatRupiah } from "@/lib/billing";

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

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
                WhatsApp OTP &amp; Multi-Session Gateway
              </h1>
              <p className={cn("text-xs sm:text-sm mt-0.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                Connect your own WhatsApp numbers via QR or 8-digit Pairing Code. Send branded OTP cards, media, and webhooks starting at Rp 5.000/mo.
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            href="/dashboard/whatsapp/docs"
            className={cn(
              "px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-2",
              isDark
                ? "border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            )}
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
            <span>API Docs</span>
          </Link>
          <Link
            href="/dashboard/whatsapp/new"
            className="px-4 py-2.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all inline-flex items-center gap-2 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Create WA Gateway</span>
          </Link>
        </div>
      </div>

      {!gatewayReady && (
        <div className={cn("p-4 rounded-2xl border flex items-start gap-3 text-xs", isDark ? "bg-amber-500/10 border-amber-500/25 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Gateway Engine Notice:</span> WhatsApp Gateway node is currently disabled or unconfigured by administrator.
          </div>
        </div>
      )}

      {/* Services Grid */}
      {loading ? (
        <div className="py-20 flex items-center justify-center">
          <RefreshCw className="w-7 h-7 text-cyan-400 animate-spin" />
        </div>
      ) : services.length === 0 ? (
        <div
          className={cn(
            "rounded-2xl border p-8 sm:p-12 text-center space-y-4",
            isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
          )}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Smartphone className="w-7 h-7" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className={cn("text-lg font-bold", isDark ? "text-white" : "text-slate-900")}>
              No WhatsApp OTP Gateways Yet
            </h2>
            <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-600")}>
              Deploy your multi-session WhatsApp OTP Gateway starting from <strong>Rp 5.000/month</strong> (or <strong>Rp 7/hour</strong> PAYG) with branded OTP banner cards, smart anti-ban queue, and 30-day delivery logs.
            </p>
          </div>
          <div className="pt-2">
            <Link
              href="/dashboard/whatsapp/new"
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 inline-flex items-center gap-2 shadow-sm"
            >
              <Zap className="w-4 h-4" />
              <span>Deploy WA Nano (Rp 5.000/mo)</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {services.map((svc) => {
            const connectedCount = (svc.sessions || []).filter((s: any) => s.status === "CONNECTED").length;
            const isSuspended = svc.status === "SUSPENDED";
            return (
              <Link
                key={svc.id}
                href={`/dashboard/whatsapp/${svc.id}`}
                className={cn(
                  "rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all group",
                  isDark
                    ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/40 hover:bg-white/[0.02]"
                    : "bg-white border-slate-200 hover:border-cyan-400 shadow-2xs"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className={cn("text-base font-bold truncate group-hover:text-cyan-400 transition-colors", isDark ? "text-white" : "text-slate-900")}>
                          {svc.name}
                        </h3>
                        <p className={cn("text-xs truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                          {svc.planName} • {svc.billingMode === "MONTHLY" ? `${formatRupiah(svc.monthlyPrice)}/mo` : `${formatRupiah(svc.hourlyRate)}/hr (PAYG)`}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border shrink-0",
                        isSuspended
                          ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                      )}
                    >
                      {svc.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">Devices</div>
                      <div className={cn("font-mono font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {connectedCount} online / {svc.maxDevices} max
                      </div>
                    </div>
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">Daily Quota</div>
                      <div className={cn("font-mono font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {svc.dailySendLimit.toLocaleString("id-ID")} msgs/day
                      </div>
                    </div>
                  </div>
                </div>

                <div className={cn("pt-3 border-t flex items-center justify-between text-xs", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    whatsmeow Ready
                  </span>
                  <span className="text-cyan-400 font-bold group-hover:underline inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Manage &amp; OTP Studio →
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
