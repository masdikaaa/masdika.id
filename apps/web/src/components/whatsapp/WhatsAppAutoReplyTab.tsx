"use client";

import { useState } from "react";
import {
  Bot,
  Plus,
  Trash2,
  Save,
  ShieldAlert,
  Loader2,
  Sparkles,
  BookOpen,
  ShoppingBag,
  MessageSquareText,
  FileUp,
  Send,
  KeyRound,
  Cpu,
  CheckCircle2,
  Wand2,
  Users,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Select } from "@/components/ui/Select";
import { AdminCheckbox } from "@/components/ui/AdminCheckbox";
import { WaGroupAvatar, type WaGroupItem } from "@/components/whatsapp/WaGroupAvatar";
import type { WaGroupReplyConfig, WaGroupTriggerMode } from "@/lib/whatsapp-ai";

export interface AutoReplyRule {
  id: string;
  keyword: string;
  matchType: "EXACT" | "CONTAINS" | "STARTS_WITH" | "ALL";
  replyText: string;
  enabled: boolean;
}

export interface WaQaPair {
  id: string;
  question: string;
  answer: string;
  enabled: boolean;
}

export interface WaProductItem {
  id: string;
  name: string;
  price: string;
  stock: string;
  buyUrl?: string;
  imageUrl?: string;
  description: string;
  enabled: boolean;
}

export interface WaRagChunk {
  id: string;
  title: string;
  content: string;
  source?: string;
  enabled: boolean;
}

export interface WaKnowledgeBase {
  qaPairs: WaQaPair[];
  products: WaProductItem[];
  ragChunks: WaRagChunk[];
  groupConfig?: WaGroupReplyConfig;
}

export interface AvailableAiModel {
  modelId: string;
  name: string;
  provider: string;
}

interface WhatsAppAutoReplyTabProps {
  serviceId: number;
  isDark: boolean;
  initialEnabled: boolean;
  initialCooldown: number;
  initialRulesRaw?: string | null;
  initialAiEnabled?: boolean;
  initialAiProvider?: string | null;
  initialAiBaseUrl?: string | null;
  initialHasAiApiKey?: boolean;
  initialAiApiKeyMasked?: string | null;
  initialAiModel?: string | null;
  initialAiSystemPrompt?: string | null;
  initialAiTemperature?: number | null;
  initialAiMaxTokens?: number | null;
  initialAiKnowledge?: WaKnowledgeBase | null;
  availableAiModels?: AvailableAiModel[];
  groups?: WaGroupItem[] | null;
  loadingGroups?: boolean;
  onFetchGroups?: () => void;
  hasConnectedSession?: boolean;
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

function chunkDocumentText(title: string, text: string, source: string): WaRagChunk[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const maxLen = 1500;
  if (clean.length <= maxLen) {
    return [{ id: `rag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title, content: clean, source, enabled: true }];
  }
  const chunks: WaRagChunk[] = [];
  let cursor = 0;
  let part = 1;
  while (cursor < clean.length && chunks.length < 25) {
    let end = Math.min(clean.length, cursor + maxLen);
    if (end < clean.length) {
      const nl = clean.lastIndexOf("\n", end);
      if (nl > cursor + 400) end = nl;
    }
    const slice = clean.slice(cursor, end).trim();
    if (slice) {
      chunks.push({
        id: `rag-${Date.now()}-${part}-${Math.random().toString(36).slice(2, 5)}`,
        title: `${title} (Part ${part})`,
        content: slice,
        source,
        enabled: true,
      });
      part++;
    }
    cursor = end;
  }
  return chunks;
}

export function WhatsAppAutoReplyTab({
  serviceId,
  isDark,
  initialEnabled,
  initialCooldown,
  initialRulesRaw,
  initialAiEnabled = false,
  initialAiProvider = "CUSTOM_OPENAI",
  initialAiBaseUrl = "",
  initialHasAiApiKey = false,
  initialAiApiKeyMasked = null,
  initialAiModel = "gpt-4o-mini",
  initialAiSystemPrompt = "",
  initialAiTemperature = 0.4,
  initialAiMaxTokens = 500,
  initialAiKnowledge,
  availableAiModels = [],
  groups = null,
  loadingGroups = false,
  onFetchGroups,
  hasConnectedSession = false,
  onSaved,
}: WhatsAppAutoReplyTabProps) {
  const [subTab, setSubTab] = useState<"rules" | "ai" | "knowledge" | "groups">("rules");

  // Keyword Auto-Reply State
  const [enabled, setEnabled] = useState(initialEnabled);
  const [cooldown, setCooldown] = useState(Math.max(0, initialCooldown ?? 3));
  const [rules, setRules] = useState<AutoReplyRule[]>(() => parseRules(initialRulesRaw));

  // AI Auto-Reply State
  const [aiEnabled, setAiEnabled] = useState(Boolean(initialAiEnabled));
  const [aiProvider, setAiProvider] = useState<string>(initialAiProvider || "CUSTOM_OPENAI");
  const [aiBaseUrl, setAiBaseUrl] = useState<string>(initialAiBaseUrl || "");
  const [aiApiKeyInput, setAiApiKeyInput] = useState<string>("");
  const [clearAiApiKey, setClearAiApiKey] = useState<boolean>(false);
  const [aiModel, setAiModel] = useState<string>(initialAiModel || "gpt-4o-mini");
  const [aiSystemPrompt, setAiSystemPrompt] = useState<string>(initialAiSystemPrompt || "");
  const [aiTemperature, setAiTemperature] = useState<number>(
    typeof initialAiTemperature === "number" ? initialAiTemperature : 0.4
  );
  const [aiMaxTokens, setAiMaxTokens] = useState<number>(
    typeof initialAiMaxTokens === "number" ? initialAiMaxTokens : 500
  );

  // Knowledge Base / Training State
  const [kb, setKb] = useState<WaKnowledgeBase>(() => ({
    qaPairs: initialAiKnowledge?.qaPairs || [],
    products: initialAiKnowledge?.products || [],
    ragChunks: initialAiKnowledge?.ragChunks || [],
  }));
  const [kbSection, setKbSection] = useState<"products" | "qa" | "rag">("products");

  // Group Access & Mention/Reply Whitelist State
  const [groupConfig, setGroupConfig] = useState<WaGroupReplyConfig>(() => ({
    enabled: Boolean(initialAiKnowledge?.groupConfig?.enabled),
    triggerMode: initialAiKnowledge?.groupConfig?.triggerMode || "MENTION_OR_REPLY",
    allowedGroupIds: initialAiKnowledge?.groupConfig?.allowedGroupIds || [],
    allowedGroupNames: initialAiKnowledge?.groupConfig?.allowedGroupNames || {},
  }));
  const [groupSearch, setGroupSearch] = useState("");
  const [manualGroupId, setManualGroupId] = useState("");

  // Simulator State
  const [simInput, setSimInput] = useState("");
  const [simHistory, setSimHistory] = useState<Array<{ role: "user" | "assistant"; content: string; mediaUrl?: string | null; meta?: string }>>([]);
  const [simLoading, setSimLoading] = useState(false);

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
    if (!enabled) setEnabled(true);
  };

  const updateRule = (id: string, patch: Partial<AutoReplyRule>) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRule = (id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
  };

  const addProduct = () => {
    setKb((prev) => ({
      ...prev,
      products: [
        ...prev.products,
        { id: `prod-${Date.now()}`, name: "", price: "", stock: "Available", buyUrl: "", imageUrl: "", description: "", enabled: true },
      ],
    }));
  };

  const addQaPair = () => {
    setKb((prev) => ({
      ...prev,
      qaPairs: [...prev.qaPairs, { id: `qa-${Date.now()}`, question: "", answer: "", enabled: true }],
    }));
  };

  const addRagChunk = () => {
    setKb((prev) => ({
      ...prev,
      ragChunks: [...prev.ragChunks, { id: `rag-${Date.now()}`, title: "", content: "", source: "Manual", enabled: true }],
    }));
  };

  const handleUploadRagFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 512 * 1024) {
      toast.error("Knowledge file max size is 512 KB.");
      return;
    }
    try {
      const text = await file.text();
      const baseTitle = file.name.replace(/\.[^.]+$/, "");
      const newChunks = chunkDocumentText(baseTitle, text, file.name);
      if (newChunks.length === 0) {
        toast.error("File is empty or unreadable.");
        return;
      }
      setKb((prev) => ({
        ...prev,
        ragChunks: [...prev.ragChunks, ...newChunks].slice(0, 100),
      }));
      toast.success(`Imported ${newChunks.length} RAG chunk(s) from "${file.name}"`);
    } catch {
      toast.error("Failed to read knowledge file.");
    }
  };

  const applyPresetTemplate = (preset: "isp" | "shop" | "saas" | "general") => {
    const presets = {
      isp: {
        label: "ISP / WiFi Support CS",
        prompt:
          "Kamu adalah Customer Service & Technical Support ISP (Internet/WiFi) yang ramah dan solutif. Bantu pelanggan cek paket internet, panduan troubleshooting dasar (restart ONT/router, cek kabel fiber/LOS merah), info tagihan, dan eskalasi gangguan ke teknisi lapangan dengan meminta Nama, ID Pelanggan, & Alamat.",
        products: [
          {
            id: "prod-isp-1",
            name: "Paket Fiber Home 50 Mbps",
            price: "Rp 250.000 / bulan",
            stock: "Coverage Ready",
            buyUrl: "https://isp.example.com/daftar",
            imageUrl: "",
            description: "Unlimited FUP, Gratis Instalasi, Router WiFi Dual-Band.",
            enabled: true,
          },
        ],
        qaPairs: [
          {
            id: "qa-isp-1",
            question: "Lampu LOS modem merah / internet mati total, bagaimana solusinya?",
            answer:
              "Jika lampu LOS berkedip merah, kemungkinan ada gangguan kabel fiber optik. Silakan cek kabel patchcord di belakang router, lalu kirimkan ID Pelanggan & foto modem agar kami jadwalkan teknisi.",
            enabled: true,
          },
        ],
        ragChunks: [
          {
            id: "rag-isp-1",
            title: "Prosedur Pembayaran & Isolir",
            content:
              "Tagihan jatuh tempo setiap tanggal 20. Pembayaran via QRIS/VA otomatis membuka isolir dalam 1-3 menit.",
            source: "ISP SOP",
            enabled: true,
          },
        ],
      },
      shop: {
        label: "Online Shop CS",
        prompt:
          "Kamu adalah asisten Customer Service toko online yang ramah, cepat tanggap, dan informatif. Jelaskan harga, stok, dan link pembelian sesuai Katalog, lalu arahkan pembeli konfirmasi order dengan menyebutkan nama produk + jumlah.",
        products: [
          {
            id: "prod-shop-1",
            name: "Keyboard Mechanical PC RGB",
            price: "Rp 350.000",
            stock: "Ready 12 pcs",
            buyUrl: "https://shop.masdika.id/keyboard-mechanical",
            imageUrl: "",
            description: "Hot-swappable Blue/Red Switch, Type-C, Garansi 1 Tahun.",
            enabled: true,
          },
        ],
        qaPairs: [
          {
            id: "qa-shop-1",
            question: "Metode pembayaran apa saja yang tersedia?",
            answer: "Kami menerima QRIS, Virtual Account (BCA, Mandiri, BNI, BRI), dan E-Wallet.",
            enabled: true,
          },
        ],
        ragChunks: [
          {
            id: "rag-shop-1",
            title: "Jam Operasional & Pengiriman",
            content: "Operasional CS aktif 08:00 - 22:00 WIB. Pesanan diproses dalam 1-5 menit setelah pembayaran terkonfirmasi.",
            source: "Shop SOP",
            enabled: true,
          },
        ],
      },
      saas: {
        label: "SaaS / Cloud Tech Support",
        prompt:
          "Kamu adalah Technical Support Engineer untuk layanan Cloud & SaaS. Bantu pengguna memahami paket layanan, cara integrasi API, status server, dan minta email akun / ID layanan jika perlu eskalasi ke tim engineer.",
        products: [
          {
            id: "prod-saas-1",
            name: "Cloud Pro Plan",
            price: "Rp 99.000 / bulan",
            stock: "Instant Provisioning",
            buyUrl: "https://app.example.com/pricing",
            imageUrl: "",
            description: "99.9% SLA Uptime, Priority Support, Full REST API Access.",
            enabled: true,
          },
        ],
        qaPairs: [
          {
            id: "qa-saas-1",
            question: "Bagaimana cara reset API Key atau password?",
            answer: "Silakan masuk ke Dashboard -> Settings -> Security / API Keys untuk membuat ulang token baru secara instan.",
            enabled: true,
          },
        ],
        ragChunks: [
          {
            id: "rag-saas-1",
            title: "SLA & Escalation Policy",
            content: "Tiket prioritas ditangani maksimal 15 menit. Sertakan screenshot error dan ID akun saat melapor.",
            source: "Tech SOP",
            enabled: true,
          },
        ],
      },
      general: {
        label: "General / Booking CS",
        prompt:
          "Kamu adalah asisten resepsionis & Customer Service yang sopan, jelas, dan membantu menjawab informasi layanan, jadwal operasional, lokasi, serta reservasi/janji temu.",
        products: [
          {
            id: "prod-gen-1",
            name: "Konsultasi & Reservasi Reguler",
            price: "Gratis / Sesuai Layanan",
            stock: "Tersedia Hari Ini",
            buyUrl: "https://example.com/booking",
            imageUrl: "",
            description: "Jadwal Senin - Sabtu pukul 09:00 - 17:00 WIB.",
            enabled: true,
          },
        ],
        qaPairs: [
          {
            id: "qa-gen-1",
            question: "Bagaimana cara membuat janji temu / booking?",
            answer: "Sebutkan Nama Lengkap, Layanan yang dipilih, serta Tanggal & Jam yang diinginkan.",
            enabled: true,
          },
        ],
        ragChunks: [
          {
            id: "rag-gen-1",
            title: "Lokasi & Jam Operasional",
            content: "Buka Senin - Sabtu 09:00 - 17:00 WIB. Hari Minggu & libur nasional tutup.",
            source: "Info Umum",
            enabled: true,
          },
        ],
      },
    }[preset];

    setAiSystemPrompt(presets.prompt);
    setKb((prev) => ({
      products: prev.products.length > 0 ? prev.products : presets.products,
      qaPairs: prev.qaPairs.length > 0 ? prev.qaPairs : presets.qaPairs,
      ragChunks: prev.ragChunks.length > 0 ? prev.ragChunks : presets.ragChunks,
    }));
    toast.success(`${presets.label} preset loaded! Customize and click Save.`);
  };

  const handleSave = async () => {
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      if (r.matchType !== "ALL" && !r.keyword.trim()) {
        setSubTab("rules");
        toast.error(`Keyword Rule #${i + 1}: keyword cannot be empty.`);
        return;
      }
      if (!r.replyText.trim()) {
        setSubTab("rules");
        toast.error(`Keyword Rule #${i + 1}: auto-reply message cannot be empty. Fill it in or delete the rule.`);
        return;
      }
    }
    for (let i = 0; i < kb.products.length; i++) {
      if (!kb.products[i].name.trim()) {
        setSubTab("knowledge");
        setKbSection("products");
        toast.error(`Catalog item #${i + 1}: name cannot be empty.`);
        return;
      }
    }
    for (let i = 0; i < kb.qaPairs.length; i++) {
      if (!kb.qaPairs[i].question.trim() || !kb.qaPairs[i].answer.trim()) {
        setSubTab("knowledge");
        setKbSection("qa");
        toast.error(`Q&A #${i + 1}: both question and answer are required.`);
        return;
      }
    }
    for (let i = 0; i < kb.ragChunks.length; i++) {
      if (!kb.ragChunks[i].content.trim()) {
        setSubTab("knowledge");
        setKbSection("rag");
        toast.error(`RAG snippet #${i + 1}: content cannot be empty.`);
        return;
      }
    }
    if (groupConfig.enabled && groupConfig.allowedGroupIds.length === 0) {
      setSubTab("groups");
      toast.error("Select at least one WhatsApp group when Group Access is enabled.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${serviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoReplyEnabled: enabled,
          autoReplyCooldown: cooldown,
          autoReplyRules: rules,
          aiAutoReplyEnabled: aiEnabled,
          aiProvider,
          aiBaseUrl,
          ...(aiApiKeyInput.trim() ? { aiApiKey: aiApiKeyInput.trim() } : {}),
          ...(clearAiApiKey ? { clearAiApiKey: true } : {}),
          aiModel,
          aiSystemPrompt,
          aiTemperature,
          aiMaxTokens,
          aiKnowledge: {
            ...kb,
            groupConfig,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to save Auto-Reply & AI settings");
      setAiApiKeyInput("");
      setClearAiApiKey(false);
      toast.success("Auto-Reply & AI Bot settings saved!");
      onSaved();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save Auto-Reply & AI settings");
    } finally {
      setSaving(false);
    }
  };

  const handleSimulateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = simInput.trim();
    if (!msg) return;
    setSimInput("");
    setSimHistory((prev) => [...prev, { role: "user", content: msg }]);
    setSimLoading(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${serviceId}/ai-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: msg,
          aiProvider,
          aiBaseUrl,
          ...(aiApiKeyInput.trim() ? { aiApiKey: aiApiKeyInput.trim() } : {}),
          aiModel,
          aiSystemPrompt,
          aiTemperature,
          aiMaxTokens,
          aiKnowledge: kb,
          history: simHistory.slice(-6).map((h) => ({ role: h.role, content: h.content })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "AI test failed");
      setSimHistory((prev) => [
        ...prev,
        {
          role: "assistant",
          content: json.replyText,
          mediaUrl: json.mediaUrl || null,
          meta: `${json.provider} • ${json.model} • ${json.retrievedCount} KB matched${json.mediaUrl ? " • Photo attached" : ""}`,
        },
      ]);
    } catch (err: any) {
      toast.error(err?.message || "Failed to test AI reply");
    } finally {
      setSimLoading(false);
    }
  };

  const cardClass = cn(
    "rounded-2xl border p-4 sm:p-6 space-y-5",
    isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
  );
  const inputClass = cn(
    "w-full rounded-xl px-4 py-3 text-sm border focus:outline-none focus:border-cyan-400 transition-colors",
    isDark
      ? "bg-black/40 border-white/10 text-white placeholder:text-zinc-500"
      : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400"
  );

  const totalKbCount = kb.products.length + kb.qaPairs.length + kb.ragChunks.length;

  return (
    <div className="space-y-5">
      {/* Top Overview & Global Cooldown Bar */}
      <div className={cardClass}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                Smart Auto-Reply &amp; AI Customer Bot
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                Two-layer reply engine: <strong>1) Keyword Rules</strong> handle exact/instant replies for free, and{" "}
                <strong>2) AI Bot + Knowledge Base (RAG)</strong> answers natural customer questions using your own LLM API (9Router, Gemini, OpenAI, Claude, or Masdika AI).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
            <div
              onClick={() => setEnabled(!enabled)}
              className={cn(
                "px-2.5 sm:px-3.5 py-2 rounded-xl border flex items-center justify-center sm:justify-start gap-2 min-w-0 cursor-pointer select-none transition-colors",
                enabled
                  ? "border-cyan-400/50 bg-cyan-500/10"
                  : isDark
                    ? "border-white/[0.08] bg-[#0a0a0c] hover:border-white/20"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300"
              )}
            >
              <div onClick={(e) => e.stopPropagation()} className="flex items-center min-w-0">
                <AdminCheckbox
                  checked={enabled}
                  onChange={setEnabled}
                  label={
                    <span className={cn("font-bold text-[11px] sm:text-xs whitespace-nowrap", enabled ? (isDark ? "text-cyan-400" : "text-cyan-700") : "text-zinc-400")}>
                      Keyword Rules {enabled ? "ON" : "OFF"}
                    </span>
                  }
                />
              </div>
            </div>

            <div
              onClick={() => setAiEnabled(!aiEnabled)}
              className={cn(
                "px-2.5 sm:px-3.5 py-2 rounded-xl border flex items-center justify-center sm:justify-start gap-2 min-w-0 cursor-pointer select-none transition-colors",
                aiEnabled
                  ? "border-cyan-400/50 bg-cyan-500/10"
                  : isDark
                    ? "border-white/[0.08] bg-[#0a0a0c] hover:border-white/20"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300"
              )}
            >
              <div onClick={(e) => e.stopPropagation()} className="flex items-center min-w-0">
                <AdminCheckbox
                  checked={aiEnabled}
                  onChange={setAiEnabled}
                  label={
                    <span className={cn("font-bold text-[11px] sm:text-xs whitespace-nowrap", aiEnabled ? (isDark ? "text-cyan-400" : "text-cyan-700") : "text-zinc-400")}>
                      AI Bot {aiEnabled ? "ON" : "OFF"}
                    </span>
                  }
                />
              </div>
            </div>
          </div>
        </div>

        {/* Sub-Navigation + Cooldown */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div
            className={cn(
              "grid grid-cols-2 sm:inline-flex sm:items-center gap-1 p-1 rounded-xl border w-full lg:w-auto",
              isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200"
            )}
          >
            {[
              { id: "rules", label: `1. Keyword Rules (${rules.length})`, Icon: MessageSquareText },
              { id: "ai", label: "2. AI Engine & API", Icon: Cpu },
              { id: "knowledge", label: `3. Training & RAG (${totalKbCount})`, Icon: BookOpen },
              {
                id: "groups",
                label: `4. Group Access (${groupConfig.enabled ? groupConfig.allowedGroupIds.length : "OFF"})`,
                Icon: Users,
              },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSubTab(id as any);
                  if (id === "groups" && !groups && hasConnectedSession && onFetchGroups) {
                    onFetchGroups();
                  }
                }}
                className={cn(
                  "px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer transition-all",
                  subTab === id
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : isDark
                      ? "text-zinc-400 hover:text-white hover:bg-white/5"
                      : "text-slate-600 hover:text-slate-900"
                )}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          <div className="w-full lg:w-64 shrink-0">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
              Per-Sender Cooldown (Anti-Loop)
            </label>
            <Select
              value={cooldown}
              onChange={(val) => setCooldown(Number(val))}
              options={[
                { value: 0, label: "0 seconds - Instant (Every Chat)" },
                { value: 3, label: "3 seconds - Fast & Safe (Recommended)" },
                { value: 15, label: "15 seconds" },
                { value: 30, label: "30 seconds" },
                { value: 60, label: "60 seconds" },
                { value: 180, label: "3 minutes" },
                { value: 300, label: "5 minutes" },
              ]}
            />
          </div>
        </div>

        {/* SUB-TAB 1: KEYWORD RULES */}
        {subTab === "rules" && (
          <div className="space-y-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-zinc-400">
                Best for instant fixed responses (greetings, price list menu, or fallback when AI is off). Checked top-to-bottom.
              </p>
              <button
                type="button"
                onClick={addRule}
                className="px-3.5 py-2 rounded-xl text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Keyword Rule</span>
              </button>
            </div>

            {rules.length === 0 ? (
              <div
                className={cn(
                  "p-6 rounded-xl border border-dashed flex flex-col items-center justify-center text-center gap-2",
                  isDark ? "border-white/15 bg-white/[0.02]" : "border-slate-300 bg-slate-50"
                )}
              >
                <MessageSquareText className="w-6 h-6 text-cyan-400" />
                <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                  No Keyword Rules Configured Yet
                </div>
                <p className={cn("text-xs max-w-md", isDark ? "text-zinc-300" : "text-slate-600")}>
                  Add instant keyword rules (e.g. &quot;harga&quot;, &quot;alamat&quot;) for zero-cost replies, or use <strong>2. AI Engine &amp; API</strong> for smart AI answers.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {rules.map((rule, idx) => (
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
                        <AdminCheckbox
                          checked={rule.enabled}
                          onChange={(checked) => updateRule(rule.id, { enabled: checked })}
                          label="Active"
                        />
                        <button
                          type="button"
                          onClick={() => removeRule(rule.id)}
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          title="Delete rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-4">
                        <Select
                          value={rule.matchType}
                          onChange={(val) =>
                            updateRule(rule.id, {
                              matchType: val as AutoReplyRule["matchType"],
                            })
                          }
                          options={[
                            { value: "CONTAINS", label: "Contains Keyword" },
                            { value: "EXACT", label: "Exact Match" },
                            { value: "STARTS_WITH", label: "Starts With" },
                            { value: "ALL", label: "All Messages (Fallback)" },
                          ]}
                        />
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
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: AI ENGINE & PROVIDER */}
        {subTab === "ai" && (
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  AI Provider / API Format
                </label>
                <Select
                  value={aiProvider}
                  onChange={(val) => {
                    const p = String(val);
                    setAiProvider(p);
                    if (p === "GEMINI" && (!aiModel || aiModel.includes("gpt"))) setAiModel("gemini-2.0-flash");
                    if (p === "ANTHROPIC" && (!aiModel || aiModel.includes("gpt"))) setAiModel("claude-3-5-haiku-latest");
                    if (p === "MASDIKA_AI" && availableAiModels[0]) setAiModel(availableAiModels[0].modelId);
                  }}
                  options={[
                    { value: "CUSTOM_OPENAI", label: "OpenAI-Compatible (9Router, OpenAI, Groq, DeepSeek)" },
                    { value: "GEMINI", label: "Google Gemini API" },
                    { value: "ANTHROPIC", label: "Anthropic Claude API" },
                    { value: "MASDIKA_AI", label: "Masdika AI Gateway (Uses AI Balance)" },
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Model Name (Comma-separated for Auto-Fallback)
                </label>
                {aiProvider === "MASDIKA_AI" && availableAiModels.length > 0 ? (
                  <Select
                    value={aiModel}
                    onChange={(val) => setAiModel(String(val))}
                    options={availableAiModels.map((m) => ({
                      value: m.modelId,
                      label: `${m.name} (${m.provider})`,
                    }))}
                  />
                ) : (
                  <input
                    type="text"
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                    placeholder={
                      aiProvider === "GEMINI"
                        ? "e.g. gemini-2.0-flash, gemini-1.5-flash"
                        : aiProvider === "ANTHROPIC"
                          ? "e.g. claude-3-5-haiku-latest"
                          : "e.g. cx/gpt-6-luna, gemini/gemini-3-flash-preview, gpt-4o-mini"
                    }
                    className={inputClass}
                  />
                )}
              </div>
            </div>

            {aiProvider === "CUSTOM_OPENAI" && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    API Base URL (OpenAI-Compatible)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "9Router", url: "https://api.9router.com/v1" },
                      { label: "OpenAI", url: "https://api.openai.com/v1" },
                      { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
                      { label: "Groq", url: "https://api.groq.com/openai/v1" },
                      { label: "DeepSeek", url: "https://api.deepseek.com/v1" },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setAiBaseUrl(preset.url)}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="url"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder="https://api.9router.com/v1"
                  className={inputClass}
                />
              </div>
            )}

            {aiProvider !== "MASDIKA_AI" && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
                    <span>API Secret Key (Encrypted at Rest)</span>
                  </label>
                  {initialHasAiApiKey && !clearAiApiKey && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-cyan-400 font-mono">Saved: {initialAiApiKeyMasked}</span>
                      <button
                        type="button"
                        onClick={() => setClearAiApiKey(true)}
                        className="text-rose-400 hover:underline cursor-pointer"
                      >
                        Remove Key
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="password"
                  value={aiApiKeyInput}
                  onChange={(e) => {
                    setAiApiKeyInput(e.target.value);
                    setClearAiApiKey(false);
                  }}
                  placeholder={
                    initialHasAiApiKey && !clearAiApiKey
                      ? "Leave blank to keep existing saved API key..."
                      : "Paste your API key (sk-..., AIza..., etc.)"
                  }
                  className={inputClass}
                />
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  System Persona &amp; Bot Role Instructions
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: "isp", label: "ISP / WiFi CS" },
                    { id: "shop", label: "Online Shop" },
                    { id: "saas", label: "SaaS / Tech CS" },
                    { id: "general", label: "General / Booking" },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPresetTemplate(p.id as any)}
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wand2 className="w-2.5 h-2.5" />
                      <span>{p.label}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setAiSystemPrompt("");
                      toast.info("Switched to General Contextual AI mode. Click Save to apply.");
                    }}
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-zinc-500/30 bg-zinc-500/10 text-zinc-300 hover:bg-zinc-500/20 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>General AI (Clear Persona)</span>
                  </button>
                </div>
              </div>
              <textarea
                rows={4}
                value={aiSystemPrompt}
                onChange={(e) => setAiSystemPrompt(e.target.value)}
                placeholder="Optional: Leave empty for a General Contextual AI that answers any question naturally, or enter custom instructions (e.g. Kamu adalah CS ISP / Toko / Klinik...)"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Creativity (Temperature)
                </label>
                <Select
                  value={aiTemperature}
                  onChange={(val) => setAiTemperature(Number(val))}
                  options={[
                    { value: 0.2, label: "0.2 - Strictly Factual (Recommended for Shop)" },
                    { value: 0.4, label: "0.4 - Balanced & Polite" },
                    { value: 0.7, label: "0.7 - Conversational" },
                  ]}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Max Reply Length (Tokens)
                </label>
                <Select
                  value={aiMaxTokens}
                  onChange={(val) => setAiMaxTokens(Number(val))}
                  options={[
                    { value: 250, label: "250 tokens (Short WhatsApp reply)" },
                    { value: 500, label: "500 tokens (Recommended)" },
                    { value: 1000, label: "1000 tokens (Detailed explanation)" },
                  ]}
                />
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: TRAINING & KNOWLEDGE BASE (RAG) */}
        {subTab === "knowledge" && (
          <div className="space-y-4 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                {[
                  { id: "products", label: `Services & Catalog (${kb.products.length})`, Icon: ShoppingBag, span: "" },
                  { id: "qa", label: `FAQ / Q&A (${kb.qaPairs.length})`, Icon: MessageSquareText, span: "" },
                  { id: "rag", label: `RAG Docs & SOPs (${kb.ragChunks.length})`, Icon: BookOpen, span: "col-span-2 sm:col-span-1" },
                ].map(({ id, label, Icon, span }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setKbSection(id as any)}
                    className={cn(
                      "px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap",
                      span,
                      kbSection === id
                        ? "bg-cyan-500/15 border-cyan-400 text-cyan-400"
                        : isDark
                          ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-white"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                    )}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => applyPresetTemplate("isp")}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                <span>Load Preset Example</span>
              </button>
            </div>

            {/* SERVICES & CATALOG */}
            {kbSection === "products" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-zinc-400">
                    Add packages, services, or products (ISP plans, clinic services, or store items) with optional links &amp; external photos.
                  </p>
                  <button
                    type="button"
                    onClick={addProduct}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Item</span>
                  </button>
                </div>

                {kb.products.length === 0 ? (
                  <div
                    className={cn(
                      "p-6 rounded-xl border border-dashed flex flex-col items-center justify-center text-center gap-2",
                      isDark ? "border-white/15 bg-white/[0.02]" : "border-slate-300 bg-slate-50"
                    )}
                  >
                    <ShoppingBag className="w-6 h-6 text-cyan-400" />
                    <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                      No Products Added Yet
                    </div>
                    <p className={cn("text-xs max-w-md", isDark ? "text-zinc-300" : "text-slate-600")}>
                      Add your products, prices, buy links, and external photo URLs so AI automatically replies with details &amp; product images.
                    </p>
                  </div>
                ) : (
                  kb.products.map((prod) => (
                    <div
                      key={prod.id}
                      className={cn(
                        "p-3.5 rounded-xl border space-y-2.5",
                        isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <AdminCheckbox
                          checked={prod.enabled}
                          onChange={(checked) =>
                            setKb((prev) => ({
                              ...prev,
                              products: prev.products.map((p) => (p.id === prod.id ? { ...p, enabled: checked } : p)),
                            }))
                          }
                          label="Include in AI"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setKb((prev) => ({ ...prev, products: prev.products.filter((p) => p.id !== prod.id) }))
                          }
                          className="p-1 text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={prod.name}
                          onChange={(e) =>
                            setKb((prev) => ({
                              ...prev,
                              products: prev.products.map((p) => (p.id === prod.id ? { ...p, name: e.target.value } : p)),
                            }))
                          }
                          placeholder="Product Name"
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={prod.price}
                          onChange={(e) =>
                            setKb((prev) => ({
                              ...prev,
                              products: prev.products.map((p) => (p.id === prod.id ? { ...p, price: e.target.value } : p)),
                            }))
                          }
                          placeholder="Price (e.g. Rp 150.000)"
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={prod.stock}
                          onChange={(e) =>
                            setKb((prev) => ({
                              ...prev,
                              products: prev.products.map((p) => (p.id === prod.id ? { ...p, stock: e.target.value } : p)),
                            }))
                          }
                          placeholder="Stock (e.g. Ready 12 pcs)"
                          className={inputClass}
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="url"
                          value={prod.buyUrl || ""}
                          onChange={(e) =>
                            setKb((prev) => ({
                              ...prev,
                              products: prev.products.map((p) => (p.id === prod.id ? { ...p, buyUrl: e.target.value } : p)),
                            }))
                          }
                          placeholder="Reference / Order / Portal Link (https://...)"
                          className={inputClass}
                        />
                        <input
                          type="url"
                          value={prod.imageUrl || ""}
                          onChange={(e) =>
                            setKb((prev) => ({
                              ...prev,
                              products: prev.products.map((p) => (p.id === prod.id ? { ...p, imageUrl: e.target.value } : p)),
                            }))
                          }
                          placeholder="External Photo / Flyer URL (https://...jpg/png - auto-sent)"
                          className={inputClass}
                        />
                      </div>
                      <input
                        type="text"
                        value={prod.description}
                        onChange={(e) =>
                          setKb((prev) => ({
                            ...prev,
                            products: prev.products.map((p) => (p.id === prod.id ? { ...p, description: e.target.value } : p)),
                          }))
                        }
                        placeholder="Specs, variants, colors, or promo notes..."
                        className={inputClass}
                      />
                    </div>
                  ))
                )}
              </div>
            )}

            {/* FAQ / Q&A PAIRS */}
            {kbSection === "qa" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-zinc-400">
                    Teach the AI exact answers for common customer questions.
                  </p>
                  <button
                    type="button"
                    onClick={addQaPair}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Q&amp;A</span>
                  </button>
                </div>

                {kb.qaPairs.length === 0 ? (
                  <div
                    className={cn(
                      "p-6 rounded-xl border border-dashed flex flex-col items-center justify-center text-center gap-2",
                      isDark ? "border-white/15 bg-white/[0.02]" : "border-slate-300 bg-slate-50"
                    )}
                  >
                    <MessageSquareText className="w-6 h-6 text-cyan-400" />
                    <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                      No Q&amp;A Pairs Yet
                    </div>
                    <p className={cn("text-xs max-w-md", isDark ? "text-zinc-300" : "text-slate-600")}>
                      Teach the AI exact answers for frequently asked customer questions (payment methods, shipping, warranty).
                    </p>
                  </div>
                ) : (
                  kb.qaPairs.map((qa) => (
                    <div
                      key={qa.id}
                      className={cn(
                        "p-3.5 rounded-xl border space-y-2.5",
                        isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <AdminCheckbox
                          checked={qa.enabled}
                          onChange={(checked) =>
                            setKb((prev) => ({
                              ...prev,
                              qaPairs: prev.qaPairs.map((q) => (q.id === qa.id ? { ...q, enabled: checked } : q)),
                            }))
                          }
                          label="Include in AI"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setKb((prev) => ({ ...prev, qaPairs: prev.qaPairs.filter((q) => q.id !== qa.id) }))
                          }
                          className="p-1 text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={qa.question}
                        onChange={(e) =>
                          setKb((prev) => ({
                            ...prev,
                            qaPairs: prev.qaPairs.map((q) => (q.id === qa.id ? { ...q, question: e.target.value } : q)),
                          }))
                        }
                        placeholder="Customer Question (e.g. Bisa COD atau bayar di tempat?)"
                        className={inputClass}
                      />
                      <textarea
                        rows={2}
                        value={qa.answer}
                        onChange={(e) =>
                          setKb((prev) => ({
                            ...prev,
                            qaPairs: prev.qaPairs.map((q) => (q.id === qa.id ? { ...q, answer: e.target.value } : q)),
                          }))
                        }
                        placeholder="Trained Answer..."
                        className={inputClass}
                      />
                    </div>
                  ))
                )}
              </div>
            )}

            {/* RAG DOCUMENTS */}
            {kbSection === "rag" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-zinc-400">
                    Upload <code className="text-cyan-400">.txt / .md / .csv / .json</code> files (auto-chunked for RAG) or add store policies manually.
                  </p>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 rounded-xl text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center gap-1.5 cursor-pointer">
                      <FileUp className="w-3.5 h-3.5" />
                      <span>Upload RAG File</span>
                      <input
                        type="file"
                        accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json"
                        onChange={handleUploadRagFile}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={addRagChunk}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Snippet</span>
                    </button>
                  </div>
                </div>

                {kb.ragChunks.length === 0 ? (
                  <div
                    className={cn(
                      "p-6 rounded-xl border border-dashed flex flex-col items-center justify-center text-center gap-2",
                      isDark ? "border-white/15 bg-white/[0.02]" : "border-slate-300 bg-slate-50"
                    )}
                  >
                    <BookOpen className="w-6 h-6 text-cyan-400" />
                    <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                      No RAG Documents Yet
                    </div>
                    <p className={cn("text-xs max-w-md", isDark ? "text-zinc-300" : "text-slate-600")}>
                      Upload a <code>.txt</code>, <code>.md</code>, <code>.csv</code>, or <code>.json</code> file or add a knowledge snippet manually.
                    </p>
                  </div>
                ) : (
                  kb.ragChunks.map((chunk) => (
                    <div
                      key={chunk.id}
                      className={cn(
                        "p-3.5 rounded-xl border space-y-2.5",
                        isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <AdminCheckbox
                          checked={chunk.enabled}
                          onChange={(checked) =>
                            setKb((prev) => ({
                              ...prev,
                              ragChunks: prev.ragChunks.map((c) => (c.id === chunk.id ? { ...c, enabled: checked } : c)),
                            }))
                          }
                          label={chunk.source ? `Source: ${chunk.source}` : "Active"}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setKb((prev) => ({ ...prev, ragChunks: prev.ragChunks.filter((c) => c.id !== chunk.id) }))
                          }
                          className="p-1 text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={chunk.title}
                        onChange={(e) =>
                          setKb((prev) => ({
                            ...prev,
                            ragChunks: prev.ragChunks.map((c) => (c.id === chunk.id ? { ...c, title: e.target.value } : c)),
                          }))
                        }
                        placeholder="Document Title (e.g. Refund & Warranty Policy)"
                        className={inputClass}
                      />
                      <textarea
                        rows={3}
                        value={chunk.content}
                        onChange={(e) =>
                          setKb((prev) => ({
                            ...prev,
                            ragChunks: prev.ragChunks.map((c) => (c.id === chunk.id ? { ...c, content: e.target.value } : c)),
                          }))
                        }
                        placeholder="Knowledge content..."
                        className={inputClass}
                      />
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 4: GROUP ACCESS & MENTION/REPLY WHITELIST */}
        {subTab === "groups" && (
          <div className="space-y-4 pt-2">
            <div
              className={cn(
                "p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                groupConfig.enabled
                  ? "border-cyan-500/35 bg-cyan-500/10"
                  : isDark
                    ? "border-white/[0.08] bg-[#0a0a0c]"
                    : "border-slate-200 bg-slate-50"
              )}
            >
              <div>
                <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Allow Bot Replies in Selected Groups
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Default-deny whitelist: the bot only replies inside checked groups when triggered, never in unapproved groups or channels.
                </p>
              </div>
              <AdminCheckbox
                checked={groupConfig.enabled}
                onChange={(checked) => setGroupConfig((prev) => ({ ...prev, enabled: checked }))}
                label={
                  <span className={cn("font-bold", groupConfig.enabled ? "text-cyan-400" : "text-zinc-400")}>
                    {groupConfig.enabled ? "Group Replies ON" : "Group Replies OFF"}
                  </span>
                }
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                Group Trigger Mode (Anti-Spam)
              </label>
              <Select
                value={groupConfig.triggerMode}
                onChange={(val) =>
                  setGroupConfig((prev) => ({
                    ...prev,
                    triggerMode: val as WaGroupTriggerMode,
                  }))
                }
                options={[
                  { value: "MENTION_OR_REPLY", label: "When @Mentioned or Replied to Bot's Chat (Recommended)" },
                  { value: "MENTION_ONLY", label: "Only When @Mentioned (@Bot)" },
                  { value: "REPLY_ONLY", label: "Only When Replying to Bot's Message" },
                ]}
              />
            </div>

            {(() => {
              const mergedMap = new Map<string, WaGroupItem>();
              for (const gid of groupConfig.allowedGroupIds) {
                mergedMap.set(gid, {
                  id: gid,
                  name: groupConfig.allowedGroupNames?.[gid] || gid,
                });
              }
              for (const g of groups || []) {
                const gid = String(g.id || "").trim().toLowerCase();
                if (!gid) continue;
                mergedMap.set(gid, { ...g, id: gid });
              }
              const allGroups = Array.from(mergedMap.values());
              const q = groupSearch.trim().toLowerCase();
              const filteredGroups = allGroups.filter(
                (g) => !q || g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)
              );
              const visibleIds = filteredGroups.map((g) => g.id);
              const allVisibleSelected =
                visibleIds.length > 0 && visibleIds.every((id) => groupConfig.allowedGroupIds.includes(id));

              const toggleAllowedGroup = (grp: WaGroupItem) => {
                setGroupConfig((prev) => {
                  const exists = prev.allowedGroupIds.includes(grp.id);
                  const nextIds = exists
                    ? prev.allowedGroupIds.filter((x) => x !== grp.id)
                    : [...prev.allowedGroupIds, grp.id];
                  const nextNames = { ...(prev.allowedGroupNames || {}) };
                  if (exists) {
                    delete nextNames[grp.id];
                  } else {
                    nextNames[grp.id] = grp.name;
                  }
                  return { ...prev, allowedGroupIds: nextIds, allowedGroupNames: nextNames };
                });
              };

              return (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onFetchGroups?.()}
                      disabled={loadingGroups || !hasConnectedSession}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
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
                          setGroupConfig((prev) => {
                            const nextNames = { ...(prev.allowedGroupNames || {}) };
                            if (allVisibleSelected) {
                              for (const id of visibleIds) delete nextNames[id];
                              return {
                                ...prev,
                                allowedGroupIds: prev.allowedGroupIds.filter((id) => !visibleIds.includes(id)),
                                allowedGroupNames: nextNames,
                              };
                            }
                            for (const g of filteredGroups) nextNames[g.id] = g.name;
                            return {
                              ...prev,
                              allowedGroupIds: Array.from(new Set([...prev.allowedGroupIds, ...visibleIds])),
                              allowedGroupNames: nextNames,
                            };
                          });
                        }}
                        className="text-[11px] font-bold text-cyan-400 hover:underline cursor-pointer"
                      >
                        {allVisibleSelected ? "Clear All" : "Select All"}
                      </button>
                    )}
                  </div>

                  {allGroups.length > 0 && (
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={groupSearch}
                        onChange={(e) => setGroupSearch(e.target.value)}
                        placeholder="Search group name or @g.us ID..."
                        className={cn(inputClass, "pl-8 pr-8 py-2 text-xs")}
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

                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {allGroups.length === 0 ? (
                      <div className="py-6 text-center text-xs text-zinc-400 border border-dashed border-white/10 rounded-xl">
                        {loadingGroups
                          ? "Fetching joined WhatsApp groups..."
                          : hasConnectedSession
                            ? "Click Refresh Groups to load your WhatsApp groups."
                            : "Pair a WhatsApp device first to load joined groups."}
                      </div>
                    ) : filteredGroups.length === 0 ? (
                      <div className="py-6 text-center text-xs text-zinc-400 border border-dashed border-white/10 rounded-xl">
                        No groups match &quot;{groupSearch.trim()}&quot;.
                      </div>
                    ) : (
                      filteredGroups.map((g) => {
                        const checked = groupConfig.allowedGroupIds.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => toggleAllowedGroup(g)}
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

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={manualGroupId}
                      onChange={(e) => setManualGroupId(e.target.value)}
                      placeholder="Or add Group JID manually (e.g. 1203631234567890@g.us)"
                      className={cn(inputClass, "py-2 text-xs font-mono")}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const gid = manualGroupId.trim().toLowerCase();
                        if (!/^[0-9-]{5,40}@g\.us$/.test(gid)) {
                          toast.error("Invalid Group JID format. Must end with @g.us");
                          return;
                        }
                        if (!groupConfig.allowedGroupIds.includes(gid)) {
                          setGroupConfig((prev) => ({
                            ...prev,
                            allowedGroupIds: [...prev.allowedGroupIds, gid],
                            allowedGroupNames: { ...(prev.allowedGroupNames || {}), [gid]: gid },
                          }));
                        }
                        setManualGroupId("");
                      }}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-xl text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 shrink-0 cursor-pointer"
                    >
                      Add JID
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* Save Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <ShieldAlert className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>
              {groupConfig.enabled
                ? `Anti-loop protected: replies in ${groupConfig.allowedGroupIds.length} whitelisted group(s) on @mention/reply only. Ignores channels & own messages.`
                : "Anti-loop protected: ignores groups, broadcasts & own messages. Respects daily quota."}
            </span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Auto-Reply &amp; AI Settings</span>
          </button>
        </div>
      </div>

      {/* Live AI Bot Simulator (macOS Window Style) */}
      <div
        className={cn(
          "rounded-2xl border overflow-hidden shadow-2xs",
          isDark ? "border-zinc-800 bg-[#0d1117]" : "border-slate-200 bg-white"
        )}
      >
        <div
          className={cn(
            "px-4 py-3 border-b flex items-center justify-between gap-2",
            isDark ? "border-white/[0.08] bg-[#161b22]" : "border-slate-200 bg-slate-50"
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <h4 className={cn("text-xs font-bold uppercase tracking-wider truncate", isDark ? "text-white" : "text-slate-900")}>
                Live AI &amp; RAG Chat Simulator
              </h4>
            </div>
          </div>
          {simHistory.length > 0 && (
            <button
              type="button"
              onClick={() => setSimHistory([])}
              className="text-[11px] font-medium text-zinc-400 hover:text-cyan-400 cursor-pointer shrink-0"
            >
              Clear Chat
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div
            className={cn(
              "rounded-xl border p-3.5 max-h-64 overflow-y-auto space-y-2.5",
              isDark ? "bg-[#090d12] border-white/[0.06]" : "bg-slate-50 border-slate-200"
            )}
          >
            {simHistory.length === 0 ? (
              <p className={cn("text-xs text-center py-4", isDark ? "text-zinc-400" : "text-slate-600")}>
                Test your AI Bot here before enabling it live on WhatsApp (e.g. ask &quot;Apakah ada jual keyboard PC?&quot;).
              </p>
            ) : (
              simHistory.map((item, i) => (
                <div key={i} className={cn("flex flex-col", item.role === "user" ? "items-end" : "items-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap space-y-2",
                      item.role === "user"
                        ? "bg-cyan-400 text-slate-950 font-medium"
                        : isDark
                          ? "bg-white/[0.06] text-zinc-100 border border-white/[0.08]"
                          : "bg-white text-slate-800 border border-slate-200"
                    )}
                  >
                    {item.mediaUrl && (
                      <img
                        src={item.mediaUrl}
                        alt="Product preview"
                        className="rounded-lg max-h-40 w-auto object-cover border border-white/10"
                      />
                    )}
                    <div>{item.content}</div>
                  </div>
                  {item.meta && (
                    <span className="text-[10px] font-mono text-zinc-500 mt-1 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-2.5 h-2.5 text-cyan-400" />
                      {item.meta}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSimulateAi} className="flex gap-2">
            <input
              type="text"
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder="Type a simulated customer WhatsApp message..."
              className={inputClass}
            />
            <button
              type="submit"
              disabled={simLoading || !simInput.trim()}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {simLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Test</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
