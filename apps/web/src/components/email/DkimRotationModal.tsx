"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface DkimRotationModalProps {
  domain: any;
  serviceId: string;
  isDark: boolean;
  onClose: () => void;
  onRotated: (updatedDomain: any) => void;
}

export function DkimRotationModal({
  domain,
  serviceId,
  isDark,
  onClose,
  onRotated,
}: DkimRotationModalProps) {
  // Suggest next selector: if kumo -> kumo2, if kumo2 -> kumo3, etc.
  const suggestedSelector = useMemo(() => {
    const cur = String(domain?.dkimSelector || "kumo").trim();
    const match = cur.match(/^([a-zA-Z0-9_-]+?)(\d+)$/);
    if (match) {
      const prefix = match[1];
      const num = parseInt(match[2], 10);
      return `${prefix}${num + 1}`;
    }
    if (cur === "kumo") return "kumo2";
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    return `kumo_${ymd}`;
  }, [domain?.dkimSelector]);

  const [selector, setSelector] = useState(suggestedSelector);
  const [rotating, setRotating] = useState(false);
  const [rotatedResult, setRotatedResult] = useState<any>(null);
  const [showGuide, setShowGuide] = useState(false);

  const handleRotate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selector.trim() || !/^[a-zA-Z0-9_-]{1,63}$/.test(selector.trim())) {
      toast.error("Selector must be alphanumeric (hyphens and underscores allowed, max 63 chars)");
      return;
    }

    setRotating(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/domains`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rotate-dkim",
          domainId: domain.id,
          selector: selector.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to rotate DKIM key");
        return;
      }

      toast.success(json.message || "DKIM key rotated successfully!");
      setRotatedResult(json.dnsRecord || {
        name: `${json.data?.dkimSelector || selector}._domainkey.${domain.domain}`,
        value: json.data?.dkimPublicKey,
        selector: json.data?.dkimSelector || selector,
      });
      if (json.data) {
        onRotated(json.data);
      }
    } catch {
      toast.error("Network error while rotating DKIM key");
    } finally {
      setRotating(false);
    }
  };

  const copyText = (val: string, label: string) => {
    navigator.clipboard.writeText(val);
    toast.success(`${label} copied to clipboard!`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className={cn(
          "w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col",
          isDark ? "bg-[#0c0c10] border-white/[0.12] text-zinc-100" : "bg-white border-slate-200 text-slate-900"
        )}
      >
        {/* Header */}
        <div className={cn("p-4 sm:p-5 border-b flex items-center justify-between gap-3 shrink-0", isDark ? "border-white/[0.08] bg-[#111116]" : "border-slate-200 bg-slate-50")}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <RefreshCw className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold truncate">DKIM Selector Rotation</h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                  @{domain.domain}
                </span>
              </div>
              <p className={cn("text-xs truncate mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                Generate fresh 2048-bit cryptographic signature key with zero downtime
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
        <div className="p-4 sm:p-5 space-y-4">
          {/* Educational DKIM Guide Banner */}
          <div className={cn("p-3.5 rounded-xl border text-xs", isDark ? "bg-[#111116] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full flex items-center justify-between text-left cursor-pointer group"
            >
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="font-bold">What is DKIM Rotation and why is it important?</span>
              </div>
              <ChevronDown className={cn("w-4 h-4 text-zinc-400 group-hover:text-cyan-400 transition-transform", showGuide && "rotate-180")} />
            </button>
            {showGuide && (
              <div className={cn("mt-3 pt-3 border-t space-y-2.5 leading-relaxed", isDark ? "border-white/[0.06] text-zinc-300" : "border-slate-200 text-slate-600")}>
                <p>
                  <strong>DKIM (DomainKeys Identified Mail)</strong> attaches a cryptographic signature to every outgoing email. The receiving server validates this signature against the public key published in your domain&apos;s DNS.
                </p>
                <div className="space-y-1.5 pl-2 border-l-2 border-cyan-500/40">
                  <div>
                    <strong>Why Rotate Keys?</strong> Security standards (NIST SP 800-57 &amp; RFC 6376) recommend rotating signing keys every 3 to 6 months. In the unlikely event that an older private key is compromised, rotation renders that key unusable for newly forged mail.
                  </div>
                  <div>
                    <strong>Dual-Selector Zero Downtime:</strong> The mail cluster generates a fresh 2048-bit RSA keypair under a new selector (e.g. from <span className="font-mono text-cyan-400">kumo</span> to <span className="font-mono text-cyan-400">kumo2</span>). New outbound mail is signed with the new key immediately.
                  </div>
                  <div>
                    <strong>7-Day Overlap Rule:</strong> Because emails sent right before rotation may still be queued or in transit across the Internet, keep the old selector in your DNS provider for 7 days before removing it.
                  </div>
                </div>
              </div>
            )}
          </div>

          {!rotatedResult ? (
            <form onSubmit={handleRotate} className="space-y-4">
              {/* Notice */}
              <div
                className={cn(
                  "p-3.5 rounded-xl border flex items-start gap-3 text-xs leading-relaxed",
                  isDark ? "bg-cyan-500/[0.05] border-cyan-500/20 text-cyan-200" : "bg-cyan-50 border-cyan-200 text-cyan-900"
                )}
              >
                <KeyRound className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Zero-Downtime Rotation:</span> A brand new RSA 2048-bit keypair will be created on the mail cluster. After generating, add the new DNS TXT record to your registrar.
                </div>
              </div>

              {/* Current Selector info */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className={cn("p-3 rounded-xl border", isDark ? "bg-[#111116] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                  <span className={cn("block text-[11px] mb-1 font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Current Active Selector
                  </span>
                  <span className="font-mono text-sm font-bold text-zinc-200">
                    {domain.dkimSelector || "kumo"}
                  </span>
                </div>
                <div className={cn("p-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5")}>
                  <span className="block text-[11px] mb-1 font-medium text-cyan-400">
                    New Target Selector
                  </span>
                  <span className="font-mono text-sm font-bold text-cyan-300">
                    {selector || "—"}
                  </span>
                </div>
              </div>

              {/* Selector Input */}
              <div>
                <label className={cn("text-xs font-bold block mb-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                  Custom Selector Name (Optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={selector}
                    onChange={(e) => setSelector(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""))}
                    placeholder="e.g. kumo2"
                    required
                    className={cn(
                      "flex-1 h-10 px-3.5 rounded-xl text-xs font-mono border focus:outline-none focus:border-cyan-400 transition-all",
                      isDark ? "bg-[#111116] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                  <button
                    type="button"
                    onClick={() => setSelector(suggestedSelector)}
                    className={cn(
                      "h-10 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0",
                      isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-slate-100"
                    )}
                    title="Reset to recommended selector"
                  >
                    Auto
                  </button>
                </div>
                <p className={cn("text-[11px] mt-1 font-mono", isDark ? "text-zinc-500" : "text-slate-500")}>
                  DNS Record Name: {selector || "..."}._domainkey.{domain.domain}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={rotating}
                  className={cn("h-10 px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white")}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rotating}
                  className="h-10 px-5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
                >
                  <RefreshCw className={cn("w-3.5 h-3.5", rotating && "animate-spin")} />
                  {rotating ? "Generating 2048-bit Key..." : "Rotate DKIM Key"}
                </button>
              </div>
            </form>
          ) : (
            /* Success State with new DNS record */
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-start gap-3 text-xs text-emerald-300">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">DKIM Key Rotated Successfully!</p>
                  <p className="mt-1 leading-relaxed text-zinc-300">
                    Outbound emails from <span className="font-mono text-cyan-400">@{domain.domain}</span> are now signed using selector <span className="font-mono font-bold text-white">{rotatedResult.selector}</span>. Please update your DNS records below:
                  </p>
                </div>
              </div>

              {/* DNS Card with Traffic Lights Header */}
              <div className={cn("rounded-2xl border overflow-hidden shadow-sm", isDark ? "bg-[#0b0d12] border-white/[0.08]" : "bg-white border-slate-200")}>
                <div className={cn("px-4 py-2 border-b flex items-center justify-between gap-3", isDark ? "bg-[#12151e] border-white/[0.06]" : "bg-slate-100 border-slate-200")}>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 ml-2">
                      TXT (DKIM)
                    </span>
                    <span className={cn("font-mono text-xs", isDark ? "text-zinc-300" : "text-slate-600")}>{rotatedResult.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(rotatedResult.value, "DKIM Public Key")}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors",
                      isDark
                        ? "text-cyan-400 hover:text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20"
                        : "text-cyan-700 hover:text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200"
                    )}
                  >
                    <Copy className="w-3 h-3" /> Copy Value
                  </button>
                </div>
                <div className={cn("p-3.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", isDark ? "bg-[#0b0d12]" : "bg-slate-50")}>
                  <code className={cn("text-xs font-mono whitespace-pre block select-all", isDark ? "text-zinc-100" : "text-slate-900")}>
                    {rotatedResult.value}
                  </code>
                </div>
              </div>

              {/* Next steps checklist */}
              <div className={cn("p-3.5 rounded-xl border space-y-2 text-xs", isDark ? "bg-[#111116] border-white/[0.06] text-zinc-300" : "bg-slate-50 border-slate-200 text-slate-700")}>
                <span className="font-bold text-[11px] uppercase tracking-wider text-cyan-400 block">Next Steps at your DNS Registrar:</span>
                <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
                  <li>Log in to your DNS provider (Cloudflare, Namecheap, cPanel, etc.).</li>
                  <li>Add a new <strong>TXT record</strong> with Host: <code className="font-mono text-cyan-400 font-bold">{rotatedResult.name}</code> and paste the Public Key value above.</li>
                  <li>Keep your previous selector in DNS for <strong>7 days</strong> so queued in-flight emails can still be verified without bounces, then remove it.</li>
                </ol>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <Check className="w-4 h-4" /> Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
