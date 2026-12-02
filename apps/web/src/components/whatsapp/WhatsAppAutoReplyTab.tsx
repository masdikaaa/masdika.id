"use client";

import { useState } from "react";
import { Bot, Plus, Trash2, Save, ShieldAlert, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export interface AutoReplyRule {
  id: string;
  keyword: string;
  matchType: "EXACT" | "CONTAINS" | "STARTS_WITH" | "ALL";
  replyText: string;
  enabled: boolean;
}

interface WhatsAppAutoReplyTabProps {
  serviceId: number;
  isDark: boolean;
  initialEnabled: boolean;
  initialCooldown: number;
  initialRulesRaw?: string | null;
  onSaved: () => void;
}

function parseRules(raw?: string | null): AutoReplyRule[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function WhatsAppAutoReplyTab({
  serviceId,
  isDark,
  initialEnabled,
  initialCooldown,
  initialRulesRaw,
  onSaved,
}: WhatsAppAutoReplyTabProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [cooldown, setCooldown] = useState(Math.max(15, initialCooldown || 60));
  const [rules, setRules] = useState<AutoReplyRule[]>(() => parseRules(initialRulesRaw));
  const [saving, setSaving] = useState(false);

  const addRule = () => {
    setRules((prev) => [
      ...prev,
      {
        id: `rule-${Date.now()}`,
        keyword: "",
        matchType: "CONTAINS",
        replyText: "",
        enabled: true,
      },
    ]);
  };

  const updateRule = (id: string, patch: Partial<AutoReplyRule>) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRule = (id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${serviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoReplyEnabled: enabled,
          autoReplyCooldown: cooldown,
          autoReplyRules: rules.filter((r) => r.replyText.trim().length > 0),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to save Auto-Reply settings");
      toast.success("Auto-Reply rules saved!");
      onSaved();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save Auto-Reply settings");
    } finally {
      setSaving(false);
    }
  };

  const inputClass = cn(
    "w-full rounded-xl px-3 py-2 text-xs border focus:outline-none focus:border-cyan-400",
    isDark
      ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500"
      : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
  );

  return (
    <div className="space-y-5">
      <div
        className={cn(
          "rounded-2xl border p-4 sm:p-6 space-y-5",
          isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
        )}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                Smart Auto-Reply (Anti-Loop Protected)
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Automatically reply to incoming personal chats using custom keyword rules. Groups &amp; own messages are ignored to prevent spam loops.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0">
            <span className="text-xs font-bold text-cyan-400">
              {enabled ? "Auto-Reply ON" : "Auto-Reply OFF"}
            </span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 cursor-pointer"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Per-Sender Cooldown (Anti-Ban &amp; Anti-Loop)
            </label>
            <select
              value={cooldown}
              onChange={(e) => setCooldown(Number(e.target.value))}
              className={inputClass}
            >
              <option value={15}>15 seconds</option>
              <option value={30}>30 seconds</option>
              <option value={60}>60 seconds (Recommended)</option>
              <option value={180}>3 minutes</option>
              <option value={300}>5 minutes</option>
            </select>
          </div>
          <div className="flex sm:justify-end">
            <button
              type="button"
              onClick={addRule}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Reply Rule</span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {rules.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-400 border border-dashed border-white/10 rounded-xl">
              No auto-reply rules yet. Click &quot;Add Reply Rule&quot; to create your first custom response.
            </div>
          ) : (
            rules.map((rule, idx) => (
              <div
                key={rule.id}
                className={cn(
                  "p-3.5 rounded-xl border space-y-3",
                  isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-bold text-cyan-400">
                    RULE #{idx + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                        className="accent-cyan-400"
                      />
                      <span>Active</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeRule(rule.id)}
                      className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      title="Delete rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-4">
                    <select
                      value={rule.matchType}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          matchType: e.target.value as AutoReplyRule["matchType"],
                        })
                      }
                      className={inputClass}
                    >
                      <option value="CONTAINS">Contains Keyword</option>
                      <option value="EXACT">Exact Match</option>
                      <option value="STARTS_WITH">Starts With</option>
                      <option value="ALL">All Messages (Fallback)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-8">
                    <input
                      type="text"
                      disabled={rule.matchType === "ALL"}
                      value={rule.matchType === "ALL" ? "(Matches any incoming message)" : rule.keyword}
                      onChange={(e) => updateRule(rule.id, { keyword: e.target.value })}
                      placeholder="Keyword (e.g. halo, harga, info)"
                      className={inputClass}
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={rule.replyText}
                  onChange={(e) => updateRule(rule.id, { replyText: e.target.value })}
                  placeholder="Custom auto-reply message..."
                  className={inputClass}
                />
              </div>
            ))
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <ShieldAlert className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Every auto-reply uses typing simulation and respects your daily quota.</span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? "Saving..." : "Save Auto-Reply"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
