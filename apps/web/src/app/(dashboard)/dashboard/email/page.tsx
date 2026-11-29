"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Mail,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Globe,
  ArrowRight,
  AlertTriangle,
  Activity,
  Rocket,
  Wallet,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";

export default function EmailServicesPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [endpointInfo, setEndpointInfo] = useState({
    smtpHost: "smtp.masdikacloud.my.id",
    smtpPort: 587,
    imapHost: "smtp.masdikacloud.my.id",
    imapPort: 993,
    publicIp: "103.247.10.61",
  });

  const fetchServices = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/user/email", { cache: "no-store" });
      const json = await res.json();
      if (json.success) {
        setServices(json.data || []);
        setEnabled(json.enabled !== false);
        setEndpointInfo({
          smtpHost: json.smtpHost || "smtp.masdikacloud.my.id",
          smtpPort: json.smtpPort || 587,
          imapHost: json.imapHost || "smtp.masdikacloud.my.id",
          imapPort: json.imapPort || 993,
          publicIp: json.publicIp || "103.247.10.61",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchServices();
  }, []);

  const runningCount = services.filter((s) => s.status === "RUNNING").length;
  const monthlyCommitment = services.reduce(
    (sum, s) => sum + (s.status !== "SUSPENDED" ? Number(s.monthlyPrice || 0) : 0),
    0
  );

  return (
    <div className="space-y-6 w-full">
      {/* Header matching Managed Applications */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn("text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Email &amp; SMTP Relay
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 flex items-center gap-1.5">
              <Mail className="w-3 h-3" /> KumoMTA + Dovecot
            </span>
          </div>
          <p className={cn("text-xs mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
            Deploy transactional SMTP relays, custom-domain DKIM signing, Dovecot IMAP mailboxes, and built-in Roundcube-style Webmail.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={fetchServices}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-2 cursor-pointer",
              isDark ? "bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08]" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            Refresh
          </button>
          <Link
            href="/dashboard/email/new"
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5",
              enabled
                ? "bg-cyan-400 hover:bg-cyan-300 text-slate-950"
                : "bg-zinc-700 text-zinc-400 pointer-events-none"
            )}
          >
            <Plus className="w-4 h-4" />
            Deploy Mail Service
          </Link>
        </div>
      </div>

      {!enabled && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>New Email &amp; SMTP deployments are currently paused by the administrator. Existing mailboxes continue to operate normally.</span>
        </div>
      )}

      {/* Summary Stat Cards - Exactly matching Managed Applications */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              MAIL SERVICES
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Mail className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {services.length}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Instances
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              RUNNING STATUS
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {runningCount}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Online
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              RELAY &amp; NODE
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {endpointInfo.publicIp}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              :{endpointInfo.smtpPort}
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              MONTHLY COMMITMENT
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {formatRupiah(monthlyCommitment)}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              /mo
            </span>
          </div>
        </div>
      </div>

      {/* Services List / Empty State */}
      {loading ? (
        <div className={cn("p-16 rounded-2xl border flex justify-center", isDark ? "bg-[#101014]/60 border-white/[0.08]" : "bg-white border-slate-200")}>
          <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
        </div>
      ) : services.length === 0 ? (
        <div className={cn("p-14 rounded-2xl border text-center space-y-4", isDark ? "bg-[#101014]/60 border-white/[0.08]" : "bg-white border-slate-200 shadow-sm")}>
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6 text-cyan-400" />
          </div>
          <div>
            <h2 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>No Email &amp; SMTP Services Provisioned</h2>
            <p className={cn("text-xs mt-1 max-w-md mx-auto leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
              Deploy your first KumoMTA SMTP relay &amp; Dovecot webmail instance in a single click with automated DKIM keys, SPF/DMARC setup, and Roundcube-style Webmail.
            </p>
          </div>
          <Link
            href="/dashboard/email/new"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all shadow-md"
          >
            <Rocket className="w-3.5 h-3.5" />
            Deploy Your First Mail Service
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {services.map((svc) => {
            const isSuspended = svc.status === "SUSPENDED";
            return (
              <div
                key={svc.id}
                className={cn(
                  "p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4",
                  isDark ? "bg-[#101014]/70 border-white/[0.08] hover:border-cyan-500/30" : "bg-white border-slate-200 hover:border-cyan-400 shadow-sm"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>{svc.name}</h3>
                      <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                        {svc.planName} • {svc.billingMode === "MONTHLY" ? `${formatRupiah(svc.monthlyPrice)}/mo` : `${formatRupiah(svc.hourlyRate)}/hr (PAYG)`}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border",
                        isSuspended
                          ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                      )}
                    >
                      {isSuspended ? "Suspended (Grace Period)" : svc.status}
                    </span>
                  </div>

                  {isSuspended && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{svc.suspendReason || "Suspended — top up balance to reactivate."}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className={cn("text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>Domains</div>
                      <div className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {svc.domains?.length || 0} / {svc.maxDomains}
                      </div>
                    </div>
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className={cn("text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>Mailboxes</div>
                      <div className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {svc.mailboxes?.length || 0} / {svc.maxMailboxes}
                      </div>
                    </div>
                    <div className={cn("p-2.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                      <div className={cn("text-[10px] uppercase font-bold", isDark ? "text-zinc-500" : "text-slate-500")}>Daily Limit</div>
                      <div className={cn("text-sm font-bold mt-0.5", isDark ? "text-white" : "text-slate-900")}>
                        {Number(svc.dailySendLimit || 0).toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-inherit">
                  <div className={cn("text-xs flex items-center gap-1.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    <Globe className="w-3.5 h-3.5 text-cyan-400" />
                    {svc.domains?.[0]?.domain || "No domain configured yet"}
                  </div>
                  <Link
                    href={`/dashboard/email/${svc.id}`}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/20 transition-all flex items-center gap-1.5"
                  >
                    Manage &amp; Webmail
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
