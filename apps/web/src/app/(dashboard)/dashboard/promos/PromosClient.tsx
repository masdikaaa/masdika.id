"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { Ticket, Gift, CheckCircle2, RefreshCw, Info, ExternalLink, X } from 'lucide-react';
import { Pagination } from '@/components/ui/Pagination';
import PromoImage from './PromoImage';
import ClaimRewardButton from './ClaimRewardButton';

interface PromosClientProps {
  promos: any[];
  totalPages: number;
  currentPage: number;
}

export default function PromosClient({ promos, totalPages, currentPage }: PromosClientProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPromo, setSelectedPromo] = useState<any | null>(null);

  const rewardCount = promos.filter((p) => p.isReward).length;
  const claimedCount = promos.filter((p) => Array.isArray(p.claims) && p.claims.length > 0).length;

  const handleRefresh = () => {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => setRefreshing(false), 600);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Promo &amp; Rewards
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold border whitespace-nowrap shrink-0", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
              <Ticket className="w-3 h-3 shrink-0" />
              Special Offers
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm font-medium mt-1.5 max-w-2xl leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
            Discover our latest offers and announcements. Claim free rewards during special events before they expire!
          </p>
        </div>

        <div className="flex justify-end w-full sm:w-auto shrink-0">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className={cn(
              "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 border cursor-pointer",
              isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", refreshing && (isDark ? "animate-spin text-cyan-400" : "animate-spin text-cyan-600"))} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              AVAILABLE PROMOS
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Ticket className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {promos.length}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Active Offers
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              REWARD OFFERS
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Gift className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {rewardCount}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Claimable
            </span>
          </div>
        </div>

        <div className={cn("rounded-2xl border p-5 transition-all shadow-2xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="flex items-center justify-between mb-3">
            <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
              CLAIMED REWARDS
            </span>
            <div className={cn("w-9 h-9 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {claimedCount}
            </span>
            <span className={cn("text-xs font-semibold", isDark ? "text-cyan-400" : "text-cyan-600")}>
              Redeemed
            </span>
          </div>
        </div>
      </div>

      {promos.length === 0 ? (
        <div className={cn("border rounded-2xl overflow-hidden relative", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90 shadow-2xs")}>
          <div className="py-16 px-4 text-center relative z-10">
            <div className={cn("w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4 border", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Ticket className="w-7 h-7" />
            </div>
            <h2 className={cn("text-lg sm:text-xl font-bold mb-1.5", isDark ? "text-white" : "text-slate-900")}>No Promos Available</h2>
            <p className={cn("text-xs sm:text-sm max-w-md mx-auto", isDark ? "text-zinc-400" : "text-slate-500")}>Check back later for exciting new offers and claimable credit rewards!</p>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {promos.map((promo) => (
              <div key={promo.id} className={cn("rounded-2xl overflow-hidden flex flex-col transition-all hover:-translate-y-0.5 group relative border", isDark ? "bg-[#0a0a0c] border-white/[0.08] hover:border-cyan-500/40" : "bg-white border-slate-200/90 hover:border-cyan-400 shadow-2xs")}>
                {promo.image ? (
                  <PromoImage src={promo.image} alt={promo.title} />
                ) : (
                  <div className={cn("w-full aspect-[1200/630] bg-gradient-to-br flex items-center justify-center", isDark ? "from-cyan-900/30 to-blue-900/30" : "from-cyan-50 to-blue-50")}>
                    <Ticket className={cn("w-14 h-14", isDark ? "text-cyan-500/30" : "text-cyan-600/30")} />
                  </div>
                )}
                
                <div className="p-5 sm:p-6 flex-1 flex flex-col relative z-10">
                  <h2 className={cn("text-lg sm:text-xl font-bold mb-2.5 line-clamp-2 leading-snug", isDark ? "text-white" : "text-slate-900")}>{promo.title}</h2>
                  <p
                    onClick={() => setSelectedPromo(promo)}
                    title="Click to read full details"
                    className={cn("text-xs sm:text-sm mb-5 flex-1 line-clamp-3 leading-relaxed cursor-pointer", isDark ? "text-zinc-400 hover:text-zinc-300" : "text-slate-500 hover:text-slate-700")}
                  >
                    {promo.description}
                  </p>
                  
                  <div className={cn("mt-auto pt-4 border-t", isDark ? "border-white/[0.08]" : "border-slate-200/90")}>
                    {promo.isReward && promo.promoType === "TOPUP_BONUS" ? (
                      promo.claims.length > 0 ? (
                        <div className="w-full bg-cyan-500/10 text-cyan-400 font-semibold py-2.5 rounded-lg text-center border border-cyan-500/20 cursor-default flex items-center justify-center gap-2 text-sm">
                          <CheckCircle2 className="w-4 h-4" /> Top-Up Bonus Claimed!
                        </div>
                      ) : promo.maxClaims > 0 && promo.currentClaims >= promo.maxClaims ? (
                        <div className={cn("w-full bg-zinc-500/10 font-semibold py-2.5 rounded-lg text-center border border-zinc-500/20 cursor-default text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
                          Fully Claimed
                        </div>
                      ) : (
                        <Link
                          href="/dashboard/topup"
                          className="w-full font-bold px-3.5 py-2.5 rounded-xl transition-all text-center block text-slate-950 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 shadow-2xs text-xs sm:text-sm"
                        >
                          Top Up min. Rp {(promo.minTopupAmount || 0).toLocaleString("id-ID")} • +Rp {(promo.rewardAmount || 0).toLocaleString("id-ID")}
                        </Link>
                      )
                    ) : promo.isReward ? (
                      <ClaimRewardButton 
                        promoId={promo.id} 
                        rewardAmount={promo.rewardAmount} 
                        isClaimed={promo.claims.length > 0} 
                        isFullyClaimed={promo.maxClaims > 0 && promo.currentClaims >= promo.maxClaims}
                        validUntil={promo.validUntil}
                      />
                    ) : promo.link ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedPromo(promo)}
                          className={cn(
                            "flex-1 font-semibold px-3 py-2 rounded-xl border transition-all text-center text-xs cursor-pointer",
                            isDark
                              ? "border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.08]"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          )}
                        >
                          Read Details
                        </button>
                        <a
                          href={promo.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 font-bold px-3 py-2 rounded-xl transition-all text-center flex items-center justify-center gap-1.5 text-slate-950 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 shadow-2xs text-xs"
                        >
                          <span>Visit Link</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <p className={cn("flex items-center gap-1.5 text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                          <Info className="w-3.5 h-3.5 shrink-0" />
                          <span>Information Only — No action required</span>
                        </p>
                        {String(promo.description || "").length > 90 && (
                          <button
                            type="button"
                            onClick={() => setSelectedPromo(promo)}
                            className="text-xs font-semibold text-cyan-400 hover:underline shrink-0 cursor-pointer"
                          >
                            Read Details
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex justify-center pt-6">
              <Pagination 
                currentPage={currentPage}
                totalPages={totalPages}
                baseUrl="/dashboard/promos"
              />
            </div>
          )}
        </>
      )}

      {/* Promo Detail Modal */}
      {selectedPromo && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedPromo(null)}
        >
          <div
            className={cn(
              "w-full max-w-lg rounded-2xl border overflow-hidden shadow-2xl",
              isDark ? "bg-[#0c0c0e] border-white/[0.1] text-white" : "bg-white border-slate-200 text-slate-900"
            )}
            onClick={(e) => e.stopPropagation()}
          >
            {selectedPromo.image && <PromoImage src={selectedPromo.image} alt={selectedPromo.title} />}
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-lg font-bold leading-snug">{selectedPromo.title}</h3>
                <button
                  type="button"
                  onClick={() => setSelectedPromo(null)}
                  className={cn("p-1 rounded-lg transition-colors cursor-pointer shrink-0", isDark ? "text-zinc-400 hover:text-white hover:bg-white/10" : "text-slate-400 hover:text-slate-700 hover:bg-slate-100")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className={cn("text-sm leading-relaxed whitespace-pre-line max-h-72 overflow-y-auto pr-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                {selectedPromo.description}
              </div>
              <div className={cn("flex items-center justify-end gap-2 pt-3 border-t", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <button
                  type="button"
                  onClick={() => setSelectedPromo(null)}
                  className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
                >
                  Close
                </button>
                {selectedPromo.link && (
                  <a
                    href={selectedPromo.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex items-center gap-1.5"
                  >
                    <span>Visit Link</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}