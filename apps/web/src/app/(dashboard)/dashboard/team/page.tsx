"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  ShieldCheck,
  UserPlus,
  Users,
  Clock,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  Sliders,
  Trash2,
  Activity,
  RefreshCw,
  Mail,
  Lock,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { Pagination } from "@/components/ui/Pagination";
import { IAM_SERVICES, IAM_ROLE_PRESETS } from "@/lib/iam";

type AccessLevel = "NONE" | "READ" | "WRITE" | "ADMIN";

interface CustomRoleItem {
  id: number;
  name: string;
  description: string;
  permissions: Record<string, AccessLevel>;
  resourceScopes: Record<string, number[]>;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_SERVICES: ServiceItem[] = IAM_SERVICES.map((s) => ({
  key: s.key,
  label: s.label,
  category: s.category,
  description: s.description,
}));

const DEFAULT_PRESETS: PresetItem[] = Object.entries(IAM_ROLE_PRESETS).map(([key, val]) => ({
  key,
  label: val.label,
  description: val.description,
  permissions: val.permissions as Record<string, AccessLevel>,
}));

interface ServiceItem {
  key: string;
  label: string;
  category: string;
  description: string;
}

interface PresetItem {
  key: string;
  label: string;
  description: string;
  permissions: Record<string, AccessLevel>;
}

interface MemberItem {
  id: number;
  invitedEmail: string;
  memberName: string | null;
  rolePreset: string;
  permissions: Record<string, AccessLevel>;
  resourceScopes: Record<string, number[]>;
  status: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface AuditItem {
  id: number;
  actorName: string;
  actorEmail: string;
  service: string;
  action: string;
  method: string;
  path: string;
  resourceId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface PendingInvite {
  memberId: number;
  ownerUserId: number;
  ownerName: string;
  rolePreset: string;
  expiresAt: string;
}

const LEVELS: AccessLevel[] = ["NONE", "READ", "WRITE", "ADMIN"];

export default function TeamIamPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const searchParams = useSearchParams();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<"members" | "roles" | "audit">("members");
  const [membersPage, setMembersPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRoleItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [services, setServices] = useState<ServiceItem[]>(DEFAULT_SERVICES);
  const [presets, setPresets] = useState<PresetItem[]>(DEFAULT_PRESETS);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);

  // Custom Role Modal
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<CustomRoleItem | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [rolePermissions, setRolePermissions] = useState<Record<string, AccessLevel>>({});
  const [roleScopeInputs, setRoleScopeInputs] = useState<Record<string, string>>({});
  const [savingRole, setSavingRole] = useState(false);
  const [deleteRoleTarget, setDeleteRoleTarget] = useState<CustomRoleItem | null>(null);
  const [deletingRole, setDeletingRole] = useState(false);
  const [selectedCustomRoleId, setSelectedCustomRoleId] = useState<number | null>(null);

  // Invite / Edit Policy Modal
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [editingMember, setEditingMember] = useState<MemberItem | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [selectedPreset, setSelectedPreset] = useState("DEVELOPER");
  const [permissions, setPermissions] = useState<Record<string, AccessLevel>>({});
  const [scopeInputs, setScopeInputs] = useState<Record<string, string>>({});
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Revoke Confirm Modal
  const [revokeTarget, setRevokeTarget] = useState<MemberItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const [ctxRes, memRes, rolesRes] = await Promise.all([
        fetch("/api/user/iam/context", { cache: "no-store" }),
        fetch("/api/user/iam/members", { cache: "no-store" }),
        fetch("/api/user/iam/roles", { cache: "no-store" }),
      ]);
      const ctxJson = await ctxRes.json();
      if (ctxRes.ok && ctxJson.success) {
        setPendingInvites(ctxJson.data.pendingInvites || []);
        if (ctxJson.data.catalog) {
          if (Array.isArray(ctxJson.data.catalog.services) && ctxJson.data.catalog.services.length > 0) {
            setServices(ctxJson.data.catalog.services);
          }
          if (Array.isArray(ctxJson.data.catalog.presets) && ctxJson.data.catalog.presets.length > 0) {
            setPresets(ctxJson.data.catalog.presets);
          }
        }
      }
      if (memRes.ok) {
        const memJson = await memRes.json();
        if (memJson.success) {
          setMembers(memJson.data.members || []);
          setAuditLogs(memJson.data.auditLogs || []);
        }
      }
      if (rolesRes.ok) {
        const rolesJson = await rolesRes.json();
        if (rolesJson.success) {
          setCustomRoles(rolesJson.data || []);
        }
      }
      if (!ctxRes.ok && !memRes.ok && !silent) {
        toast.error("Failed to load Team & IAM data");
      }
    } catch {
      if (!silent) toast.error("Failed to load Team & IAM data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Handle ?invite=<token> from email link
  useEffect(() => {
    const token = searchParams.get("invite");
    if (!token) return;
    let cancelled = false;
    (async () => {
      const tid = toast.loading("Accepting workspace invitation...");
      try {
        const res = await fetch("/api/user/iam/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, action: "accept" }),
        });
        const json = await res.json();
        if (cancelled) return;
        if (res.ok && json.success) {
          toast.success("Workspace invitation accepted! You can now switch workspaces from the top bar.", { id: tid });
          window.dispatchEvent(new Event("iam-context-updated"));
          loadData(true);
          router.replace("/dashboard/team");
        } else {
          toast.error(json.error || "Failed to accept invitation", { id: tid });
        }
      } catch {
        if (!cancelled) toast.error("Failed to accept invitation", { id: tid });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, router, loadData]);

  const openInviteModal = () => {
    setEditingMember(null);
    setInviteEmail("");
    setSelectedCustomRoleId(null);
    const devPreset = presets.find((p) => p.key === "DEVELOPER") || presets[0];
    setSelectedPreset(devPreset?.key || "DEVELOPER");
    setPermissions({ ...(devPreset?.permissions || {}) });
    setScopeInputs({});
    setCreatedInviteUrl(null);
    setShowPolicyModal(true);
  };

  const openEditModal = (m: MemberItem) => {
    setEditingMember(m);
    setInviteEmail(m.invitedEmail);
    setSelectedCustomRoleId(null);
    setSelectedPreset(m.rolePreset || "CUSTOM");
    setPermissions({ ...(m.permissions || {}) });
    const scopes: Record<string, string> = {};
    for (const [k, ids] of Object.entries(m.resourceScopes || {})) {
      if (Array.isArray(ids) && ids.length > 0) {
        scopes[k] = ids.join(", ");
      }
    }
    setScopeInputs(scopes);
    setCreatedInviteUrl(null);
    setShowPolicyModal(true);
  };

  const handlePresetChange = (presetKey: string) => {
    setSelectedCustomRoleId(null);
    setSelectedPreset(presetKey);
    const found = presets.find((p) => p.key === presetKey);
    if (found) {
      setPermissions({ ...found.permissions });
    }
  };

  const handleApplyCustomRole = (role: CustomRoleItem) => {
    setSelectedCustomRoleId(role.id);
    setSelectedPreset("CUSTOM");
    setPermissions({ ...role.permissions });
    const scopes: Record<string, string> = {};
    for (const [k, ids] of Object.entries(role.resourceScopes || {})) {
      if (Array.isArray(ids) && ids.length > 0) {
        scopes[k] = ids.join(", ");
      }
    }
    setScopeInputs(scopes);
  };

  const openCreateRoleModal = () => {
    setEditingRole(null);
    setRoleName("");
    setRoleDescription("");
    const devPreset = presets.find((p) => p.key === "DEVELOPER") || presets[0];
    setRolePermissions({ ...(devPreset?.permissions || {}) });
    setRoleScopeInputs({});
    setShowRoleModal(true);
  };

  const openEditRoleModal = (role: CustomRoleItem) => {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDescription(role.description || "");
    setRolePermissions({ ...role.permissions });
    const scopes: Record<string, string> = {};
    for (const [k, ids] of Object.entries(role.resourceScopes || {})) {
      if (Array.isArray(ids) && ids.length > 0) {
        scopes[k] = ids.join(", ");
      }
    }
    setRoleScopeInputs(scopes);
    setShowRoleModal(true);
  };

  const handleSaveCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roleName.trim().length < 2) {
      toast.error("Role name must be at least 2 characters");
      return;
    }
    setSavingRole(true);
    try {
      const resourceScopes: Record<string, number[]> = {};
      for (const [k, raw] of Object.entries(roleScopeInputs)) {
        const ids = raw
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n > 0);
        if (ids.length > 0) resourceScopes[k] = ids;
      }

      const url = editingRole ? `/api/user/iam/roles/${editingRole.id}` : "/api/user/iam/roles";
      const method = editingRole ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: roleName.trim(),
          description: roleDescription.trim(),
          permissions: rolePermissions,
          resourceScopes,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to save IAM role");
        return;
      }
      toast.success(editingRole ? "IAM role updated" : "IAM role created");
      setShowRoleModal(false);
      loadData(true);
    } catch {
      toast.error("Network error saving IAM role");
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteCustomRole = async () => {
    if (!deleteRoleTarget) return;
    setDeletingRole(true);
    try {
      const res = await fetch(`/api/user/iam/roles/${deleteRoleTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (res.ok) {
        toast.success(`Deleted role "${deleteRoleTarget.name}"`);
        setDeleteRoleTarget(null);
        loadData(true);
      } else {
        toast.error(json.error || "Failed to delete role");
      }
    } catch {
      toast.error("Failed to delete role");
    } finally {
      setDeletingRole(false);
    }
  };

  const handlePermissionChange = (svcKey: string, lvl: AccessLevel) => {
    setSelectedPreset("CUSTOM");
    setPermissions((prev) => ({ ...prev, [svcKey]: lvl }));
  };

  const buildResourceScopes = () => {
    const out: Record<string, number[]> = {};
    for (const [svcKey, raw] of Object.entries(scopeInputs)) {
      const ids = String(raw || "")
        .split(/[,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isSafeInteger(n) && n > 0);
      if (ids.length > 0) out[svcKey] = Array.from(new Set(ids));
    }
    return out;
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const resourceScopes = buildResourceScopes();
      if (editingMember) {
        const res = await fetch(`/api/user/iam/members/${editingMember.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rolePreset: selectedPreset, permissions, resourceScopes }),
        });
        const json = await res.json();
        if (!res.ok) {
          toast.error(json.error || "Failed to update IAM policy");
          return;
        }
        toast.success("IAM permissions updated");
        setShowPolicyModal(false);
        loadData(true);
      } else {
        const res = await fetch("/api/user/iam/members", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: inviteEmail.trim().toLowerCase(),
            rolePreset: selectedPreset,
            permissions,
            resourceScopes,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          toast.error(json.error || "Failed to send invitation");
          return;
        }
        toast.success(`Invitation sent to ${json.data.invitedEmail}`);
        setCreatedInviteUrl(json.data.inviteUrl);
        loadData(true);
      }
    } catch {
      toast.error("Network error saving IAM policy");
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleRespondInvite = async (memberId: number, action: "accept" | "decline") => {
    const tid = toast.loading(action === "accept" ? "Accepting invitation..." : "Declining invitation...");
    try {
      const res = await fetch("/api/user/iam/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, action }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(
          action === "accept"
            ? "Invitation accepted! Use the Workspace Switcher at the top right."
            : "Invitation declined.",
          { id: tid }
        );
        window.dispatchEvent(new Event("iam-context-updated"));
        loadData(true);
      } else {
        toast.error(json.error || "Action failed", { id: tid });
      }
    } catch {
      toast.error("Request failed", { id: tid });
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await fetch(`/api/user/iam/members/${revokeTarget.id}`, { method: "DELETE" });
      const json = await res.json();
      if (res.ok) {
        toast.success(`Revoked access for ${revokeTarget.invitedEmail}`);
        setRevokeTarget(null);
        loadData(true);
      } else {
        toast.error(json.error || "Failed to revoke member");
      }
    } catch {
      toast.error("Failed to revoke member");
    } finally {
      setRevoking(false);
    }
  };

  const cardClass = cn(
    "rounded-2xl border transition-all shadow-2xs",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
  );

  const activeCount = members.filter((m) => m.status === "ACTIVE").length;
  const pendingCount = members.filter((m) => m.status === "PENDING").length;

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              IAM Identity Center
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <ShieldCheck className="w-3 h-3" /> Identity Center Active
            </span>
          </div>
          <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
            Invite users by email, create reusable Permission Sets, assign users to your Masdika Account, and switch workspaces seamlessly.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => loadData(false)}
            disabled={refreshing}
            className={cn(
              "h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border flex-1 sm:flex-initial flex items-center justify-center gap-2 cursor-pointer",
              isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", refreshing && "animate-spin text-cyan-400")} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openInviteModal}
            className="h-10 px-4 rounded-xl text-xs sm:text-sm font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex-1 sm:flex-initial flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invite User</span>
          </button>
        </div>
      </div>

      {/* Pending Invitations Received by Current User */}
      {pendingInvites.length > 0 && (
        <div className={cn("rounded-2xl border p-4 sm:p-5 space-y-3", isDark ? "bg-cyan-500/[0.06] border-cyan-500/25" : "bg-cyan-50/70 border-cyan-200")}>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-400">
            <Mail className="w-4 h-4" />
            <span>Pending Workspace Invitations ({pendingInvites.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingInvites.map((inv) => (
              <div key={inv.memberId} className={cn("rounded-xl border p-3.5 flex items-center justify-between gap-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200")}>
                <div className="min-w-0">
                  <div className={cn("text-xs font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                    {inv.ownerName}&apos;s Workspace
                  </div>
                  <div className={cn("text-[11px] mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Role: <span className="font-mono font-bold text-cyan-400">{inv.rolePreset}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRespondInvite(inv.memberId, "decline")}
                    className={cn("px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondInvite(inv.memberId, "accept")}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
                  >
                    Accept
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: "Total Members", value: members.length, icon: Users },
          { label: "Active Access", value: activeCount, icon: CheckCircle2 },
          { label: "Pending Invites", value: pendingCount, icon: Clock },
          { label: "Audit Events", value: auditLogs.length, icon: Activity },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className={cn(cardClass, "p-4 sm:p-5")}>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className={cn("text-[11px] font-bold uppercase tracking-wider truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                  {kpi.label}
                </span>
                <div className={cn("w-8 h-8 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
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

      {/* Tabs: Members vs Audit Log */}
      <div className={cardClass}>
        <div className={cn("p-4 border-b flex flex-wrap items-center justify-between gap-3", isDark ? "border-white/[0.06]" : "border-slate-200")}>
          <HorizontalScrollRow
            isDark={isDark}
            className={cn("p-1 rounded-xl border w-fit max-w-full", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}
            innerClassName="gap-1"
          >
            <button
              type="button"
              onClick={() => setActiveTab("members")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                activeTab === "members"
                  ? "bg-cyan-500 text-slate-950 shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Users ({members.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("roles")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                activeTab === "roles"
                  ? "bg-cyan-500 text-slate-950 shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Permission Sets ({presets.length + customRoles.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("audit")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap",
                activeTab === "audit"
                  ? "bg-cyan-500 text-slate-950 shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Audit Trail ({auditLogs.length})</span>
            </button>
          </HorizontalScrollRow>
          <div className={cn("flex items-center gap-1.5 text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>Wallet balance transfers &amp; 2FA remain strictly Owner-only</span>
          </div>
        </div>

        {loading ? (
          <div className="min-h-[40vh] w-full flex items-center justify-center">
            <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
          </div>
        ) : activeTab === "roles" ? (
          <div className="p-4 sm:p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Masdika-Managed &amp; Custom Permission Sets
                </h3>
                <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Assign any Permission Set to invited users to grant scoped Read, Write, or Admin access.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateRoleModal}
                className="h-9 px-3.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 inline-flex items-center gap-1.5 self-start cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" /> Create Custom Permission Set
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {presets.map((p) => (
                <div
                  key={p.key}
                  className={cn(
                    "rounded-xl border p-4 flex flex-col justify-between gap-3",
                    isDark ? "bg-[#121216] border-white/[0.08]" : "bg-slate-50 border-slate-200"
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className={cn("text-sm font-bold flex items-center gap-1.5", isDark ? "text-white" : "text-slate-900")}>
                        <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>{p.label}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                        Masdika Preset
                      </span>
                    </div>
                    <p className={cn("text-xs mt-1.5 line-clamp-2", isDark ? "text-zinc-400" : "text-slate-500")}>
                      {p.description}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => {
                        openInviteModal();
                        handlePresetChange(p.key);
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
                    >
                      Assign / Invite User
                    </button>
                  </div>
                </div>
              ))}

              {customRoles.map((role) => {
                const enabledServices = Object.values(role.permissions).filter((v) => v !== "NONE").length;
                return (
                  <div
                    key={role.id}
                    className={cn(
                      "rounded-xl border p-4 flex flex-col justify-between gap-3",
                      isDark ? "bg-[#121216] border-white/[0.08]" : "bg-slate-50 border-slate-200"
                    )}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                          {role.name}
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
                          Custom ({enabledServices})
                        </span>
                      </div>
                      <p className={cn("text-xs mt-1.5 line-clamp-2", isDark ? "text-zinc-400" : "text-slate-500")}>
                        {role.description || "Custom workspace Permission Set"}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          openInviteModal();
                          handleApplyCustomRole(role);
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
                      >
                        Assign / Invite User
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditRoleModal(role)}
                          className={cn(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer",
                            isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white"
                          )}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteRoleTarget(role)}
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                          title="Delete Permission Set"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : activeTab === "members" ? (
          members.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <div className={cn("w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                <Users className="w-7 h-7" />
              </div>
              <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                No Team Members Invited Yet
              </h3>
              <p className={cn("text-xs max-w-md mx-auto", isDark ? "text-zinc-400" : "text-slate-500")}>
                Invite developers, operators, or finance teammates and restrict their access per Masdika service (Read, Write, or Admin).
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {members
                .slice((membersPage - 1) * ITEMS_PER_PAGE, membersPage * ITEMS_PER_PAGE)
                .map((m) => {
                const grantedCount = Object.values(m.permissions || {}).filter((v) => v !== "NONE").length;
                return (
                  <div key={m.id} className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                          {m.memberName || m.invitedEmail}
                        </span>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
                          {m.rolePreset}
                        </span>
                        <span
                          className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-full border",
                            m.status === "ACTIVE"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                              : m.status === "PENDING"
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                          )}
                        >
                          {m.status}
                        </span>
                      </div>
                      <div className={cn("text-xs flex flex-wrap items-center gap-x-3 gap-y-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                        <span>{m.invitedEmail}</span>
                        <span>•</span>
                        <span>{grantedCount} / {services.length || 15} services enabled</span>
                        {Object.keys(m.resourceScopes || {}).length > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-amber-400 font-semibold">Resource-scoped</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
                      {m.status !== "REVOKED" ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className={cn(
                              "px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer",
                              isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200" : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                            )}
                          >
                            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Edit Policy</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(m)}
                            className="px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Revoke</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRevokeTarget(m)}
                          className="col-span-2 sm:col-span-1 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {Math.ceil(members.length / ITEMS_PER_PAGE) > 1 && (
                <div className="p-4 flex justify-center">
                  <Pagination
                    currentPage={membersPage}
                    totalPages={Math.ceil(members.length / ITEMS_PER_PAGE)}
                    onPageChange={setMembersPage}
                  />
                </div>
              )}
            </div>
          )
        ) : auditLogs.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className={cn("w-14 h-14 rounded-2xl border mx-auto flex items-center justify-center", isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <Activity className="w-7 h-7" />
            </div>
            <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
              No IAM Audit Events Yet
            </h3>
            <p className={cn("text-xs max-w-md mx-auto", isDark ? "text-zinc-400" : "text-slate-500")}>
              Write and admin actions performed by invited team members across your Masdika Cloud services will appear here.
            </p>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={cn("border-b text-[10px] uppercase font-bold", isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500")}>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Endpoint</th>
                    <th className="py-3 px-4">IP</th>
                    <th className="py-3 px-4">Timestamp</th>
                  </tr>
                </thead>
                <tbody className={cn("divide-y", isDark ? "divide-white/[0.05]" : "divide-slate-100")}>
                  {auditLogs
                    .slice((auditPage - 1) * ITEMS_PER_PAGE, auditPage * ITEMS_PER_PAGE)
                    .map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-4">
                        <div className={cn("font-bold", isDark ? "text-white" : "text-slate-900")}>{log.actorName}</div>
                        <div className="text-[11px] text-zinc-500">{log.actorEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-cyan-400">{log.service}</td>
                      <td className="py-3 px-4 font-mono font-bold">{log.action}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-400">{log.method} {log.path}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-500">{log.ipAddress || "-"}</td>
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {Math.ceil(auditLogs.length / ITEMS_PER_PAGE) > 1 && (
              <div className={cn("p-4 border-t flex justify-center", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                <Pagination
                  currentPage={auditPage}
                  totalPages={Math.ceil(auditLogs.length / ITEMS_PER_PAGE)}
                  onPageChange={setAuditPage}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Invite / Edit IAM Policy Modal */}
      {showPolicyModal && (
        <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={cn("w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-5 sm:p-6 space-y-5 shadow-2xl", isDark ? "bg-[#09090b] border-white/[0.1] text-white" : "bg-white border-slate-200 text-slate-900")}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {editingMember ? `Edit IAM Policy — ${editingMember.invitedEmail}` : "Invite Workspace Member"}
                  </h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Choose a Permission Set or customize Read/Write/Admin per service
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {createdInviteUrl ? (
              <div className="space-y-4">
                <div className={cn("rounded-xl border p-4 space-y-2", isDark ? "bg-emerald-500/10 border-emerald-500/25" : "bg-emerald-50 border-emerald-200")}>
                  <div className="text-sm font-bold text-emerald-400">Invitation Created &amp; Emailed!</div>
                  <p className="text-xs text-zinc-400">
                    Share this invite link with <strong>{inviteEmail}</strong> (expires in 7 days):
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={createdInviteUrl}
                      className={cn("flex-1 px-3 py-2 rounded-lg text-xs font-mono border", isDark ? "bg-[#141418] border-white/10 text-cyan-400" : "bg-white border-slate-200 text-cyan-700")}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(createdInviteUrl);
                        setCopiedInvite(true);
                        toast.success("Invite link copied");
                        setTimeout(() => setCopiedInvite(false), 2000);
                      }}
                      className="px-3 py-2 rounded-lg text-xs font-bold bg-cyan-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowPolicyModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSavePolicy} className="space-y-5">
                {!editingMember && (
                  <div>
                    <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Member Email
                    </label>
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="teammate@example.com"
                      className={cn("w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none focus:border-cyan-400", isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                    />
                  </div>
                )}

                {customRoles.length > 0 && (
                  <div>
                    <label className={cn("text-xs font-bold uppercase tracking-wider block mb-2", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Your Custom Roles
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {customRoles.map((role) => {
                        const active = selectedCustomRoleId === role.id;
                        return (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => handleApplyCustomRole(role)}
                            className={cn(
                              "p-2.5 rounded-xl border text-left transition-all cursor-pointer",
                              active
                                ? "border-cyan-400 bg-cyan-500/10"
                                : isDark ? "border-white/[0.08] bg-white/[0.02] hover:border-white/20" : "border-slate-200 bg-slate-50 hover:border-slate-300"
                            )}
                          >
                            <div className={cn("text-xs font-bold flex items-center gap-1.5", active ? "text-cyan-400" : isDark ? "text-white" : "text-slate-900")}>
                              <Sliders className="w-3 h-3 shrink-0" />
                              <span className="truncate">{role.name}</span>
                            </div>
                            <div className={cn("text-[10px] mt-1 line-clamp-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                              {role.description || "Saved custom policy"}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label className={cn("text-xs font-bold uppercase tracking-wider block mb-2", isDark ? "text-zinc-400" : "text-slate-600")}>
                    Role Preset
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {presets.map((p) => {
                      const active = selectedPreset === p.key;
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => handlePresetChange(p.key)}
                          className={cn(
                            "p-2.5 rounded-xl border text-left transition-all cursor-pointer",
                            active
                              ? "border-cyan-400 bg-cyan-500/10"
                              : isDark ? "border-white/[0.08] bg-white/[0.02] hover:border-white/20" : "border-slate-200 bg-slate-50 hover:border-slate-300"
                          )}
                        >
                          <div className={cn("text-xs font-bold flex items-center gap-1.5", active ? "text-cyan-400" : isDark ? "text-white" : "text-slate-900")}>
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span className="truncate">{p.label}</span>
                          </div>
                          <div className={cn("text-[10px] mt-1 line-clamp-2", isDark ? "text-zinc-400" : "text-slate-500")}>
                            {p.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Granular 15-Service Matrix */}
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-2">
                    <label className={cn("text-xs font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Service Permissions ({selectedPreset})
                    </label>
                    <span className="text-[11px] text-zinc-500">Optional: restrict to specific Instance IDs (comma-separated)</span>
                  </div>
                  <div className={cn("rounded-xl border divide-y", isDark ? "border-white/[0.08] divide-white/[0.06]" : "border-slate-200 divide-slate-200")}>
                    {services.map((svc) => {
                      const curLevel = permissions[svc.key] || "NONE";
                      return (
                        <div key={svc.key} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                              {svc.label} <span className="text-[10px] font-normal text-zinc-500">· {svc.category}</span>
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate">{svc.description}</div>
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto shrink-0">
                            <input
                              type="text"
                              value={scopeInputs[svc.key] || ""}
                              onChange={(e) => setScopeInputs((prev) => ({ ...prev, [svc.key]: e.target.value }))}
                              placeholder="All (*)"
                              title="Optional: comma-separated instance IDs, e.g. 12, 15"
                              className={cn("w-full sm:w-20 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-mono border outline-none focus:border-cyan-400", isDark ? "bg-[#141418] border-white/[0.08] text-zinc-200" : "bg-slate-50 border-slate-200 text-slate-800")}
                            />
                            <div className={cn("grid grid-cols-4 sm:inline-flex p-0.5 rounded-lg border w-full sm:w-auto", isDark ? "bg-black/40 border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                              {LEVELS.map((lvl) => {
                                const isSel = curLevel === lvl;
                                return (
                                  <button
                                    key={lvl}
                                    type="button"
                                    onClick={() => handlePermissionChange(svc.key, lvl)}
                                    className={cn(
                                      "px-2 py-1 rounded-md text-[10px] font-bold transition-all cursor-pointer",
                                      isSel
                                        ? lvl === "NONE"
                                          ? "bg-zinc-600 text-white"
                                          : lvl === "READ"
                                          ? "bg-sky-500/25 text-sky-300 border border-sky-500/30"
                                          : lvl === "WRITE"
                                          ? "bg-cyan-500/25 text-cyan-300 border border-cyan-500/30"
                                          : "bg-amber-500/25 text-amber-300 border border-amber-500/30"
                                        : isDark ? "text-zinc-500 hover:text-zinc-200" : "text-slate-500 hover:text-slate-800"
                                    )}
                                  >
                                    {lvl}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingPolicy}
                    onClick={() => setShowPolicyModal(false)}
                    className={cn("px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-100")}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPolicy}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50"
                  >
                    {savingPolicy ? "Saving..." : editingMember ? "Save IAM Policy" : "Send Invitation"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Custom IAM Role Modal */}
      {showRoleModal && (
        <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={cn("w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-5 sm:p-6 space-y-5 shadow-2xl", isDark ? "bg-[#09090b] border-white/[0.1] text-white" : "bg-white border-slate-200 text-slate-900")}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-400 flex items-center justify-center">
                  <Sliders className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {editingRole ? `Edit IAM Role — ${editingRole.name}` : "Create Custom IAM Role"}
                  </h3>
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Define a reusable permission policy before inviting team members
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRoleModal(false)}
                className="text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomRole} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                    Role Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={48}
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    placeholder="e.g. Backend Developer"
                    className={cn("w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none focus:border-cyan-400", isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
                <div>
                  <label className={cn("text-xs font-bold uppercase tracking-wider block mb-1.5", isDark ? "text-zinc-400" : "text-slate-600")}>
                    Description
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={roleDescription}
                    onChange={(e) => setRoleDescription(e.target.value)}
                    placeholder="Optional short description"
                    className={cn("w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none focus:border-cyan-400", isDark ? "bg-[#141418] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-2">
                  <label className={cn("text-xs font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-600")}>
                    Service Permissions
                  </label>
                  <span className="text-[11px] text-zinc-500">Optional: restrict to Instance IDs (comma-separated)</span>
                </div>
                <div className={cn("rounded-xl border divide-y", isDark ? "border-white/[0.08] divide-white/[0.06]" : "border-slate-200 divide-slate-200")}>
                  {services.map((svc) => {
                    const current = rolePermissions[svc.key] || "NONE";
                    return (
                      <div key={svc.key} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold">{svc.label}</span>
                            <span className={cn("text-[10px] px-1.5 py-0.5 rounded", isDark ? "bg-white/5 text-zinc-400" : "bg-slate-100 text-slate-500")}>
                              {svc.category}
                            </span>
                          </div>
                          <div className={cn("text-[11px] truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                            {svc.description}
                          </div>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto shrink-0">
                          <input
                            type="text"
                            placeholder="IDs (all)"
                            value={roleScopeInputs[svc.key] || ""}
                            onChange={(e) => setRoleScopeInputs((prev) => ({ ...prev, [svc.key]: e.target.value }))}
                            className={cn("w-full sm:w-24 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-mono border outline-none focus:border-cyan-400", isDark ? "bg-[#141418] border-white/10 text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}
                          />
                          <div className={cn("grid grid-cols-4 sm:inline-flex rounded-lg border p-0.5 w-full sm:w-auto", isDark ? "bg-black/40 border-white/10" : "bg-slate-100 border-slate-200")}>
                            {LEVELS.map((lvl) => (
                              <button
                                key={lvl}
                                type="button"
                                onClick={() => setRolePermissions((prev) => ({ ...prev, [svc.key]: lvl }))}
                                className={cn(
                                  "px-2 py-1 rounded-md text-[10px] font-bold transition-all cursor-pointer",
                                  current === lvl
                                    ? lvl === "NONE"
                                      ? isDark ? "bg-zinc-700 text-white" : "bg-slate-600 text-white"
                                      : lvl === "ADMIN"
                                        ? "bg-rose-500 text-white"
                                        : lvl === "WRITE"
                                          ? "bg-amber-400 text-slate-950"
                                          : "bg-cyan-400 text-slate-950"
                                    : isDark ? "text-zinc-500 hover:text-zinc-200" : "text-slate-500 hover:text-slate-900"
                                )}
                              >
                                {lvl}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowRoleModal(false)}
                  className={cn("h-10 px-4 rounded-xl text-xs font-semibold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-slate-50")}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRole}
                  className="h-10 px-5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 disabled:opacity-50 cursor-pointer"
                >
                  {savingRole ? "Saving..." : editingRole ? "Save Role" : "Create Role"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revoke Member Confirm Modal */}
      {revokeTarget && (
        <ConfirmModal
          isOpen={true}
          onClose={() => !revoking && setRevokeTarget(null)}
          onConfirm={handleRevoke}
          isLoading={revoking}
          variant="danger"
          title={revokeTarget.status === "REVOKED" ? "Delete Member Record" : "Revoke Workspace Access"}
          description={
            revokeTarget.status === "REVOKED"
              ? `Permanently delete ${revokeTarget.invitedEmail} from your workspace user list?`
              : `Revoke workspace access for ${revokeTarget.invitedEmail}? They will immediately lose all permissions across your services.`
          }
          confirmText={revokeTarget.status === "REVOKED" ? "Delete Permanently" : "Revoke Access"}
        />
      )}

      {/* Delete Custom Role Confirm Modal */}
      {deleteRoleTarget && (
        <ConfirmModal
          isOpen={true}
          onClose={() => !deletingRole && setDeleteRoleTarget(null)}
          onConfirm={handleDeleteCustomRole}
          isLoading={deletingRole}
          variant="danger"
          title="Delete Custom IAM Role"
          description={`Delete custom role "${deleteRoleTarget.name}"? Existing members will keep their assigned permissions.`}
          confirmText="Delete Role"
        />
      )}
    </div>
  );
}
