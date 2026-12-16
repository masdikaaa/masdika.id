"use client";

import React, { useEffect, useState, useCallback } from "react";
import { ShieldCheck, Users, CheckCircle2, Clock, Activity, RefreshCw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";

interface AdminIamMember {
  id: number;
  ownerUserId: number;
  ownerName: string;
  ownerEmail: string;
  invitedEmail: string;
  memberName: string | null;
  rolePreset: string;
  permissions: Record<string, string>;
  status: string;
  createdAt: string;
}

interface AdminIamAudit {
  id: number;
  ownerName: string;
  actorName: string;
  actorEmail: string;
  service: string;
  action: string;
  method: string;
  path: string;
  ipAddress: string | null;
  createdAt: string;
}

export default function AdminIamMonitorPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<AdminIamMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminIamAudit[]>([]);
  const [tab, setTab] = useState<"members" | "audit">("members");
  const [membersPage, setMembersPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const [query, setQuery] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<AdminIamMember | null>(null);
  const [revoking, setRevoking] = useState(false);

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/admin/iam", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.success) {
        setMembers(json.data.members || []);
        setAuditLogs(json.data.auditLogs || []);
      }
    } catch {
      if (!silent) toast.error("Failed to load IAM telemetry");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(false);
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") fetchData(true);
    }, 15000);
    return () => window.clearInterval(t);
  }, [fetchData]);

  const handleForceRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await fetch(`/api/admin/iam?id=${revokeTarget.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(`Revoked workspace access for ${revokeTarget.invitedEmail}`);
        setRevokeTarget(null);
        fetchData(true);
      } else {
        toast.error("Failed to revoke access");
      }
    } catch {
      toast.error("Failed to revoke access");
    } finally {
      setRevoking(false);
    }
  };

  const q = query.trim().toLowerCase();
  const filteredMembers = members.filter(
    (m) =>
      !q ||
      m.ownerName.toLowerCase().includes(q) ||
      m.ownerEmail.toLowerCase().includes(q) ||
      m.invitedEmail.toLowerCase().includes(q) ||
      m.rolePreset.toLowerCase().includes(q)
  );
  const filteredLogs = auditLogs.filter(
    (l) =>
      !q ||
      l.ownerName.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      l.service.toLowerCase().includes(q) ||
      l.path.toLowerCase().includes(q)
  );

  const cardClass = cn(
    "rounded-2xl border transition-all shadow-2xs",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
  );

  if (loading && members.length === 0 && auditLogs.length === 0) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              Workspace IAM Monitor
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <ShieldCheck className="w-3 h-3" /> Global RBAC Audit
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
            Monitor all customer workspace collaborators, active IAM policies, and cross-account audit logs in real time.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchData(false)}
          disabled={loading}
          className={cn("h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto", isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
        >
          <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin text-cyan-400")} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: "Total Invites", value: members.length, icon: Users },
          { label: "Active Collaborators", value: members.filter((m) => m.status === "ACTIVE").length, icon: CheckCircle2 },
          { label: "Pending Invites", value: members.filter((m) => m.status === "PENDING").length, icon: Clock },
          { label: "Audit Events", value: auditLogs.length, icon: Activity },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className={cn(cardClass, "p-4 sm:p-5")}>
              <div className="flex items-center justify-between mb-2">
                <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
                  {kpi.label}
                </span>
                <div className={cn("w-8 h-8 rounded-xl border flex items-center justify-center", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className={cn("text-xl font-black font-mono", isDark ? "text-white" : "text-slate-900")}>
                {kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className={cardClass}>
        <div className={cn("p-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3", isDark ? "border-white/[0.06]" : "border-slate-200")}>
          <HorizontalScrollRow
            isDark={isDark}
            className={cn("p-1 rounded-xl border w-fit max-w-full self-start", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}
            innerClassName="gap-1"
          >
            <button
              type="button"
              onClick={() => setTab("members")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-all",
                tab === "members"
                  ? "bg-cyan-500 text-slate-950 shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Memberships ({filteredMembers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("audit")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-all",
                tab === "audit"
                  ? "bg-cyan-500 text-slate-950 shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Audit Trail ({filteredLogs.length})</span>
            </button>
          </HorizontalScrollRow>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setMembersPage(1);
                setAuditPage(1);
              }}
              placeholder="Search owner, member, service..."
              className={cn("w-full pl-8 pr-3 py-2 rounded-xl text-xs border outline-none focus:border-cyan-400", isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
            />
          </div>
        </div>

        {tab === "members" ? (
          filteredMembers.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <div className={cn("w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                <Users className="w-7 h-7" />
              </div>
              <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                No Workspace Memberships Found
              </h3>
              <p className={cn("text-xs max-w-md mx-auto", isDark ? "text-zinc-400" : "text-slate-500")}>
                Customer workspace invitations and active team collaborators will appear here.
              </p>
            </div>
          ) : (
            <div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className={cn("border-b text-[10px] uppercase font-bold", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                      <th className="py-3 px-4">Workspace Owner</th>
                      <th className="py-3 px-4">Collaborator</th>
                      <th className="py-3 px-4">Role Preset</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className={cn("divide-y", isDark ? "divide-white/[0.05]" : "divide-slate-100")}>
                    {filteredMembers
                      .slice((membersPage - 1) * ITEMS_PER_PAGE, membersPage * ITEMS_PER_PAGE)
                      .map((m) => (
                      <tr key={m.id}>
                        <td className="py-3 px-4">
                          <div className={cn("font-bold", isDark ? "text-white" : "text-slate-900")}>{m.ownerName}</div>
                          <div className="text-[11px] text-zinc-500">{m.ownerEmail}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>{m.memberName || m.invitedEmail}</div>
                          <div className="text-[11px] text-zinc-500">{m.invitedEmail}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-cyan-400 font-bold">{m.rolePreset}</td>
                        <td className="py-3 px-4">
                          <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full border", m.status === "ACTIVE" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : m.status === "PENDING" ? "border-amber-500/30 bg-amber-500/10 text-amber-400" : "border-rose-500/30 bg-rose-500/10 text-rose-400")}>
                            {m.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {m.status !== "REVOKED" && (
                            <button
                              type="button"
                              onClick={() => setRevokeTarget(m)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" /> Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {Math.ceil(filteredMembers.length / ITEMS_PER_PAGE) > 1 && (
                <div className={cn("p-4 border-t flex justify-center", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                  <Pagination
                    currentPage={membersPage}
                    totalPages={Math.ceil(filteredMembers.length / ITEMS_PER_PAGE)}
                    onPageChange={setMembersPage}
                  />
                </div>
              )}
            </div>
          )
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className={cn("w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Activity className="w-7 h-7" />
            </div>
            <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
              No IAM Audit Events Yet
            </h3>
            <p className={cn("text-xs max-w-md mx-auto", isDark ? "text-zinc-400" : "text-slate-500")}>
              Cross-account IAM activity and policy changes will appear here.
            </p>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={cn("border-b text-[10px] uppercase font-bold", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                    <th className="py-3 px-4">Workspace</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Endpoint</th>
                    <th className="py-3 px-4">Time</th>
                  </tr>
                </thead>
                <tbody className={cn("divide-y", isDark ? "divide-white/[0.05]" : "divide-slate-100")}>
                  {filteredLogs
                    .slice((auditPage - 1) * ITEMS_PER_PAGE, auditPage * ITEMS_PER_PAGE)
                    .map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4 font-bold">{l.ownerName}</td>
                      <td className="py-3 px-4">
                        <div>{l.actorName}</div>
                        <div className="text-[11px] text-zinc-500">{l.actorEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-cyan-400">{l.service}</td>
                      <td className="py-3 px-4 font-mono font-bold">{l.action}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-400">{l.method} {l.path}</td>
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {Math.ceil(filteredLogs.length / ITEMS_PER_PAGE) > 1 && (
              <div className={cn("p-4 border-t flex justify-center", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                <Pagination
                  currentPage={auditPage}
                  totalPages={Math.ceil(filteredLogs.length / ITEMS_PER_PAGE)}
                  onPageChange={setAuditPage}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {revokeTarget && (
        <ConfirmModal
          isOpen={true}
          onClose={() => !revoking && setRevokeTarget(null)}
          onConfirm={handleForceRevoke}
          isLoading={revoking}
          variant="danger"
          title="Force Revoke Workspace Access"
          description={`Revoke ${revokeTarget.invitedEmail}'s access to ${revokeTarget.ownerName}'s workspace?`}
          confirmText="Revoke Access"
        />
      )}
    </div>
  );
}
