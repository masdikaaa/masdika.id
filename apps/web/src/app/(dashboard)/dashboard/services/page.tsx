"use client";

import { useUrlNumber } from "@/lib/useUrlTab";
import { useState, useEffect } from "react";
import { Layers, ArrowUpCircle, AlertTriangle, CheckCircle2, Clock, XCircle, Box, Server, Database, Activity, PackageOpen, RefreshCw, Terminal, UploadCloud, CreditCard, Boxes, Mail } from "lucide-react";
import { SiKubernetes } from "react-icons/si";
import Link from "next/link";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatRupiah, getCycleText } from "@/lib/billing";
import { useTheme } from "@/components/ThemeProvider";
import { Pagination } from "@/components/ui/Pagination";
import { motion } from "framer-motion";

export default function MyServicesPage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [vpsServices, setVpsServices] = useState<any[]>([]);
  const [natVpsServices, setNatVpsServices] = useState<any[]>([]);
  const [databaseServices, setDatabaseServices] = useState<any[]>([]);
  const [appServices, setAppServices] = useState<any[]>([]);
  const [emailServices, setEmailServices] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useUrlNumber("page", 1);
  const [terminateModal, setTerminateModal] = useState<{ id: number, name: string, service: string } | null>(null);
  const [terminateLoading, setTerminateLoading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const itemsPerPage = 6;

  const fetchServices = async () => {
    try {
      const [billingRes, vpsRes, natVpsRes, dbRes, appRes, emailRes, plansRes] = await Promise.all([
        fetch("/api/user/billing"),
        fetch("/api/user/vps"),
        fetch("/api/user/nat-vps"),
        fetch("/api/user/database"),
        fetch("/api/user/apps"),
        fetch("/api/user/email"),
        fetch("/api/public/plans")
      ]);

      if (billingRes.ok) {
        const json = await billingRes.json();
        setSubscriptions(json.data?.subscriptions || []);
      }

      if (vpsRes.ok) {
        const vpsData = await vpsRes.json();
        setVpsServices(Array.isArray(vpsData) ? vpsData : []);
      }

      if (natVpsRes.ok) {
        const natData = await natVpsRes.json();
        const list = Array.isArray(natData?.data?.services)
          ? natData.data.services
          : Array.isArray(natData?.data)
            ? natData.data
            : [];
        setNatVpsServices(list.map((item: any) => ({ ...item, isNatVps: true })));
      }

      if (dbRes.ok) {
        const dbData = await dbRes.json();
        if (dbData.success && Array.isArray(dbData.data)) {
          setDatabaseServices(dbData.data);
        }
      }

      if (appRes.ok) {
        const appData = await appRes.json();
        if (appData.success && Array.isArray(appData.data)) {
          setAppServices(appData.data);
        }
      }

      if (emailRes.ok) {
        const emailData = await emailRes.json();
        if (emailData.success && Array.isArray(emailData.data)) {
          setEmailServices(emailData.data.map((item: any) => ({
            ...item,
            isEmailService: true,
          })));
        }
      }

      if (plansRes.ok) {
        const plansData = await plansRes.json();
        setPlans(plansData.data || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleAutoRenew = async (serviceId: number | string, serviceType: string, currentStatus: boolean) => {
    const toggleId = `${serviceType}-${serviceId}`;
    if (togglingId === toggleId) return;
    setTogglingId(toggleId);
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
        await fetchServices(); // Refresh data
      } else {
        toast.error(json.error || "Failed to update setting", { id: toastId });
      }
    } catch (error) {
      toast.error("An error occurred", { id: toastId });
    } finally {
      setTogglingId(null);
    }
  };

  useEffect(() => {
    fetchServices();
  }, []);

  const handleTerminate = async () => {
    if (!terminateModal) return;
    setTerminateLoading(true);
    try {
      const res = await fetch(`/api/user/subscription/${terminateModal.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || "Service terminated successfully");
        fetchServices();
      } else {
        toast.error(data.error || "Failed to terminate service");
      }
    } catch (e) {
      toast.error("Network error");
    } finally {
      setTerminateLoading(false);
      setTerminateModal(null);
    }
  };

  const hasHigherPlan = (sub: any) => {
    if (!plans || plans.length === 0) return true; // Default to true if plans failed to load

    // Find if there is any plan for the same service with a higher price
    const higherPlans = plans.filter((p: any) => p.service === sub.plan.service && p.price > sub.plan.price);
    return higherPlans.length > 0;
  };

  const allServices = [...subscriptions, ...vpsServices, ...natVpsServices, ...databaseServices, ...appServices, ...emailServices];

  const totalHourlyBurnRate = allServices.reduce((sum, service) => {
    if (service.status === 'TERMINATED' || service.status === 'SUSPENDED') return sum;

    let rate = 0;
    if (service.billingMode === 'PAYG' || service.cycle === 'HOURLY') {
      if (service.hourlyRate) rate = Number(service.hourlyRate);
      if (service.plan?.hourlyPrice) rate = Number(service.plan.hourlyPrice);
    }
    return sum + rate;
  }, 0);

  const totalPages = Math.max(1, Math.ceil(allServices.length / itemsPerPage));
  const paginatedServices = allServices.slice((page - 1) * itemsPerPage, page * itemsPerPage);

  const getServiceIcon = (service: string) => {
    switch (service) {
      case 'CDN': return <UploadCloud className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />;
      case 'VPS': return <Terminal className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />;
      case 'K3S': return <SiKubernetes className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" />;
      default: return <Box className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />;
    }
  };

  const getServiceColor = (service: string) => {
    switch (service) {
      case 'VPS': return "from-cyan-500/20 text-cyan-400 border-cyan-500/30";
      default: return "from-cyan-500/20 text-cyan-400 border-cyan-500/30";
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "ACTIVE":
        return <span className={cn("border", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/30" : "bg-slate-100 text-cyan-700 border-slate-200", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}><CheckCircle2 className="w-3.5 h-3.5" /> Active</span>;
      case "SUSPENDED":
        return <span className={cn("border", isDark ? "bg-red-500/10 text-red-400 border-red-500/30" : "bg-red-50 text-red-700 border-red-200", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}><AlertTriangle className="w-3.5 h-3.5" /> Suspended</span>;
      case "TERMINATED":
        return <span className={cn("border", isDark ? "bg-zinc-500/10 text-zinc-400 border-zinc-500/30" : "bg-slate-100 text-slate-700 border-slate-300", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}><XCircle className="w-3.5 h-3.5" /> Terminated</span>;
      case "PENDING":
        return <span className={cn("border", isDark ? "bg-amber-500/10 text-amber-400 border-amber-500/30" : "bg-amber-50 text-amber-700 border-amber-200", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}><Clock className="w-3.5 h-3.5" /> Pending</span>;
      case "UPGRADED":
        return <span className={cn("border", isDark ? "bg-blue-500/10 text-blue-400 border-blue-500/30" : "bg-slate-100 text-slate-700 border-slate-200", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}><ArrowUpCircle className="w-3.5 h-3.5" /> Upgraded</span>;
      case "CANCELLED":
        return <span className={cn("border", isDark ? "bg-zinc-500/10 text-zinc-400 border-zinc-500/30" : "bg-slate-100 text-slate-700 border-slate-300", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}><XCircle className="w-3.5 h-3.5" /> Cancelled</span>;
      default:
        return <span className={cn("border", isDark ? "bg-zinc-500/10 text-zinc-400 border-zinc-500/30" : "bg-slate-100 text-slate-700 border-slate-300", "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider")}>{status}</span>;
    }
  };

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
              My Services
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-500/10 border-cyan-500/20 text-cyan-700")}>
              <PackageOpen className="w-3 h-3" /> Portfolio & Usage
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>View and manage all your active and past subscriptions.</p>
        </div>

        <div className="flex justify-end w-full sm:w-auto shrink-0">
          <Link
            href="/dashboard/checkout"
            className="h-10 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 px-4 rounded-xl font-bold text-xs sm:text-sm transition-all shadow-2xs inline-flex items-center justify-center gap-2 text-slate-950 whitespace-nowrap"
          >
            <Box className="w-4 h-4 shrink-0" />
            Order New Service
          </Link>
        </div>
      </motion.div>

      {subscriptions.length === 0 && vpsServices.length === 0 && natVpsServices.length === 0 && databaseServices.length === 0 && appServices.length === 0 && emailServices.length === 0 ? (
        <motion.div variants={itemVariants} className={cn("border rounded-2xl p-8 sm:p-12 text-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="relative z-10">
            <div className={cn("w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 border", isDark ? "bg-white/[0.03] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
              <Layers className={cn("w-8 h-8", isDark ? "text-zinc-500" : "text-slate-400")} />
            </div>
            <h3 className={cn("text-lg sm:text-xl font-bold mb-2", isDark ? "text-white" : "text-slate-900")}>No Services Found</h3>
            <p className={cn("text-xs sm:text-sm max-w-md mx-auto mb-6", isDark ? "text-zinc-400" : "text-slate-500")}>You haven't subscribed to any Masdika services yet. Explore our high-performance infrastructure.</p>
            <Link
              href="/dashboard/checkout"
              className="font-bold text-slate-950 px-3.5 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 transition-all shadow-2xs inline-flex items-center justify-center gap-2 text-xs sm:text-xs"
            >
              Browse Services
            </Link>
          </div>
        </motion.div>
      ) : (
        <motion.div variants={itemVariants} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedServices.map((item, idx) => {
              if (item.isNatVps) {
                const nat = item;
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    key={`nat-vps-${nat.id}`}
                    className={cn("group border rounded-2xl p-5 sm:p-6 transition-colors flex flex-col h-full relative overflow-hidden", isDark ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16]" : "bg-white border-slate-200/90 shadow-2xs hover:border-slate-300", nat.status === 'TERMINATED' && "opacity-75 grayscale-[30%]")}
                  >
                    <div className="flex justify-between items-start mb-6 relative z-10">
                      <div className="flex gap-3.5 items-center min-w-0">
                        <div className={cn("w-12 h-12 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0", getServiceColor('VPS'))}>
                          <Server className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <h3 className={cn("text-base sm:text-lg font-bold group-hover:text-cyan-400 transition-colors leading-tight mb-1 truncate", isDark ? "text-white" : "text-slate-900")}>{nat.name || nat.hostname}</h3>
                          <p className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>NAT VPS</p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 flex-1 relative z-10">
                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Status</span>
                        {getStatusBadge(nat.status)}
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>SSH Endpoint</span>
                        <span className={cn("text-xs font-bold tracking-wide truncate", isDark ? "text-white" : "text-slate-900")}>{nat.publicIp || nat.host}:{nat.sshPort}</span>
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Specs</span>
                        <span className={cn("text-xs font-bold tracking-wide truncate", isDark ? "text-white" : "text-slate-900")}>{nat.cpuShares} vCPU · {nat.memoryMb} MB</span>
                      </div>

                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <div>
                          <span className={cn("text-[10px] font-black uppercase tracking-widest block mb-0.5", isDark ? "text-zinc-500" : "text-slate-400")}>Rate</span>
                          <span className="text-xs font-bold text-cyan-400">
                            {nat.billingMode === 'MONTHLY' ? 'Monthly Plan' : `${formatRupiah(nat.hourlyRate || 0)}/hr (PAYG)`}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className={cn("text-base sm:text-lg font-black", isDark ? "text-white" : "text-slate-900")}>{formatRupiah(nat.monthlyPrice || 0)}</span>
                          <span className="text-[10px] text-zinc-500"> /mo</span>
                        </div>
                      </div>
                    </div>

                    <div className={cn("mt-5 pt-4 border-t relative z-10", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                      <Link
                        href={`/dashboard/nat-vps/${nat.id}`}
                        className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all shadow-2xs flex items-center justify-center gap-2"
                      >
                        Manage NAT VPS
                      </Link>
                    </div>
                  </motion.div>
                );
              }

              const isVps = item.hostname !== undefined;

              if (isVps) {
                const vps = item;
                const colorClass = getServiceColor('VPS');
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    key={`vps-${vps.id}`}
                    className={cn("group border rounded-2xl p-5 sm:p-6 transition-colors flex flex-col h-full relative overflow-hidden", isDark ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16]" : "bg-white border-slate-200/90 shadow-2xs hover:border-slate-300", vps.status === 'TERMINATED' && "opacity-75 grayscale-[30%]")}
                  >
                    <div className="flex justify-between items-start mb-6 relative z-10">
                      <div className="flex gap-3.5 items-center min-w-0">
                        <div className={cn(
                          "w-12 h-12 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0",
                          colorClass
                        )}>
                          {getServiceIcon(vps.kubernetesClusterId ? 'K3S' : 'VPS')}
                        </div>
                        <div className="min-w-0">
                          <h3 className={cn("text-base sm:text-lg font-bold group-hover:text-cyan-400 transition-colors leading-tight mb-1 truncate", isDark ? "text-white" : "text-slate-900")}>{vps.hostname}</h3>
                          <p className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>
                            {vps.kubernetesClusterId ? "KUBERNETES NODE" : "CLOUD VPS"}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 flex-1 relative z-10">
                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Status</span>
                        {getStatusBadge(vps.status)}
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Cycle</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>Pay-As-You-Go</span>
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Expires</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>
                          {vps.expiresAt ? new Date(vps.expiresAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                        </span>
                      </div>

                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <div className="flex flex-col">
                          <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Usage Cost</span>
                          <span className="text-xs text-cyan-400 font-bold mt-1">{formatRupiah(vps.hourlyRate || (vps.monthlyPrice ? vps.monthlyPrice / 720 : 0))}/hr (PAYG)</span>
                        </div>
                        <span className={cn("text-lg font-black tracking-tight text-right", isDark ? "text-white" : "text-slate-900")}>
                          {vps.billingMode === "PAYG" ? formatRupiah(vps.accumulatedCost || 0) : formatRupiah(vps.monthlyPrice || ((vps.hourlyRate || 0) * 720))}
                          {vps.billingMode !== "PAYG" && <span className={cn("text-xs font-bold ml-1", isDark ? "text-zinc-500" : "text-slate-400")}>/mo</span>}
                        </span>
                      </div>

                      {vps.status === 'SUSPENDED' && (
                        <div className="col-span-2 mt-1 p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
                            <div className="flex-1">
                              <p className="text-[10px] font-black uppercase tracking-widest text-red-400 mb-0.5">Suspension Reason</p>
                              <p className="text-xs font-semibold text-red-300">{vps.suspendReason || "Service suspended by system/administrator."}</p>
                              {!vps.autoRenew ? (
                                <p className="text-[11px] text-cyan-300 mt-2 font-medium">
                                  💡 Tip: Enable <strong>Auto-Renew</strong> so this VPS automatically reactivates when your balance is sufficient.
                                </p>
                              ) : (
                                <p className="text-[11px] text-amber-300 mt-2 font-medium">
                                  💡 Tip: Auto-Renew is enabled. Top up your balance to reactivate this VPS automatically.
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="mt-5 pt-4 flex gap-3 relative z-10">
                      {vps.status === 'SUSPENDED' && (
                        !vps.autoRenew ? (
                          <button
                            onClick={() => handleToggleAutoRenew(vps.id, 'VPS', false)}
                            disabled={togglingId === `VPS-${vps.id}`}
                            className="bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                          >
                            <RefreshCw className={cn("w-3.5 h-3.5", togglingId === `VPS-${vps.id}` && "animate-spin")} />
                            Enable Auto-Renew
                          </button>
                        ) : (
                          <Link
                            href="/dashboard/billing/topup"
                            className="bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Top Up Balance
                          </Link>
                        )
                      )}
                      {vps.status !== 'TERMINATED' ? (
                        <Link
                          href={`/dashboard/vps/${vps.id}`}
                          className="flex-1 h-10 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 px-4 rounded-xl text-xs font-bold flex items-center justify-center transition-all text-slate-950"
                        >
                          Manage Instance
                        </Link>
                      ) : (
                        <div className="flex-1 h-10 bg-red-500/5 text-red-500/40 border border-red-500/10 px-4 rounded-xl text-xs font-bold flex items-center justify-center cursor-not-allowed">
                          Terminated
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              } else if (item.port !== undefined && item.type !== undefined) {
                const db = item;
                const colorClass = "from-cyan-500/20 text-cyan-400 border-cyan-500/30";
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    key={`db-${db.id}`}
                    className={cn(
                      "group border rounded-2xl p-5 sm:p-6 transition-colors flex flex-col h-full relative overflow-hidden",
                      isDark ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16]" : "bg-white border-slate-200/90 shadow-2xs hover:border-slate-300",
                      db.status === 'TERMINATED' && "opacity-75 grayscale-[30%]"
                    )}
                  >
                    <div className="flex justify-between items-start mb-6 relative z-10">
                      <div className="flex gap-3.5 items-center min-w-0">
                        <div className={cn("w-12 h-12 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0", colorClass)}>
                          <Database className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <h3 className={cn("text-base sm:text-lg font-bold group-hover:text-cyan-400 transition-colors leading-tight mb-1 truncate", isDark ? "text-white" : "text-slate-900")}>{db.name}</h3>
                          <p className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>
                            MANAGED {db.type} DB
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 flex-1 relative z-10">
                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Status</span>
                        {getStatusBadge(db.status)}
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Endpoint</span>
                        <span className={cn("text-xs font-mono font-bold tracking-wide truncate", isDark ? "text-white" : "text-slate-900")}>{db.host}:{db.port}</span>
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Region</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>{db.region}</span>
                      </div>

                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <div className="flex flex-col">
                          <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Hourly Rate</span>
                          <span className="text-xs text-cyan-400 font-bold mt-1">{formatRupiah(db.hourlyRate || 28)}/hr (PAYG)</span>
                        </div>
                        <span className={cn("text-lg font-black tracking-tight text-right", isDark ? "text-white" : "text-slate-900")}>
                          {formatRupiah(db.monthlyPrice || 20000)}
                          <span className={cn("text-xs font-bold ml-1", isDark ? "text-zinc-500" : "text-slate-400")}>/mo</span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 pt-5 border-t border-white/[0.08] flex items-center gap-3 relative z-10">
                      {db.status !== 'TERMINATED' ? (
                        <Link
                          href={`/dashboard/database/${db.id}`}
                          className="flex-1 h-10 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 px-4 rounded-xl text-xs font-bold flex items-center justify-center transition-all text-slate-950"
                        >
                          Manage Database
                        </Link>
                      ) : (
                        <div className="flex-1 h-10 bg-red-500/5 text-red-500/40 border border-red-500/10 px-4 rounded-xl text-xs font-bold flex items-center justify-center cursor-not-allowed">
                          Terminated
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              } else if ('appType' in item) {
                const app = item;
                const colorClass = "from-cyan-500/20 text-cyan-400 border-cyan-500/30";
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    key={`app-${app.id}`}
                    className={cn(
                      "group border rounded-2xl p-5 sm:p-6 transition-colors flex flex-col h-full relative overflow-hidden",
                      isDark ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/30" : "bg-white border-slate-200/90 shadow-2xs hover:border-slate-300",
                      app.status === 'TERMINATED' && "opacity-75 grayscale-[30%]"
                    )}
                  >
                    <div className="flex justify-between items-start mb-6 relative z-10">
                      <div className="flex gap-3.5 items-center min-w-0">
                        <div className={cn("w-12 h-12 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0", colorClass)}>
                          <Boxes className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <h3 className={cn("text-base sm:text-lg font-bold group-hover:text-cyan-400 transition-colors leading-tight mb-1 truncate", isDark ? "text-white" : "text-slate-900")}>{app.name}</h3>
                          <p className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>
                            MANAGED APP • {app.appType.toUpperCase()}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 flex-1 relative z-10">
                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Status</span>
                        {getStatusBadge(app.status === 'RUNNING' ? 'ACTIVE' : app.status)}
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>HTTPS URL</span>
                        <span className={cn("text-xs font-mono font-bold tracking-wide truncate", isDark ? "text-cyan-400" : "text-cyan-700")}>{app.subdomain}.app.masdika.id</span>
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Specs</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>{app.planName} ({app.cpuShares} vCPU)</span>
                      </div>

                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <div className="flex flex-col">
                          <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Hourly Rate</span>
                          <span className="text-xs text-cyan-400 font-bold mt-1">{formatRupiah(app.hourlyRate || 42)}/hr</span>
                        </div>
                        <span className={cn("text-lg font-black tracking-tight text-right", isDark ? "text-white" : "text-slate-900")}>
                          {formatRupiah(app.monthlyPrice || 30000)}
                          <span className={cn("text-xs font-bold ml-1", isDark ? "text-zinc-500" : "text-slate-400")}>/mo</span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 pt-5 border-t border-white/[0.08] flex items-center gap-3 relative z-10">
                      {app.status !== 'TERMINATED' ? (
                        <Link
                          href={`/dashboard/apps/${app.id}`}
                          className="flex-1 h-10 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 px-4 rounded-xl text-xs font-bold flex items-center justify-center transition-all text-slate-950"
                        >
                          Manage App
                        </Link>
                      ) : (
                        <div className="flex-1 h-10 bg-red-500/5 text-red-500/40 border border-red-500/10 px-4 rounded-xl text-xs font-bold flex items-center justify-center cursor-not-allowed">
                          Terminated
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              } else if (item.isEmailService) {
                const emailSvc = item;
                const colorClass = "from-cyan-500/20 text-cyan-400 border-cyan-500/30";
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    key={`email-${emailSvc.id}`}
                    className={cn(
                      "group border rounded-2xl p-5 sm:p-6 transition-colors flex flex-col h-full relative overflow-hidden",
                      isDark ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16]" : "bg-white border-slate-200/90 shadow-2xs hover:border-slate-300",
                      emailSvc.status === 'TERMINATED' && "opacity-75 grayscale-[30%]"
                    )}
                  >
                    <div className="flex justify-between items-start mb-6 relative z-10">
                      <div className="flex gap-3.5 items-center min-w-0">
                        <div className={cn("w-12 h-12 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0", colorClass)}>
                          <Mail className="w-6 h-6 text-cyan-400 group-hover:scale-110 transition-transform duration-300" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <h3 className={cn("text-base sm:text-lg font-bold group-hover:text-cyan-400 transition-colors leading-tight mb-1 truncate", isDark ? "text-white" : "text-slate-900")}>
                            {emailSvc.name}
                          </h3>
                          <p className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>
                            EMAIL &amp; SMTP RELAY
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 flex-1 relative z-10">
                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Status</span>
                        {getStatusBadge(emailSvc.status === 'RUNNING' ? 'ACTIVE' : emailSvc.status)}
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Tier</span>
                        <span className={cn("text-xs font-bold tracking-wide truncate", isDark ? "text-white" : "text-slate-900")}>
                          {emailSvc.planName}
                        </span>
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Storage</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>
                          {emailSvc.storageGb >= 1 ? `${emailSvc.storageGb} GB` : `${Math.round(emailSvc.storageGb * 1024)} MB`}
                        </span>
                      </div>

                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <div className="flex flex-col">
                          <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Rate</span>
                          <span className="text-xs text-cyan-400 font-bold mt-1">
                            {formatRupiah(emailSvc.hourlyRate)}/hr (PAYG)
                          </span>
                        </div>
                        <span className={cn("text-lg font-black tracking-tight text-right", isDark ? "text-white" : "text-slate-900")}>
                          {formatRupiah(emailSvc.monthlyPrice)}
                          <span className={cn("text-xs font-bold ml-1", isDark ? "text-zinc-500" : "text-slate-400")}>/mo</span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 pt-5 border-t border-white/[0.08] flex items-center gap-3 relative z-10">
                      {emailSvc.status !== 'TERMINATED' ? (
                        <Link
                          href={`/dashboard/email/${emailSvc.id}`}
                          className="flex-1 h-10 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 px-4 rounded-xl text-xs font-bold flex items-center justify-center transition-all text-slate-950"
                        >
                          Manage Email
                        </Link>
                      ) : (
                        <div className="flex-1 h-10 bg-red-500/5 text-red-500/40 border border-red-500/10 px-4 rounded-xl text-xs font-bold flex items-center justify-center cursor-not-allowed">
                          Terminated
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              } else {
                const sub = item;
                const colorClass = getServiceColor(sub.plan.service);
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    key={sub.id}
                    className={cn(
                      "group border rounded-2xl p-5 sm:p-6 transition-colors flex flex-col h-full relative overflow-hidden",
                      isDark ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16]" : "bg-white border-slate-200/90 shadow-2xs hover:border-slate-300",
                      sub.status === 'CANCELLED' && "opacity-75 grayscale-[30%]"
                    )}
                  >
                    <div className="flex justify-between items-start mb-6 relative z-10">
                      <div className="flex gap-3.5 items-center min-w-0">
                        <div className={cn(
                          "w-12 h-12 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0",
                          colorClass
                        )}>
                          {getServiceIcon(sub.plan.service)}
                        </div>
                        <div className="min-w-0">
                          <h3 className={cn("text-base sm:text-lg font-bold group-hover:text-cyan-400 transition-colors leading-tight mb-1 truncate", isDark ? "text-white" : "text-slate-900")}>{sub.plan.name}</h3>
                          <p className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>{sub.plan.service.replace('_', ' ')}</p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 flex-1 relative z-10">
                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Status</span>
                        {getStatusBadge(sub.status)}
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Cycle</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>{getCycleText(sub.cycle)}</span>
                      </div>

                      <div className={cn("border p-3.5 rounded-xl flex flex-col justify-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <span className={cn("text-[10px] font-black uppercase tracking-widest mb-1", isDark ? "text-zinc-500" : "text-slate-400")}>Expires</span>
                        <span className={cn("text-xs font-bold tracking-wide", isDark ? "text-white" : "text-slate-900")}>{new Date(sub.expiresAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                      </div>

                      <div className={cn("col-span-2 border p-3.5 rounded-xl flex justify-between items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50/80 border-slate-200/90")}>
                        <div className="flex flex-col">
                          <span className={cn("text-[10px] font-black uppercase tracking-widest", isDark ? "text-zinc-500" : "text-slate-400")}>Usage Cost</span>
                          <span className="text-xs text-cyan-400 font-bold mt-1">{formatRupiah(sub.plan.hourlyPrice || (sub.plan.price / 720))}/hr (PAYG)</span>
                        </div>
                        <span className={cn("text-lg font-black tracking-tight text-right", isDark ? "text-white" : "text-slate-900")}>
                          {formatRupiah(sub.plan.price)}
                          <span className={cn("text-xs font-bold ml-1", isDark ? "text-zinc-500" : "text-slate-400")}>/mo</span>
                        </span>
                      </div>

                      {sub.status === 'SUSPENDED' && (
                        <div className="col-span-2 mt-1 p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
                            <div className="flex-1">
                              <p className="text-[10px] font-black uppercase tracking-widest text-red-400 mb-0.5">Suspension Reason</p>
                              <p className="text-xs font-semibold text-red-300">{sub.suspendReason || "Service suspended by system/administrator."}</p>
                              {!sub.autoRenew ? (
                                <p className="text-[11px] text-cyan-300 mt-2 font-medium">
                                  💡 Tip: Enable <strong>Auto-Renew</strong> so this service automatically reactivates when your balance is sufficient.
                                </p>
                              ) : (
                                <p className="text-[11px] text-amber-300 mt-2 font-medium">
                                  💡 Tip: Auto-Renew is enabled. Top up your balance to reactivate this service automatically.
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="mt-5 pt-4 flex gap-3 relative z-10">
                      {sub.status !== 'TERMINATED' && sub.status !== 'CANCELLED' ? (
                        <>
                          {sub.status === 'SUSPENDED' && (
                            !sub.autoRenew ? (
                              <button
                                onClick={() => handleToggleAutoRenew(sub.id, 'SUBSCRIPTION', false)}
                                disabled={togglingId === `SUBSCRIPTION-${sub.id}`}
                                className="bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                              >
                                <RefreshCw className={cn("w-3.5 h-3.5", togglingId === `SUBSCRIPTION-${sub.id}` && "animate-spin")} />
                                Enable Auto-Renew
                              </button>
                            ) : (
                              <Link
                                href="/dashboard/billing/topup"
                                className="bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                Top Up Balance
                              </Link>
                            )
                          )}
                          <button
                            onClick={() => setTerminateModal({ id: sub.id, name: sub.plan.name, service: sub.plan.service })}
                            className="h-10 w-10 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-xl flex items-center justify-center transition-all shrink-0"
                            title="Terminate Service"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>

                          {sub.status === 'ACTIVE' && hasHigherPlan(sub) && (
                            <Link
                              href={`/dashboard/checkout?upgradeId=${sub.id}`}
                              className={cn("flex-1 h-10 border px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all", isDark ? "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.08] text-white" : "bg-slate-50/80 hover:bg-slate-100 border-slate-200/90 text-slate-900")}
                            >
                              <ArrowUpCircle className="w-4 h-4" /> Upgrade
                            </Link>
                          )}

                          <Link
                            href="/dashboard"
                            className="flex-1 h-10 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 px-4 rounded-xl text-xs font-bold flex items-center justify-center transition-all text-slate-950"
                          >
                            Manage
                          </Link>
                        </>
                      ) : (
                        <div className="flex-1 h-10 bg-red-500/5 text-red-500/40 border border-red-500/10 px-4 rounded-xl text-xs font-bold flex items-center justify-center cursor-not-allowed">
                          Terminated
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              }
            })}
          </div>

          {totalPages > 1 && (
            <div className={cn("pt-6 border-t", isDark ? "border-white/[0.08]" : "border-slate-200/90")}>
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                onPageChange={setPage}
              />
            </div>
          )}
        </motion.div>
      )}

      {/* Terminate Confirmation Modal */}
      {terminateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className={cn("border w-full max-w-sm rounded-2xl p-6 shadow-xl relative", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90")}>
            <button onClick={() => setTerminateModal(null)} className={cn("absolute top-4 right-4 transition-colors", isDark ? "text-zinc-500 hover:text-white" : "text-slate-400 hover:text-slate-900")}>
              <XCircle className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full flex items-center justify-center bg-red-500/10 text-red-500">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h2 className={cn("text-xl font-bold", isDark ? "text-white" : "text-slate-900")}>Terminate Service</h2>
            </div>

            <p className={cn("text-sm mb-2", isDark ? "text-zinc-400" : "text-slate-500")}>
              Are you sure you want to terminate <strong className={cn(isDark ? "text-white" : "text-slate-900")}>{terminateModal.name}</strong>?
            </p>
            <p className="text-red-400 text-xs font-medium bg-red-500/10 border border-red-500/20 p-3 rounded-xl mb-6">
              This action is permanent. All data associated with this service (including files, keys, and settings) will be immediately deleted and cannot be recovered.
            </p>

            <div className="flex justify-end gap-3">
              <button
                onClick={() => setTerminateModal(null)}
                className={cn("px-3.5 py-2 rounded-xl border transition-colors text-xs sm:text-xs font-medium", isDark ? "text-zinc-400 border-white/[0.08] hover:bg-white/[0.04]" : "text-slate-600 border-slate-200/90 hover:bg-slate-100")}
                disabled={terminateLoading}
              >
                Cancel
              </button>
              <button
                onClick={handleTerminate}
                disabled={terminateLoading}
                className="px-3.5 py-2 rounded-xl font-bold transition-all bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 flex items-center gap-2 text-xs sm:text-xs"
              >
                {terminateLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                Yes, Terminate
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}