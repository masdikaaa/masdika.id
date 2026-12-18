"use client";

import { useEffect, useState } from "react";
import { Bell, Calendar, CheckCircle2, Mail, Search, Trash2, Users } from "lucide-react";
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

  if (loading) {
    return <AdminLoader />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <Bell className="w-4.5 h-4.5" />
            </div>
            <div>
              <h1 className={cn("text-xl sm:text-2xl font-black tracking-tight", isDark ? "text-white" : "text-slate-900")}>
                Status Alert Subscribers
              </h1>
              <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-600")}>
                Monitor and manage emails subscribed to real-time outage &amp; recovery notifications from /status.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className={cn("px-3.5 py-2 rounded-xl border text-xs font-mono flex items-center gap-2", isDark ? "bg-[#111115] border-white/[0.08] text-zinc-300" : "bg-white border-slate-200 text-slate-700")}>
            <Users className="w-4 h-4 text-cyan-400" />
            <span>{subscribers.length} Total</span>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search subscriber email..."
          className={cn(
            "w-full pl-10 pr-4 py-2.5 rounded-xl border text-sm outline-none transition-colors",
            isDark
              ? "bg-[#111115] border-white/[0.08] text-white placeholder:text-zinc-500 focus:border-cyan-500/50"
              : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-500"
          )}
        />
      </div>

      {/* Table */}
      <div className={cn("rounded-2xl border overflow-hidden", isDark ? "bg-[#111115] border-white/[0.08]" : "bg-white border-slate-200 shadow-sm")}>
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
                {filtered.map((sub) => (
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
