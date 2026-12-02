"use client";

import { useState } from "react";
import {
  Send,
  Users,
  User,
  Image as ImageIcon,
  Video,
  FileText,
  MessageSquare,
  UploadCloud,
  CheckCircle2,
  ShieldCheck,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Select } from "@/components/ui/Select";
import { AdminCheckbox } from "@/components/ui/AdminCheckbox";
import { WaGroupAvatar, type WaGroupItem } from "@/components/whatsapp/WaGroupAvatar";

interface WaSessionItem {
  id: number;
  label: string;
  phone?: string | null;
  status: string;
  simulateTyping?: boolean;
}

interface WhatsAppSendBroadcastTabProps {
  serviceId: number;
  isDark: boolean;
  serviceStatus: string;
  hasSavedBanner: boolean;
  dailyUsedToday: number;
  dailySendLimit: number;
  sessions: WaSessionItem[];
  groups: WaGroupItem[] | null;
  loadingGroups: boolean;
  onFetchGroups: () => void;
  onSentSuccess: () => void;
}

export function WhatsAppSendBroadcastTab({
  serviceId,
  isDark,
  serviceStatus,
  hasSavedBanner,
  dailyUsedToday,
  dailySendLimit,
  sessions,
  groups,
  loadingGroups,
  onFetchGroups,
  onSentSuccess,
}: WhatsAppSendBroadcastTabProps) {
  const connectedSessions = sessions.filter((s) => s.status === "CONNECTED");
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    connectedSessions[0] ? String(connectedSessions[0].id) : ""
  );
  const [targetMode, setTargetMode] = useState<"personal" | "groups">("personal");
  const [personalInput, setPersonalInput] = useState("");
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupSearch, setGroupSearch] = useState("");

  const [msgKind, setMsgKind] = useState<"TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT">("TEXT");
  const [messageText, setMessageText] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaBase64, setMediaBase64] = useState("");
  const [mimeType, setMimeType] = useState("");
  const [filename, setFilename] = useState("");
  const [useSavedBanner, setUseSavedBanner] = useState(false);

  const [simulateTyping, setSimulateTyping] = useState(true);
  const [delayMs, setDelayMs] = useState<number>(2500);
  const [sending, setSending] = useState(false);

  const parsedPersonal = personalInput
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const recipients =
    targetMode === "personal" ? Array.from(new Set(parsedPersonal)) : selectedGroupIds;

  const isBroadcast = recipients.length > 1;
  const remainingQuota = Math.max(0, dailySendLimit - dailyUsedToday);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast.error("File size exceeds 15 MB limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      setMediaBase64(result);
      setMediaUrl("");
      setMimeType(file.type || "application/octet-stream");
      setFilename(file.name);
      if (file.type.startsWith("image/")) setMsgKind("IMAGE");
      else if (file.type.startsWith("video/")) setMsgKind("VIDEO");
      else setMsgKind("DOCUMENT");
      toast.success(`Attached "${file.name}"`);
    };
    reader.readAsDataURL(file);
  };

  const toggleGroup = (gid: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(gid) ? prev.filter((x) => x !== gid) : [...prev, gid]
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (serviceStatus !== "RUNNING") {
      toast.error(`Service is ${serviceStatus}. Cannot send messages.`);
      return;
    }
    if (connectedSessions.length === 0) {
      toast.error("No connected WhatsApp device found. Pair a device first.");
      return;
    }
    if (recipients.length === 0) {
      toast.error(
        targetMode === "personal"
          ? "Enter at least one phone number."
          : "Select at least one WhatsApp group."
      );
      return;
    }
    if (recipients.length > 250) {
      toast.error("Maximum 250 recipients per broadcast batch.");
      return;
    }
    if (!messageText.trim() && !mediaBase64 && !mediaUrl && !useSavedBanner) {
      toast.error("Enter a message or attach media/banner.");
      return;
    }

    setSending(true);
    try {
      const endpoint = `/api/user/whatsapp/${serviceId}/send`;
      const payload = isBroadcast
        ? {
            action: "send-bulk",
            sessionId: selectedSessionId ? Number(selectedSessionId) : undefined,
            recipients,
            message: messageText.trim() || undefined,
            mediaUrl: mediaUrl.trim() || undefined,
            mediaBase64: mediaBase64 || undefined,
            mimeType: mimeType || undefined,
            filename: filename.trim() || undefined,
            useSavedBanner,
            simulateTyping,
            delayMs,
          }
        : {
            action: "send",
            sessionId: selectedSessionId ? Number(selectedSessionId) : undefined,
            to: recipients[0],
            message: messageText.trim() || undefined,
            mediaUrl: mediaUrl.trim() || undefined,
            mediaBase64: mediaBase64 || undefined,
            mimeType: mimeType || undefined,
            filename: filename.trim() || undefined,
            useSavedBanner,
            simulateTyping,
          };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Failed to send message");
      }

      toast.success(
        isBroadcast
          ? `Broadcast queued for ${recipients.length} recipients with ${delayMs / 1000}s anti-ban pacing!`
          : `Message sent to ${recipients[0]}!`
      );
      onSentSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to send message");
    } finally {
      setSending(false);
    }
  };

  const cardClass = cn(
    "rounded-2xl border p-4 sm:p-5 space-y-4",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
  );
  const inputClass = cn(
    "w-full rounded-xl px-4 py-3 text-sm border focus:outline-none focus:border-cyan-400 transition-colors",
    isDark
      ? "bg-black/40 border-white/10 text-white placeholder:text-zinc-500"
      : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400"
  );

  return (
    <form onSubmit={handleSend} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Target & Sender */}
      <div className="lg:col-span-5 space-y-4">
        <div className={cardClass}>
          <div className="flex items-center justify-between gap-2">
            <h3 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Users className="w-4 h-4 text-cyan-400" />
              <span>1. Target Recipients</span>
            </h3>
            <span className="text-[11px] font-mono text-cyan-400 font-bold">
              {recipients.length} selected
            </span>
          </div>

          {connectedSessions.length > 0 && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                Sender Device
              </label>
              <Select
                value={selectedSessionId}
                onChange={(val) => setSelectedSessionId(String(val))}
                options={connectedSessions.map((s) => ({
                  value: String(s.id),
                  label: `${s.label}${s.phone ? ` (+${s.phone})` : ""}`,
                }))}
                placeholder="Select connected device..."
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTargetMode("personal")}
              className={cn(
                "px-3 py-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
                targetMode === "personal"
                  ? "bg-cyan-400 text-slate-950 border-cyan-400"
                  : isDark
                    ? "bg-white/[0.03] border-white/[0.08] text-zinc-300"
                    : "bg-slate-50 border-slate-200 text-slate-700"
              )}
            >
              <User className="w-3.5 h-3.5" />
              <span>Personal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetMode("groups");
                if (!groups) onFetchGroups();
              }}
              className={cn(
                "px-3 py-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
                targetMode === "groups"
                  ? "bg-cyan-400 text-slate-950 border-cyan-400"
                  : isDark
                    ? "bg-white/[0.03] border-white/[0.08] text-zinc-300"
                    : "bg-slate-50 border-slate-200 text-slate-700"
              )}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Groups</span>
            </button>
          </div>

          {targetMode === "personal" ? (
            <div className="space-y-2">
              <textarea
                rows={5}
                value={personalInput}
                onChange={(e) => setPersonalInput(e.target.value)}
                placeholder={"Enter 1 or multiple numbers (newline or comma):\n081234567890\n628987654321"}
                className={cn(inputClass, "font-mono")}
              />
              <p className="text-[11px] text-zinc-400">
                1 number = instant single send. 2–250 numbers = Anti-Ban Broadcast Queue.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {(() => {
                const q = groupSearch.trim().toLowerCase();
                const filteredGroups = (groups || []).filter(
                  (g) => !q || g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)
                );
                const visibleIds = filteredGroups.map((g) => g.id);
                const allVisibleSelected =
                  visibleIds.length > 0 && visibleIds.every((id) => selectedGroupIds.includes(id));

                return (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={onFetchGroups}
                        disabled={loadingGroups}
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 cursor-pointer",
                          isDark
                            ? "border-white/10 bg-white/[0.04] text-cyan-400 hover:bg-white/[0.08]"
                            : "border-slate-200 bg-slate-50 text-cyan-700"
                        )}
                      >
                        <RefreshCw className={cn("w-3 h-3", loadingGroups && "animate-spin")} />
                        <span>{loadingGroups ? "Loading..." : "Refresh Groups"}</span>
                      </button>
                      {filteredGroups.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (allVisibleSelected) {
                              setSelectedGroupIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
                            } else {
                              setSelectedGroupIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
                            }
                          }}
                          className="text-[11px] font-bold text-cyan-400 hover:underline cursor-pointer"
                        >
                          {allVisibleSelected ? "Clear All" : "Select All"}
                        </button>
                      )}
                    </div>

                    {groups && groups.length > 0 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={groupSearch}
                          onChange={(e) => setGroupSearch(e.target.value)}
                          placeholder="Search group name or @g.us ID..."
                          className={cn(
                            "w-full rounded-xl pl-8 pr-8 py-2 text-xs border focus:outline-none focus:border-cyan-400 transition-colors",
                            isDark
                              ? "bg-black/40 border-white/10 text-white placeholder:text-zinc-500"
                              : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400"
                          )}
                        />
                        {groupSearch && (
                          <button
                            type="button"
                            onClick={() => setGroupSearch("")}
                            aria-label="Clear group search"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                      {!groups || groups.length === 0 ? (
                        <div className="py-6 text-center text-xs text-zinc-400 border border-dashed border-white/10 rounded-xl">
                          {loadingGroups ? "Fetching joined groups..." : "No joined groups loaded yet."}
                        </div>
                      ) : filteredGroups.length === 0 ? (
                        <div className="py-6 text-center text-xs text-zinc-400 border border-dashed border-white/10 rounded-xl">
                          No groups match &quot;{groupSearch.trim()}&quot;.
                        </div>
                      ) : (
                        filteredGroups.map((g) => {
                          const checked = selectedGroupIds.includes(g.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => toggleGroup(g.id)}
                              className={cn(
                                "w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors",
                                checked
                                  ? "border-cyan-400 bg-cyan-500/10"
                                  : isDark
                                    ? "border-white/[0.06] bg-[#0a0a0c] hover:border-white/15"
                                    : "border-slate-200 bg-slate-50"
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <WaGroupAvatar group={g} />
                                <div className="min-w-0">
                                  <div className={cn("text-xs font-semibold truncate", isDark ? "text-white" : "text-slate-900")}>
                                    {g.name}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400 truncate">
                                    <span className="truncate">{g.id}</span>
                                    {typeof g.participantCount === "number" && g.participantCount > 0 && (
                                      <span className="shrink-0 text-cyan-400">
                                        • {g.participantCount} members
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              {checked && <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>

        {/* Anti-Ban Tuning Card */}
        <div className={cardClass}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
              Anti-Ban Tuning
            </h3>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className={cn("text-xs font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                Simulate &quot;typing...&quot; presence
              </div>
              <div className="text-[11px] text-zinc-400">
                Natural typing indicator before each message.
              </div>
            </div>
            <AdminCheckbox
              checked={simulateTyping}
              onChange={(checked) => setSimulateTyping(checked)}
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Broadcast Delay Jitter
            </label>
            <Select
              value={delayMs}
              onChange={(val) => setDelayMs(Number(val))}
              options={[
                { value: 1500, label: "1.5s (Fast)" },
                { value: 2500, label: "2.5s (Recommended)" },
                { value: 4000, label: "4.0s (Safe)" },
                { value: 7000, label: "7.0s (Ultra-Safe)" },
              ]}
            />
          </div>

          <div className="text-[11px] font-mono text-zinc-400 flex items-center justify-between pt-2 border-t border-white/[0.06]">
            <span>Remaining Today Quota</span>
            <span className="text-cyan-400 font-bold">
              {remainingQuota.toLocaleString("id-ID")} / {dailySendLimit.toLocaleString("id-ID")}
            </span>
          </div>
        </div>
      </div>

      {/* Right: Message Composer */}
      <div className="lg:col-span-7 space-y-4">
        <div className={cardClass}>
          <h3 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <MessageSquare className="w-4 h-4 text-cyan-400" />
            <span>2. Compose Message &amp; Media</span>
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: "TEXT", label: "Text", Icon: MessageSquare },
                { id: "IMAGE", label: "Photo", Icon: ImageIcon },
                { id: "VIDEO", label: "Video", Icon: Video },
                { id: "DOCUMENT", label: "Document", Icon: FileText },
              ] as const
            ).map(({ id: k, label, Icon }) => (
              <button
                key={k}
                type="button"
                onClick={() => setMsgKind(k)}
                className={cn(
                  "px-3 py-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
                  msgKind === k
                    ? "bg-cyan-400 text-slate-950 border-cyan-400"
                    : isDark
                      ? "bg-white/[0.03] border-white/[0.08] text-zinc-300"
                      : "bg-slate-50 border-slate-200 text-slate-700"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {hasSavedBanner && (
            <div
              onClick={() => {
                const next = !useSavedBanner;
                setUseSavedBanner(next);
                if (next) {
                  setMediaBase64("");
                  setMediaUrl("");
                }
              }}
              className={cn(
                "flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors",
                useSavedBanner
                  ? "border-cyan-400/50 bg-cyan-500/10"
                  : isDark
                    ? "border-white/[0.06] bg-[#0a0a0c]"
                    : "border-slate-200 bg-slate-50"
              )}
            >
              <div>
                <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Attach Saved OTP Banner
                </div>
                <div className="text-[11px] text-zinc-400">
                  Include your saved Branded OTP Studio banner with this message.
                </div>
              </div>
              <div onClick={(e) => e.stopPropagation()}>
                <AdminCheckbox
                  checked={useSavedBanner}
                  onChange={(checked) => {
                    setUseSavedBanner(checked);
                    if (checked) {
                      setMediaBase64("");
                      setMediaUrl("");
                    }
                  }}
                />
              </div>
            </div>
          )}

          {msgKind !== "TEXT" && !useSavedBanner && (
            <div className="space-y-3 p-3.5 rounded-xl border border-dashed border-cyan-500/30 bg-cyan-500/[0.03]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/25 inline-flex items-center gap-1.5 cursor-pointer">
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>
                    Upload {msgKind === "IMAGE" ? "Photo" : msgKind === "VIDEO" ? "Video (MP4)" : "Document (PDF/DOC)"}
                  </span>
                  <input
                    type="file"
                    accept={
                      msgKind === "IMAGE"
                        ? "image/*"
                        : msgKind === "VIDEO"
                          ? "video/mp4,video/webm"
                          : ".pdf,.doc,.docx,.xls,.xlsx,.zip,.txt,.csv"
                    }
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                {mediaBase64 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMediaBase64("");
                      setFilename("");
                      setMimeType("");
                    }}
                    className="text-xs text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Remove ({filename})</span>
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                  Or Media HTTPS URL
                </label>
                <input
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => {
                    setMediaUrl(e.target.value);
                    if (e.target.value) setMediaBase64("");
                  }}
                  placeholder="https://example.com/promo.mp4 or https://example.com/invoice.pdf"
                  className={inputClass}
                />
              </div>

              {msgKind === "DOCUMENT" && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                    Document Filename
                  </label>
                  <input
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    placeholder="invoice-2026.pdf"
                    className={inputClass}
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              {msgKind === "TEXT" ? "Message Text" : "Caption / Message"}
            </label>
            <textarea
              rows={6}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Write your message or media caption..."
              className={inputClass}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <span className="text-[11px] text-zinc-400">
              {isBroadcast
                ? `Mode: Broadcast Queue (${recipients.length} targets, ${delayMs / 1000}s delay)`
                : recipients.length === 1
                  ? `Mode: Instant Send → ${recipients[0]}`
                  : "Select recipients on the left"}
            </span>
            <button
              type="submit"
              disabled={sending || recipients.length === 0 || connectedSessions.length === 0}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>
                {sending
                  ? "Sending..."
                  : isBroadcast
                    ? `Broadcast to ${recipients.length} Targets`
                    : "Send Message"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
