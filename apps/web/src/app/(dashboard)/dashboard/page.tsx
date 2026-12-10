"use client";

import { useUrlNumber } from "@/lib/useUrlTab";
import { useEffect, useState } from "react";
import { AnimatedBalance } from "@/components/ui/AnimatedBalance";
import { motion, Variants } from "framer-motion";
import {
  Server,
  ChevronRight,
  ChevronLeft,
  HardDrive,
  Cpu,
  Wallet,
  Network,
  Receipt,
  RefreshCw,
  Terminal,
  UploadCloud,
  Newspaper,
  MessageSquare,
  Plus,
  ArrowUpRight,
  Activity,
  Copy,
  Sparkles,
  Megaphone,
  Calendar,
  Boxes,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { Pagination } from "@/components/ui/Pagination";
import { useTheme } from "@/components/ThemeProvider";

const VpcIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <circle cx="12" cy="12" r="10" />
    <polyline points="9 6 12 3 15 6" />
    <polyline points="9 18 12 21 15 18" />
    <polyline points="6 9 3 12 6 15" />
    <polyline points="18 9 21 12 18 15" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="12" y1="3" x2="12" y2="21" />
  </svg>
);

export default function DashboardOverview() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [cdnUsage, setCdnUsage] = useState<any>(null);
  const [vpsList, setVpsList] = useState<any[]>([]);
  const [appsList, setAppsList] = useState<any[]>([]);
  const [reservedIpsList, setReservedIpsList] = useState<any[]>([]);
  const [vpcList, setVpcList] = useState<any[]>([]);
  const [billingData, setBillingData] = useState<any>({ balance: 0, invoices: [] });
  const [ticketsList, setTicketsList] = useState<any[]>([]);
  const [beritaList, setBeritaList] = useState<any[]>([]);
  const [bannersList, setBannersList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [beritaPage, setBeritaPage] = useUrlNumber("beritaPage", 1);
  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);

  useEffect(() => {
    document.title = "Dashboard";
    const safeJson = (res: Response) => (res.ok ? res.json() : Promise.resolve(null));

    Promise.all([
      fetch("/api/user/billing").then(safeJson),
      fetch("/api/user/cdn/quota").then(safeJson),
      fetch("/api/user/vps").then(safeJson),
      fetch("/api/user/apps").then(safeJson),
      fetch("/api/user/reserved-ips").then(safeJson),
      fetch("/api/dashboard/vpc").then(safeJson),
      fetch("/api/announcements").then(safeJson),
      fetch("/api/banners").then(safeJson),
      fetch("/api/tickets").then(safeJson),
    ])
      .then(([billingRes, cdnData, vpsData, appsData, ipsData, vpcData, beritaData, bannersData, ticketsData]) => {
        if (billingRes?.success) setBillingData(billingRes.data);
        if (cdnData && !cdnData.error) setCdnUsage(cdnData);
        if (Array.isArray(vpsData)) setVpsList(vpsData);
        if (appsData?.success && Array.isArray(appsData.data)) setAppsList(appsData.data);
        else if (Array.isArray(appsData)) setAppsList(appsData);
        if (Array.isArray(ipsData)) setReservedIpsList(ipsData);
        if (Array.isArray(vpcData)) setVpcList(vpcData);
        if (Array.isArray(beritaData)) setBeritaList(beritaData);
        if (Array.isArray(bannersData)) setBannersList(bannersData);
        if (ticketsData?.tickets && Array.isArray(ticketsData.tickets)) setTicketsList(ticketsData.tickets);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const totalVps = vpsList.length;
  const runningVps = vpsList.filter((v) => v.liveStatus?.status === "running").length;
  const allServicesItems = [
    ...vpsList,
    ...appsList,
    ...(Array.isArray(billingData?.natVpsServices) ? billingData.natVpsServices : []),
    ...(Array.isArray(billingData?.databases) ? billingData.databases : []),
    ...(Array.isArray(billingData?.appPlatformServices) ? billingData.appPlatformServices : []),
    ...(Array.isArray(billingData?.emailServices) ? billingData.emailServices : []),
    ...(Array.isArray(billingData?.objectStorageServices) ? billingData.objectStorageServices : []),
    ...(Array.isArray(billingData?.whatsappServices) ? billingData.whatsappServices : []),
    ...(Array.isArray(billingData?.subscriptions) ? billingData.subscriptions : []),
  ];
  const totalAllServices = allServicesItems.length;
  const activeAllServices = allServicesItems.filter(
    (s: any) => s?.status === "RUNNING" || s?.status === "ACTIVE" || s?.liveStatus?.status === "running"
  ).length;
  const totalIps = reservedIpsList.length;
  const totalVpc = vpcList.length;
  const unpaidInvoices = billingData.invoices?.filter((i: any) => i.status === "PENDING").length || 0;
  const openTickets = ticketsList.filter((t: any) => t.status !== "CLOSED" && t.status !== "MERGED").length;

  const activeBanners = bannersList.filter((b) => b.isActive && b.imageUrl);
  const newsList = beritaList;

  useEffect(() => {
    if (activeBanners.length <= 1) return;
    const interval = setInterval(() => {
      setCurrentBannerIndex((prev) => (prev + 1) % activeBanners.length);
    }, 5500);
    return () => clearInterval(interval);
  }, [activeBanners.length]);

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.2 } },
  };
  const itemVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.2 } },
  };

  const getBeritaExcerpt = (content: string) => {
    if (content.startsWith("<!-- state: ")) {
      try {
        const stateStr = content.match(/<!-- state: (.*?) -->/)?.[1];
        if (stateStr) {
          const state = JSON.parse(stateStr);
          return state.reason || state.impact || `Maintenance on ${state.service} (${state.node})`;
        }
      } catch (e) {}
    }
    const stripped = content
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return stripped.length > 0 ? stripped : "No summary available";
  };

  const usedGb = cdnUsage ? (cdnUsage.usedBytes / (1024 * 1024 * 1024)).toFixed(2) : "0.00";
  const limitGb = cdnUsage && cdnUsage.limitGB > 0 ? `${cdnUsage.limitGB} GB` : "0 GB";
  const cdnPercent =
    cdnUsage?.limitBytes > 0 ? Math.min(100, ((cdnUsage?.usedBytes || 0) / cdnUsage.limitBytes) * 100) : 0;

  if (loading) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
      </div>
    );
  }

  return (
    <motion.div
      className="space-y-6 pb-10 w-full max-w-full min-w-0"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* Compact Console Header & Quick Action Bar */}
      <motion.div
        variants={itemVariants}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1"
      >
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Cloud Overview
            </h1>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border",
                isDark
                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
              )}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              All Systems Operational
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
            Real-time telemetry, active compute resources, and platform announcements.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <Link
            href="/dashboard/topup"
            className={cn(
              "h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap",
              isDark
                ? "bg-[#09090b] hover:bg-white/[0.04] border-white/[0.08] text-zinc-200"
                : "bg-white hover:bg-slate-50 border-slate-200/90 text-slate-700 shadow-2xs"
            )}
          >
            <Wallet className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span>Top Up Credit</span>
          </Link>
          <Link
            href="/dashboard/checkout"
            className="h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-xs sm:text-sm font-bold border border-transparent bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 transition-colors shadow-2xs whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
            <span>Deploy Resource</span>
          </Link>
        </div>
      </motion.div>

      {/* Top Section: Promo Banner & Announcements Feed */}
      <div className={cn("grid gap-5 items-start", activeBanners.length > 0 ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1")}>
        {/* Promo Banner */}
        {activeBanners.length > 0 && (
          <motion.div
            variants={itemVariants}
            className={cn(
              "lg:col-span-6 relative overflow-hidden rounded-2xl group aspect-[2/1] w-full border",
              isDark
                ? "bg-[#09090b] border-white/[0.08] shadow-lg shadow-black/20"
                : "bg-slate-100 border-slate-200/90 shadow-2xs"
            )}
          >
            {activeBanners.map((banner, idx) => (
              <Link
                key={banner.id}
                href={banner.actionUrl || "#"}
                className={cn(
                  "absolute inset-0 w-full h-full cursor-pointer transition-opacity duration-700",
                  idx === currentBannerIndex ? "opacity-100 z-10" : "opacity-0 z-0 pointer-events-none"
                )}
              >
                <img
                  referrerPolicy="no-referrer"
                  src={banner.imageUrl}
                  alt={banner.title || "Promo Banner"}
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-[8000ms] group-hover:scale-[1.03]"
                  loading="lazy"
                  decoding="async"
                />
              </Link>
            ))}

            {/* Sleek Carousel Controls */}
            {activeBanners.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setCurrentBannerIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
                  }}
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-lg bg-black/50 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-md"
                  aria-label="Previous slide"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setCurrentBannerIndex((prev) => (prev + 1) % activeBanners.length);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-lg bg-black/50 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-md"
                  aria-label="Next slide"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-20 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-md border border-white/10">
                  {activeBanners.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={(e) => {
                        e.preventDefault();
                        setCurrentBannerIndex(idx);
                      }}
                      className={cn(
                        "h-1.5 rounded-full transition-all duration-300",
                        idx === currentBannerIndex ? "w-5 bg-cyan-400" : "w-1.5 bg-white/40 hover:bg-white/70"
                      )}
                      aria-label={`Slide ${idx + 1}`}
                    />
                  ))}
                </div>
              </>
            )}
          </motion.div>
        )}

        {/* Announcements Feed */}
        <motion.div
          variants={itemVariants}
          className={cn(
            "rounded-2xl flex flex-col w-full border overflow-hidden",
            activeBanners.length > 0 ? "lg:col-span-6" : "",
            isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs"
          )}
        >
          <div
            className={cn(
              "px-3.5 py-2 border-b flex justify-between items-center gap-3 shrink-0",
              isDark ? "border-white/[0.06] bg-white/[0.01]" : "border-slate-100 bg-slate-50/50"
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={cn(
                  "w-7 h-7 rounded-lg flex items-center justify-center border shrink-0",
                  isDark
                    ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                    : "bg-cyan-50 border-cyan-200 text-cyan-700"
                )}
              >
                <Megaphone className="w-3.5 h-3.5" />
              </div>
              <h3 className={cn("text-sm font-bold tracking-tight min-w-0", isDark ? "text-white" : "text-slate-900")}>
                Announcements & Advisories
              </h3>
              {newsList.length > 0 && (
                <span
                  className={cn(
                    "text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border shrink-0",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.07] text-zinc-400"
                      : "bg-white border-slate-200 text-slate-600"
                  )}
                >
                  {newsList.length}
                </span>
              )}
            </div>
            <Link
              href="/dashboard/berita"
              className={cn(
                "inline-flex items-center gap-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0",
                isDark ? "text-cyan-400 hover:text-cyan-300" : "text-cyan-700 hover:text-cyan-800"
              )}
            >
              View All
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
          </div>

          <div className="p-4 flex flex-col gap-2.5 flex-1 overflow-y-auto custom-scrollbar">
            {newsList.length === 0 ? (
              <div
                className={cn(
                  "flex-1 flex flex-col items-center justify-center text-center py-8",
                  isDark ? "text-zinc-500" : "text-slate-400"
                )}
              >
                <Newspaper className="w-7 h-7 mb-2 opacity-40" />
                <p className="text-xs font-medium">No active announcements at the moment.</p>
              </div>
            ) : (
              newsList.slice((beritaPage - 1) * 2, beritaPage * 2).map((berita) => {
                const isMaint = berita.type === "MAINTENANCE";
                const isWarn = berita.type === "WARNING";
                return (
                  <Link
                    key={berita.id}
                    href={`/dashboard/berita/${berita.id}`}
                    className={cn(
                      "group rounded-xl p-3.5 border transition-all flex flex-col justify-between gap-2",
                      isDark
                        ? "bg-white/[0.015] hover:bg-white/[0.035] border-white/[0.06] hover:border-white/[0.12]"
                        : "bg-slate-50/60 hover:bg-slate-50 border-slate-200/70 hover:border-slate-300"
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
                            isMaint
                              ? isDark
                                ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
                                : "bg-amber-50 border-amber-200 text-amber-800"
                              : isWarn
                              ? isDark
                                ? "bg-rose-500/10 border-rose-500/20 text-rose-400"
                                : "bg-rose-50 border-rose-200 text-rose-800"
                              : isDark
                              ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                              : "bg-cyan-50 border-cyan-200 text-cyan-800"
                          )}
                        >
                          <span
                            className={cn(
                              "w-1.5 h-1.5 rounded-full",
                              isMaint ? "bg-amber-400" : isWarn ? "bg-rose-400" : "bg-cyan-400"
                            )}
                          />
                          {isMaint ? "Maintenance" : isWarn ? "Advisory" : "Platform Info"}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-[11px] font-mono",
                            isDark ? "text-zinc-500" : "text-slate-400"
                          )}
                        >
                          <Calendar className="w-3 h-3" />
                          {new Date(berita.createdAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      </div>

                      <h4
                        className={cn(
                          "text-sm font-bold transition-colors line-clamp-1",
                          isDark ? "text-zinc-100 group-hover:text-cyan-400" : "text-slate-900 group-hover:text-cyan-700"
                        )}
                      >
                        {berita.title}
                      </h4>
                      <p
                        className={cn(
                          "text-xs line-clamp-2 mt-1 leading-relaxed",
                          isDark ? "text-zinc-400" : "text-slate-600"
                        )}
                      >
                        {getBeritaExcerpt(berita.content)}
                      </p>
                    </div>
                  </Link>
                );
              })
            )}
          </div>

          {newsList.length > 2 && (
            <div
              className={cn(
                "px-3.5 py-2 border-t shrink-0",
                isDark ? "border-white/[0.06] bg-white/[0.01]" : "border-slate-100 bg-slate-50/60"
              )}
            >
              <Pagination
                currentPage={beritaPage}
                totalPages={Math.ceil(newsList.length / 2)}
                onPageChange={setBeritaPage}
              />
            </div>
          )}
        </motion.div>
      </div>

      {/* Architectural Resource & Telemetry Grid (8 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Active VPS */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/vps"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <Terminal className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  Cloud VPS
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-2xl sm:text-3xl font-bold font-mono tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {totalVps}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border",
                    runningVps > 0
                      ? isDark
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        : "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : isDark
                      ? "bg-white/[0.03] border-white/[0.07] text-zinc-500"
                      : "bg-slate-100 border-slate-200 text-slate-500"
                  )}
                >
                  <span
                    className={cn("w-1.5 h-1.5 rounded-full", runningVps > 0 ? "bg-emerald-400" : "bg-zinc-500")}
                  />
                  {runningVps} running
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Deployed virtual machines
              </p>
            </div>
          </Link>
        </motion.div>

        {/* 2. All Services */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/services"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <Boxes className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  All Services
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-2xl sm:text-3xl font-bold font-mono tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {totalAllServices}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border",
                    activeAllServices > 0
                      ? isDark
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        : "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : isDark
                      ? "bg-white/[0.03] border-white/[0.07] text-zinc-500"
                      : "bg-slate-100 border-slate-200 text-slate-500"
                  )}
                >
                  <span
                    className={cn("w-1.5 h-1.5 rounded-full", activeAllServices > 0 ? "bg-emerald-400" : "bg-zinc-500")}
                  />
                  {activeAllServices} active
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Active &amp; past cloud subscriptions
              </p>
            </div>
          </Link>
        </motion.div>

        {/* 3. Elastic Static IPs */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/reserved-ips"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/30 hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <Network className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  Elastic Static IPs
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-2xl sm:text-3xl font-bold font-mono tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {totalIps}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.07] text-zinc-400"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  IPv4 / IPv6
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Allocated static addresses
              </p>
            </div>
          </Link>
        </motion.div>

        {/* 4. File CDN */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/cdn"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <UploadCloud className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  Object & File CDN
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={cn(
                      "text-2xl font-bold font-mono tracking-tight",
                      isDark ? "text-white" : "text-slate-900"
                    )}
                  >
                    {usedGb}
                  </span>
                  <span className={cn("text-[11px] font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                    GB used
                  </span>
                </div>
                <span className={cn("text-[11px] font-mono", isDark ? "text-zinc-500" : "text-slate-400")}>
                  of {limitGb}
                </span>
              </div>
              <div className={cn("w-full rounded-full h-1.5 overflow-hidden", isDark ? "bg-white/[0.06]" : "bg-slate-100")}>
                <div
                  className="bg-cyan-400 h-1.5 rounded-full transition-all duration-500"
                  style={{ width: `${cdnPercent}%` }}
                />
              </div>
            </div>
          </Link>
        </motion.div>

        {/* 5. VPC Networks */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/vpc"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <VpcIcon className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  VPC Networks
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-2xl sm:text-3xl font-bold font-mono tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {totalVpc}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.07] text-zinc-400"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  Isolated L2/L3
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Private cloud subnets
              </p>
            </div>
          </Link>
        </motion.div>

        {/* 6. Account Balance */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/billing"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                      : "bg-cyan-50 border-cyan-200 text-cyan-700"
                  )}
                >
                  <Wallet className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  Credit Balance
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight truncate",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  <AnimatedBalance value={billingData.balance || 0} />
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Available PAYG cloud credit
              </p>
            </div>
          </Link>
        </motion.div>

        {/* 7. Unpaid Invoices */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/billing"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <Receipt className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  Unpaid Invoices
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-2xl sm:text-3xl font-bold font-mono tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {unpaidInvoices}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border",
                    unpaidInvoices > 0
                      ? isDark
                        ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
                        : "bg-amber-50 border-amber-200 text-amber-700"
                      : isDark
                      ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                      : "bg-emerald-50 border-emerald-200 text-emerald-700"
                  )}
                >
                  {unpaidInvoices > 0 ? "Action Needed" : "All Paid"}
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Pending billing statements
              </p>
            </div>
          </Link>
        </motion.div>

        {/* 8. Support Tickets */}
        <motion.div variants={itemVariants}>
          <Link
            href="/dashboard/tickets"
            className={cn(
              "group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all h-full",
              isDark
                ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.015]"
                : "bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs"
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border transition-colors",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 group-hover:border-cyan-500/30 group-hover:bg-cyan-500/10"
                      : "bg-slate-50 border-slate-200/80 text-cyan-700 group-hover:bg-cyan-50 group-hover:border-cyan-200"
                  )}
                >
                  <MessageSquare className="w-4 h-4" />
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold tracking-wide",
                    isDark ? "text-zinc-400 group-hover:text-zinc-200" : "text-slate-600 group-hover:text-slate-900"
                  )}
                >
                  Support Tickets
                </span>
              </div>
              <ArrowUpRight
                className={cn(
                  "w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                  isDark ? "text-zinc-600 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                )}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-2xl sm:text-3xl font-bold font-mono tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {openTickets}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border",
                    isDark
                      ? "bg-white/[0.03] border-white/[0.07] text-zinc-400"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  24/7 NOC
                </span>
              </div>
              <p className={cn("text-[11px] mt-1.5", isDark ? "text-zinc-500" : "text-slate-500")}>
                Active engineering inquiries
              </p>
            </div>
          </Link>
        </motion.div>
      </div>

    </motion.div>
  );
}
