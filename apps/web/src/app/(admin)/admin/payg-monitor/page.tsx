"use client";
import { useUrlNumber, useUrlString } from "@/lib/useUrlTab";
import { cn } from "@/lib/utils";
import React, { useState, useEffect, Fragment } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Activity, Clock, Loader2, Save, RefreshCw, Terminal, Network, Globe, Package, Info, Users, Layers, Wallet, CheckCircle2, AlertTriangle, XCircle, AlertCircle, ChevronDown, Zap, Mail, Send, Database, HardDrive, UploadCloud, Boxes, AppWindow, Sparkles } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { formatRupiah } from "@/lib/billing";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { UserAvatar } from "@/components/ui/UserAvatar";

interface ServiceInfo {
  id: string;
  type: string;
  name: string;
  ipAddress?: string | null;
  publicIp?: string | null;
  vpsHostname?: string | null;
  hourlyRate: number;
  fullHourlyRate?: number;
  accumulatedCost: number;
  status: string;
  createdAt: string;
}

interface CustomerInfo {
  id: number;
  name: string;
  email: string;
  image?: string | null;
  balance: number;
  totalHourlyBurn: number;
  balanceStatus: 'SUFFICIENT' | 'LOW' | 'EXHAUSTED';
  remainingHours: number;
  remainingDays: number;
  services: ServiceInfo[];
  totalAccumulatedCost: number;
  hasInvoiceThisMonth: boolean;
  lowBalanceAlert?: {
    sentAt: string;
    remainingHours: number;
    balance: number;
    totalHourlyBurn: number;
  } | null;
}

export default function PaygMonitorPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [interval, setIntervalVal] = useState<string>("hourly");
  const [customers, setCustomers] = useState<CustomerInfo[]>([]);
  const [expandedCustomerId, setExpandedCustomerId] = useState<number | null>(null);
  const [customerPage, setCustomerPage] = useUrlNumber("customerPage", 1);
  const customersPerPage = 5;
  const [searchQuery, setSearchQuery] = useUrlString<string>("searchQuery", "");
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUFFICIENT' | 'LOW' | 'EXHAUSTED'>('ALL');
  const [servicePageMap, setServicePageMap] = useState<Record<number, number>>({});
  const servicesPerPage = 5;
  
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [triggeringAlerts, setTriggeringAlerts] = useState(false);
  const [sendingAlert, setSendingAlert] = useState<number | null>(null);

  const handleTriggerAlerts = async () => {
    setTriggeringAlerts(true);
    const toastId = toast.loading("Checking & sending low balance alerts...");
    try {
      const res = await fetch("/api/admin/payg-monitor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "trigger-alerts" }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message, { id: toastId });
        fetchData();
      } else {
        toast.error(data.error || "Failed to trigger alerts", { id: toastId });
      }
    } catch {
      toast.error("Network error while sending alerts", { id: toastId });
    } finally {
      setTriggeringAlerts(false);
    }
  };

  const handleSendSingleAlert = async (userId: number) => {
    setSendingAlert(userId);
    const toastId = toast.loading(`Sending low balance alert to client #${userId}...`);
    try {
      const res = await fetch("/api/admin/payg-monitor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send-single-alert", userId }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message, { id: toastId });
        fetchData();
      } else {
        toast.error(data.error || "Failed to send alert", { id: toastId });
      }
    } catch {
      toast.error("Network error while sending alert", { id: toastId });
    } finally {
      setSendingAlert(null);
    }
  };

  const fetchData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/admin/payg-monitor", { cache: "no-store" });
      const data = await res.json();
      if (!data.error) {
        if (!silent) setIntervalVal(data.interval);
        setCustomers(data.customers || []);
      } else if (!silent) {
        toast.error(data.error);
      }
    } catch {
      if (!silent) toast.error("Failed to load data");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(false);

    let debounceTimer: number | null = null;
    const scheduleSilentRefresh = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        if (document.visibilityState === "visible") {
          fetchData(true);
        }
      }, 250);
    };

    let es: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      es = new EventSource("/api/admin/monitoring/stream?topic=payg");
      es.addEventListener("update", scheduleSilentRefresh);
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchData(true);
      }
    }, 15000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchData(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      if (es) es.close();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/payg-monitor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interval })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
      } else {
        toast.error(data.error);
      }
    } catch {
      toast.error("Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'VPS':
      case 'Cloud VPS':
        return <Terminal className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'Reserved IP':
        return <Network className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'Database':
      case 'Managed DB':
      case 'Managed Database':
        return <Database className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'App Platform':
        return <AppWindow className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'NAT VPS':
        return <Terminal className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'Managed App':
      case 'Managed Apps':
        return <Boxes className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'Object Storage':
        return <HardDrive className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'File CDN':
        return <UploadCloud className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'Email & SMTP Relay':
      case 'Email & SMTP':
      case 'Email':
        return <Mail className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'AI Gateway':
        return <Sparkles className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      case 'Subscription':
        return <Layers className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
      default:
        return <Boxes className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />;
    }
  };

  const filteredCustomers = customers.filter(c => {
    const matchesSearch = (c.name || "").toLowerCase().includes(searchQuery.toLowerCase()) || 
      (c.email || "").toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || c.balanceStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const sufficientCount = customers.filter(c => c.balanceStatus === 'SUFFICIENT').length;
  const lowCount = customers.filter(c => c.balanceStatus === 'LOW').length;
  const unsentLowCount = customers.filter(c => c.balanceStatus === 'LOW' && !c.lowBalanceAlert).length;
  const sentLowCount = customers.filter(c => c.balanceStatus === 'LOW' && !!c.lowBalanceAlert).length;
  const exhaustedCount = customers.filter(c => c.balanceStatus === 'EXHAUSTED').length;
  const totalBurnRate = customers.reduce((acc, c) => acc + c.totalHourlyBurn, 0);
  const totalAccumulatedCost = customers.reduce((acc, c) => acc + c.totalAccumulatedCost, 0);
  const totalServices = customers.reduce((acc, c) => acc + c.services.length, 0);

  const renderBalanceStatusBadge = (cust: CustomerInfo, align: 'center' | 'end' = 'center') => {
    const alignClass = align === 'end' ? 'items-end' : 'items-center';
    if (cust.balanceStatus === 'SUFFICIENT') {
      return (
        <div className={cn("inline-flex flex-col", alignClass)}>
          <span className={cn("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap", isDark ? "bg-emerald-500/15 border border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border border-emerald-200 text-emerald-700")}>
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            Sufficient
          </span>
          <span className={cn("text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap", isDark ? "text-emerald-400/80" : "text-emerald-700")}>
            ~{cust.remainingDays > 0 ? `${cust.remainingDays} days` : `${cust.remainingHours} hrs`}
          </span>
        </div>
      );
    }
    if (cust.balanceStatus === 'LOW') {
      return (
        <div className={cn("inline-flex flex-col", alignClass)}>
          <span className={cn("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap", isDark ? "bg-amber-500/15 border border-amber-500/25 text-amber-400" : "bg-amber-50 border border-amber-200 text-amber-700")}>
            <AlertTriangle className="w-3 h-3 shrink-0" />
            Low Balance
          </span>
          <span className={cn("text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap", isDark ? "text-amber-400/80" : "text-amber-700")}>
            ~{cust.remainingHours} hrs left
          </span>
          {cust.lowBalanceAlert && (
            <span className="text-[9px] text-amber-500/90 flex items-center gap-0.5 mt-0.5 font-medium" title={`Warning email sent on ${new Date(cust.lowBalanceAlert.sentAt).toLocaleString('en-US')}`}>
              <Mail className="w-2.5 h-2.5" /> Email Sent
            </span>
          )}
        </div>
      );
    }
    return (
      <div className={cn("inline-flex flex-col", alignClass)}>
        <span className={cn("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap", isDark ? "bg-rose-500/15 border border-rose-500/25 text-rose-400" : "bg-rose-50 border border-rose-200 text-rose-700")}>
          <XCircle className="w-3 h-3 shrink-0" />
          Exhausted
        </span>
        <span className={cn("text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap", isDark ? "text-rose-400/80" : "text-rose-700")}>
          Top-up Required
        </span>
      </div>
    );
  };

  const renderCustomerDetails = (cust: CustomerInfo) => {
    const pagedServices = cust.services.slice(
      ((servicePageMap[cust.id] || 1) - 1) * servicesPerPage,
      (servicePageMap[cust.id] || 1) * servicesPerPage
    );

    const statusBadgeClass = (status: string) =>
      status === 'RUNNING' || status === 'ACTIVE' || status === 'ATTACHED'
        ? (isDark ? "bg-emerald-500/20 text-emerald-400" : "bg-emerald-50 text-emerald-700")
        : status === 'STOPPED' || status === 'UNATTACHED'
          ? (isDark ? "bg-amber-500/20 text-amber-400" : "bg-amber-50 text-amber-700")
          : (isDark ? "bg-zinc-500/20 text-zinc-400" : "bg-slate-100 text-slate-500");

    return (
      <div className={cn("border rounded-xl p-3 sm:p-5 w-full min-w-0", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-sm" : "bg-white border-slate-200 shadow-sm")}>
        {/* Sufficiency Health Banner */}
        {cust.balanceStatus === 'SUFFICIENT' && (
          <div className={cn("p-3 sm:p-4 rounded-xl border flex items-start gap-2.5 sm:gap-3 mb-4 text-xs transition-all shadow-sm w-full min-w-0", isDark ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300" : "bg-emerald-50 border-emerald-200 text-emerald-800")}>
            <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 mt-0.5 text-emerald-400" />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-emerald-400 text-xs sm:text-sm mb-0.5">Healthy Balance &amp; Normal Operation</div>
              <p className={cn("leading-relaxed break-words whitespace-normal text-[11px] sm:text-xs", isDark ? "text-emerald-200/90" : "text-slate-600")}>
                Current balance is <strong>{formatRupiah(cust.balance)}</strong> with an estimated burn rate of <strong>{formatRupiah(cust.totalHourlyBurn)}/hr</strong>. Balance is sufficient for <strong>~{cust.remainingDays > 0 ? `${cust.remainingDays} days (${cust.remainingHours} hrs)` : `${cust.remainingHours} hrs`}</strong> of continuous operation.
              </p>
            </div>
          </div>
        )}
        {cust.balanceStatus === 'LOW' && (
          <div className={cn("p-3 sm:p-4 rounded-xl border flex items-start gap-2.5 sm:gap-3 mb-4 text-xs transition-all shadow-sm w-full min-w-0", isDark ? "bg-amber-500/10 border-amber-500/25 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
            <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 mt-0.5 text-amber-400" />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-amber-400 text-xs sm:text-sm mb-1 flex items-center justify-between flex-wrap gap-2">
                <span>Warning: Critical Low Balance (&lt; 24 Hours)</span>
                {cust.lowBalanceAlert ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    <Mail className="w-3 h-3 text-amber-400 shrink-0" />
                    Warning Email Sent ({new Date(cust.lowBalanceAlert.sentAt).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' })})
                  </span>
                ) : (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                    Email Not Sent Yet
                  </span>
                )}
              </div>
              <p className={cn("leading-relaxed break-words whitespace-normal text-[11px] sm:text-xs", isDark ? "text-amber-200/90" : "text-slate-600")}>
                Remaining balance is <strong>{formatRupiah(cust.balance)}</strong>, sufficient for only <strong>~{cust.remainingHours} hrs</strong> at <strong>{formatRupiah(cust.totalHourlyBurn)}/hr</strong> burn rate. Recommend customer to top up soon to prevent service suspension.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {cust.lowBalanceAlert ? (
                  <div
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border select-none",
                      isDark
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
                        : "bg-emerald-50 border-emerald-200 text-emerald-800"
                    )}
                    title="Warning email has already been sent to this customer. Exactly 1 email is sent per low-balance incident to prevent spam."
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Alert Already Sent &bull; Anti-Spam Lock Active</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSendSingleAlert(cust.id);
                    }}
                    disabled={sendingAlert === cust.id}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                  >
                    {sendingAlert === cust.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                    <span>Send Warning Email Now</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        {cust.balanceStatus === 'EXHAUSTED' && (
          <div className={cn("p-3 sm:p-4 rounded-xl border flex items-start gap-2.5 sm:gap-3 mb-4 text-xs transition-all shadow-sm w-full min-w-0", isDark ? "bg-rose-500/10 border-rose-500/25 text-rose-300" : "bg-rose-50 border-rose-200 text-rose-800")}>
            <XCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 mt-0.5 text-rose-400" />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-rose-400 text-xs sm:text-sm mb-0.5">Alert: Balance Exhausted (Zero or Negative)</div>
              <p className={cn("leading-relaxed break-words whitespace-normal text-[11px] sm:text-xs", isDark ? "text-rose-200/90" : "text-slate-600")}>
                Current balance of <strong>{formatRupiah(cust.balance)}</strong> is insufficient for the next hourly deduction (requires <strong>{formatRupiah(cust.totalHourlyBurn)}/hr</strong>). Services risk automatic suspension if balance is not topped up immediately.
              </p>
            </div>
          </div>
        )}

        <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
          <h4 className={cn("text-xs sm:text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
            PAYG Service Breakdown ({cust.services.length})
          </h4>
        </div>

        {/* Mobile Service Cards */}
        <div className="md:hidden space-y-2.5">
          {pagedServices.map((svc) => (
            <div key={svc.id} className={cn("rounded-xl border p-3 space-y-2", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50/70 border-slate-200")}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="shrink-0">{getIcon(svc.type)}</div>
                  <div className="min-w-0">
                    <div className={cn("font-semibold text-xs truncate", isDark ? "text-white" : "text-slate-900")}>{svc.name}</div>
                    <div className={cn("text-[10px]", isDark ? "text-zinc-400" : "text-slate-500")}>{svc.type}</div>
                  </div>
                </div>
                <span className={cn("inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0", statusBadgeClass(svc.status))}>
                  {svc.status}
                </span>
              </div>
              {(svc.ipAddress || svc.publicIp || (svc.type === 'Reserved IP' && svc.vpsHostname)) && (
                <div className="flex flex-wrap gap-1.5">
                  {svc.type === 'VPS' && svc.ipAddress && (
                    <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border", isDark ? "bg-zinc-900/80 border-white/10 text-zinc-300" : "bg-slate-100 border-slate-200 text-slate-700")}>
                      <Network className="w-2.5 h-2.5 text-zinc-400" />
                      {svc.ipAddress}
                    </span>
                  )}
                  {svc.publicIp && (
                    <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border font-semibold", isDark ? "bg-cyan-950/40 border-cyan-800/50 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                      <Globe className="w-2.5 h-2.5" />
                      {svc.publicIp}
                    </span>
                  )}
                  {svc.type === 'Reserved IP' && svc.vpsHostname && (
                    <span className={cn("text-[10px] px-1.5 py-0.5 rounded border", isDark ? "bg-white/[0.04] border-white/10 text-zinc-400" : "bg-slate-100 border-slate-200 text-slate-500")}>
                      → {svc.vpsHostname}
                    </span>
                  )}
                </div>
              )}
              <div className={cn("grid grid-cols-2 gap-2 pt-2 border-t text-[11px]", isDark ? "border-white/[0.06]" : "border-slate-200/80")}>
                <div>
                  <span className={cn("block text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>Hourly Rate</span>
                  <span className={cn("font-semibold", isDark ? "text-cyan-400" : "text-cyan-700")}>{formatRupiah(svc.hourlyRate)}/hr</span>
                </div>
                <div className="text-right">
                  <span className={cn("block text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>Accumulated</span>
                  <span className={cn("font-bold", isDark ? "text-slate-200" : "text-slate-900")}>{formatRupiah(svc.accumulatedCost)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Service Table */}
        <div className="hidden md:block overflow-x-auto scrollbar-none">
          <table className="w-full text-left text-xs">
            <thead className={cn("text-[11px] sm:text-xs uppercase tracking-wider", isDark ? "bg-[#0a0a0c] text-slate-400 border-b border-white/[0.08] font-semibold" : "bg-slate-50 text-slate-500 border-b border-slate-200 font-semibold")}>
              <tr>
                <th className="py-2.5 px-3 rounded-l-lg font-medium w-[32%]">Service</th>
                <th className="py-2.5 px-3 font-medium w-[14%]">Type</th>
                <th className="py-2.5 px-3 font-medium text-right w-[18%]">Hourly Rate</th>
                <th className="py-2.5 px-3 font-medium text-right w-[18%]">Accumulated</th>
                <th className="py-2.5 px-3 rounded-r-lg font-medium text-center w-[18%]">Status</th>
              </tr>
            </thead>
            <tbody className={cn("divide-y", isDark ? "divide-slate-800/80" : "divide-slate-200")}>
              {pagedServices.map((svc) => (
                <tr key={svc.id} className={cn("transition-colors", isDark ? "hover:bg-white/5" : "hover:bg-slate-50/80")}>
                  <td className={cn("py-2.5 px-3 font-medium flex items-center gap-2 flex-wrap", isDark ? "text-white" : "text-slate-900")}>
                    <div className="flex items-center gap-2">
                      {getIcon(svc.type)}
                      <span className="truncate">{svc.name}</span>
                    </div>
                    {svc.type === 'VPS' && svc.ipAddress && (
                      <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono border shrink-0", isDark ? "bg-zinc-900/80 border-white/10 text-zinc-300" : "bg-slate-100 border-slate-200 text-slate-700")} title="Local IP">
                        <Network className="w-3 h-3 text-zinc-400" />
                        {svc.ipAddress}
                      </span>
                    )}
                    {svc.publicIp && (
                      <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono border font-semibold shrink-0", isDark ? "bg-cyan-950/40 border-cyan-800/50 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")} title="Public IP">
                        <Globe className="w-3 h-3" />
                        {svc.publicIp}
                      </span>
                    )}
                    {svc.type === 'Reserved IP' && svc.vpsHostname && (
                      <span className={cn("text-[10px] font-normal px-1.5 py-0.5 rounded border shrink-0", isDark ? "bg-white/[0.04] border-white/10 text-zinc-400" : "bg-slate-100 border-slate-200 text-slate-500")} title={`Attached to ${svc.vpsHostname}`}>
                        → {svc.vpsHostname}
                      </span>
                    )}
                  </td>
                  <td className={cn("py-2.5 px-3", isDark ? "text-zinc-400" : "text-slate-500")}>{svc.type}</td>
                  <td className={cn("py-2.5 px-3 text-right font-medium whitespace-nowrap", isDark ? "text-cyan-400" : "text-cyan-700")}>
                    {formatRupiah(svc.hourlyRate)}
                    {svc.fullHourlyRate !== undefined && svc.fullHourlyRate !== svc.hourlyRate && (
                      <div className={cn("text-[10px] font-normal", isDark ? "text-zinc-500" : "text-slate-400")} title="Full reservation rate applies continuously.">
                        <span className="line-through">{formatRupiah(svc.fullHourlyRate)}</span> storage only
                      </div>
                    )}
                  </td>
                  <td className={cn("py-2.5 px-3 text-right font-bold whitespace-nowrap", isDark ? "text-slate-200" : "text-slate-900")}>{formatRupiah(svc.accumulatedCost)}</td>
                  <td className="py-2.5 px-3 text-center">
                    <span className={cn("inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold uppercase", statusBadgeClass(svc.status))}>
                      {svc.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {cust.services.length > servicesPerPage && (
          <div className={cn("flex flex-col sm:flex-row items-center justify-between gap-2 mt-3 pt-3 border-t", isDark ? "border-white/[0.08]" : "border-slate-200")}>
            <p className={cn("text-xs text-center sm:text-left", isDark ? "text-zinc-500" : "text-slate-500")}>
              Showing {((servicePageMap[cust.id] || 1) - 1) * servicesPerPage + 1} to {Math.min((servicePageMap[cust.id] || 1) * servicesPerPage, cust.services.length)} of {cust.services.length} services
            </p>
            <Pagination
              compact
              currentPage={servicePageMap[cust.id] || 1}
              totalPages={Math.ceil(cust.services.length / servicesPerPage)}
              onPageChange={(p) => setServicePageMap(prev => ({ ...prev, [cust.id]: p }))}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row md:items-end justify-between gap-4 sm:gap-6">
        <div>
          <h1 className={cn("text-xl sm:text-2xl font-bold mb-1 tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            PAYG Billing Monitor
          </h1>
          <p className={cn("text-xs sm:text-sm font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
            Monitor customer balance sufficiency, estimated runtime, hourly burn rate, and billing cycle rotation.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <div className={cn("px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg font-semibold text-xs border text-center flex items-center justify-center whitespace-nowrap", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
            <Users className="w-3.5 h-3.5 mr-1.5 shrink-0 hidden sm:inline" />
            <span>Total: <strong>{customers.length}</strong></span>
          </div>
          <button 
            type="button"
            onClick={() => fetchData(false)}
            disabled={loading}
            className={cn("justify-center px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 border cursor-pointer whitespace-nowrap disabled:opacity-50", isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
          >
            <RefreshCw className={cn("w-3.5 h-3.5 shrink-0", loading ? 'animate-spin' : '')} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Stat Cards - 4 Key Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Total Customers */}
        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-2 sm:mb-3">
            <span className={cn("text-[10px] sm:text-xs font-semibold uppercase tracking-tight sm:tracking-wider leading-tight min-w-0 pr-1 break-words", isDark ? "text-zinc-400" : "text-slate-500")}>Total Customers</span>
            <div className={cn("w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-lg sm:rounded-xl border flex items-center justify-center shrink-0 -mt-0.5", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {customers.length}
          </div>
          <div className={cn("mt-1 sm:mt-2 text-[10px] sm:text-xs font-medium truncate", isDark ? "text-cyan-400" : "text-cyan-700")}>
            {totalServices} Active Services
          </div>
        </div>

        {/* Card 2: Hourly Burn Rate */}
        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-2 sm:mb-3">
            <span className={cn("text-[10px] sm:text-xs font-semibold uppercase tracking-tight sm:tracking-wider leading-tight min-w-0 pr-1 break-words", isDark ? "text-zinc-400" : "text-slate-500")}>Hourly Burn Rate</span>
            <div className={cn("w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-lg sm:rounded-xl border flex items-center justify-center shrink-0 -mt-0.5", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight text-cyan-400 truncate")}>
            {formatRupiah(totalBurnRate)}<span className="text-xs font-normal text-zinc-400">/hr</span>
          </div>
          <div className={cn("mt-1 sm:mt-2 text-[10px] sm:text-xs font-medium truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
            ~{formatRupiah(totalBurnRate * 720)}/mo projected
          </div>
        </div>

        {/* Card 3: Total Accumulated Cost (Unbilled Cycle) */}
        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-2 sm:mb-3">
            <span className={cn("text-[10px] sm:text-xs font-semibold uppercase tracking-tight sm:tracking-wider leading-tight min-w-0 pr-1 break-words", isDark ? "text-zinc-400" : "text-slate-500")}>Total Accumulated</span>
            <div className={cn("w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-lg sm:rounded-xl border flex items-center justify-center shrink-0 -mt-0.5", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight text-cyan-400 truncate")}>
            {formatRupiah(totalAccumulatedCost)}
          </div>
          <div className={cn("mt-1 sm:mt-2 text-[10px] sm:text-xs font-medium truncate", isDark ? "text-cyan-400" : "text-cyan-700")}>
            Current Cycle Unbilled
          </div>
        </div>

        {/* Card 4: Needs Top-up / Balance Alert */}
        <div 
          onClick={() => { setStatusFilter(statusFilter === 'LOW' ? 'ALL' : 'LOW'); setCustomerPage(1); }}
          className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-3.5 sm:p-5 transition-colors cursor-pointer group", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md hover:border-amber-500/40" : "bg-white border-slate-200 shadow-sm hover:border-amber-500/40")}
        >
          <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-2 sm:mb-3">
            <span className={cn("text-[10px] sm:text-xs font-semibold uppercase tracking-tight sm:tracking-wider leading-tight min-w-0 pr-1 break-words", isDark ? "text-zinc-400" : "text-slate-500")}>Needs Top-up</span>
            <div className={cn("w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-lg sm:rounded-xl border flex items-center justify-center shrink-0 -mt-0.5", (lowCount + exhaustedCount) > 0 ? (isDark ? "bg-amber-500/15 border-amber-500/25 text-amber-400" : "bg-amber-50 border-amber-200 text-amber-600") : (isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600"))}>
              {(lowCount + exhaustedCount) > 0 ? <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> : <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />}
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", (lowCount + exhaustedCount) > 0 ? "text-amber-400" : "text-cyan-400")}>
            {lowCount + exhaustedCount}
          </div>
          <div className={cn("mt-1 sm:mt-2 text-[10px] sm:text-xs font-medium truncate", (lowCount + exhaustedCount) > 0 ? "text-amber-500" : "text-cyan-400")}>
            {exhaustedCount > 0 ? `${exhaustedCount} Exhausted, ${lowCount} Low` : (lowCount > 0 ? 'Low (<24 hrs)' : 'All Accounts Healthy')}
          </div>
        </div>
      </div>

      {/* Billing Deduction Frequency & Automation Settings */}
      <div className={cn("border rounded-2xl p-4 sm:p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Clock className="w-5 h-5 shrink-0" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Billing Deduction Interval
                </h2>
                <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full border", interval === 'hourly' ? (isDark ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border-emerald-200 text-emerald-700") : (isDark ? "bg-amber-500/15 border-amber-500/25 text-amber-400" : "bg-amber-50 border-amber-200 text-amber-700"))}>
                  {interval === 'hourly' ? 'Hourly Active' : 'Minutely Testing'}
                </span>
              </div>
              <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                Cron execution frequency for automated PAYG deductions (docker schedule: <code className="px-1 py-0.5 rounded bg-black/20 dark:bg-black/40 font-mono text-[11px]">* * * * *</code>).
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <div className="w-full sm:w-60">
              <Select
                value={interval}
                onChange={(val) => setIntervalVal(val)}
                options={[
                  { value: "hourly", label: "Hourly (Normal Production)" },
                  { value: "minutely", label: "Minutely (Fast Testing)" }
                ]}
                placeholder="Select frequency..."
                className={cn("w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm", isDark ? "border-white/[0.08] bg-[#0a0a0c] text-white" : "border-slate-200 bg-slate-50 text-slate-900")}
              />
            </div>
            <button
              onClick={handleSave}
              disabled={saving || loading}
              className="px-4 py-2 rounded-md font-bold text-xs bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Save className="w-3.5 h-3.5 shrink-0" />}
              <span>Save Setting</span>
            </button>
          </div>
        </div>
      </div>

      {/* Full-width Active PAYG Customers Card */}
      <div className={cn("border rounded-2xl p-4 sm:p-6 w-full", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-5">
          <div>
            <h2 className={cn("text-base sm:text-sm sm:text-base font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Activity className={cn("w-4 h-4 sm:w-5 sm:h-5", isDark ? "text-cyan-400" : "text-cyan-700")} />
              Active PAYG Customers ({filteredCustomers.length})
            </h2>
            <p className={cn("text-xs font-normal mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
              Monitor account balances, hourly burn deductions, and service runtime
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap w-full sm:w-auto">
            <button
              onClick={handleTriggerAlerts}
              disabled={triggeringAlerts || loading || unsentLowCount === 0}
              className={cn(
                "px-3.5 py-2 rounded-md font-bold text-xs border transition-all flex items-center gap-1.5 whitespace-nowrap shadow-xs",
                unsentLowCount > 0
                  ? (isDark ? "bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30 cursor-pointer" : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100 cursor-pointer")
                  : sentLowCount > 0
                    ? (isDark ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400 cursor-default" : "bg-emerald-50 border-emerald-200 text-emerald-800 cursor-default")
                    : (isDark ? "bg-white/5 border-white/[0.08] text-zinc-400 cursor-default" : "bg-slate-100 border-slate-200 text-slate-600 cursor-default")
              )}
              title={
                unsentLowCount > 0
                  ? `Send warning email to ${unsentLowCount} customer(s) with low balance`
                  : sentLowCount > 0
                    ? `All ${sentLowCount} low balance customer(s) have already received an email. Anti-spam strictly prevents duplicate emails.`
                    : "No customers currently require low balance warnings"
              }
            >
              {triggeringAlerts ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : unsentLowCount > 0 ? (
                <Mail className="w-3.5 h-3.5 text-amber-400" />
              ) : sentLowCount > 0 ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Mail className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>
                {unsentLowCount > 0
                  ? `Send Low Balance Alerts (${unsentLowCount})`
                  : sentLowCount > 0
                    ? `All Alerts Sent (${sentLowCount} Notified)`
                    : `No Pending Alerts`}
              </span>
            </button>
            <div className="relative w-full sm:w-64 shrink-0">
              <input
                type="text"
                placeholder="Search name or email..."
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setCustomerPage(1); }}
                className={cn("w-full border rounded-xl pl-3.5 pr-4 py-2 text-xs sm:text-sm focus:outline-none focus:border-cyan-500 transition-colors", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
              />
            </div>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-4">
          {(
            [
              { key: 'ALL' as const, label: 'All Status', count: customers.length },
              { key: 'SUFFICIENT' as const, label: 'Sufficient', count: sufficientCount },
              { key: 'LOW' as const, label: 'Low Balance', count: lowCount },
              { key: 'EXHAUSTED' as const, label: 'Exhausted', count: exhaustedCount },
            ]
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => { setStatusFilter(tab.key); setCustomerPage(1); }}
              className={cn(
                "px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs font-semibold transition-all border flex items-center gap-1.5 cursor-pointer",
                statusFilter === tab.key
                  ? (isDark ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300 shadow-sm" : "bg-cyan-50 border-cyan-400 text-cyan-800 shadow-sm")
                  : (isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-white hover:border-slate-700" : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900")
              )}
            >
              <span>{tab.label}</span>
              <span className={cn(
                "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
                statusFilter === tab.key
                  ? (isDark ? "bg-cyan-500/30 text-cyan-200" : "bg-cyan-200 text-cyan-900")
                  : (isDark ? "bg-slate-800 text-zinc-400" : "bg-slate-200 text-slate-700")
              )}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
        
        {loading ? (
          <div className={cn("flex flex-col items-center justify-center h-48 gap-3", isDark ? "text-zinc-400" : "text-slate-500")}>
            <Loader2 className={cn("w-6 h-6 animate-spin", isDark ? "text-cyan-400" : "text-cyan-700")} />
            <p>Loading data...</p>
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className={cn(
            "flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl border transition-all my-2",
            isDark 
              ? "bg-[#0a0a0c]/60 border-white/[0.08] text-zinc-400" 
              : "bg-slate-50/70 border-slate-200 text-slate-500"
          )}>
            <div className={cn(
              "w-12 h-12 rounded-2xl flex items-center justify-center mb-3 shadow-inner",
              isDark ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20" : "bg-cyan-50 text-cyan-600 border border-cyan-200"
            )}>
              <Activity className="w-6 h-6 animate-pulse" />
            </div>
            <p className={cn("text-sm font-semibold", isDark ? "text-white" : "text-slate-800")}>
              No active Pay-As-You-Go customers found
            </p>
            <p className={cn("text-xs mt-1 max-w-sm leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
              {searchQuery || statusFilter !== 'ALL'
                ? "No customers matched your filter criteria. Try resetting the search or filter tab."
                : "There are currently no customers with active Pay-As-You-Go services."}
            </p>
            {(searchQuery || statusFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("ALL");
                  setCustomerPage(1);
                }}
                className={cn(
                  "mt-3 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer shadow-xs",
                  isDark
                    ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20"
                    : "bg-cyan-50 border-cyan-300 text-cyan-700 hover:bg-cyan-100"
                )}
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Accordion Card View */}
            <div className="lg:hidden space-y-3">
              {filteredCustomers.slice((customerPage - 1) * customersPerPage, customerPage * customersPerPage).map((cust) => {
                const isExpanded = expandedCustomerId === cust.id;
                return (
                  <div
                    key={cust.id}
                    className={cn(
                      "rounded-2xl border overflow-hidden transition-colors",
                      isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50/50 border-slate-200",
                      isExpanded && (isDark ? "border-cyan-500/30" : "border-cyan-300")
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedCustomerId(isExpanded ? null : cust.id)}
                      className={cn("w-full text-left p-3.5 transition-colors cursor-pointer", isDark ? "hover:bg-white/[0.03]" : "hover:bg-slate-100/60")}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <ChevronDown className={cn("w-4 h-4 text-zinc-500 transition-transform shrink-0", isExpanded && "rotate-180 text-cyan-400")} />
                          <UserAvatar
                            image={cust.image}
                            email={cust.email}
                            name={cust.name}
                            size="md"
                            isDark={isDark}
                          />
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/admin/customers/${cust.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className={cn(
                                "font-bold text-xs sm:text-sm truncate block hover:underline transition-colors",
                                isDark ? "text-white hover:text-cyan-400" : "text-slate-900 hover:text-cyan-700"
                              )}
                            >
                              {cust.name}
                            </Link>
                            <div className={cn("text-[11px] truncate", isDark ? "text-zinc-500" : "text-slate-500")}>{cust.email}</div>
                          </div>
                        </div>
                        <div className="shrink-0">
                          {renderBalanceStatusBadge(cust, 'end')}
                        </div>
                      </div>

                      <div className={cn("grid grid-cols-3 gap-2 mt-3 pt-3 border-t", isDark ? "border-white/[0.06]" : "border-slate-200/80")}>
                        <div className="min-w-0">
                          <div className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>Balance</div>
                          <div className={cn("font-bold text-xs truncate", cust.balance <= 0 ? "text-rose-400" : cust.balanceStatus === 'LOW' ? "text-amber-400" : (isDark ? "text-slate-100" : "text-slate-900"))}>
                            {formatRupiah(cust.balance)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>Burn Rate</div>
                          <div className={cn("font-semibold text-xs truncate", isDark ? "text-cyan-400" : "text-cyan-700")}>
                            {formatRupiah(cust.totalHourlyBurn)}/hr
                          </div>
                        </div>
                        <div className="min-w-0 text-right">
                          <div className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>Unbilled ({cust.services.length})</div>
                          <div className={cn("font-bold text-xs truncate", isDark ? "text-slate-200" : "text-slate-900")}>
                            {formatRupiah(cust.totalAccumulatedCost)}
                          </div>
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className={cn("p-3 border-t", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                        {renderCustomerDetails(cust)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden lg:block overflow-x-auto scrollbar-none">
              <table className="w-full text-left text-xs sm:text-sm">
              <thead className={cn("text-[11px] sm:text-xs uppercase tracking-wider", isDark ? "bg-[#0a0a0c] text-slate-400 border-b border-white/[0.08] font-semibold" : "bg-slate-50 text-slate-500 border-b border-slate-200 font-semibold")}>
                <tr>
                  <th className="py-3 px-3 sm:px-4 rounded-l-lg font-semibold w-[26%]">
                    <div>Customer</div>
                    <div className="text-[9px] font-normal text-zinc-500 normal-case tracking-normal">click row for details</div>
                  </th>
                  <th className="py-3 px-3 sm:px-4 font-semibold text-right w-[15%]">
                    <div>Customer Balance</div>
                    <div className="text-[9px] font-normal text-zinc-500 normal-case tracking-normal">remaining balance</div>
                  </th>
                  <th className="py-3 px-3 sm:px-4 font-semibold text-right w-[14%]">
                    <div>Hourly Rate</div>
                    <div className="text-[9px] font-normal text-cyan-400 normal-case tracking-normal">burn rate</div>
                  </th>
                  <th className="py-3 px-3 sm:px-4 font-semibold text-center w-[18%]">
                    <div>Balance Status</div>
                    <div className="text-[9px] font-normal text-zinc-500 normal-case tracking-normal">balance runtime</div>
                  </th>
                  <th className="py-3 px-2 sm:px-3 font-semibold text-center w-[10%]">
                    <div>Services</div>
                    <div className="text-[9px] font-normal text-zinc-500 normal-case tracking-normal">active units</div>
                  </th>
                  <th className="py-3 px-3 sm:px-4 rounded-r-lg font-semibold text-right w-[17%]">
                    <div>Unbilled Cycle</div>
                    <div className="text-[9px] font-normal text-emerald-400 normal-case tracking-normal">accumulated cost</div>
                  </th>
                </tr>
              </thead>
              <tbody className={cn("divide-y", isDark ? "divide-slate-800/80" : "divide-slate-200")}>
                {filteredCustomers.slice((customerPage - 1) * customersPerPage, customerPage * customersPerPage).map((cust) => (
                  <Fragment key={cust.id}>
                    <tr 
                      className={cn("transition-colors cursor-pointer group", isDark ? "hover:bg-white/5" : "hover:bg-slate-50/80", expandedCustomerId === cust.id ? (isDark ? "bg-white/[0.03]" : "bg-slate-50/60") : "")}
                      onClick={() => setExpandedCustomerId(expandedCustomerId === cust.id ? null : cust.id)}
                    >
                      <td className="py-3 sm:py-4 px-3 sm:px-4">
                        <div className="flex items-center gap-2.5 sm:gap-3">
                          <ChevronDown className={cn("w-4 h-4 text-zinc-500 transition-transform shrink-0", expandedCustomerId === cust.id ? "rotate-180 text-cyan-400" : "group-hover:text-zinc-300")} />
                          <UserAvatar
                            image={cust.image}
                            email={cust.email}
                            name={cust.name}
                            size="md"
                            isDark={isDark}
                          />
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/admin/customers/${cust.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className={cn(
                                "font-bold text-xs sm:text-sm truncate block hover:underline transition-colors",
                                isDark ? "text-white hover:text-cyan-400" : "text-slate-900 hover:text-cyan-700"
                              )}
                            >
                              {cust.name}
                            </Link>
                            <div className={cn("text-[10px] sm:text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>{cust.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className={cn("py-3 sm:py-4 px-3 sm:px-4 text-right font-bold text-xs sm:text-sm whitespace-nowrap", cust.balance <= 0 ? "text-rose-400" : cust.balanceStatus === 'LOW' ? "text-amber-400" : (isDark ? "text-slate-100" : "text-slate-900"))}>
                        {formatRupiah(cust.balance)}
                      </td>
                      <td className={cn("py-3 sm:py-4 px-3 sm:px-4 text-right font-semibold text-xs sm:text-sm whitespace-nowrap", isDark ? "text-cyan-400" : "text-cyan-700")}>
                        {formatRupiah(cust.totalHourlyBurn)}<span className="text-[10px] font-normal text-zinc-500">/hr</span>
                      </td>
                      <td className="py-3 sm:py-4 px-3 sm:px-4 text-center">
                        {cust.balanceStatus === 'SUFFICIENT' ? (
                          <div className="inline-flex flex-col items-center">
                            <span className={cn("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap", isDark ? "bg-emerald-500/15 border border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border border-emerald-200 text-emerald-700")}>
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              Sufficient
                            </span>
                            <span className={cn("text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap", isDark ? "text-emerald-400/80" : "text-emerald-700")}>
                              ~{cust.remainingDays > 0 ? `${cust.remainingDays} days` : `${cust.remainingHours} hrs`}
                            </span>
                          </div>
                        ) : cust.balanceStatus === 'LOW' ? (
                          <div className="inline-flex flex-col items-center">
                            <span className={cn("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap", isDark ? "bg-amber-500/15 border border-amber-500/25 text-amber-400" : "bg-amber-50 border border-amber-200 text-amber-700")}>
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Low Balance
                            </span>
                            <span className={cn("text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap", isDark ? "text-amber-400/80" : "text-amber-700")}>
                              ~{cust.remainingHours} hrs left
                            </span>
                            {cust.lowBalanceAlert && (
                              <span className="text-[9px] text-amber-500/90 flex items-center gap-0.5 mt-0.5 font-medium" title={`Warning email sent on ${new Date(cust.lowBalanceAlert.sentAt).toLocaleString('en-US')}`}>
                                <Mail className="w-2.5 h-2.5" /> Email Sent
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="inline-flex flex-col items-center">
                            <span className={cn("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap", isDark ? "bg-rose-500/15 border border-rose-500/25 text-rose-400" : "bg-rose-50 border border-rose-200 text-rose-700")}>
                              <XCircle className="w-3 h-3 shrink-0" />
                              Exhausted
                            </span>
                            <span className={cn("text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap", isDark ? "text-rose-400/80" : "text-rose-700")}>
                              Top-up Required
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 sm:py-4 px-2 sm:px-3 text-center">
                        <span className={cn("inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-full font-bold text-xs border", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                          {cust.services.length}
                        </span>
                      </td>
                      <td className={cn("py-3 sm:py-4 px-3 sm:px-4 text-right font-bold text-xs sm:text-sm whitespace-nowrap", isDark ? "text-slate-300" : "text-slate-900")}>
                        {formatRupiah(cust.totalAccumulatedCost)}
                      </td>
                    </tr>
                    {expandedCustomerId === cust.id && (
                      <tr className={cn(isDark ? "bg-[#0a0a0c]/50" : "bg-slate-50/70")}>
                        <td colSpan={6} className={cn("p-3 sm:p-5 border-b", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                          {renderCustomerDetails(cust)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            </div>
            {filteredCustomers.length > customersPerPage && (
              <div className={cn("p-4 border-t", isDark ? "bg-[#0a0a0c]/50 border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <Pagination 
                  currentPage={customerPage} 
                  totalPages={Math.ceil(filteredCustomers.length / customersPerPage)} 
                  onPageChange={setCustomerPage} 
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
