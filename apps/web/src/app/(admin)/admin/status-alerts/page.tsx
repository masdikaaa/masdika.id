"use client";

import { useEffect, useState } from "react";
import { Bell, Calendar, CheckCircle2, ChevronLeft, ChevronRight, Mail, RefreshCw, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "@/components/ThemeProvider";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { AdminLoader } from "@/components/admin/AdminLoader";
import { cn } from "@/lib/utils";

interface StatusSubscriber {
  id: number;
  email: string;
  isActive: boolean;
  lastNotifiedAt: string | null;
  createdAt: string;
}

export default function StatusAlertsSubscribersPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [subscribers, setSubscribers] = useState<StatusSubscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [targetSubscriber, setTargetSubscriber] = useState<StatusSubscriber | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchSubscribers = async () => {
    try {
      const res = await fetch("/api/admin/status-subscribers", { cache: "no-store" });
      const data = await res.json();
      if (Array.isArray(data)) {
        setSubscribers(data);
      }
    } catch (error) {
      console.error("Failed to fetch status subscribers:", error);
      toast.error("Failed to load status subscribers");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubscribers();
  }, []);

  const handleDelete = async () => {
    if (!targetSubscriber) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/admin/status-subscribers/${targetSubscriber.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Delete failed");
      setSubscribers((prev) => prev.filter((s) => s.id !== targetSubscriber.id));
      toast.success(`Removed ${targetSubscriber.email} from status alerts`);
      setDeleteModalOpen(false);
      setTargetSubscriber(null);
    } catch {
      toast.error("Failed to delete subscriber");
    } finally {
      setIsDeleting(false);
    }
  };

  const filtered = subscribers.filter((sub) =>
    sub.email.toLowerCase().includes(searchTerm.trim().toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedSubscribers = filtered.slice(startIndex, startIndex + pageSize);

  const activeCount = subscribers.filter((s) => s.isActive).length;
  const thisMonthCount = subscribers.filter((s) => {
    const d = new Date(s.createdAt);
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const notifiedCount = subscribers.filter((s) => Boolean(s.lastNotifiedAt)).length;

  if (loading) {
    return <AdminLoader />;
  }

  return (
    <div className="w-full space-y-6 md:space-y-8 pb-10 relative z-10">
      {/* Top Header (Matches Newsletter & Admin Standard) */}
      <div className="flex flex-col sm:flex-row md:items-end justify-between gap-6">
        <div>
          <h1 className={cn("text-xl sm:text-2xl font-bold mb-1 tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            Status Alert Subscribers
          </h1>
          <p className={cn("text-sm font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
            Monitor and manage emails subscribed to real-time outage and recovery alerts from /status.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <div className={cn("h-10 px-3.5 rounded-xl inline-flex items-center justify-center whitespace-nowrap font-semibold text-xs border", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
            Total Subscribers: {subscribers.length}
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              fetchSubscribers();
            }}
            className={cn("h-10 px-3.5 rounded-xl justify-center text-sm font-medium transition-all flex items-center gap-2 border cursor-pointer", isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Total Subscribers
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Mail className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {subscribers.length}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            Registered alert emails
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Active Alerts
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {activeCount}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            Receiving live updates
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              This Month
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {thisMonthCount}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            New subscriptions
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Notified
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Bell className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {notifiedCount}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            Alert emails delivered
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className={cn("p-4 rounded-2xl border flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-4", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search subscriber email..."
            className={cn(
              "w-full pl-9 pr-4 py-2 rounded-xl border text-sm outline-none transition-colors",
              isDark
                ? "bg-white/[0.04] border-white/[0.08] text-white placeholder:text-zinc-500 focus:border-cyan-500/50"
                : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-500"
            )}
          />
        </div>
      </div>

      {/* Table */}
      <div className={cn("rounded-2xl border overflow-hidden", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Mail className="w-8 h-8 mx-auto text-zinc-500" />
            <p className={cn("text-sm font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
              {searchTerm ? "No matching subscribers found" : "No status subscribers yet"}
            </p>
            <p className="text-xs text-zinc-500">
              Visitors can subscribe directly from the public Service Status page.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={cn("border-b text-[11px] font-mono uppercase tracking-wider", isDark ? "border-white/[0.06] bg-white/[0.02] text-zinc-400" : "border-slate-200 bg-slate-50 text-slate-500")}>
                  <th className="py-3.5 px-5">Email</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5">Subscribed At</th>
                  <th className="py-3.5 px-5">Last Notified</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={cn("divide-y text-sm", isDark ? "divide-white/[0.06]" : "divide-slate-200")}>
                {paginatedSubscribers.map((sub) => (
                  <tr key={sub.id} className={cn("transition-colors", isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50")}>
                    <td className={cn("py-3.5 px-5 font-medium", isDark ? "text-white" : "text-slate-900")}>
                      <div className="flex items-center gap-2.5">
                        <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span>{sub.email}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-5">
                      <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border", sub.isActive ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400" : "bg-zinc-500/10 border-zinc-500/25 text-zinc-400")}>
                        <CheckCircle2 className="w-3 h-3" />
                        {sub.isActive ? "Active" : "Paused"}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-xs font-mono text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(sub.createdAt).toLocaleString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-xs font-mono text-zinc-400">
                      {sub.lastNotifiedAt
                        ? new Date(sub.lastNotifiedAt).toLocaleString("en-US", {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Never"}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setTargetSubscriber(sub);
                          setDeleteModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/25 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {filtered.length > 0 && (
          <div className={cn("px-5 py-3.5 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs", isDark ? "border-white/[0.06] bg-white/[0.01] text-zinc-400" : "border-slate-200 bg-slate-50/70 text-slate-600")}>
            <span className="font-mono">
              Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filtered.length)} of {filtered.length} subscriber{filtered.length === 1 ? "" : "s"}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer",
                  isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200" : "border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                )}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2.5 font-mono font-semibold">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer",
                  isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200" : "border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                )}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setTargetSubscriber(null);
        }}
        onConfirm={handleDelete}
        title="Remove Status Subscriber"
        description={`Are you sure you want to remove "${targetSubscriber?.email}" from Masdika Service Status email notifications?`}
        confirmText="Delete Subscriber"
        isLoading={isDeleting}
        variant="danger"
      />
    </div>
  );
}
