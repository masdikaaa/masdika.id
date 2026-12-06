"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Server,
  RefreshCw,
  Search,
  PauseCircle,
  PlayCircle,
  Trash2,
  ExternalLink,
  Loader2,
  Terminal,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { toast } from "sonner";

export default function AdminNatVpsPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: "danger" | "warning" | "success";
    onConfirm: () => Promise<void>;
  } | null>(null);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/nat-vps");
      const json = await res.json();
      if (json.success) {
        setServices(json.data?.services || json.services || []);
      } else {
        toast.error(json.error || "Failed to load NAT VPS cluster instances");
      }
    } catch {
      toast.error("Failed to fetch NAT VPS instances");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const handleToggleSuspend = (svc: any) => {
    const isSuspended = svc.status === "SUSPENDED";
    setConfirmState({
      open: true,
      title: isSuspended ? "Unsuspend NAT VPS" : "Suspend NAT VPS",
      message: isSuspended
        ? `Reactivate "${svc.name}" and scale container back to 1 replica?`
        : `Suspend "${svc.name}" (scales pod to 0 and starts 3-day grace period)?`,
      variant: isSuspended ? "success" : "warning",
      onConfirm: async () => {
        const toastId = toast.loading(isSuspended ? "Unsuspending..." : "Suspending...");
        try {
          const res = await fetch(`/api/admin/services/nat-vps/${svc.id}/status`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: isSuspended ? "RUNNING" : "SUSPENDED",
              reason: isSuspended ? null : "Suspended by Administrator",
            }),
          });
          const json = await res.json();
          if (!res.ok) {
            toast.error(json.error || "Operation failed", { id: toastId });
            return;
          }
          toast.success(isSuspended ? "NAT VPS reactivated" : "NAT VPS suspended", { id: toastId });
          fetchAll();
        } catch {
          toast.error("Request failed", { id: toastId });
        }
      },
    });
  };

  const handleTerminate = (svc: any) => {
    setConfirmState({
      open: true,
      title: "Terminate NAT VPS",
      message: `Permanently terminate "${svc.name}" and delete its Kubernetes pod, PVC storage, NodePorts, and Ingress rules?`,
      variant: "danger",
      onConfirm: async () => {
        const toastId = toast.loading("Terminating NAT VPS...");
        try {
          const res = await fetch(`/api/admin/services/nat-vps/${svc.id}?hard=true`, {
            method: "DELETE",
          });
          const json = await res.json();
          if (!res.ok) {
            toast.error(json.error || "Failed to delete", { id: toastId });
            return;
          }
          toast.success("NAT VPS terminated and deleted", { id: toastId });
          fetchAll();
        } catch {
          toast.error("Request failed", { id: toastId });
        }
      },
    });
  };

  const filtered = services.filter((s) => {
    const q = search.toLowerCase();
    return (
      !q ||
      (s.name || "").toLowerCase().includes(q) ||
      (s.osTemplate || "").toLowerCase().includes(q) ||
      (s.user?.email || "").toLowerCase().includes(q) ||
      String(s.sshPort || "").includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className={cn("text-2xl font-bold flex items-center gap-2.5", isDark ? "text-white" : "text-slate-900")}>
            <Terminal className="w-6 h-6 text-cyan-400" />
            <span>NAT VPS Cluster Manager</span>
          </h1>
          <p className={cn("text-xs mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
            Manage all customer container NAT VPS instances, SSH NodePorts (30000 - 32767), and Traefik HTTPS web routes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/settings?tab=nat-vps"
            className="px-4 py-2 rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-400 text-xs font-bold"
          >
            Cluster Settings
          </Link>
          <button
            onClick={fetchAll}
            className={cn("px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer", isDark ? "border-white/10 text-zinc-300" : "border-slate-200 text-slate-700")}
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by instance, customer email, OS, or port..."
          className={cn("w-full rounded-xl border pl-10 pr-4 py-2 text-xs focus:outline-none focus:border-cyan-500", isDark ? "bg-[#101014] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}
        />
      </div>

      <div className={cn("rounded-2xl border overflow-hidden", isDark ? "bg-[#101014]/70 border-white/[0.08]" : "bg-white border-slate-200 shadow-sm")}>
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" /> Loading NAT VPS cluster instances...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-500">No NAT VPS instances found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={cn("border-b text-[11px] font-bold uppercase tracking-wider", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                  <th className="p-4">Instance</th>
                  <th className="p-4">Customer</th>
                  <th className="p-4">Specs &amp; OS</th>
                  <th className="p-4">SSH / Web</th>
                  <th className="p-4">Billing</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {filtered.map((svc) => (
                  <tr key={svc.id} className={cn(isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50")}>
                    <td className="p-4 font-bold">
                      <div className={cn("flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                        <Server className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span>{svc.name}</span>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-500">ID #{svc.id}</span>
                    </td>
                    <td className="p-4">
                      {svc.user ? (
                        <Link href={`/admin/customers/${svc.userId}`} className="text-cyan-400 hover:underline font-medium">
                          {svc.user.name || svc.user.email}
                        </Link>
                      ) : (
                        <span className="text-zinc-500">User #{svc.userId}</span>
                      )}
                    </td>
                    <td className="p-4">
                      <div className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>{svc.osTemplate} ({svc.planName})</div>
                      <div className="text-[11px] text-zinc-500">{svc.cpuShares} vCPU • {svc.memoryMb} MB • {svc.storageGb} GB HDD</div>
                    </td>
                    <td className="p-4 font-mono text-[11px]">
                      <div className="text-cyan-400">{svc.host}:{svc.sshPort}</div>
                      <div className="text-zinc-500">{svc.subdomain}.{svc.host}</div>
                    </td>
                    <td className="p-4">
                      <div className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                        {svc.billingMode === "MONTHLY" ? `${formatRupiah(svc.monthlyPrice)}/mo` : `${formatRupiah(svc.hourlyRate)}/hr`}
                      </div>
                      <div className="text-[10px] text-zinc-500">Accrued: {formatRupiah(svc.accumulatedCost || 0)}</div>
                    </td>
                    <td className="p-4">
                      <span className={cn(
                        "px-2 py-0.5 rounded text-[10px] font-bold uppercase border",
                        svc.status === "RUNNING"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                          : svc.status === "SUSPENDED"
                          ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                      )}>
                        {svc.status}
                      </span>
                    </td>
                    <td className="p-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link href={`/dashboard/nat-vps/${svc.id}`} className="p-1.5 rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400" title="Open Console">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          onClick={() => handleToggleSuspend(svc)}
                          className="p-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-400 cursor-pointer"
                          title={svc.status === "SUSPENDED" ? "Unsuspend" : "Suspend"}
                        >
                          {svc.status === "SUSPENDED" ? <PlayCircle className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => handleTerminate(svc)}
                          className="p-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-400 cursor-pointer"
                          title="Terminate & Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmState && (
        <ConfirmModal
          isOpen={confirmState.open}
          onClose={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
          title={confirmState.title}
          description={confirmState.message}
          variant={confirmState.variant}
        />
      )}
    </div>
  );
}
