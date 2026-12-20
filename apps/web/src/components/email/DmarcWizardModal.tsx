"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  HelpCircle,
  Info,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Select } from "@/components/ui/Select";

interface DmarcWizardModalProps {
  domain: any;
  serviceId: string;
  isDark: boolean;
  onClose: () => void;
  onUpdated: (updatedDomain: any) => void;
}

type PolicyLevel = "none" | "quarantine" | "reject";

export function DmarcWizardModal({
  domain,
  serviceId,
  isDark,
  onClose,
  onUpdated,
}: DmarcWizardModalProps) {
  // Parse initial state from domain.dmarcRecord
  const initialPolicy = useMemo<PolicyLevel>(() => {
    const raw = String(domain?.dmarcRecord || "").toLowerCase();
    if (raw.includes("p=reject")) return "reject";
    if (raw.includes("p=quarantine")) return "quarantine";
    return "none";
  }, [domain?.dmarcRecord]);

  const initialRua = useMemo(() => {
    const raw = String(domain?.dmarcRecord || "");
    const match = raw.match(/rua=mailto:([^;\s]+)/i);
    return match ? match[1] : `dmarc@${domain.domain}`;
  }, [domain]);

  const [policy, setPolicy] = useState<PolicyLevel>(initialPolicy);
  const [ruaEmail, setRuaEmail] = useState(initialRua);
  const [adkim, setAdkim] = useState<"r" | "s">("r");
  const [aspf, setAspf] = useState<"r" | "s">("r");
  const [pct, setPct] = useState(100);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [saving, setSaving] = useState(false);

  // Compute live DNS TXT record
  const generatedRecord = useMemo(() => {
    let rec = `v=DMARC1; p=${policy}`;
    if (ruaEmail.trim()) {
      rec += `; rua=mailto:${ruaEmail.trim().toLowerCase()}`;
    }
    rec += `; adkim=${adkim}; aspf=${aspf}`;
    if (pct < 100) {
      rec += `; pct=${pct}`;
    }
    return rec;
  }, [policy, ruaEmail, adkim, aspf, pct]);

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedRecord);
    toast.success("DMARC record copied to clipboard!");
  };

  const handleApply = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/domains`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-dmarc",
          domainId: domain.id,
          policy,
          rua: ruaEmail.trim(),
          adkim,
          aspf,
          pct,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to update DMARC policy");
        return;
      }
      toast.success(json.message || "DMARC policy updated successfully!");
      if (json.data) {
        onUpdated(json.data);
      }
      onClose();
    } catch {
      toast.error("Network error while updating DMARC policy");
    } finally {
      setSaving(false);
    }
  };

  const policyPresets: Array<{
    id: PolicyLevel;
    title: string;
    badge: string;
    description: string;
    icon: typeof ShieldCheck;
    color: string;
    borderActive: string;
    bgActive: string;
    badgeColor: string;
  }> = [
    {
      id: "none",
      title: "Relaxed / Monitoring",
      badge: "Observation (Safe)",
      description:
        "Emails are never rejected or sent to spam. Inbound reports are delivered to your mailbox so you can monitor legitimate traffic before taking action.",
      icon: Info,
      color: "text-sky-400",
      borderActive: "border-sky-500/50 ring-1 ring-sky-500/30",
      bgActive: "bg-sky-500/10",
      badgeColor: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    },
    {
      id: "quarantine",
      title: "Quarantine (Recommended)",
      badge: "Spam Protection",
      description:
        "Unauthorized emails failing SPF/DKIM are marked as suspicious and land in the Spam / Junk folder. Legitimate emails land normally in Inbox.",
      icon: Shield,
      color: "text-amber-400",
      borderActive: "border-amber-500/50 ring-1 ring-amber-500/30",
      bgActive: "bg-amber-500/10",
      badgeColor: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    },
    {
      id: "reject",
      title: "Strict Reject",
      badge: "Maximum Security",
      description:
        "Full spoofing and phishing protection. Unverified emails failing SPF/DKIM are permanently rejected at SMTP connection level by all receiving mail providers.",
      icon: ShieldAlert,
      color: "text-emerald-400",
      borderActive: "border-emerald-500/50 ring-1 ring-emerald-500/30",
      bgActive: "bg-emerald-500/10",
      badgeColor: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    },
  ];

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
              <ShieldCheck className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold truncate">DMARC Policy Wizard</h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                  @{domain.domain}
                </span>
              </div>
              <p className={cn("text-xs truncate mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                Configure anti-spoofing policy &amp; generate verified DNS records in 1-click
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
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700">
          {/* Educational DMARC Guide Banner */}
          <div className={cn("p-3.5 rounded-xl border text-xs", isDark ? "bg-[#111116] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full flex items-center justify-between text-left cursor-pointer group"
            >
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="font-bold">What is DMARC and which policy should I pick?</span>
              </div>
              <ChevronDown className={cn("w-4 h-4 text-zinc-400 group-hover:text-cyan-400 transition-transform", showGuide && "rotate-180")} />
            </button>
            {showGuide && (
              <div className={cn("mt-3 pt-3 border-t space-y-2.5 leading-relaxed", isDark ? "border-white/[0.06] text-zinc-300" : "border-slate-200 text-slate-600")}>
                <p>
                  <strong>DMARC (Domain-based Message Authentication, Reporting, and Conformance)</strong> is an email security protocol that verifies your domain authenticity and tells mail providers (Gmail, Outlook, Yahoo) how to treat unauthenticated emails.
                </p>
                <div className="space-y-1.5 pl-2 border-l-2 border-cyan-500/40">
                  <div>
                    <strong className="text-sky-400">1. Relaxed / Monitoring (p=none):</strong> Safest mode for onboarding. Emails are delivered normally without intervention. You receive XML diagnostic reports at your RUA email to review all sending IPs before enforcing blocks.
                  </div>
                  <div>
                    <strong className="text-amber-400">2. Quarantine (p=quarantine):</strong> Recommended balance. Spoofed or unauthorized emails failing SPF/DKIM land directly in the recipient&apos;s Spam/Junk folder.
                  </div>
                  <div>
                    <strong className="text-emerald-400">3. Strict Reject (p=reject):</strong> Maximum enterprise security. Emails failing authentication are permanently dropped at the connection level and never reach inboxes.
                  </div>
                </div>
                <p className={cn("text-[11px]", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Best Practice: Start with <strong>Quarantine</strong> or <strong>Monitoring</strong>. Once all valid sending services (transactional apps, webhooks) pass SPF &amp; DKIM, upgrade to <strong>Strict Reject</strong>.
                </p>
              </div>
            )}
          </div>

          {/* Policy Level Presets */}
          <div>
            <label className={cn("text-xs font-bold uppercase tracking-wider block mb-2", isDark ? "text-zinc-400" : "text-slate-600")}>
              Select Protection Level
            </label>
            <div className="grid grid-cols-1 gap-2.5">
              {policyPresets.map((preset) => {
                const isSelected = policy === preset.id;
                const Icon = preset.icon;
                return (
                  <div
                    key={preset.id}
                    onClick={() => setPolicy(preset.id)}
                    className={cn(
                      "p-3.5 rounded-xl border transition-all cursor-pointer relative flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                      isSelected
                        ? `${preset.borderActive} ${preset.bgActive}`
                        : isDark
                        ? "bg-[#111116] border-white/[0.06] hover:border-white/20 hover:bg-white/[0.02]"
                        : "bg-slate-50/80 border-slate-200 hover:border-slate-300"
                    )}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5", isSelected ? "bg-white/10" : "bg-black/20")}>
                        <Icon className={cn("w-4 h-4", preset.color)} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold">{preset.title}</span>
                          <span className={cn("px-2 py-0.5 rounded text-[10px] font-bold border", preset.badgeColor)}>
                            {preset.badge}
                          </span>
                        </div>
                        <p className={cn("text-xs mt-1 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                          {preset.description}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center self-end sm:self-center">
                      <div
                        className={cn(
                          "w-5 h-5 rounded-full border flex items-center justify-center transition-colors",
                          isSelected
                            ? "border-cyan-400 bg-cyan-400 text-slate-950"
                            : isDark
                            ? "border-white/20 bg-transparent"
                            : "border-slate-300 bg-white"
                        )}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Aggregate Report Destination (RUA) */}
          <div>
            <label className={cn("text-xs font-bold block mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
              Aggregate Report Email (RUA)
            </label>
            <div className="relative">
              <input
                type="email"
                value={ruaEmail}
                onChange={(e) => setRuaEmail(e.target.value)}
                placeholder={`dmarc@${domain.domain}`}
                className={cn(
                  "w-full h-10 px-3.5 rounded-xl text-xs font-mono border focus:outline-none focus:border-cyan-400 transition-all",
                  isDark ? "bg-[#111116] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
              />
            </div>
            <p className={cn("text-[11px] mt-1", isDark ? "text-zinc-500" : "text-slate-500")}>
              Receiving mail servers (Gmail, Outlook, Yahoo) send XML summary reports to this address daily.
            </p>
          </div>

          {/* Advanced Accordion Toggle */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={cn("text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer text-cyan-400 hover:text-cyan-300 transition-colors")}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{showAdvanced ? "Hide Advanced Options" : "Show Advanced Options (Alignment & Percentage)"}</span>
              <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showAdvanced && "rotate-180")} />
            </button>

            {showAdvanced && (
              <div className={cn("p-3.5 rounded-xl border mt-2.5 space-y-3", isDark ? "bg-[#111116] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className={cn("font-medium block mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                      DKIM Identifier Alignment
                    </label>
                    <Select
                      value={adkim}
                      onChange={(val) => setAdkim(val as "r" | "s")}
                      options={[
                        { value: "r", label: "Relaxed (r) - Default" },
                        { value: "s", label: "Strict (s) - Exact match only" },
                      ]}
                      className="w-full text-xs"
                    />
                  </div>
                  <div>
                    <label className={cn("font-medium block mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                      SPF Identifier Alignment
                    </label>
                    <Select
                      value={aspf}
                      onChange={(val) => setAspf(val as "r" | "s")}
                      options={[
                        { value: "r", label: "Relaxed (r) - Default" },
                        { value: "s", label: "Strict (s) - Exact match only" },
                      ]}
                      className="w-full text-xs"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className={cn("font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>
                      Enforcement Percentage (pct)
                    </span>
                    <span className="font-mono text-cyan-400 font-bold">{pct}%</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="100"
                    step="5"
                    value={pct}
                    onChange={(e) => setPct(Number(e.target.value))}
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                  <span className={cn("text-[10px] block", isDark ? "text-zinc-500" : "text-slate-500")}>
                    Gradually roll out your quarantine or reject policy (recommended: 100% once ready).
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Generated DNS Record Box */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={cn("text-xs font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-600")}>
                Generated DNS Record
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Copy Record
              </button>
            </div>

            <div className={cn("rounded-xl border overflow-hidden", isDark ? "bg-[#09090c] border-white/[0.08]" : "bg-white border-slate-200")}>
              <div className={cn("px-3.5 py-1.5 border-b flex items-center justify-between text-[11px] font-mono", isDark ? "bg-[#12151e] border-white/[0.06] text-zinc-400" : "bg-slate-100 border-slate-200 text-slate-600")}>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#ff5f56]" />
                  <span className="w-2 h-2 rounded-full bg-[#ffbd2e]" />
                  <span className="w-2 h-2 rounded-full bg-[#27c93f]" />
                  <span className={cn("ml-1.5 font-bold", isDark ? "text-zinc-300" : "text-slate-900")}>TXT</span>
                  <span className={isDark ? "text-zinc-400" : "text-slate-700"}>_dmarc.{domain.domain}</span>
                </div>
                <span className={cn("text-[10px]", isDark ? "text-zinc-500" : "text-slate-500")}>TTL: 3600</span>
              </div>
              <div className={cn("p-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", isDark ? "bg-[#09090c]" : "bg-slate-50")}>
                <code className={cn("text-xs font-mono whitespace-pre select-all block", isDark ? "text-cyan-300" : "text-cyan-800 font-semibold")}>
                  {generatedRecord}
                </code>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className={cn("p-4 border-t flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0", isDark ? "border-white/[0.08] bg-[#111116]" : "border-slate-200 bg-slate-50")}>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className={cn("h-10 px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white")}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={saving}
            className="h-10 px-5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {saving ? "Applying Policy..." : "Save & Update Policy"}
          </button>
        </div>
      </div>
    </div>
  );
}
