"use client";

import { useEffect, useState } from "react";
import {
  Bot,
  Calendar,
  Check,
  Clock,
  Info,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface AutoresponderModalProps {
  mailbox: {
    id: number;
    email: string;
    autoresponderEnabled?: boolean;
    autoresponderSubject?: string | null;
    autoresponderBody?: string | null;
    autoresponderStartDate?: string | null;
    autoresponderEndDate?: string | null;
  };
  serviceId: string;
  isDark: boolean;
  onClose: () => void;
  onSaved: (mailboxId: number, autoresponder: any) => void;
}

export function AutoresponderModal({
  mailbox,
  serviceId,
  isDark,
  onClose,
  onSaved,
}: AutoresponderModalProps) {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(Boolean(mailbox.autoresponderEnabled));
  const [subject, setSubject] = useState(mailbox.autoresponderSubject || "");
  const [body, setBody] = useState(mailbox.autoresponderBody || "");
  const [hasDateRange, setHasDateRange] = useState(
    Boolean(mailbox.autoresponderStartDate || mailbox.autoresponderEndDate)
  );
  const [startDate, setStartDate] = useState(
    mailbox.autoresponderStartDate
      ? new Date(mailbox.autoresponderStartDate).toISOString().slice(0, 16)
      : ""
  );
  const [endDate, setEndDate] = useState(
    mailbox.autoresponderEndDate
      ? new Date(mailbox.autoresponderEndDate).toISOString().slice(0, 16)
      : ""
  );
  const [saving, setSaving] = useState(false);

  // Fetch fresh autoresponder config from API
  useEffect(() => {
    let active = true;
    const fetchConfig = async () => {
      try {
        const res = await fetch(
          `/api/user/email/${serviceId}/mailboxes/${mailbox.id}/autoresponder`
        );
        const json = await res.json();
        if (active && json.success && json.autoresponder) {
          const cfg = json.autoresponder;
          setEnabled(Boolean(cfg.enabled));
          setSubject(cfg.subject || "");
          setBody(cfg.body || "");
          if (cfg.startDate || cfg.endDate) {
            setHasDateRange(true);
            setStartDate(
              cfg.startDate ? new Date(cfg.startDate).toISOString().slice(0, 16) : ""
            );
            setEndDate(
              cfg.endDate ? new Date(cfg.endDate).toISOString().slice(0, 16) : ""
            );
          }
        }
      } catch {
        // Fallback to props
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchConfig();
    return () => {
      active = false;
    };
  }, [mailbox.id, serviceId]);

  const insertVariable = (variable: string) => {
    setBody((prev) => `${prev}${variable}`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enabled && !body.trim()) {
      toast.error("Autoresponder message body cannot be empty when enabled.");
      return;
    }
    if (hasDateRange && startDate && endDate) {
      if (new Date(startDate).getTime() >= new Date(endDate).getTime()) {
        toast.error("Start date must be before end date.");
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch(
        `/api/user/email/${serviceId}/mailboxes/${mailbox.id}/autoresponder`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled,
            subject: subject.trim(),
            body: body.trim(),
            startDate: hasDateRange && startDate ? new Date(startDate).toISOString() : null,
            endDate: hasDateRange && endDate ? new Date(endDate).toISOString() : null,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to save autoresponder settings");
        return;
      }

      toast.success(json.message || "Autoresponder settings saved successfully!");
      if (json.autoresponder) {
        onSaved(mailbox.id, json.autoresponder);
      }
      onClose();
    } catch {
      toast.error("Network error while saving autoresponder");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className={cn(
          "w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh]",
          isDark ? "bg-[#0c0c10] border-white/[0.12] text-zinc-100" : "bg-white border-slate-200 text-slate-900"
        )}
      >
        {/* Header */}
        <div className={cn("p-4 sm:p-5 border-b flex items-center justify-between gap-3 shrink-0", isDark ? "border-white/[0.08] bg-[#111116]" : "border-slate-200 bg-slate-50")}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold truncate">Autoresponder / Out of Office</h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 truncate">
                  {mailbox.email}
                </span>
              </div>
              <p className={cn("text-xs truncate mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                Automatic email reply for vacations, leave, or customer ticket confirmations
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={cn("p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0", isDark ? "border-white/10 text-zinc-400 hover:text-white hover:bg-white/5" : "border-slate-200 text-slate-500 hover:bg-slate-100")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-7 h-7 text-cyan-400 animate-spin" />
            <span className="text-xs text-zinc-400">Loading autoresponder settings...</span>
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-4 overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700">
            {/* Status Switch Toggle */}
            <div
              className={cn(
                "p-4 rounded-xl border flex items-center justify-between gap-4 transition-all",
                enabled
                  ? "border-cyan-500/30 bg-cyan-500/10"
                  : isDark
                  ? "bg-[#111116] border-white/[0.08]"
                  : "bg-slate-50 border-slate-200"
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold">Enable Autoresponder</span>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border",
                      enabled
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : "bg-zinc-500/15 text-zinc-400 border-zinc-500/30"
                    )}
                  >
                    {enabled ? "Active" : "Disabled"}
                  </span>
                </div>
                <p className={cn("text-xs mt-1 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                  When enabled, incoming emails to this mailbox will automatically receive a reply.
                </p>
              </div>

              {/* iOS style toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => setEnabled((v) => !v)}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                  enabled ? "bg-cyan-400" : isDark ? "bg-zinc-700" : "bg-slate-300"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-5 w-5 rounded-full bg-slate-950 shadow-sm ring-0 transition duration-200 ease-in-out",
                    enabled ? "translate-x-5 bg-slate-950" : "translate-x-0 bg-white"
                  )}
                />
              </button>
            </div>

            {/* Subject Input */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className={cn("text-xs font-bold", isDark ? "text-zinc-300" : "text-slate-700")}>
                  Reply Subject Line
                </label>
                <span className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-400")}>
                  Leave empty for default &quot;Re: &#123;subject&#125;&quot;
                </span>
              </div>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Out of Office: Thank you for your email"
                className={cn(
                  "w-full h-10 px-3.5 rounded-xl text-xs border focus:outline-none focus:border-cyan-400 transition-all",
                  isDark ? "bg-[#111116] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
              />
            </div>

            {/* Message Body Textarea */}
            <div>
              <div className="flex items-center justify-between mb-1.5 flex-wrap gap-2">
                <label className={cn("text-xs font-bold", isDark ? "text-zinc-300" : "text-slate-700")}>
                  Reply Message Body
                </label>
                <div className="flex items-center gap-1.5">
                  <span className={cn("text-[10px] mr-1", isDark ? "text-zinc-500" : "text-slate-400")}>
                    Insert variables:
                  </span>
                  <button
                    type="button"
                    onClick={() => insertVariable("{sender}")}
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/25 cursor-pointer transition-colors"
                    title="Insert recipient email address"
                  >
                    + &#123;sender&#125;
                  </button>
                  <button
                    type="button"
                    onClick={() => insertVariable("{subject}")}
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/25 cursor-pointer transition-colors"
                    title="Insert original subject line"
                  >
                    + &#123;subject&#125;
                  </button>
                </div>
              </div>

              <textarea
                rows={6}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Hello {sender},&#10;&#10;Thank you for reaching out. I am currently out of the office with limited access to email. I will respond to your message as soon as possible after returning.&#10;&#10;For urgent matters, please contact support@masdikacloud.my.id.&#10;&#10;Best regards,"
                className={cn(
                  "w-full p-3 rounded-xl text-xs font-mono border focus:outline-none focus:border-cyan-400 transition-all resize-y",
                  isDark ? "bg-[#111116] border-white/[0.08] text-white placeholder:text-zinc-600" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
              />
            </div>

            {/* Optional Vacation Schedule / Date Range */}
            <div className={cn("p-3.5 rounded-xl border space-y-3", isDark ? "bg-[#111116] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-cyan-400" />
                  <span className="text-xs font-bold">Schedule Specific Dates (Optional)</span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-xs select-none group">
                  <input
                    type="checkbox"
                    checked={hasDateRange}
                    onChange={(e) => setHasDateRange(e.target.checked)}
                    className="sr-only"
                  />
                  <div
                    className={cn(
                      "w-4 h-4 rounded-[5px] border flex items-center justify-center transition-all shrink-0",
                      hasDateRange
                        ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-sm shadow-cyan-500/20"
                        : isDark
                        ? "bg-[#0a0a0c] border-white/20 group-hover:border-cyan-400/60"
                        : "bg-white border-slate-300 group-hover:border-cyan-500"
                    )}
                  >
                    {hasDateRange && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                  <span className={cn("text-xs font-medium transition-colors", hasDateRange ? (isDark ? "text-zinc-200" : "text-slate-900") : (isDark ? "text-zinc-400" : "text-slate-600"))}>
                    Enable Schedule
                  </span>
                </label>
              </div>

              {hasDateRange && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className={cn("text-[11px] font-medium block mb-1", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Starts At
                    </label>
                    <input
                      type="datetime-local"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className={cn(
                        "w-full h-9 px-3 rounded-lg text-xs font-mono border focus:outline-none focus:border-cyan-400",
                        isDark ? "bg-[#0a0a0c] border-white/[0.1] text-white" : "bg-white border-slate-200 text-slate-900"
                      )}
                    />
                  </div>
                  <div>
                    <label className={cn("text-[11px] font-medium block mb-1", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Ends At
                    </label>
                    <input
                      type="datetime-local"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className={cn(
                        "w-full h-9 px-3 rounded-lg text-xs font-mono border focus:outline-none focus:border-cyan-400",
                        isDark ? "bg-[#0a0a0c] border-white/[0.1] text-white" : "bg-white border-slate-200 text-slate-900"
                      )}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Enterprise Anti-Loop Safeguard Notice */}
            <div
              className={cn(
                "p-3 rounded-xl border flex items-start gap-2.5 text-xs",
                isDark ? "bg-[#0c0c10] border-white/[0.06] text-zinc-400" : "bg-white border-slate-200 text-slate-600"
              )}
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-bold text-zinc-200">Loop-Safe Engine:</span> Maximum 1 reply per sender every 24 hours. Automated emails, bounces, newsletters, and mailing lists (Auto-Submitted, List-Unsubscribe, Precedence: bulk) are safely filtered out to prevent infinite mail loops.
              </div>
            </div>

            {/* Modal Actions */}
            <div className={cn("pt-2 border-t flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className={cn("h-10 px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white")}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {saving ? "Saving Autoresponder..." : "Save Autoresponder"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
