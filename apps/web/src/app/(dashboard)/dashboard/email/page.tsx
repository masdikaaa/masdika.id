"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Mail,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Globe,
  AlertTriangle,
  Activity,
  Rocket,
  Copy,
  Check,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { formatEmailStorageLabel } from "@/lib/email-service-plans";

export default function EmailServicesPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [copiedField, setCopiedField] = useState<string | null>(null);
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

  const copyToClipboard = (val: string, fieldId: string) => {
    navigator.clipboard.writeText(val);
    setCopiedField(fieldId);
    toast.success("SMTP host copied");
    setTimeout(() => setCopiedField(null), 1500);
  };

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
              <Mail className="w-3 h-3" /> High-Deliverability Relay
            </span>
          </div>
          <p className={cn("text-xs mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
            Deploy transactional SMTP relays, custom-domain DKIM signing, IMAP mailboxes, and built-in Webmail.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            onClick={fetchServices}
            className={cn(
              "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-semibold border transition-all flex items-center gap-2 cursor-pointer",
              isDark ? "bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08]" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            Refresh
          </button>
          <Link
            href="/dashboard/email/new"
            className={cn(
              "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold transition-all shadow-md flex items-center gap-1.5",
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
        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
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

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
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

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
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

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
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
              Deploy your first SMTP relay &amp; webmail instance in a single click with automated DKIM keys, SPF/DMARC setup, and built-in Webmail.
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {services.map((svc) => {
            const isSuspended = svc.status === "SUSPENDED";
            const primaryDomain = svc.domains?.[0]?.domain || "masdikacloud.my.id";
            const domainsCount = svc.domains?.length || 1;
            const mailboxesCount = svc.mailboxes?.length || 0;

            return (
              <motion.div
                key={svc.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2 }}
                className={cn(
                  "rounded-2xl border p-5 transition-colors flex flex-col justify-between group shadow-2xs",
                  isDark
                    ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/30"
                    : "bg-white border-slate-200/90 hover:border-slate-300"
                )}
              >
                <div>
                  {/* Card Header: Icon, Badge, Name, Status */}
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105",
                          isDark
                            ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-400 shadow-sm shadow-cyan-500/10"
                            : "bg-cyan-50 border-cyan-200 text-cyan-600 shadow-2xs"
                        )}
                      >
                        <Mail className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={cn(
                              "text-[10px] font-bold px-2 py-0.5 rounded-md border",
                              isDark
                                ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-300"
                                : "bg-cyan-50 border-cyan-200 text-cyan-700"
                            )}
                          >
                            {svc.planName}
                          </span>
                        </div>
                        <h3 className={cn("font-bold text-sm sm:text-base tracking-tight truncate mt-1", isDark ? "text-white" : "text-slate-900")}>
                          {svc.name}
                        </h3>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border shrink-0",
                        isSuspended
                          ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                      )}
                    >
                      {isSuspended ? "Suspended" : svc.status}
                    </span>
                  </div>

                  {isSuspended && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[11px] flex items-center gap-2 mb-3">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{svc.suspendReason || "Suspended - top up balance to reactivate."}</span>
                    </div>
                  )}

                  {/* Endpoint Box */}
                  <div
                    className={cn(
                      "p-2.5 rounded-xl border flex items-center justify-between gap-2 mb-3",
                      isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0 font-mono text-[11px] truncate">
                      <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate font-medium">{primaryDomain}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(endpointInfo.smtpHost, `host-${svc.id}`)}
                      className={cn(
                        "p-1.5 rounded-lg transition-colors cursor-pointer shrink-0",
                        isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-500 hover:text-slate-900 hover:bg-slate-200"
                      )}
                      title={`Copy SMTP Host (${endpointInfo.smtpHost})`}
                    >
                      {copiedField === `host-${svc.id}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Compact 2x2 Specs Grid */}
                  <div className="grid grid-cols-2 gap-2 text-xs mb-4">
                    <div className={cn("p-2 rounded-lg border", isDark ? "bg-white/[0.02] border-white/5" : "bg-slate-50 border-slate-200")}>
                      <span className={cn("text-[10px] font-bold uppercase tracking-wider block", isDark ? "text-zinc-500" : "text-slate-400")}>Mailboxes</span>
                      <span className="font-semibold text-[11px] whitespace-nowrap">
                        {mailboxesCount} / {svc.maxMailboxes} • {domainsCount} Dom
                      </span>
                    </div>
                    <div className={cn("p-2 rounded-lg border", isDark ? "bg-white/[0.02] border-white/5" : "bg-slate-50 border-slate-200")}>
                      <span className={cn("text-[10px] font-bold uppercase tracking-wider block", isDark ? "text-zinc-500" : "text-slate-400")}>Quota &amp; Send</span>
                      <span className="font-semibold text-[11px] whitespace-nowrap">
                        {formatEmailStorageLabel(svc.planName, svc.storageGb, svc.storageMb)} • {Number(svc.dailySendLimit || 0).toLocaleString()}/d
                      </span>
                    </div>
                  </div>
                </div>

                {/* Footer Controls */}
                <div className={cn("pt-3 border-t flex items-center justify-between gap-2", isDark ? "border-white/[0.06]" : "border-slate-100")}>
                  <div>
                    <span className={cn("text-[10px] block", isDark ? "text-zinc-500" : "text-slate-400")}>Commitment</span>
                    <span className={cn("font-mono font-bold text-xs sm:text-sm", isDark ? "text-cyan-400" : "text-cyan-700")}>
                      {formatRupiah(svc.monthlyPrice)}
                      <span className={cn("text-[10px] font-normal", isDark ? "text-zinc-500" : "text-slate-400")}>/mo</span>
                    </span>
                  </div>

                  <Link
                    href={`/dashboard/email/${svc.id}`}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer",
                      isDark ? "bg-white/10 hover:bg-white/15 text-white" : "bg-slate-100 hover:bg-slate-200 text-slate-800"
                    )}
                  >
                    <span>Manage</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </motion.div>
            );
          })}

          {/* Deploy New Mail Service Dashed Card */}
          <Link
            href="/dashboard/email/new"
            className={cn(
              "rounded-2xl border-2 border-dashed p-6 transition-all flex flex-col items-center justify-center text-center gap-3 group min-h-[200px] cursor-pointer",
              isDark
                ? "border-white/[0.1] bg-white/[0.01] hover:border-cyan-400/50 hover:bg-cyan-500/[0.03]"
                : "border-slate-300 bg-slate-50/50 hover:border-cyan-500 hover:bg-cyan-50/50"
            )}
          >
            <div
              className={cn(
                "w-12 h-12 rounded-2xl flex items-center justify-center border transition-all group-hover:scale-110",
                isDark
                  ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-400 group-hover:bg-cyan-500/20"
                  : "bg-cyan-50 border-cyan-200 text-cyan-700 group-hover:bg-cyan-100"
              )}
            >
              <Plus className="w-6 h-6" />
            </div>
            <div>
              <h4 className={cn("font-bold text-sm sm:text-base tracking-tight transition-colors group-hover:text-cyan-400", isDark ? "text-white" : "text-slate-900")}>
                Deploy Mail Service
              </h4>
              <p className={cn("text-xs mt-1 max-w-[210px] leading-relaxed", isDark ? "text-zinc-500" : "text-slate-500")}>
                Transactional SMTP relay &amp; IMAP webmail with default masdikacloud.my.id
              </p>
            </div>
          </Link>
        </div>
      )}
    </div>
  );
}
