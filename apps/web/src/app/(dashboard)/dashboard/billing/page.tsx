'use client';

import { useUrlNumber, useUrlString } from "@/lib/useUrlTab";
import { useState, useEffect } from "react";
import { Receipt, Globe, Clock, CheckCircle, CheckCircle2, XCircle, CreditCard, ExternalLink, ArrowUpCircle, Printer, Plus, X, Wallet, Building2, Store, QrCode, Database, Layers, ArrowRight, RefreshCw, HardDrive, Cloud, Activity, Music, PlaySquare, FileText, Code2, Server, Terminal, Network, Box, Boxes, Loader2, Search, Calendar, Filter, AppWindow, Mail, Send, Lock, ShieldCheck, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { formatRupiah, getCycleText } from "@/lib/billing";
import { AnimatedBalance } from "@/components/ui/AnimatedBalance";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { Pagination } from "@/components/ui/Pagination";
import { useTheme } from "@/components/ThemeProvider";
import { getInvoiceServiceIcon, InvoiceItemDescription } from "@/components/invoice/InvoiceServiceIcon";
import { ChangePaymentMethodModal } from "@/components/invoice/ChangePaymentMethodModal";
import { formatEmailStorageLabel } from "@/lib/email-service-plans";

export default function CustomerBillingPage() {
  const fetchBilling = async () => {
    try {
      const res = await fetch("/api/user/billing");
      if (res.ok) {
        const json = await res.json();
        setData({
          subscriptions: json.data.subscriptions || [],
          invoices: json.data.invoices || [],
          vpsServices: json.data.vpsServices || [],
          reservedIps: json.data.reservedIps || [],
          databases: json.data.databases || [],
          appServices: json.data.appServices || [],
          appPlatformServices: json.data.appPlatformServices || [],
          objectStorageServices: json.data.objectStorageServices || [],
          emailServices: json.data.emailServices || [],
          whatsappServices: json.data.whatsappServices || [],
          natVpsServices: json.data.natVpsServices || [],
          balance: json.data.balance || 0,
          activeMonthlyCommitment: Number(json.data.activeMonthlyCommitment || 0),
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const [data, setData] = useState<{
    subscriptions: any[];
    invoices: any[];
    vpsServices: any[];
    reservedIps: any[];
    databases: any[];
    appServices: any[];
    appPlatformServices: any[];
    objectStorageServices: any[];
    emailServices?: any[];
    whatsappServices?: any[];
    natVpsServices?: any[];
    balance: number;
    activeMonthlyCommitment?: number;
  }>({
    subscriptions: [],
    invoices: [],
    vpsServices: [],
    reservedIps: [],
    databases: [],
    appServices: [],
    appPlatformServices: [],
    objectStorageServices: [],
    emailServices: [],
    whatsappServices: [],
    natVpsServices: [],
    balance: 0,
    activeMonthlyCommitment: 0,
  });
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const { theme } = useTheme();
  const isDark = theme === "dark";
  

  
  // Pagination State
  const [page, setPage] = useUrlNumber("page", 1);
  const itemsPerPage = 10;
  const [servicesPage, setServicesPage] = useUrlNumber("servicesPage", 1);
  const servicesPerPage = 4;
  const [searchQuery, setSearchQuery] = useUrlString<string>("searchQuery", "");
  const [selectedDate, setSelectedDate] = useUrlString<string>("selectedDate", "");

  // Balance Transfer Modal State
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showTransferConfirmModal, setShowTransferConfirmModal] = useState(false);
  const [transferEmail, setTransferEmail] = useState("");
  const [verifiedRecipient, setVerifiedRecipient] = useState<{ name: string; maskedEmail: string } | null>(null);
  const [verifyingRecipient, setVerifyingRecipient] = useState(false);
  const [recipientError, setRecipientError] = useState<string | null>(null);
  const [transferAmount, setTransferAmount] = useState("10000");
  const [transferNote, setTransferNote] = useState("");
  const [transferTotpCode, setTransferTotpCode] = useState("");
  const [transferRequires2fa, setTransferRequires2fa] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const handleVerifyRecipient = async () => {
    const cleanEmail = transferEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setRecipientError("Enter recipient email address.");
      return;
    }
    setVerifyingRecipient(true);
    setRecipientError(null);
    try {
      const res = await fetch(`/api/user/balance-transfer?email=${encodeURIComponent(cleanEmail)}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setVerifiedRecipient(null);
        setRecipientError(json.error || "Recipient account not found.");
        return;
      }
      setVerifiedRecipient(json.recipient);
      setRecipientError(null);
    } catch {
      setRecipientError("Failed to verify recipient account.");
    } finally {
      setVerifyingRecipient(false);
    }
  };

  const handleConfirmTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(transferAmount);
    if (!Number.isSafeInteger(amountNum) || amountNum < 1000) {
      toast.error("Minimum transfer amount is Rp 1.000");
      return;
    }
    if (!verifiedRecipient) {
      toast.error("Please verify the recipient email first.");
      return;
    }
    setShowTransferConfirmModal(true);
  };

  const executeTransfer = async () => {
    const amountNum = Number(transferAmount);
    if (!Number.isSafeInteger(amountNum) || amountNum < 1000 || !verifiedRecipient) {
      return;
    }
    setTransferring(true);
    try {
      const res = await fetch("/api/user/balance-transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientEmail: transferEmail.trim().toLowerCase(),
          amount: amountNum,
          note: transferNote.trim() || undefined,
          totpCode: transferTotpCode.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.requires2fa) {
          setTransferRequires2fa(true);
          setShowTransferConfirmModal(false);
        }
        toast.error(json.error || "Balance transfer failed");
        return;
      }
      toast.success(
        `Transferred ${formatRupiah(amountNum)} to ${json.data.recipientName} (${json.data.recipientEmail})`
      );
      setShowTransferConfirmModal(false);
      setShowTransferModal(false);
      setTransferEmail("");
      setVerifiedRecipient(null);
      setRecipientError(null);
      setTransferAmount("10000");
      setTransferNote("");
      setTransferTotpCode("");
      setTransferRequires2fa(false);
      await fetchBilling();
      window.dispatchEvent(new Event("balance-updated"));
    } catch {
      toast.error("Failed to process balance transfer");
    } finally {
      setTransferring(false);
    }
  };

  const filteredInvoices = data.invoices.filter((inv) => {
    const invDate = new Date(inv.createdAt);

    if (selectedDate) {
      const invDateStr = invDate.toLocaleDateString('en-CA');
      if (invDateStr !== selectedDate) return false;
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const invNumber = (inv.invoiceNumber || inv.merchantOrderId || "").toLowerCase();
      const status = (inv.status || "").toLowerCase();
      const desc = inv.type === 'TOP_UP' ? 'account top up' :
                   inv.type === 'VPS' || inv.type === 'VPS_UPGRADE' ? `cloud vps ${inv.vpsService?.hostname || ''}` :
                   inv.type === 'IP_RESERVATION' ? 'reserved ip' :
                   inv.type === 'SUBSCRIPTION' ? (inv.vpsService?.hostname || `${inv.subscription?.plan?.service || ''} ${inv.subscription?.plan?.name || ''}`) : '';
      const dateFormatted = invDate.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' }).toLowerCase();
      if (!invNumber.includes(q) && !desc.toLowerCase().includes(q) && !status.includes(q) && !dateFormatted.includes(q)) {
        return false;
      }
    }
    return true;
  });

  useEffect(() => {
    fetchBilling();
    // Real-time polling every 15 seconds
    const interval = setInterval(fetchBilling, 15000);
    return () => clearInterval(interval);
  }, []);

  const [switchMethodInvoice, setSwitchMethodInvoice] = useState<any>(null);





  const handleToggleAutoRenew = async (serviceId: number | string, serviceType: string, currentStatus: boolean) => {
    const toggleId = `${serviceType}-${serviceId}`;
    if (toggling === toggleId) return;
    setToggling(toggleId);
    const toastId = toast.loading("Updating auto-renew setting...");
    try {
      const res = await fetch("/api/user/billing/toggle-autorenew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceId, serviceType, autoRenew: !currentStatus })
      });
      const json = await res.json();
      if (res.ok) {
        if (json.warning === 'INSUFFICIENT_BALANCE') {
          toast.warning(json.message, { id: toastId, duration: 6000 });
        } else {
          toast.success(json.message || "Auto-renew setting updated!", { id: toastId });
        }
        await fetchBilling(); // Refresh data
      } else {
        toast.error(json.error || "Failed to update setting", { id: toastId });
      }
    } catch (error) {
      toast.error("An error occurred", { id: toastId });
    } finally {
      setToggling(null);
    }
  };

  const activeSubscriptions = data.subscriptions.filter(s => s.status === 'ACTIVE' || s.status === 'SUSPENDED');
  const activeVps = data.vpsServices.filter(s => s.status === 'RUNNING' || s.status === 'STOPPED' || s.status === 'SUSPENDED');
  const activeDbs = (data.databases || []).filter(d => d.status === 'RUNNING' || d.status === 'STOPPED' || d.status === 'SUSPENDED');
  const activeApps = (data.appServices || []).filter(a => a.status === 'RUNNING' || a.status === 'STOPPED' || a.status === 'SUSPENDED');
  const activeAppPlatforms = (data.appPlatformServices || []).filter(a => a.status === 'RUNNING' || a.status === 'STOPPED' || a.status === 'SUSPENDED');
  const activeObjStorages = ((data as any).objectStorageServices || []).filter((o: any) => o.status === 'RUNNING' || o.status === 'STOPPED' || o.status === 'SUSPENDED');
  const activeEmailServices = ((data as any).emailServices || []).filter((m: any) => m.status === 'RUNNING' || m.status === 'STOPPED' || m.status === 'SUSPENDED');
  const activeWaServices = ((data as any).whatsappServices || []).filter((w: any) => w.status === 'RUNNING' || w.status === 'STOPPED' || w.status === 'SUSPENDED');
  const activeNatVps = ((data as any).natVpsServices || []).filter((n: any) => n.status === 'RUNNING' || n.status === 'STOPPED' || n.status === 'SUSPENDED');
  const activeIps = data.reservedIps;
  const totalActive = activeSubscriptions.length + activeVps.length + activeDbs.length + activeApps.length + activeAppPlatforms.length + activeObjStorages.length + activeEmailServices.length + activeWaServices.length + activeNatVps.length + activeIps.length;

  const paygRunningItems = [
    ...activeVps,
    ...activeDbs,
    ...activeApps,
    ...activeAppPlatforms,
    ...activeObjStorages,
    ...activeEmailServices,
    ...activeWaServices,
    ...activeNatVps,
    ...activeIps,
  ].filter((item: any) => item.status !== 'SUSPENDED' && item.status !== 'STOPPED' && Number(item.hourlyRate || 0) > 0);
  const totalHourlyBurn = paygRunningItems.reduce((sum: number, item: any) => sum + Number(item.hourlyRate || 0), 0);
  const runwayHours = totalHourlyBurn > 0 ? Math.floor((data.balance || 0) / totalHourlyBurn) : null;
  const runwayLabel =
    runwayHours === null
      ? 'No PAYG Burn'
      : runwayHours >= 48
      ? `~${Math.floor(runwayHours / 24)} Days`
      : `~${runwayHours} Hours`;

  const unifiedServices = [
    ...activeSubscriptions.map(s => ({ type: 'SUBSCRIPTION', data: s, key: `sub-${s.id}` })),
    ...activeVps.map(v => ({ type: 'VPS', data: v, key: `vps-${v.id}` })),
    ...activeDbs.map(db => ({ type: 'DATABASE', data: db, key: `db-${db.id}` })),
    ...activeApps.map(app => ({ type: 'APP', data: app, key: `app-${app.id}` })),
    ...activeAppPlatforms.map(app => ({ type: 'APP_PLATFORM', data: app, key: `app-platform-${app.id}` })),
    ...activeObjStorages.map((obj: any) => ({ type: 'OBJECT_STORAGE', data: obj, key: `obj-${obj.id}` })),
    ...activeEmailServices.map((mailSvc: any) => ({ type: 'EMAIL_SMTP', data: mailSvc, key: `email-${mailSvc.id}` })),
    ...activeWaServices.map((waSvc: any) => ({ type: 'WHATSAPP_OTP', data: waSvc, key: `wa-${waSvc.id}` })),
    ...activeNatVps.map((nv: any) => ({ type: 'NAT_VPS', data: nv, key: `nat-vps-${nv.id}` })),
    ...activeIps.map(ip => ({ type: 'RESERVED_IP', data: ip, key: `ip-${ip.id}` }))
  ];
  
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.2 } }
  };
  const itemVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.2 } }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
      </div>
    );
  }

  return (
    <motion.div className="space-y-6 pb-10" variants={containerVariants} initial="hidden" animate="visible">
      {/* Compact Unboxed Page Header */}
      <motion.div variants={itemVariants} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Billing & Invoices
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-500/10 border-cyan-500/20 text-cyan-700")}>
              <CreditCard className="w-3 h-3" /> Secure Billing
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>Manage your subscriptions, view invoice history, and securely top up your account balance.</p>
        </div>
        
        <div className="flex justify-end w-full sm:w-auto shrink-0">
          <Link 
            href="/dashboard/checkout"
            className="h-10 px-4 rounded-xl font-bold text-xs sm:text-sm transition-all inline-flex items-center justify-center gap-2 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-2xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Order New Service
          </Link>
        </div>
        {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : `Yes, Transfer ${formatRupiah(Number(transferAmount) || 0)}`}
              </button>
            </div>
          </div>
        </div>
      )}

    </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <motion.div variants={itemVariants} className={cn("rounded-2xl overflow-hidden p-5 sm:p-6 flex flex-col relative group border", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <h2 className={cn("text-base sm:text-lg font-bold mb-1.5 relative z-10 flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <Layers className="w-5 h-5 text-cyan-400" /> Services Summary
          </h2>
          <p className={cn("text-xs mb-5 relative z-10 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
            Manage your active and suspended services, billing commitments, and quick access controls. Services with insufficient balance are automatically suspended with a 3-day grace period.
          </p>
          <div className="flex-1 relative z-10">
            {loading ? (
              <div className="flex justify-center items-center h-full"><Loader2 className="w-8 h-8 text-cyan-500 animate-spin" /></div>
            ) : totalActive === 0 ? (
              <div className={cn("flex flex-col items-center justify-center h-full py-8 px-4 text-center rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                <Layers className={cn("w-10 h-10 mb-3", isDark ? "text-zinc-600" : "text-slate-400")} />
                <p className={cn("text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>You don't have any active services.</p>
              </div>
            ) : (
              <div className={cn("flex flex-col h-full rounded-xl border overflow-hidden", isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                <div className={cn("p-3.5 sm:p-4 border-b flex items-center justify-between", isDark ? "border-white/[0.08] bg-[#09090b]" : "border-slate-200/90 bg-slate-50/80")}>
                  <span className={cn("text-xs font-bold uppercase tracking-widest", isDark ? "text-zinc-400" : "text-slate-500")}>Active Services</span>
                  <span className={cn("text-xs font-bold px-2.5 py-0.5 rounded-full border", isDark ? "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" : "text-cyan-800 bg-cyan-500/10 border-cyan-500/20")}>{totalActive} Total</span>
                </div>
                <div className="flex-1 overflow-y-auto max-h-[340px] custom-scrollbar p-2.5 space-y-2">
                  {unifiedServices.slice((servicesPage - 1) * servicesPerPage, servicesPage * servicesPerPage).map((item) => {
                    const type = item.type;
                    const key = item.key;
                    
                    if (type === 'SUBSCRIPTION') {
                      const s = item.data;
                      const isSuspended = s.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <div className="shrink-0">{getInvoiceServiceIcon(s.plan?.service)}</div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{s.plan?.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>{formatRupiah(s.plan?.price)}</div>
                            </div>
                          </div>
                          <div className="flex flex-col items-end shrink-0 pl-2">
                            <button
                              onClick={() => handleToggleAutoRenew(s.id, 'SUBSCRIPTION', s.autoRenew)}
                              disabled={toggling === `SUBSCRIPTION-${s.id}`}
                              className={cn(
                                "group relative flex items-center justify-center w-10 h-5 rounded-full transition-all duration-300 border focus:outline-none",
                                s.autoRenew ? "bg-cyan-500/20 border-cyan-500/50" : isDark ? "bg-zinc-800 border-zinc-700 hover:border-zinc-600" : "bg-slate-200 border-slate-300 hover:border-slate-400",
                                toggling === `SUBSCRIPTION-${s.id}` && "opacity-50 cursor-wait"
                              )}
                            >
                              <div className={cn(
                                "absolute w-3.5 h-3.5 rounded-full transition-all duration-300 shadow-sm flex items-center justify-center",
                                s.autoRenew ? "translate-x-2 bg-cyan-400" : isDark ? "-translate-x-2 bg-zinc-500 group-hover:bg-zinc-400" : "-translate-x-2 bg-slate-400 group-hover:bg-slate-500"
                              )}>
                                {toggling === `SUBSCRIPTION-${s.id}` && <Loader2 className={cn("w-2.5 h-2.5 animate-spin", isDark ? "text-zinc-900" : "text-slate-900")} />}
                              </div>
                            </button>
                            <span className={cn("text-[9px] mt-1.5 font-bold uppercase tracking-widest transition-colors duration-300", s.autoRenew ? "text-cyan-400" : "text-zinc-500")}>
                              {s.autoRenew ? 'Auto' : 'Manual'}
                            </span>
                          </div>
                        </div>
                      );
                    } else if (type === 'VPS') {
                      const v = item.data;
                      const isSuspended = v.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Terminal className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{v.hostname}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>{v.billingMode === 'PAYG' ? 'PAYG' : formatRupiah(v.monthlyPrice || (v.hourlyRate * 720))}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            {isSuspended && (
                              <button
                                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-400 text-slate-950 cursor-pointer"
                              >
                                Top Up
                              </button>
                            )}
                            <Link
                              href={`/dashboard/vps/${v.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'DATABASE') {
                      const db = item.data;
                      const isSuspended = db.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Database className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{db.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                {db.type?.toUpperCase()} • {db.monthlyPrice ? `${formatRupiah(db.monthlyPrice)}/mo` : `${formatRupiah(db.hourlyRate)}/jam (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            <Link
                              href={`/dashboard/database/${db.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'APP') {
                      const app = item.data;
                      const isSuspended = app.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Boxes className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{app.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                {app.appType?.toUpperCase()} • {app.monthlyPrice ? `${formatRupiah(app.monthlyPrice)}/mo` : `${formatRupiah(app.hourlyRate)}/jam (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            <Link
                              href={`/dashboard/apps/${app.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'NAT_VPS') {
                      const nv = item.data;
                      const isSuspended = nv.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Server className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{nv.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                {nv.osTemplate} ({nv.planName}) • {nv.billingMode === 'MONTHLY' ? `${formatRupiah(nv.monthlyPrice)}/mo` : `${formatRupiah(nv.hourlyRate)}/hr (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            {isSuspended && (
                              <button
                                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-400 text-slate-950"
                              >
                                Top Up
                              </button>
                            )}
                            <Link
                              href={`/dashboard/nat-vps/${nv.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'APP_PLATFORM') {
                      const app = item.data;
                      const isSuspended = app.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <AppWindow className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{app.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                {app.buildType?.toUpperCase()} ({app.planName}) • {app.billingMode === 'MONTHLY' ? `${formatRupiah(app.monthlyPrice)}/mo` : `${formatRupiah(app.hourlyRate)}/hr (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            {isSuspended && (
                              <button
                                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-400 text-slate-950"
                              >
                                Top Up
                              </button>
                            )}
                            <Link
                              href={`/dashboard/app-platform/${app.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'OBJECT_STORAGE') {
                      const obj = item.data;
                      const isSuspended = obj.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <HardDrive className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{obj.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                OBJECT STORAGE ({obj.storageGb} GB) • {obj.billingMode === 'MONTHLY' ? `${formatRupiah(obj.monthlyPrice)}/mo` : `${formatRupiah(obj.hourlyRate)}/hr (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            {isSuspended && (
                              <button
                                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-400 text-slate-950"
                              >
                                Top Up
                              </button>
                            )}
                            <Link
                              href={`/dashboard/object-storage/${obj.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'EMAIL_SMTP') {
                      const mailSvc = item.data;
                      const isSuspended = mailSvc.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{mailSvc.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                EMAIL &amp; SMTP ({formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb)}) • {mailSvc.billingMode === 'MONTHLY' ? `${formatRupiah(mailSvc.monthlyPrice)}/mo` : `${formatRupiah(mailSvc.hourlyRate)}/hr (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            {isSuspended && (
                              <button
                                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-400 text-slate-950"
                              >
                                Top Up
                              </button>
                            )}
                            <Link
                              href={`/dashboard/email/${mailSvc.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'WHATSAPP_OTP') {
                      const waSvc = item.data;
                      const isSuspended = waSvc.status === 'SUSPENDED';
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Terminal className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{waSvc.name}</span>
                                {isSuspended && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    Suspended (3-Day Grace Period)
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                WHATSAPP OTP ({waSvc.planName} • {waSvc.maxDevices} Devices) • {waSvc.billingMode === 'MONTHLY' ? `${formatRupiah(waSvc.monthlyPrice)}/mo` : `${formatRupiah(waSvc.hourlyRate)}/hr (PAYG)`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 pl-2">
                            {isSuspended && (
                              <button
                                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-400 text-slate-950"
                              >
                                Top Up
                              </button>
                            )}
                            <Link
                              href={`/dashboard/whatsapp/${waSvc.id}`}
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20"
                            >
                              Manage
                            </Link>
                          </div>
                        </div>
                      );

                    } else if (type === 'RESERVED_IP') {
                      const ip = item.data;
                      return (
                        <div key={key} className={cn("flex items-center justify-between p-3 rounded-xl transition-colors border mb-1", isDark ? "bg-[#0c0d12] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.03]" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                          <div className="flex items-center gap-3 overflow-hidden">
                            <Network className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>{ip.ipAddress}</div>
                              <div className={cn("text-xs truncate", isDark ? "text-zinc-500" : "text-slate-500")}>{ip.billingMode === 'PAYG' ? 'PAYG' : formatRupiah(ip.monthlyPrice || (ip.hourlyRate * 720))}</div>
                            </div>
                          </div>
                          <div className="flex flex-col items-end shrink-0 pl-2">
                            <button
                              onClick={() => handleToggleAutoRenew(ip.id, 'RESERVED_IP', ip.autoRenew)}
                              disabled={toggling === `RESERVED_IP-${ip.id}`}
                              className={cn(
                                "group relative flex items-center justify-center w-10 h-5 rounded-full transition-all duration-300 border focus:outline-none",
                                ip.autoRenew ? "bg-cyan-500/20 border-cyan-500/50" : isDark ? "bg-zinc-800 border-zinc-700 hover:border-zinc-600" : "bg-slate-200 border-slate-300 hover:border-slate-400",
                                toggling === `RESERVED_IP-${ip.id}` && "opacity-50 cursor-wait"
                              )}
                            >
                              <div className={cn(
                                "absolute w-3.5 h-3.5 rounded-full transition-all duration-300 shadow-sm flex items-center justify-center",
                                ip.autoRenew ? "translate-x-2 bg-cyan-400" : isDark ? "-translate-x-2 bg-zinc-500 group-hover:bg-zinc-400" : "-translate-x-2 bg-slate-400 group-hover:bg-slate-500"
                              )}>
                                {toggling === `RESERVED_IP-${ip.id}` && <Loader2 className={cn("w-2.5 h-2.5 animate-spin", isDark ? "text-zinc-900" : "text-slate-900")} />}
                              </div>
                            </button>
                            <span className={cn("text-[9px] mt-1.5 font-bold uppercase tracking-widest transition-colors duration-300", ip.autoRenew ? "text-cyan-400" : "text-zinc-500")}>
                              {ip.autoRenew ? 'Auto' : 'Manual'}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
                {totalActive > servicesPerPage && (
                  <div className={cn("p-3 border-t flex flex-col sm:flex-row justify-between items-center gap-2.5", isDark ? "border-white/[0.08] bg-[#09090b]" : "border-slate-200/90 bg-slate-50/80")}>
                    <span className={cn("text-xs text-center sm:text-left", isDark ? "text-zinc-500" : "text-slate-500")}>
                      Showing {(servicesPage - 1) * servicesPerPage + 1} to {Math.min(servicesPage * servicesPerPage, totalActive)} of {totalActive}
                    </span>
                    <Pagination
                      compact
                      currentPage={servicesPage}
                      totalPages={Math.ceil(totalActive / servicesPerPage)}
                      onPageChange={setServicesPage}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
          {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : `Yes, Transfer ${formatRupiah(Number(transferAmount) || 0)}`}
              </button>
            </div>
          </div>
        </div>
      )}

    </motion.div>
        
        <motion.div variants={itemVariants} className={cn("rounded-2xl overflow-hidden p-5 sm:p-6 flex flex-col justify-between relative group border", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
           <div className="relative z-10 flex-1 flex flex-col">
             <div className="flex items-center justify-between gap-2 mb-4">
               <h2 className={cn("text-base sm:text-lg font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                 <Wallet className="w-5 h-5 text-cyan-400" /> Account Balance
               </h2>
               {!loading && (
                 <span className={cn(
                   "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
                   data.balance <= 0
                     ? (isDark ? "bg-rose-500/10 border-rose-500/25 text-rose-400" : "bg-rose-50 border-rose-200 text-rose-700")
                     : runwayHours !== null && runwayHours <= 24
                       ? (isDark ? "bg-amber-500/10 border-amber-500/25 text-amber-400" : "bg-amber-50 border-amber-200 text-amber-700")
                       : (isDark ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400" : "bg-emerald-50 border-emerald-200 text-emerald-700")
                 )}>
                   <span className={cn(
                     "w-1.5 h-1.5 rounded-full",
                     data.balance <= 0 ? "bg-rose-400" : runwayHours !== null && runwayHours <= 24 ? "bg-amber-400" : "bg-emerald-400"
                   )} />
                   {data.balance <= 0 ? "Zero Balance" : runwayHours !== null && runwayHours <= 24 ? "Low Balance" : "Healthy"}
                 </span>
               )}
             </div>

             <div className={cn("p-5 sm:p-6 rounded-xl mb-4 relative overflow-hidden transition-colors border", isDark ? "bg-gradient-to-br from-cyan-500/[0.06] via-[#0c0c0f] to-[#09090b] border-white/[0.08] group-hover:border-cyan-500/25" : "bg-gradient-to-br from-cyan-50/70 via-slate-50/80 to-white border-slate-200/90 group-hover:border-cyan-300")}>
               <div className="absolute right-0 bottom-0 opacity-[0.06] pointer-events-none select-none">
                 <Wallet className="w-24 h-24 -mb-5 -mr-5 text-cyan-400" />
               </div>
               <div className={cn("text-[11px] font-bold uppercase tracking-widest mb-1.5", isDark ? "text-zinc-400" : "text-slate-500")}>Available Balance</div>
               <div className={cn("text-3xl sm:text-4xl font-black font-mono tabular-nums text-transparent bg-clip-text break-all leading-tight", isDark ? "bg-gradient-to-r from-cyan-300 via-cyan-400 to-blue-400" : "bg-gradient-to-r from-cyan-600 to-blue-600")}>
                 {loading ? <span className={cn("text-2xl", isDark ? "text-zinc-600" : "text-slate-900")}>Loading...</span> : <AnimatedBalance value={data.balance} />}
               </div>
             </div>

             <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
               <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                 <div className={cn("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-zinc-400" : "text-slate-500")}>Hourly Burn</div>
                 <div className={cn("text-sm sm:text-base font-mono tabular-nums font-bold", isDark ? "text-white" : "text-slate-900")}>
                   {loading ? '...' : `${formatRupiah(totalHourlyBurn)}/hr`}
                 </div>
                 <div className={cn("text-[11px] mt-0.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                   {paygRunningItems.length} running PAYG
                 </div>
               </div>
               <div className={cn("p-3.5 rounded-xl border", isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                 <div className={cn("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-zinc-400" : "text-slate-500")}>Est. Runway</div>
                 <div className={cn("text-sm sm:text-base font-mono tabular-nums font-bold", runwayHours !== null && runwayHours <= 24 ? "text-amber-400" : "text-cyan-400")}>
                   {loading ? '...' : runwayLabel}
                 </div>
                 <div className={cn("text-[11px] mt-0.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                   Auto-alert &le; 24h
                 </div>
               </div>
             </div>

             <div className={cn("p-3.5 rounded-xl border mb-5 text-xs leading-relaxed", isDark ? "bg-white/[0.015] border-white/[0.06] text-zinc-400" : "bg-slate-50/60 border-slate-200/80 text-slate-600")}>
               Use your balance for new orders, monthly renewals, or PAYG hourly usage. Services with insufficient balance enter a <span className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>3-day grace period</span> before termination.
             </div>
           </div>
           
           <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-auto">
             <button
               type="button"
               onClick={() => setShowTransferModal(true)}
               className={cn(
                 "w-full h-11 px-4 rounded-xl font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 border cursor-pointer",
                 isDark
                   ? "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.1] text-white"
                   : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800"
               )}
             >
               <Send className="w-4 h-4 text-cyan-400" />
               Transfer Balance
             </button>
             <Link
               href="/dashboard/topup"
               className="w-full h-11 px-4 rounded-xl font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-2xs"
             >
               <Plus className="w-4 h-4" />
               Top Up Balance
             </Link>
           </div>
          {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : `Yes, Transfer ${formatRupiah(Number(transferAmount) || 0)}`}
              </button>
            </div>
          </div>
        </div>
      )}

    </motion.div>
      </div>

      <motion.div variants={itemVariants} className={cn("rounded-2xl overflow-hidden relative border", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
        <div className={cn("p-5 sm:p-6 border-b relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4", isDark ? "border-white/[0.08]" : "border-slate-200/90")}>
          <h2 className={cn("text-base sm:text-lg font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <Receipt className="w-5 h-5 text-cyan-400" /> Billing History
          </h2>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
            {/* Calendar Filter */}
            <div className="relative flex items-center w-full sm:w-44">
              <Calendar className="w-4 h-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
              {!selectedDate && (
                <span
                  className={cn(
                    "pointer-events-none absolute left-10 top-1/2 -translate-y-1/2 text-xs font-mono z-10",
                    isDark ? "text-zinc-500" : "text-slate-400"
                  )}
                >
                  dd/mm/yyyy
                </span>
              )}
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => { setSelectedDate(e.target.value); setPage(1); }}
                className={cn(
                  "w-full min-h-[38px] appearance-none rounded-xl pl-10 pr-3 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-colors cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:cursor-pointer relative z-0 border",
                  !selectedDate && "text-transparent [&::-webkit-datetime-edit]:opacity-0",
                  isDark ? "bg-[#09090b] border-white/[0.08] [color-scheme:dark]" : "bg-slate-50/80 border-slate-200/90 [color-scheme:light]",
                  selectedDate && (isDark ? "text-white" : "text-slate-900")
                )}
                title="Filter by date (Day/Month/Year)"
              />
            </div>

            {/* Search Input + Reset */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64 min-w-0">
                <Search className={cn("w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2", isDark ? "text-zinc-400" : "text-slate-500")} />
                <input
                  type="text"
                  placeholder="Search invoice, status, date..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
                  className={cn("w-full min-h-[38px] border rounded-xl pl-10 pr-4 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-colors", isDark ? "bg-[#111115] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50/80 border-slate-200/90 text-slate-900 placeholder:text-slate-400")}
                />
              </div>

              {/* Reset Button */}
              {(selectedDate || searchQuery) && (
                <button
                  onClick={() => {
                    setSelectedDate("");
                    setSearchQuery("");
                    setPage(1);
                  }}
                  className={cn("min-h-[38px] px-2.5 rounded-xl border transition-colors font-bold flex items-center justify-center shrink-0 cursor-pointer", isDark ? "bg-rose-500/10 text-rose-400 border-rose-500/20 hover:bg-rose-500 hover:text-white" : "bg-rose-50 hover:bg-rose-100 text-rose-600 border-rose-200")}
                  title="Reset filters"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto relative z-10">
          <table className={cn("w-full text-left text-sm", isDark ? "text-zinc-400" : "text-slate-600")}>
            <thead className={cn("text-xs uppercase tracking-widest font-bold border-b", isDark ? "bg-[#09090b] text-zinc-400 border-white/[0.08]" : "bg-slate-50/80 text-slate-500 border-slate-200/90")}>
              <tr>
                <th className="px-3.5 py-2 whitespace-nowrap">Invoice Number</th>
                <th className="px-3.5 py-2 whitespace-nowrap">Description</th>
                <th className="px-3.5 py-2 whitespace-nowrap">Amount</th>
                <th className="px-3.5 py-2 whitespace-nowrap">Status</th>
                <th className="px-3.5 py-2 whitespace-nowrap">Date</th>
                <th className="px-3.5 py-2"></th>
              </tr>
            </thead>
            <tbody className={cn("divide-y", isDark ? "divide-white/[0.06]" : "divide-slate-200/90")}>
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center">
                    <Receipt className={cn("w-10 h-10 mx-auto mb-3", isDark ? "text-zinc-600" : "text-slate-400")} />
                    <span className={cn("font-medium text-sm", isDark ? "text-zinc-500" : "text-slate-500")}>{searchQuery ? "No matching invoices found." : "No invoices found."}</span>
                  </td>
                </tr>
              ) : (
                filteredInvoices.slice((page - 1) * itemsPerPage, page * itemsPerPage).map((invoice) => (
                  <tr key={invoice.id} className={cn("transition-colors group", isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50/80")}>
                    <td className="px-3.5 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center transition-colors border", isDark ? "bg-white/[0.03] border-white/[0.08] group-hover:bg-cyan-500/10 group-hover:text-cyan-400" : "bg-slate-100 border-slate-200/90 group-hover:bg-slate-200 group-hover:text-slate-900")}>
                          <Receipt className="w-4 h-4" />
                        </div>
                        <span className={cn("font-mono text-xs px-2.5 py-1 rounded-lg border", isDark ? "bg-[#09090b] text-white border-white/[0.08]" : "bg-slate-50/80 text-slate-900 border-slate-200/90")}>{invoice.invoiceNumber || invoice.merchantOrderId}</span>
                      </div>
                    </td>
                    <td className={cn("px-3.5 py-2 whitespace-nowrap font-medium", isDark ? "text-white" : "text-slate-900")}>
                      <InvoiceItemDescription invoice={invoice} isDark={isDark} />
                    </td>
                    <td className="px-3.5 py-2 font-bold whitespace-nowrap">
                      {formatRupiah(invoice.amount)}
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-2 flex-nowrap">
                        <StatusBadge status={invoice.status} reference={invoice.reference} />
                        {invoice.status === 'PENDING' && invoice.paymentUrl && (
                          <a 
                            href={invoice.paymentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 border hover:bg-cyan-500 hover:text-white", isDark ? "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" : "text-cyan-700 bg-cyan-50 border-cyan-200")}
                          >
                            {invoice.type === 'TOP_UP' ? 'Pay TopUp' : 'Pay Now'} <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {invoice.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => setSwitchMethodInvoice(invoice)}
                            className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 border cursor-pointer", isDark ? "text-zinc-300 bg-white/[0.03] border-white/[0.08] hover:border-cyan-500/40 hover:text-cyan-400" : "text-slate-700 bg-white border-slate-200 hover:border-cyan-500/40 hover:text-cyan-700")}
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>Change Method</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className={cn("px-3.5 py-2 whitespace-nowrap font-medium text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                      {new Date(invoice.createdAt).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' })}
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap">
                      <Link
                        href={`/invoice/${invoice.invoiceNumber || invoice.merchantOrderId}`}
                        target="_blank"
                        className={cn("inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl transition-colors text-xs font-medium border whitespace-nowrap", isDark ? "bg-white/[0.03] hover:bg-white/[0.08] text-white border-white/[0.08]" : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200/90 shadow-2xs")}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print / View
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {Math.ceil(filteredInvoices.length / itemsPerPage) > 1 && (
          <div className={cn("p-5 sm:p-6 border-t relative z-10", isDark ? "border-white/[0.08] bg-[#09090b]" : "border-slate-200/90 bg-slate-50/80")}>
            <Pagination
              currentPage={page}
              totalPages={Math.ceil(filteredInvoices.length / itemsPerPage)}
              onPageChange={setPage}
            />
          </div>
        )}
        {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : `Yes, Transfer ${formatRupiah(Number(transferAmount) || 0)}`}
              </button>
            </div>
          </div>
        </div>
      )}

    </motion.div>

      <ChangePaymentMethodModal
        isOpen={Boolean(switchMethodInvoice)}
        onClose={() => setSwitchMethodInvoice(null)}
        invoice={switchMethodInvoice}
        isDark={isDark}
        onUpdated={() => {
          fetchBilling();
        }}
      />

      {/* Encrypted Balance Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl",
              isDark ? "bg-[#0c0c0e] border-white/[0.1] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-400 flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Transfer Account Balance</h3>
                  <p className="text-[11px] text-zinc-400">Encrypted wallet transfer to another Masdika account</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !transferring && setShowTransferModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmTransfer} className="space-y-4">
              <div>
                <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Recipient Email
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    required
                    value={transferEmail}
                    onChange={(e) => {
                      setTransferEmail(e.target.value);
                      setVerifiedRecipient(null);
                      setRecipientError(null);
                    }}
                    placeholder="recipient@example.com"
                    className={cn(
                      "flex-1 px-3.5 py-2.5 rounded-xl text-xs border outline-none focus:border-cyan-400",
                      isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                  <button
                    type="button"
                    disabled={verifyingRecipient || !transferEmail.trim()}
                    onClick={handleVerifyRecipient}
                    className="px-3.5 py-2.5 rounded-xl text-xs font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/25 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {verifyingRecipient ? "Checking..." : "Verify"}
                  </button>
                </div>
                {recipientError && (
                  <p className="mt-1.5 text-[11px] text-rose-400 font-medium">{recipientError}</p>
                )}
                {verifiedRecipient && (
                  <p className="mt-1.5 text-[11px] text-emerald-400 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Verified: {verifiedRecipient.name} ({verifiedRecipient.maskedEmail})</span>
                  </p>
                )}
              </div>

              <div>
                <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Transfer Amount (Min Rp 1.000)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-500">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={transferAmount ? Number(transferAmount).toLocaleString("id-ID") : ""}
                    onChange={(e) => setTransferAmount(e.target.value.replace(/\D/g, "").slice(0, 9))}
                    placeholder="50.000"
                    className={cn(
                      "w-full pl-9 pr-4 py-2.5 rounded-xl text-sm font-mono border outline-none focus:border-cyan-400",
                      isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                </div>
              </div>

              <div>
                <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                  Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  placeholder="e.g. Top up secondary workspace"
                  className={cn(
                    "w-full px-3.5 py-2 rounded-xl text-xs border outline-none focus:border-cyan-400",
                    isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>

              {transferRequires2fa && (
                <div>
                  <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-cyan-400" : "text-cyan-700")}>
                    2FA Authenticator Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={transferTotpCode}
                    onChange={(e) => setTransferTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="6-digit code"
                    className={cn(
                      "w-full px-3.5 py-2.5 rounded-xl text-sm font-mono tracking-widest border outline-none focus:border-cyan-400",
                      isDark ? "bg-[#141418] border-cyan-500/30 text-white" : "bg-slate-50 border-cyan-400 text-slate-900"
                    )}
                  />
                </div>
              )}

              {(() => {
                const amt = Number(transferAmount) || 0;
                const lockedCommitment = Number((data as any).activeMonthlyCommitment || 0);
                const transferableBalance = Math.max(0, (data.balance || 0) - lockedCommitment);
                const remaining = Math.max(0, (data.balance || 0) - amt);
                const overBalance = amt > transferableBalance;
                return (
                  <>
                    <div className={cn("rounded-xl border p-3.5 space-y-2 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Account Balance:</span>
                        <span className="font-mono font-bold">{formatRupiah(data.balance || 0)}</span>
                      </div>
                      {lockedCommitment > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-400">Active Services Commitment (Locked):</span>
                          <span className="font-mono text-amber-400">-{formatRupiah(lockedCommitment)}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Transferable Balance:</span>
                        <span className={cn("font-mono font-bold", transferableBalance <= 0 ? "text-rose-400" : "text-white")}>
                          {formatRupiah(transferableBalance)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Transfer Amount:</span>
                        <span className="font-mono font-bold text-cyan-400">{formatRupiah(amt)}</span>
                      </div>
                      <div className={cn("flex items-center justify-between pt-2 border-t font-bold", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                        <span>Balance After Transfer:</span>
                        <span className={cn("font-mono", overBalance ? "text-rose-400" : "text-emerald-400")}>
                          {formatRupiah(remaining)}
                        </span>
                      </div>
                    </div>

                    <div className={cn("flex items-center gap-2 text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                      <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Active service commitments are locked &amp; cannot be transferred.</span>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={transferring}
                        onClick={() => setShowTransferModal(false)}
                        className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={transferring || !verifiedRecipient || amt < 1000 || overBalance}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {transferring
                          ? "Transferring..."
                          : overBalance
                            ? "Exceeds Transferable Balance"
                            : "Confirm Transfer"}
                      </button>
                    </div>
                  </>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : "Yes, Transfer Now"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : `Yes, Transfer ${formatRupiah(Number(transferAmount) || 0)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Balance Transfer Confirmation Modal */}
      {showTransferModal && showTransferConfirmModal && verifiedRecipient && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={cn(
              "w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.12] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Confirm Balance Transfer</h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Please double-check recipient &amp; amount before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={cn("rounded-xl border p-4 space-y-2.5 text-xs", isDark ? "bg-[#141418] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Recipient:</span>
                <span className="font-bold text-right">{verifiedRecipient.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Email:</span>
                <span className="font-mono text-right">{verifiedRecipient.maskedEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Transfer Amount:</span>
                <span className="font-mono text-sm font-black text-cyan-400">
                  {formatRupiah(Number(transferAmount) || 0)}
                </span>
              </div>
              {transferNote.trim() && (
                <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <span className="text-zinc-400 shrink-0">Note:</span>
                  <span className="text-right break-all">{transferNote.trim()}</span>
                </div>
              )}
            </div>

            <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11px] flex items-start gap-2", isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800")}>
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>This transfer is instant and cannot be reversed once confirmed.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setShowTransferConfirmModal(false)}
                className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
              >
                Back
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={executeTransfer}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferring ? "Transferring..." : "Yes, Transfer Now"}
              </button>
            </div>
          </div>
        </div>
      )}

    </motion.div>
  );
}