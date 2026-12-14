"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Plus,
  Trash2,
  RefreshCw,
  Settings2,
  X,
  CheckCircle,
  CheckCircle2,
  Lock,
  Unlock,
  Sparkles,
  Power,
  Globe,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { NatVpsKpiGrid } from "@/components/nat-vps/NatVpsKpiGrid";
import { Select } from "@/components/ui/Select";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";

export interface NatVpsFirewallRuleDto {
  id: number;
  natVpsId: number;
  direction: "in" | "out";
  action: "ACCEPT" | "DROP";
  protocol: "tcp" | "udp" | "any";
  portRange: string | null;
  cidr: string | null;
  comment: string | null;
  enabled: boolean;
}

interface NatVpsFirewallPanelProps {
  vpsId: number;
  vpsName?: string;
  initialFirewallEnabled?: boolean;
  initialRules?: NatVpsFirewallRuleDto[];
  isSuspendedOrTerminated?: boolean;
  onSyncParent?: () => void;
}

export default function NatVpsFirewallPanel({
  vpsId,
  vpsName,
  initialFirewallEnabled = false,
  initialRules,
  isSuspendedOrTerminated = false,
  onSyncParent,
}: NatVpsFirewallPanelProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [firewallEnabled, setFirewallEnabled] = useState(Boolean(initialFirewallEnabled));
  const [rules, setRules] = useState<NatVpsFirewallRuleDto[]>(initialRules || []);
  const [loading, setLoading] = useState(!initialRules);
  const [togglingMaster, setTogglingMaster] = useState(false);
  const [directionFilter, setDirectionFilter] = useState<"all" | "in" | "out">("all");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editingRule, setEditingRule] = useState<NatVpsFirewallRuleDto | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [deletingRule, setDeletingRule] = useState<NatVpsFirewallRuleDto | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);
  const [seedingDefaults, setSeedingDefaults] = useState(false);
  const [confirmToggleOff, setConfirmToggleOff] = useState(false);

  // Modal form fields
  const [ruleDir, setRuleDir] = useState<"in" | "out">("in");
  const [ruleAction, setRuleAction] = useState<"ACCEPT" | "DROP">("ACCEPT");
  const [ruleProto, setRuleProto] = useState<"tcp" | "udp" | "any">("tcp");
  const [rulePort, setRulePort] = useState("");
  const [ruleCidr, setRuleCidr] = useState("");
  const [ruleComment, setRuleComment] = useState("");
  const [ruleEnabled, setRuleEnabled] = useState(true);

  const fetchRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}/firewall`);
      const json = await res.json();
      if (json.success) {
        setFirewallEnabled(Boolean(json.firewallEnabled));
        setRules(json.rules || []);
      } else {
        toast.error(json.error || "Failed to load firewall rules");
      }
    } catch {
      toast.error("Failed to connect to NAT VPS firewall API");
    } finally {
      setLoading(false);
    }
  }, [vpsId]);

  useEffect(() => {
    if (initialRules) {
      setFirewallEnabled(Boolean(initialFirewallEnabled));
      setRules(initialRules);
      setLoading(false);
    } else {
      fetchRules();
    }
  }, [vpsId, initialFirewallEnabled, initialRules, fetchRules]);

  const openModal = (preset?: Partial<NatVpsFirewallRuleDto>, edit?: NatVpsFirewallRuleDto | null) => {
    if (!firewallEnabled) {
      toast.info("Please enable the firewall first before adding or editing rules.");
      return;
    }
    if (edit) {
      setEditingRule(edit);
      setRuleDir(edit.direction);
      setRuleAction(edit.action);
      setRuleProto(edit.protocol);
      setRulePort(edit.portRange || "");
      setRuleCidr(edit.cidr || "");
      setRuleComment(edit.comment || "");
      setRuleEnabled(edit.enabled);
    } else {
      setEditingRule(null);
      setRuleDir(preset?.direction || "in");
      setRuleAction(preset?.action || "ACCEPT");
      setRuleProto(preset?.protocol || "tcp");
      setRulePort(preset?.portRange || "");
      setRuleCidr(preset?.cidr || "");
      setRuleComment(preset?.comment || "");
      setRuleEnabled(true);
    }
    setShowModal(true);
  };

  const handleToggleMaster = async (nextEnabled: boolean) => {
    setTogglingMaster(true);
    const toastId = toast.loading(nextEnabled ? "Enabling Kubernetes host firewall..." : "Disabling host firewall...");
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}/firewall`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle-firewall",
          enabled: nextEnabled,
          seedDefaults: nextEnabled && rules.length === 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to update firewall state", { id: toastId });
        return;
      }
      setFirewallEnabled(Boolean(json.firewallEnabled));
      setRules(json.rules || []);
      toast.success(json.message || "Firewall updated", { id: toastId });
      onSyncParent?.();
    } catch {
      toast.error("Failed to connect to firewall API", { id: toastId });
    } finally {
      setTogglingMaster(false);
      setConfirmToggleOff(false);
    }
  };

  const handleSeedDefaults = async () => {
    setSeedingDefaults(true);
    const toastId = toast.loading("Syncing default SSH, Port Forward, and Web Route rules...");
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}/firewall`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seed-defaults" }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to seed default rules", { id: toastId });
        return;
      }
      setRules(json.rules || []);
      toast.success(json.message || "Default rules synced", { id: toastId });
      onSyncParent?.();
    } catch {
      toast.error("Failed to sync default rules", { id: toastId });
    } finally {
      setSeedingDefaults(false);
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRule(true);
    try {
      const payload = {
        direction: ruleDir,
        action: ruleAction,
        protocol: ruleProto,
        portRange: ruleAction === "ACCEPT" && ruleProto !== "any" ? rulePort.trim() || null : null,
        cidr: ruleCidr.trim() || null,
        comment: ruleComment.trim() || null,
        enabled: ruleEnabled,
        ...(!editingRule ? { enableFirewall: true } : {}),
      };

      const url = editingRule
        ? `/api/user/nat-vps/${vpsId}/firewall/${editingRule.id}`
        : `/api/user/nat-vps/${vpsId}/firewall`;
      const res = await fetch(url, {
        method: editingRule ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to save firewall rule");
        return;
      }
      if (json.firewallEnabled !== undefined) setFirewallEnabled(Boolean(json.firewallEnabled));
      if (Array.isArray(json.rules)) setRules(json.rules);
      toast.success(json.message || (editingRule ? "Firewall rule updated" : "Firewall rule added"));
      setShowModal(false);
      onSyncParent?.();
    } catch {
      toast.error("Failed to save firewall rule");
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleEnabled = async (rule: NatVpsFirewallRuleDto) => {
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}/firewall/${rule.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to toggle rule");
        return;
      }
      if (Array.isArray(json.rules)) setRules(json.rules);
      toast.success(`Rule ${!rule.enabled ? "enabled" : "paused"}`);
      onSyncParent?.();
    } catch {
      toast.error("Failed to toggle rule");
    }
  };

  const handleDeleteRule = async () => {
    if (!deletingRule) return;
    setDeletingLoading(true);
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}/firewall/${deletingRule.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to delete rule");
        return;
      }
      if (json.firewallEnabled !== undefined) setFirewallEnabled(Boolean(json.firewallEnabled));
      if (Array.isArray(json.rules)) setRules(json.rules);
      setSelectedIds((prev) => prev.filter((id) => id !== deletingRule.id));
      toast.success("Firewall rule deleted");
      setDeletingRule(null);
      onSyncParent?.();
    } catch {
      toast.error("Failed to delete rule");
    } finally {
      setDeletingLoading(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setBulkDeleting(true);
    try {
      const res = await fetch(`/api/user/nat-vps/${vpsId}/firewall`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to delete selected rules");
        return;
      }
      if (json.firewallEnabled !== undefined) setFirewallEnabled(Boolean(json.firewallEnabled));
      if (Array.isArray(json.rules)) setRules(json.rules);
      setSelectedIds([]);
      toast.success(json.message || "Selected rules deleted");
      onSyncParent?.();
    } catch {
      toast.error("Failed to delete selected rules");
    } finally {
      setBulkDeleting(false);
    }
  };

  const inboundCount = rules.filter((r) => r.direction === "in").length;
  const outboundCount = rules.filter((r) => r.direction === "out").length;
  const filteredRules = rules.filter((r) =>
    directionFilter === "all" ? true : r.direction === directionFilter
  );

  const cardClass = cn(
    "rounded-2xl border p-4 sm:p-5",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-sm"
  );

  const enabledRuleCount = rules.filter((r) => r.enabled).length;
  const inboundRuleCount = rules.filter((r) => r.direction === "in").length;
  const outboundRuleCount = rules.filter((r) => r.direction === "out").length;

  return (
    <div className="space-y-5">
      <NatVpsKpiGrid
        isDark={isDark}
        items={[
          { label: "Firewall Status", value: firewallEnabled ? "Active" : "Disabled", icon: Shield },
          { label: "Total Rules", value: rules.length, icon: ShieldCheck },
          { label: "Enabled Rules", value: enabledRuleCount, icon: CheckCircle2 },
          { label: "In / Out Rules", value: `${inboundRuleCount} / ${outboundRuleCount}`, icon: Globe },
        ]}
      />

      {/* Master Kubernetes Host Firewall Status & Controls */}
      <div
        className={cn(
          "rounded-2xl border p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4",
          firewallEnabled
            ? isDark
              ? "border-cyan-500/30 bg-cyan-500/[0.04]"
              : "border-cyan-200 bg-cyan-50/70"
            : isDark
            ? "border-white/[0.08] bg-[#09090b]"
            : "border-slate-200 bg-white shadow-sm"
        )}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={cn(
              "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
              firewallEnabled
                ? isDark
                  ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400"
                  : "bg-cyan-50 border-cyan-200 text-cyan-600"
                : isDark
                ? "bg-white/[0.04] border-white/[0.08] text-zinc-400"
                : "bg-slate-100 border-slate-200 text-slate-500"
            )}
          >
            {firewallEnabled ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                Kubernetes Host Firewall
              </h3>
              {vpsName && (
                <span
                  className={cn(
                    "px-2 py-0.5 rounded-md text-[10px] font-bold font-mono border uppercase",
                    isDark
                      ? "bg-white/[0.04] border-white/[0.08] text-zinc-300"
                      : "bg-slate-100 border-slate-200 text-slate-700"
                  )}
                >
                  {vpsName}
                </span>
              )}
              <span
                className={cn(
                  "px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider",
                  firewallEnabled
                    ? isDark
                      ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                      : "bg-cyan-50 text-cyan-700 border-cyan-200"
                    : isDark
                    ? "bg-zinc-500/15 text-zinc-400 border-white/[0.08]"
                    : "bg-slate-100 text-slate-600 border-slate-200"
                )}
              >
                {firewallEnabled ? "Active • Default Deny Inbound" : "Disabled • Open Default"}
              </span>
            </div>
            <p className={cn("text-xs mt-1.5 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
              Enforced at the Kubernetes host network layer outside your container OS. Rules cannot be bypassed from root shell and apply immediately without rebooting.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={() => (firewallEnabled ? setConfirmToggleOff(true) : handleToggleMaster(true))}
            disabled={togglingMaster || isSuspendedOrTerminated}
            className={cn(
              "h-9 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors",
              firewallEnabled
                ? "border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400"
                : "border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400"
            )}
          >
            {togglingMaster ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Power className="w-3.5 h-3.5" />
            )}
            <span>{firewallEnabled ? "Disable Firewall" : "Enable Firewall"}</span>
          </button>

          <button
            type="button"
            onClick={handleSeedDefaults}
            disabled={!firewallEnabled || seedingDefaults || isSuspendedOrTerminated}
            title={firewallEnabled ? "Import SSH (22), active Port Forwards, and Domain target ports" : "Enable firewall first to sync rules"}
            className={cn(
              "h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors",
              isDark
                ? "border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200"
                : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
            )}
          >
            <Sparkles className={cn("w-3.5 h-3.5 text-cyan-400", seedingDefaults && "animate-spin")} />
            <span className="truncate">Sync Service Ports</span>
          </button>

          <button
            type="button"
            onClick={() => openModal(undefined, null)}
            disabled={!firewallEnabled || isSuspendedOrTerminated}
            title={firewallEnabled ? "Add firewall rule" : "Enable firewall first to add rules"}
            className="col-span-2 sm:col-span-1 h-9 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>Add Rule</span>
          </button>
        </div>
      </div>

      {/* Rules Card */}
      <div className={cardClass}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div className="grid grid-cols-3 sm:inline-flex items-center gap-2 w-full lg:w-auto">
            {[
              { id: "all" as const, label: "All Rules", count: rules.length },
              { id: "in" as const, label: "Inbound", count: inboundCount },
              { id: "out" as const, label: "Outbound", count: outboundCount },
            ].map((t) => {
              const active = directionFilter === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDirectionFilter(t.id)}
                  className={cn(
                    "w-full sm:w-auto h-9 sm:h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-colors whitespace-nowrap",
                    active
                      ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-400"
                      : isDark
                      ? "bg-white/[0.02] border-white/[0.08] text-zinc-400 hover:text-white"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900"
                  )}
                >
                  <span>{t.label}</span>
                  <span className="text-[10px] opacity-80">{t.count}</span>
                </button>
              );
            })}
          </div>

          {/* Quick One-Click Presets */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full lg:w-auto">
            <span className="hidden sm:inline text-[11px] font-medium text-zinc-500 mr-0.5 whitespace-nowrap">
              Quick Add:
            </span>
            <button
              type="button"
              onClick={() =>
                openModal({ direction: "in", action: "ACCEPT", protocol: "tcp", portRange: "22", comment: "Allow SSH" })
              }
              disabled={!firewallEnabled || isSuspendedOrTerminated}
              className={cn(
                "w-full sm:w-auto h-9 sm:h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap",
                isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-cyan-500/30" : "border-slate-200 bg-slate-50 text-slate-700 hover:border-cyan-400"
              )}
            >
              + SSH (22)
            </button>
            <button
              type="button"
              onClick={() =>
                openModal({ direction: "in", action: "ACCEPT", protocol: "tcp", portRange: "80,443", comment: "Allow HTTP & HTTPS" })
              }
              disabled={!firewallEnabled || isSuspendedOrTerminated}
              className={cn(
                "w-full sm:w-auto h-9 sm:h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap",
                isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-cyan-500/30" : "border-slate-200 bg-slate-50 text-slate-700 hover:border-cyan-400"
              )}
            >
              + Web (80,443)
            </button>
            <button
              type="button"
              onClick={() =>
                openModal({ direction: "in", action: "DROP", protocol: "any", portRange: null, comment: "Block IP / Subnet" })
              }
              disabled={!firewallEnabled || isSuspendedOrTerminated}
              className={cn(
                "w-full sm:w-auto h-9 sm:h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap",
                isDark ? "border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20" : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
              )}
            >
              + Block IP
            </button>
            <button
              type="button"
              onClick={fetchRules}
              disabled={loading}
              title="Refresh Firewall Rules"
              className={cn(
                "w-full sm:w-8 h-9 sm:h-8 px-2.5 sm:px-0 rounded-lg border inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold cursor-pointer disabled:opacity-50",
                isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:text-white" : "border-slate-200 bg-slate-50 text-slate-600"
              )}
            >
              <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
              <span className="sm:hidden">Refresh</span>
            </button>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div
            className={cn(
              "mb-3 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3",
              isDark ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-300" : "bg-cyan-50 border-cyan-200 text-cyan-900"
            )}
          >
            <span className="text-xs font-bold">{selectedIds.length} rule(s) selected</span>
            <button
              type="button"
              onClick={handleBulkDelete}
              disabled={bulkDeleting || isSuspendedOrTerminated}
              className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {bulkDeleting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>Delete Selected</span>
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex items-center justify-center">
            <RefreshCw className="w-6 h-6 text-cyan-400 animate-spin" />
          </div>
        ) : filteredRules.length === 0 ? (
          <div className={cn("py-12 px-4 text-center rounded-xl border border-dashed", isDark ? "border-white/[0.08]" : "border-slate-200")}>
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto mb-3">
              <ShieldCheck className="w-6 h-6 text-cyan-400" />
            </div>
            <p className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
              No firewall rules configured
            </p>
            <p className={cn("text-xs mt-1 max-w-md mx-auto", isDark ? "text-zinc-400" : "text-slate-500")}>
              {firewallEnabled
                ? "Firewall is active with Default Deny Inbound. Add rules or click Sync Service Ports to allow SSH, Port Forwards, and Domains."
                : "Your container traffic is currently unfiltered (Open Default). Click Enable Firewall above first before adding or managing rules."}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className={cn("hidden md:block overflow-x-auto rounded-xl border", isDark ? "border-white/[0.06]" : "border-slate-200")}>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={cn("border-b text-[10px] font-bold uppercase tracking-wider", isDark ? "bg-white/[0.02] border-white/[0.06] text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-500")}>
                    <th className="py-3 px-3.5 w-10">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedIds(
                            selectedIds.length === filteredRules.length ? [] : filteredRules.map((r) => r.id)
                          )
                        }
                        aria-label="Select all rules"
                        className={cn(
                          "w-4 h-4 rounded flex items-center justify-center border cursor-pointer",
                          selectedIds.length === filteredRules.length
                            ? "bg-cyan-400 border-cyan-400 text-slate-950"
                            : isDark
                            ? "border-white/20 bg-white/[0.03]"
                            : "border-slate-300 bg-white"
                        )}
                      >
                        <CheckCircle className={cn("w-3 h-3", selectedIds.length === filteredRules.length ? "opacity-100" : "opacity-0")} />
                      </button>
                    </th>
                    <th className="py-3 px-3">Type</th>
                    <th className="py-3 px-3">Action</th>
                    <th className="py-3 px-3">Protocol</th>
                    <th className="py-3 px-3">Port Range</th>
                    <th className="py-3 px-3">IP / CIDR</th>
                    <th className="py-3 px-3">Description</th>
                    <th className="py-3 px-3">State</th>
                    <th className="py-3 px-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={cn("divide-y", isDark ? "divide-white/[0.06]" : "divide-slate-100")}>
                  {filteredRules.map((rule) => {
                    const checked = selectedIds.includes(rule.id);
                    return (
                      <tr key={rule.id} className={cn(checked ? "bg-cyan-500/[0.04]" : isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50")}>
                        <td className="py-3 px-3.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIds((prev) =>
                                prev.includes(rule.id) ? prev.filter((x) => x !== rule.id) : [...prev, rule.id]
                              )
                            }
                            className={cn(
                              "w-4 h-4 rounded flex items-center justify-center border cursor-pointer",
                              checked
                                ? "bg-cyan-400 border-cyan-400 text-slate-950"
                                : isDark
                                ? "border-white/20 bg-white/[0.03]"
                                : "border-slate-300 bg-white"
                            )}
                          >
                            <CheckCircle className={cn("w-3 h-3", checked ? "opacity-100" : "opacity-0")} />
                          </button>
                        </td>
                        <td className="py-3 px-3 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <span className={cn("w-2 h-2 rounded-full", rule.direction === "in" ? "bg-cyan-400" : "bg-violet-400")} />
                            <span className={isDark ? "text-white" : "text-slate-900"}>
                              {rule.direction === "in" ? "Inbound" : "Outbound"}
                            </span>
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded text-[10px] font-bold border",
                              rule.action === "ACCEPT"
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : "bg-rose-500/10 text-rose-400 border-rose-500/20"
                            )}
                          >
                            {rule.action === "ACCEPT" ? "ALLOW" : "BLOCK"}
                          </span>
                        </td>
                        <td className={cn("py-3 px-3 font-semibold uppercase", isDark ? "text-zinc-300" : "text-slate-700")}>
                          {rule.protocol === "any" ? "ALL" : rule.protocol}
                        </td>
                        <td className={cn("py-3 px-3 font-mono font-semibold", isDark ? "text-cyan-400" : "text-cyan-700")}>
                          {rule.portRange || "ALL"}
                        </td>
                        <td className={cn("py-3 px-3 font-mono", isDark ? "text-zinc-300" : "text-slate-700")}>
                          {rule.cidr || "0.0.0.0/0"}
                        </td>
                        <td className={cn("py-3 px-3 max-w-[200px] truncate", isDark ? "text-zinc-400" : "text-slate-600")} title={rule.comment || ""}>
                          {rule.comment || "-"}
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => handleToggleRuleEnabled(rule)}
                            disabled={!firewallEnabled || isSuspendedOrTerminated}
                            className={cn(
                              "px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                              !firewallEnabled
                                ? isDark
                                  ? "bg-zinc-500/10 text-zinc-500 border-white/[0.06]"
                                  : "bg-slate-100 text-slate-400 border-slate-200"
                                : rule.enabled
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : isDark
                                ? "bg-zinc-500/10 text-zinc-400 border-white/[0.08]"
                                : "bg-slate-100 text-slate-500 border-slate-200"
                            )}
                          >
                            {!firewallEnabled ? "Inactive (Off)" : rule.enabled ? "Active" : "Paused"}
                          </button>
                        </td>
                        <td className="py-3 px-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openModal(undefined, rule)}
                              disabled={!firewallEnabled || isSuspendedOrTerminated}
                              className={cn(
                                "p-1.5 rounded-lg border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-cyan-400" : "border-slate-200 bg-white text-slate-500 hover:text-cyan-700"
                              )}
                              title="Edit Rule"
                            >
                              <Settings2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingRule(rule)}
                              disabled={isSuspendedOrTerminated}
                              className="p-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer disabled:opacity-50"
                              title="Delete Rule"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Responsive Card View */}
            <div className="md:hidden space-y-3">
              {filteredRules.map((rule) => (
                <div
                  key={rule.id}
                  className={cn(
                    "p-3.5 rounded-xl border space-y-3",
                    isDark ? "bg-black/40 border-white/[0.08]" : "bg-slate-50/80 border-slate-200"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={cn("w-2 h-2 rounded-full", rule.direction === "in" ? "bg-cyan-400" : "bg-violet-400")} />
                      <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                        {rule.direction === "in" ? "Inbound" : "Outbound"}
                      </span>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-bold border",
                          rule.action === "ACCEPT"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                            : "bg-rose-500/10 text-rose-400 border-rose-500/20"
                        )}
                      >
                        {rule.action === "ACCEPT" ? "ALLOW" : "BLOCK"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleRuleEnabled(rule)}
                      disabled={!firewallEnabled || isSuspendedOrTerminated}
                      className={cn(
                        "px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                        !firewallEnabled
                          ? isDark
                            ? "bg-zinc-500/10 text-zinc-500 border-white/[0.06]"
                            : "bg-slate-100 text-slate-400 border-slate-200"
                          : rule.enabled
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                          : isDark
                          ? "bg-zinc-500/10 text-zinc-400 border-white/[0.08]"
                          : "bg-slate-100 text-slate-500 border-slate-200"
                      )}
                    >
                      {!firewallEnabled ? "Inactive (Off)" : rule.enabled ? "Active" : "Paused"}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className={cn("p-2 rounded-lg border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-white border-slate-200")}>
                      <span className="text-zinc-500 block text-[10px]">Protocol</span>
                      <span className={cn("font-bold uppercase", isDark ? "text-zinc-200" : "text-slate-800")}>
                        {rule.protocol === "any" ? "ALL" : rule.protocol}
                      </span>
                    </div>
                    <div className={cn("p-2 rounded-lg border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-white border-slate-200")}>
                      <span className="text-zinc-500 block text-[10px]">Ports</span>
                      <span className="font-mono font-bold text-cyan-400 truncate block">{rule.portRange || "ALL"}</span>
                    </div>
                    <div className={cn("p-2 rounded-lg border", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-white border-slate-200")}>
                      <span className="text-zinc-500 block text-[10px]">IP / CIDR</span>
                      <span className={cn("font-mono font-semibold truncate block", isDark ? "text-zinc-200" : "text-slate-800")}>
                        {rule.cidr || "0.0.0.0/0"}
                      </span>
                    </div>
                  </div>

                  {rule.comment && (
                    <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-600")}>{rule.comment}</p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openModal(undefined, rule)}
                      disabled={!firewallEnabled || isSuspendedOrTerminated}
                      className={cn(
                        "w-full h-9 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                        isDark ? "border-white/[0.1] bg-white/[0.04] text-zinc-200" : "border-slate-200 bg-white text-slate-700"
                      )}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingRule(rule)}
                      disabled={isSuspendedOrTerminated}
                      className="w-full h-9 rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Disable Master Firewall Confirm Modal */}
      <ConfirmModal
        isOpen={confirmToggleOff}
        onClose={() => !togglingMaster && setConfirmToggleOff(false)}
        onConfirm={async () => {
          await handleToggleMaster(false);
        }}
        title="Disable Kubernetes Host Firewall"
        description="Disabling the firewall removes the host NetworkPolicy for this container, opening inbound ports back to default cluster behavior. Your saved rules remain stored so you can re-enable anytime."
        confirmText="Disable Firewall"
        variant="warning"
        isLoading={togglingMaster}
      />

      {/* Delete Rule Confirm Modal */}
      <ConfirmModal
        isOpen={!!deletingRule}
        onClose={() => !deletingLoading && setDeletingRule(null)}
        onConfirm={handleDeleteRule}
        title="Delete Firewall Rule"
        description={`Delete ${deletingRule?.direction === "in" ? "Inbound" : "Outbound"} ${deletingRule?.action === "ACCEPT" ? "ALLOW" : "BLOCK"} rule (${deletingRule?.protocol?.toUpperCase()} ${deletingRule?.portRange || "ALL"})? Changes apply immediately without reboot.`}
        confirmText="Delete Rule"
        variant="danger"
        isLoading={deletingLoading}
      />

      {/* Add / Edit Rule Modal */}
      {showModal && (
        <div className={cn("fixed inset-0 z-50 flex items-center justify-center p-4", isDark ? "bg-black/75" : "bg-slate-900/45")}>
          <div className={cn("w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-white border-slate-200")}>
            <div className={cn("p-5 border-b flex items-center justify-between", isDark ? "border-white/[0.08]" : "border-slate-100")}>
              <h3 className={cn("text-base sm:text-lg font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
                {ruleAction === "DROP" ? (
                  <ShieldAlert className="w-5 h-5 text-rose-400" />
                ) : (
                  <ShieldCheck className="w-5 h-5 text-cyan-400" />
                )}
                <span>{editingRule ? "Edit Firewall Rule" : "Add Firewall Rule"}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className={cn("p-1.5 rounded-lg cursor-pointer", isDark ? "text-zinc-400 hover:text-white hover:bg-white/[0.06]" : "text-slate-500 hover:bg-slate-100")}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className={cn("text-xs font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Direction
                  </label>
                  <Select
                    value={ruleDir}
                    onChange={(v) => setRuleDir(v === "out" ? "out" : "in")}
                    options={[
                      { value: "in", label: "Inbound (Incoming)" },
                      { value: "out", label: "Outbound (Outgoing)" },
                    ]}
                    className={cn("w-full h-10 border rounded-xl px-3.5 text-xs", isDark ? "bg-white/[0.02] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={cn("text-xs font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Policy Action
                  </label>
                  <Select
                    value={ruleAction}
                    onChange={(v) => {
                      const next = v === "DROP" ? "DROP" : "ACCEPT";
                      setRuleAction(next);
                      if (next === "DROP") {
                        setRuleProto("any");
                        setRulePort("");
                      }
                    }}
                    options={[
                      { value: "ACCEPT", label: "Allow (ACCEPT)" },
                      { value: "DROP", label: "Block IP / CIDR (DROP)" },
                    ]}
                    className={cn("w-full h-10 border rounded-xl px-3.5 text-xs", isDark ? "bg-white/[0.02] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className={cn("text-xs font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Protocol
                  </label>
                  <Select
                    value={ruleProto}
                    onChange={(v) => {
                      const next = v === "udp" || v === "any" ? v : "tcp";
                      setRuleProto(next);
                      if (next === "any") setRulePort("");
                    }}
                    disabled={ruleAction === "DROP"}
                    options={[
                      { value: "tcp", label: "TCP" },
                      { value: "udp", label: "UDP" },
                      { value: "any", label: "ALL" },
                    ]}
                    className={cn("w-full h-10 border rounded-xl px-3.5 text-xs", isDark ? "bg-white/[0.02] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={cn("text-xs font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Port Range
                  </label>
                  <input
                    type="text"
                    value={rulePort}
                    onChange={(e) => setRulePort(e.target.value)}
                    disabled={ruleAction === "DROP" || ruleProto === "any"}
                    placeholder={
                      ruleAction === "DROP"
                        ? "All ports (IP block)"
                        : ruleProto === "any"
                        ? "ALL"
                        : "e.g. 22, 80,443, 8000-8010"
                    }
                    className={cn(
                      "w-full h-10 border rounded-xl px-3.5 text-xs font-mono focus:outline-none focus:border-cyan-500 disabled:opacity-50",
                      isDark ? "bg-white/[0.02] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={cn("text-xs font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>
                  {ruleDir === "in" ? "Source IP / CIDR" : "Destination IP / CIDR"}
                  {ruleAction === "DROP" && <span className="text-rose-400 ml-1">*</span>}
                </label>
                <input
                  type="text"
                  value={ruleCidr}
                  onChange={(e) => setRuleCidr(e.target.value)}
                  required={ruleAction === "DROP"}
                  placeholder={
                    ruleAction === "DROP"
                      ? "Required e.g. 203.0.113.5 or 45.155.205.0/24"
                      : "e.g. 203.0.113.5 or 103.10.20.0/24 (leave blank for 0.0.0.0/0)"
                  }
                  className={cn(
                    "w-full h-10 border rounded-xl px-3.5 text-xs font-mono focus:outline-none focus:border-cyan-500",
                    isDark ? "bg-white/[0.02] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
                {ruleAction === "DROP" && (
                  <p className="text-[11px] text-zinc-500">
                    Blocks all traffic from/to this IP or subnet at the Kubernetes host level.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className={cn("text-xs font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>
                  Description
                </label>
                <input
                  type="text"
                  value={ruleComment}
                  onChange={(e) => setRuleComment(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Allow SSH from Office"
                  className={cn(
                    "w-full h-10 border rounded-xl px-3.5 text-xs focus:outline-none focus:border-cyan-500",
                    isDark ? "bg-white/[0.02] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>

              <div className={cn("pt-4 border-t flex items-center justify-end gap-2.5", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className={cn(
                    "px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer",
                    isDark ? "border-white/[0.08] text-zinc-300 hover:bg-white/[0.04]" : "border-slate-200 text-slate-700 hover:bg-slate-50"
                  )}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingRule ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                  <span>{savingRule ? "Saving..." : editingRule ? "Save Changes" : "Add Rule"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
