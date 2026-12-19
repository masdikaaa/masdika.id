"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  Code2,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  TrendingUp,
  Users,
  Webhook,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { useTheme } from "@/components/ThemeProvider";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Select } from "@/components/ui/Select";
import { AdminCheckbox } from "@/components/ui/AdminCheckbox";
import { Pagination } from "@/components/ui/Pagination";
import { WaGroupAvatar } from "@/components/whatsapp/WaGroupAvatar";
import { formatRupiah } from "@/lib/billing";
import { WA_GATEWAY_PLANS, formatWaPlanName, type WaGatewayPlan } from "@/lib/wa-plans";
import { WhatsAppSendBroadcastTab } from "@/components/whatsapp/WhatsAppSendBroadcastTab";
import { WhatsAppAutoReplyTab } from "@/components/whatsapp/WhatsAppAutoReplyTab";
import { toast } from "sonner";

type TabKey = "devices" | "send" | "autoreply" | "studio" | "api" | "tools" | "logs";
type AspectPreset = "16:9" | "4:3" | "1:1" | "original";

function resizeImageFileToDataUrl(file: File, preset: AspectPreset): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        let targetW = img.width;
        let targetH = img.height;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;

        if (preset !== "original") {
          const ratio = preset === "16:9" ? 16 / 9 : preset === "4:3" ? 4 / 3 : 1;
          const currentRatio = img.width / img.height;
          if (currentRatio > ratio) {
            sw = Math.round(img.height * ratio);
            sx = Math.round((img.width - sw) / 2);
          } else {
            sh = Math.round(img.width / ratio);
            sy = Math.round((img.height - sh) / 2);
          }
          targetW = preset === "1:1" ? 720 : 960;
          targetH = Math.round(targetW / ratio);
        } else if (targetW > 1080) {
          targetH = Math.round((targetH * 1080) / targetW);
          targetW = 1080;
        }

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        const webpUrl = canvas.toDataURL("image/webp", 0.82);
        resolve(webpUrl.startsWith("data:image/webp") ? webpUrl : canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function WhatsAppDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [tab, setTab] = useState<TabKey>("devices");
  const [loading, setLoading] = useState(true);
  const [service, setService] = useState<any>(null);
  const [plans, setPlans] = useState<WaGatewayPlan[]>(WA_GATEWAY_PLANS);
  const [showTerminateModal, setShowTerminateModal] = useState(false);
  const [terminating, setTerminating] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [selectedUpgradePlanId, setSelectedUpgradePlanId] = useState("");
  const [upgradingPlan, setUpgradingPlan] = useState(false);

  // Devices & Pairing
  const [connectMode, setConnectMode] = useState<"qr" | "pairing">("qr");
  const [newLabel, setNewLabel] = useState("");
  const [pairingPhone, setPairingPhone] = useState("");
  const [addingDevice, setAddingDevice] = useState(false);
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<any>(null);
  const [deletingSession, setDeletingSession] = useState(false);

  // OTP & Banner Studio
  const [brandName, setBrandName] = useState("Masdika Cloud");
  const [bannerUrl, setBannerUrl] = useState("");
  const [useBannerImage, setUseBannerImage] = useState(true);
  const [footerText, setFooterText] = useState("Jangan bagikan kode ini kepada siapapun termasuk pihak Masdika.id.");
  const [copyLabel, setCopyLabel] = useState("Salin OTP");
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>("16:9");
  const [savingStudio, setSavingStudio] = useState(false);
  const [pendingBannerUpload, setPendingBannerUpload] = useState<{ dataUrl: string; filename: string } | null>(null);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [showRemoveBannerModal, setShowRemoveBannerModal] = useState(false);
  const [removingBanner, setRemovingBanner] = useState(false);

  // Dummy Test OTP
  const [testSessionId, setTestSessionId] = useState<number | "">("");
  const [testPhone, setTestPhone] = useState("");
  const [testOtpCode, setTestOtpCode] = useState("5521");
  const [sendingTestOtp, setSendingTestOtp] = useState(false);

  // REST API & Keys
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [availableAiModels, setAvailableAiModels] = useState<any[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [generatingKey, setGeneratingKey] = useState(false);
  const [revealedKeyIds, setRevealedKeyIds] = useState<Record<number, boolean>>({});
  const [revokeKeyTarget, setRevokeKeyTarget] = useState<any>(null);
  const [revokingKey, setRevokingKey] = useState(false);
  const [snippetLang, setSnippetLang] = useState<"curl" | "laravel" | "node" | "php" | "python" | "go">("curl");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Webhooks & Tools
  const [selectedToolSessionId, setSelectedToolSessionId] = useState<number | "">("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [simulateTyping, setSimulateTyping] = useState(true);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [checkPhonesInput, setCheckPhonesInput] = useState("");
  const [checkingNumbers, setCheckingNumbers] = useState(false);
  const [checkResults, setCheckResults] = useState<any[] | null>(null);
  const [groups, setGroups] = useState<any[] | null>(null);
  const [toolGroupSearch, setToolGroupSearch] = useState("");
  const [loadingGroups, setLoadingGroups] = useState(false);

  // Delivery Logs
  const [logs, setLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState("");
  const [logsPage, setLogsPage] = useState(1);
  const LOGS_PER_PAGE = 15;

  const baseUrl =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
      ? window.location.origin
      : "https://www.masdika.id";

  const loadService = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        if (!silent) {
          toast.error(json.error || "WhatsApp service not found");
          router.push("/dashboard/whatsapp");
        }
        return;
      }
      const svc = json.service;
      setService(svc);
      if (Array.isArray(json.plans) && json.plans.length > 0) {
        setPlans(json.plans);
      }
      if (Array.isArray(json.availableAiModels)) {
        setAvailableAiModels(json.availableAiModels);
      }
      if (!silent) {
        setBrandName(svc.defaultBrandName || "Masdika Cloud");
        setBannerUrl(svc.defaultBannerUrl || "");
        setUseBannerImage(Boolean(svc.defaultBannerUrl));
        setFooterText(svc.defaultFooterText || "Jangan bagikan kode ini kepada siapapun.");
        setCopyLabel(svc.defaultCopyLabel || "Salin OTP");
      }
      const connected = (svc.sessions || []).find((s: any) => s.status === "CONNECTED") || svc.sessions?.[0];
      if (connected) {
        setTestSessionId((prev) => prev || connected.id);
        setSelectedToolSessionId((prev) => prev || connected.id);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id, router]);

  const loadApiKeys = useCallback(async () => {
    const res = await fetch("/api/user/api-keys", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(json.apiKeys)) {
      setApiKeys(json.apiKeys.filter((k: any) => k.service === "WHATSAPP" || k.service === "ALL"));
    }
  }, []);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/logs?limit=150`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok) setLogs(json.logs || []);
    } finally {
      setLoadingLogs(false);
    }
  }, [id]);

  useEffect(() => {
    loadService();
  }, [loadService]);

  useEffect(() => {
    if (tab === "api") loadApiKeys();
    if (tab === "logs") loadLogs();
  }, [tab, loadApiKeys, loadLogs]);

  // Auto-poll QR_PENDING sessions every 800ms for near-instant QR/Pairing & Connected updates
  useEffect(() => {
    if (!service?.sessions?.some((s: any) => s.status === "QR_PENDING")) return;
    const timer = setInterval(() => {
      loadService(true);
    }, 800);
    return () => clearInterval(timer);
  }, [service, loadService]);

  // Sync webhook fields when selectedToolSessionId changes
  useEffect(() => {
    const sess = service?.sessions?.find((s: any) => s.id === Number(selectedToolSessionId));
    if (sess) {
      setWebhookUrl(sess.webhookUrl || "");
      setWebhookSecret(sess.webhookSecret || "");
      setSimulateTyping(sess.simulateTyping ?? true);
    }
  }, [selectedToolSessionId, service]);

  const copyText = (text: string, key: string, label = "Copied") => {
    navigator.clipboard.writeText(text);
    setCopiedId(key);
    toast.success(label);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectMode === "pairing" && !pairingPhone.trim()) {
      toast.error("Please enter your WhatsApp phone number (e.g. 62812...).");
      return;
    }
    setAddingDevice(true);
    try {
      const targetPhone = connectMode === "pairing" ? pairingPhone.trim() : undefined;
      const res = await fetch(`/api/user/whatsapp/${id}/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: newLabel.trim() || undefined,
          pairingPhone: targetPhone,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to add device");
        return;
      }
      toast.success(targetPhone ? "8-digit Pairing Code generated!" : "QR Code session started. Scan with WhatsApp!");
      setNewLabel("");
      setPairingPhone("");
      await loadService(true);
      setTimeout(() => loadService(true), 400);
    } finally {
      setAddingDevice(false);
    }
  };

  const handleSessionAction = async (sessionId: number, action: "reconnect" | "logout" | "resume") => {
    const res = await fetch(`/api/user/whatsapp/${id}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, action }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Action failed");
    toast.success(`Session ${action} requested`);
    loadService(true);
  };

  const handleDeleteSession = async () => {
    if (!deleteSessionTarget || deletingSession) return;
    setDeletingSession(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/sessions?sessionId=${deleteSessionTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) return toast.error("Failed to delete device");
      toast.success("Device removed");
      setDeleteSessionTarget(null);
      loadService(true);
    } finally {
      setDeletingSession(false);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, aspectPreset);
      setPendingBannerUpload({ dataUrl, filename: file.name });
    } catch (err: any) {
      toast.error(err?.message || "Failed to process image");
    }
    e.target.value = "";
  };

  const confirmBannerUpload = async () => {
    if (!pendingBannerUpload || uploadingBanner) return;
    setUploadingBanner(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultBrandName: brandName,
          defaultBannerUrl: pendingBannerUpload.dataUrl,
          defaultFooterText: footerText,
          defaultCopyLabel: copyLabel,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to upload banner");
      setService((prev: any) => ({ ...prev, ...json.service }));
      setBannerUrl(json.service?.defaultBannerUrl || pendingBannerUpload.dataUrl);
      setUseBannerImage(true);
      setPendingBannerUpload(null);
      toast.success("Banner uploaded & saved!");
    } finally {
      setUploadingBanner(false);
    }
  };

  const confirmRemoveBanner = async () => {
    if (removingBanner) return;
    setRemovingBanner(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultBrandName: brandName,
          defaultBannerUrl: "",
          defaultFooterText: footerText,
          defaultCopyLabel: copyLabel,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to remove banner");
      setService((prev: any) => ({ ...prev, ...json.service }));
      setBannerUrl("");
      setUseBannerImage(false);
      setShowRemoveBannerModal(false);
      toast.success("Banner image removed (Text-Only OTP mode).");
    } finally {
      setRemovingBanner(false);
    }
  };

  const handleSaveStudio = async () => {
    setSavingStudio(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultBrandName: brandName,
          defaultBannerUrl: useBannerImage ? bannerUrl : "",
          defaultFooterText: footerText,
          defaultCopyLabel: copyLabel,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to save OTP defaults");
      setService((prev: any) => ({ ...prev, ...json.service }));
      setBannerUrl(json.service?.defaultBannerUrl || "");
      toast.success(
        useBannerImage && json.service?.defaultBannerUrl
          ? "OTP Studio defaults & banner saved!"
          : "OTP Studio defaults saved (Text-Only mode)!"
      );
    } finally {
      setSavingStudio(false);
    }
  };

  const handleSendDummyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim()) return toast.error("Enter a destination WhatsApp number.");
    setSendingTestOtp(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send-otp",
          sessionId: testSessionId || undefined,
          to: testPhone.trim(),
          otpCode: testOtpCode.trim() || undefined,
          brandName,
          footerText,
          useDefaultBanner: useBannerImage,
          mediaBase64: useBannerImage && bannerUrl.startsWith("data:") ? bannerUrl : undefined,
          mediaUrl: useBannerImage && !bannerUrl.startsWith("data:") && !bannerUrl.startsWith("rustfs://") && bannerUrl ? bannerUrl : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to send test OTP");
      toast.success(`Test OTP (${json.otpCode || testOtpCode}) sent to ${testPhone}!`);
    } finally {
      setSendingTestOtp(false);
    }
  };

  const handleGenerateApiKey = async () => {
    setGeneratingKey(true);
    try {
      const res = await fetch("/api/user/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newKeyName.trim() || "WhatsApp OTP API Key",
          service: "WHATSAPP",
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to generate API key");
      toast.success("WhatsApp API key generated!");
      setNewKeyName("");
      loadApiKeys();
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleRevokeKey = async () => {
    if (!revokeKeyTarget || revokingKey) return;
    setRevokingKey(true);
    try {
      const targetId = revokeKeyTarget.id;
      const res = await fetch(`/api/user/api-keys?id=${targetId}`, { method: "DELETE" });
      if (!res.ok) return toast.error("Failed to revoke key");
      setApiKeys((prev) => prev.filter((k) => k.id !== targetId));
      setRevokeKeyTarget(null);
      toast.success("API key revoked");
      loadApiKeys();
    } finally {
      setRevokingKey(false);
    }
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedToolSessionId) return;
    setSavingWebhook(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/sessions`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: Number(selectedToolSessionId),
          webhookUrl,
          webhookSecret,
          simulateTyping,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to update webhook");
      toast.success("Webhook & anti-ban settings saved!");
      loadService(true);
    } finally {
      setSavingWebhook(false);
    }
  };

  const handleCheckNumbers = async () => {
    const phones = checkPhonesInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (phones.length === 0) return toast.error("Enter at least one phone number.");
    setCheckingNumbers(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check-number",
          sessionId: selectedToolSessionId || undefined,
          phones,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to check numbers");
      setCheckResults(json.results || []);
    } finally {
      setCheckingNumbers(false);
    }
  };

  const handleFetchGroups = async () => {
    setLoadingGroups(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "groups",
          sessionId: selectedToolSessionId || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to fetch groups");
      setGroups(json.groups || []);
    } finally {
      setLoadingGroups(false);
    }
  };

  const handleTerminateService = async () => {
    setTerminating(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}`, { method: "DELETE" });
      if (!res.ok) return toast.error("Failed to terminate service");
      toast.success("WhatsApp OTP Gateway terminated");
      router.push("/dashboard/whatsapp");
    } finally {
      setTerminating(false);
    }
  };

  const handleUpgradePlan = async () => {
    if (!selectedUpgradePlanId) return;
    setUpgradingPlan(true);
    try {
      const res = await fetch(`/api/user/whatsapp/${id}/upgrade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: selectedUpgradePlanId }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to upgrade plan");
      toast.success(json.message || "Plan upgraded with zero data loss!");
      setShowUpgradeModal(false);
      await loadService(true);
    } finally {
      setUpgradingPlan(false);
    }
  };

  const activeApiKey = apiKeys[0]?.key || "masdika_your_whatsapp_api_key";

  const snippets = useMemo(
    () => ({
      curl: `curl -X POST "${baseUrl}/api/v1/whatsapp/send" \\
  -H "Authorization: Bearer ${activeApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "081234567890",
    "otpCode": "5521",
    "brandName": "${brandName}",
    "useDefaultBanner": true
  }'`,
      laravel: `use Illuminate\\Support\\Facades\\Http;

$response = Http::withToken('${activeApiKey}')
    ->acceptJson()
    ->post('${baseUrl}/api/v1/whatsapp/send', [
        'to' => '081234567890',
        'otpCode' => (string) random_int(100000, 999999),
        'brandName' => '${brandName}',
        'useDefaultBanner' => true,
    ]);

if ($response->successful()) {
    $data = $response->json('data');
}`,
      node: `const res = await fetch("${baseUrl}/api/v1/whatsapp/send", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ${activeApiKey}",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    to: "081234567890",
    otpCode: "5521",
    brandName: "${brandName}",
    useDefaultBanner: true,
  }),
});
const data = await res.json();`,
      php: `$ch = curl_init("${baseUrl}/api/v1/whatsapp/send");
curl_setopt_array($ch, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer ${activeApiKey}",
    "Content-Type: application/json",
  ],
  CURLOPT_POSTFIELDS => json_encode([
    "to" => "081234567890",
    "otpCode" => "5521",
    "brandName" => "${brandName}",
    "useDefaultBanner" => true,
  ]),
]);
$response = curl_exec($ch);`,
      python: `import requests

res = requests.post(
    "${baseUrl}/api/v1/whatsapp/send",
    headers={"Authorization": "Bearer ${activeApiKey}"},
    json={
        "to": "081234567890",
        "otpCode": "5521",
        "brandName": "${brandName}",
        "useDefaultBanner": True,
    },
    timeout=30,
)
print(res.json())`,
      go: `payload := []byte(\`{"to":"081234567890","otpCode":"5521","useDefaultBanner":true}\`)
req, _ := http.NewRequest("POST", "${baseUrl}/api/v1/whatsapp/send", bytes.NewBuffer(payload))
req.Header.Set("Authorization", "Bearer ${activeApiKey}")
req.Header.Set("Content-Type", "application/json")
resp, _ := http.DefaultClient.Do(req)`,
    }),
    [activeApiKey, baseUrl, brandName]
  );

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.recipient?.toLowerCase().includes(q) ||
        l.preview?.toLowerCase().includes(q) ||
        l.status?.toLowerCase().includes(q)
    );
  }, [logs, logSearch]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <RefreshCw className="w-7 h-7 text-cyan-400 animate-spin" />
      </div>
    );
  }

  if (!service) return null;

  const connectedSessions = (service.sessions || []).filter((s: any) => s.status === "CONNECTED");

  return (
    <div className="space-y-6 w-full pb-14">
      {/* Top Breadcrumb + Service Header */}
      <div className="space-y-4">
        <Link
          href="/dashboard/whatsapp"
          className={cn(
            "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-md transition-all border w-fit cursor-pointer",
            isDark
              ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
              : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
          Back to WhatsApp OTP
        </Link>

        <div
          className={cn(
            "p-5 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4",
            isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs"
          )}
        >
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <Smartphone className="w-6 h-6" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className={cn("text-lg sm:text-xl font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                  {service.name}
                </h1>
                <span
                  className={cn(
                    "px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border",
                    service.status === "SUSPENDED"
                      ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                      : "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                  )}
                >
                  {service.status}
                </span>
              </div>
              <p className={cn("text-xs font-mono truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                {formatWaPlanName(service.planName)} • {connectedSessions.length}/{service.maxDevices} Devices Online •{" "}
                {(service.dailyUsedToday ?? 0).toLocaleString("id-ID")}/{service.dailySendLimit.toLocaleString("id-ID")} msgs today{" "}
                ({Math.max(0, service.dailySendLimit - (service.dailyUsedToday ?? 0)).toLocaleString("id-ID")} left) •{" "}
                {service.billingMode === "MONTHLY"
                  ? `${formatRupiah(service.monthlyPrice)}/mo`
                  : `${formatRupiah(service.hourlyRate)}/hr (PAYG)`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => {
                const nextHigher = plans.find((p) => p.monthlyPrice > (service.monthlyPrice || 0));
                setSelectedUpgradePlanId(nextHigher?.id || plans[plans.length - 1]?.id || "");
                setShowUpgradeModal(true);
              }}
              className="col-span-2 sm:col-span-1 h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-sm"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Upgrade Plan</span>
            </button>
            <Link
              href="/dashboard/whatsapp/docs"
              className={cn(
                "h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold border inline-flex items-center justify-center gap-1.5",
                isDark ? "border-white/10 bg-white/[0.04] text-cyan-400 hover:bg-white/[0.08]" : "border-slate-200 bg-slate-50 text-cyan-700 hover:bg-slate-100"
              )}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>API Docs</span>
            </Link>
            <button
              type="button"
              onClick={() => setShowTerminateModal(true)}
              className="col-span-2 sm:col-span-1 h-10 px-4 rounded-xl justify-center whitespace-nowrap text-xs font-bold border border-rose-500/25 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Terminate</span>
            </button>
          </div>
        </div>

        {service.status === "SUSPENDED" && (
          <div className={cn("p-4 rounded-2xl border flex items-start gap-3 text-xs", isDark ? "bg-rose-500/10 border-rose-500/25 text-rose-300" : "bg-rose-50 border-rose-200 text-rose-800")}>
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Service Suspended:</span> {service.suspendReason || "Top up your account balance to automatically resume all WhatsApp sessions without re-scanning QR."}
            </div>
          </div>
        )}
      </div>

      {/* Navigation Tabs (matching Email & SMTP Relay double-bezel bar) */}
      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-center justify-between gap-3 border p-2.5 sm:p-3 rounded-2xl transition-colors w-full",
          isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm"
        )}
      >
        <HorizontalScrollRow
          isDark={isDark}
          className={cn(
            "p-1 rounded-xl border w-fit max-w-full",
            isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200"
          )}
          innerClassName="gap-1"
        >
          {[
            { id: "devices", label: `Devices & Pairing (${service.sessions?.length || 0}/${service.maxDevices})`, icon: QrCode },
            { id: "studio", label: "OTP & Banner Studio", icon: Sparkles },
            { id: "send", label: "Send & Broadcast", icon: Send },
            { id: "autoreply", label: "AI Chat Bot & Auto-Reply", icon: Bot },
            { id: "api", label: "REST API & Keys", icon: Code2 },
            { id: "tools", label: "Webhooks & Tools", icon: Webhook },
            { id: "logs", label: "Delivery Logs", icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as TabKey)}
                className={cn(
                  "px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0",
                  active
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : isDark
                      ? "text-zinc-400 hover:text-white hover:bg-white/5"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </HorizontalScrollRow>
        <div className={cn("hidden lg:flex items-center gap-2 text-[11px] font-mono px-2 shrink-0", isDark ? "text-zinc-400" : "text-slate-500")}>
          <span className="w-2 h-2 rounded-full bg-cyan-400" />
          <span>ID-SDA • {connectedSessions.length}/{service.maxDevices} Online</span>
        </div>
      </div>

      {/* TAB 1: DEVICES & PAIRING */}
      {tab === "devices" && (
        <div className="space-y-5">
          {/* Add Device Card */}
          <form
            onSubmit={handleAddDevice}
            className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Connect WhatsApp Device
                </h2>
                <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Choose whether to scan a QR Code or link via an 8-digit Pairing Code.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto">
                <div className={cn("grid grid-cols-2 sm:inline-flex rounded-xl p-1 border w-full sm:w-auto", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                  <button
                    type="button"
                    onClick={() => setConnectMode("qr")}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5",
                      connectMode === "qr"
                        ? "bg-cyan-400 text-slate-950"
                        : isDark
                          ? "text-zinc-400 hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    <span>QR Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectMode("pairing")}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5",
                      connectMode === "pairing"
                        ? "bg-cyan-400 text-slate-950"
                        : isDark
                          ? "text-zinc-400 hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">8-Digit Pairing</span>
                  </button>
                </div>
                <span className="text-[11px] font-mono text-cyan-400 font-bold sm:shrink-0">
                  {service.sessions?.length || 0} / {service.maxDevices} Slots Used
                </span>
              </div>
            </div>

            <div className={cn("grid grid-cols-1 gap-3", connectMode === "pairing" ? "md:grid-cols-3" : "md:grid-cols-2")}>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Device label (e.g. OTP Utama)"
                className={cn(
                  "rounded-xl px-3.5 py-2.5 text-xs border focus:outline-none focus:border-cyan-400",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
              />
              {connectMode === "pairing" && (
                <input
                  type="text"
                  required
                  value={pairingPhone}
                  onChange={(e) => setPairingPhone(e.target.value)}
                  placeholder="WhatsApp number (e.g. 628123456789)"
                  className={cn(
                    "rounded-xl px-3.5 py-2.5 text-xs border focus:outline-none focus:border-cyan-400",
                    isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              )}
              <button
                type="submit"
                disabled={addingDevice || (service.sessions?.length || 0) >= service.maxDevices}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {addingDevice ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : connectMode === "pairing" ? (
                  <KeyRound className="w-4 h-4" />
                ) : (
                  <QrCode className="w-4 h-4" />
                )}
                <span>
                  {addingDevice
                    ? "Connecting..."
                    : connectMode === "pairing"
                      ? "Get Pairing Code"
                      : "Generate QR & Connect"}
                </span>
              </button>
            </div>
          </form>

          {/* Devices Grid */}
          {(service.sessions || []).length === 0 ? (
            <div className={cn("p-10 rounded-2xl border text-center text-xs text-zinc-500", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200")}>
              No devices connected yet. Add your first WhatsApp device above to start sending OTPs.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {service.sessions.map((sess: any) => (
                <div
                  key={sess.id}
                  className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className={cn("text-sm font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                          {sess.label}
                        </h3>
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border",
                            sess.status === "CONNECTED"
                              ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                              : sess.status === "QR_PENDING"
                                ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                                : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          )}
                        >
                          {sess.status}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-zinc-400 mt-1">
                        {sess.phone ? `+${sess.phone}` : "Not paired yet"} {sess.pushName ? `(${sess.pushName})` : ""}
                      </p>
                      <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                        Session Key: {sess.sessionKey} • Queue: {sess.queueDepth || 0}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSessionAction(sess.id, "reconnect")}
                        title="Reconnect / Refresh QR"
                        className="p-2 rounded-lg border border-white/10 text-cyan-400 hover:bg-cyan-500/10 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      {sess.status === "CONNECTED" && (
                        <button
                          type="button"
                          onClick={() => handleSessionAction(sess.id, "logout")}
                          title="Logout WhatsApp"
                          className="p-2 rounded-lg border border-white/10 text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteSessionTarget(sess)}
                        title="Delete Device"
                        className="p-2 rounded-lg border border-rose-500/20 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* QR or Pairing Code Display */}
                  {sess.status === "QR_PENDING" && (
                    <div className={cn("p-4 rounded-xl border flex flex-col items-center justify-center gap-3", isDark ? "bg-white/[0.03] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                      {sess.pairingCode ? (
                        <div className="text-center space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-zinc-400">8-Digit Pairing Code</div>
                          <div className="text-2xl font-black font-mono tracking-[0.25em] text-cyan-400">
                            {sess.pairingCode}
                          </div>
                          <p className="text-[11px] text-zinc-500">
                            Open WhatsApp → Linked Devices → Link with phone number
                          </p>
                        </div>
                      ) : sess.qrDataUrl ? (
                        <>
                          <img src={sess.qrDataUrl} alt="WhatsApp QR Code" className="w-48 h-48 rounded-xl bg-white p-2" />
                          <p className="text-[11px] text-zinc-400 text-center">
                            Scan with WhatsApp → Linked Devices → Link a Device (auto-refreshes)
                          </p>
                        </>
                      ) : (
                        <div className="py-4 flex flex-col items-center gap-2 text-xs text-zinc-400">
                          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                          <span>Generating QR / Pairing Code...</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1B: SEND & BROADCAST */}
      {tab === "send" && (
        <WhatsAppSendBroadcastTab
          serviceId={service.id}
          isDark={isDark}
          serviceStatus={service.status}
          hasSavedBanner={Boolean(service.defaultBannerUrl)}
          dailyUsedToday={service.dailyUsedToday || 0}
          dailySendLimit={service.dailySendLimit || 300}
          sessions={service.sessions || []}
          groups={groups}
          loadingGroups={loadingGroups}
          onFetchGroups={handleFetchGroups}
          onSentSuccess={() => {
            loadService();
            loadLogs();
          }}
        />
      )}

      {/* TAB 1C: AUTO-REPLY & AI BOT */}
      {tab === "autoreply" && (
        <WhatsAppAutoReplyTab
          key={`${service.id}-${service.updatedAt || ""}`}
          serviceId={service.id}
          isDark={isDark}
          initialEnabled={Boolean(service.autoReplyEnabled)}
          initialCooldown={service.autoReplyCooldown ?? 3}
          initialRulesRaw={service.autoReplyRules}
          initialAiEnabled={Boolean(service.aiAutoReplyEnabled)}
          initialAiProvider={service.aiProvider}
          initialAiBaseUrl={service.aiBaseUrl}
          initialHasAiApiKey={Boolean(service.hasAiApiKey)}
          initialAiApiKeyMasked={service.aiApiKeyMasked}
          initialAiModel={service.aiModel}
          initialAiSystemPrompt={service.aiSystemPrompt}
          initialAiTemperature={service.aiTemperature}
          initialAiMaxTokens={service.aiMaxTokens}
          initialAiKnowledge={service.aiKnowledge}
          availableAiModels={availableAiModels}
          groups={groups}
          loadingGroups={loadingGroups}
          onFetchGroups={handleFetchGroups}
          hasConnectedSession={connectedSessions.length > 0}
          onSaved={() => {
            loadService();
          }}
        />
      )}

      {/* TAB 2: OTP & BANNER STUDIO + DUMMY TEST OTP */}
      {tab === "studio" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Customization & Dummy Sender */}
          <div className="lg:col-span-7 space-y-5">
            {/* Banner & Template Customization */}
            <div className={cn("p-5 rounded-2xl border space-y-5", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                    Branded OTP Card &amp; Banner Image
                  </h2>
                  <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Choose a standard image aspect size and upload your banner or paste an HTTPS image URL.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveStudio}
                  disabled={savingStudio}
                  className="w-full sm:w-auto px-3.5 py-2 rounded-md text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingStudio ? "Saving..." : "Save Defaults"}</span>
                </button>
              </div>

              {/* Optional Banner Toggle */}
              <div className={cn("p-3 rounded-xl border flex items-center justify-between gap-3", isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <div>
                  <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                    Include Banner Image (Optional)
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Include your custom banner image in OTP messages. Disable for clean text-only OTP.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUseBannerImage((v) => !v)}
                  className={cn(
                    "w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0",
                    useBannerImage ? "bg-cyan-500" : "bg-zinc-700"
                  )}
                >
                  <div className={cn("w-5 h-5 rounded-full bg-white transition-transform", useBannerImage ? "translate-x-5" : "translate-x-0")} />
                </button>
              </div>

              {useBannerImage && (
                <>
                  {/* Standard Size Presets */}
                  <div className="space-y-2.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400">Image Aspect Preset</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: "16:9", label: "16:9 Banner (960x540)" },
                        { id: "4:3", label: "4:3 Card (960x720)" },
                        { id: "1:1", label: "1:1 Square (720x720)" },
                        { id: "original", label: "Original Size" },
                      ].map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setAspectPreset(p.id as AspectPreset)}
                          className={cn(
                            "px-2.5 py-2 rounded-xl text-[11px] font-bold border cursor-pointer transition-colors",
                            aspectPreset === p.id
                              ? "bg-cyan-500/15 border-cyan-400 text-cyan-400"
                              : isDark
                                ? "border-white/[0.08] text-zinc-400 hover:text-white"
                                : "border-slate-200 text-slate-600"
                          )}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Upload / Remove */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <label className="px-3.5 py-2 rounded-xl text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 cursor-pointer inline-flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Upload Banner (JPEG/PNG/WebP)</span>
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleBannerUpload} className="hidden" />
                    </label>
                    {bannerUrl && (
                      <button
                        type="button"
                        onClick={() => setShowRemoveBannerModal(true)}
                        className="px-3 py-2 rounded-xl text-xs font-bold border border-rose-500/25 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        Remove Image
                      </button>
                    )}
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 gap-4 pt-1">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-zinc-400">Brand / Domain Name</label>
                  <input
                    type="text"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    className={cn("w-full rounded-xl px-3.5 py-2.5 text-xs border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-zinc-400">Warning / Footer Text</label>
                  <textarea
                    rows={2}
                    value={footerText}
                    onChange={(e) => setFooterText(e.target.value)}
                    className={cn("w-full rounded-xl px-3.5 py-2.5 text-xs border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
              </div>
            </div>

            {/* Dummy / Test OTP Sender */}
            <form
              onSubmit={handleSendDummyOtp}
              className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}
            >
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-cyan-400" />
                <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                  Send Dummy / Test OTP
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select
                  value={testSessionId || ""}
                  onChange={(val) => setTestSessionId(Number(val))}
                  placeholder="Select WhatsApp device..."
                  className="h-[42px]"
                  options={(service.sessions || []).map((s: any) => ({
                    value: s.id,
                    label: `${s.label} (${s.status})`,
                  }))}
                />
                <input
                  type="text"
                  required
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="Target WA (e.g. 08123456789)"
                  className={cn("h-[42px] rounded-xl px-4 text-sm border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={testOtpCode}
                    onChange={(e) => setTestOtpCode(e.target.value)}
                    placeholder="OTP Code"
                    className={cn("w-full h-[42px] rounded-xl px-4 text-sm font-mono font-bold border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                  <button
                    type="button"
                    onClick={() => setTestOtpCode(String(Math.floor(100000 + Math.random() * 900000)))}
                    className={cn(
                      "px-3 rounded-xl border text-cyan-400 cursor-pointer shrink-0 inline-flex items-center justify-center transition-colors",
                      isDark ? "border-white/10 hover:bg-white/5" : "border-slate-200 hover:bg-slate-100"
                    )}
                    title="Random 6-digit OTP"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={sendingTestOtp || connectedSessions.length === 0}
                className="w-full sm:w-auto px-5 py-2.5 rounded-md text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {sendingTestOtp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{sendingTestOtp ? "Sending Test OTP..." : "Send Dummy Test OTP Now"}</span>
              </button>
            </form>
          </div>

          {/* Right: Live WhatsApp Mobile Card Preview */}
          <div className="lg:col-span-5">
            <div className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-zinc-400">Live WhatsApp Preview</span>
                <span className="text-[10px] font-mono text-cyan-400">
                  {useBannerImage ? "Banner + OTP" : "Text-Only OTP"}
                </span>
              </div>

              <div className="rounded-2xl bg-[#0b141a] p-4 border border-white/10">
                <div className="max-w-[310px] rounded-xl bg-[#202c33] overflow-hidden shadow-lg" style={{ color: "#e9edef" }}>
                  {useBannerImage && (
                    bannerUrl ? (
                      <img
                        src={
                          bannerUrl.startsWith("rustfs://")
                            ? `/api/user/whatsapp/${id}/banner?v=${encodeURIComponent(bannerUrl)}`
                            : bannerUrl
                        }
                        alt="OTP Banner"
                        className="w-full max-h-48 object-cover"
                      />
                    ) : (
                      <div className="h-28 bg-gradient-to-br from-cyan-500/20 to-cyan-500/20 flex items-center justify-center text-xs border-b border-white/10" style={{ color: "#94a3b8" }}>
                        Upload Banner ({aspectPreset})
                      </div>
                    )
                  )}
                  <div className="p-3 space-y-2 text-[13px] leading-relaxed">
                    <div>
                      <div style={{ color: "#e9edef" }}>Kode verifikasi (OTP) Anda adalah:</div>
                      <div className="font-bold text-base tracking-wider mt-0.5" style={{ color: "#ffffff" }}>
                        {testOtpCode || "5521"}
                      </div>
                    </div>
                    <p className="text-xs" style={{ color: "#d1d7db" }}>{footerText}</p>
                    <div className="flex items-end justify-between text-[11px] pt-1">
                      <span className="font-bold" style={{ color: "#e9edef" }}>{brandName || "Masdika Cloud"}</span>
                      <span className="text-[10px]" style={{ color: "#8696a0" }}>14.59</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: REST API & KEYS */}
      {tab === "api" && (
        <div className="space-y-5">
          {/* API Key Generator */}
          <div className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                    WhatsApp OTP REST API Keys
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Use a scoped WHATSAPP key to send OTPs, images, and bulk notifications from your backend.
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard/whatsapp/docs"
                className="px-3 py-1.5 rounded-md text-xs font-bold border border-cyan-500/25 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center gap-1.5 self-start sm:self-auto"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Full API Reference</span>
              </Link>
            </div>

            {!apiKeys.some((k) => k.service === "WHATSAPP") && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key label (e.g. Production Auth Backend)"
                  className={cn("flex-1 rounded-xl px-3.5 py-2 text-xs border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <button
                  type="button"
                  onClick={handleGenerateApiKey}
                  disabled={generatingKey}
                  className="px-4 py-2 rounded-md text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{generatingKey ? "Generating..." : "Generate WhatsApp API Key"}</span>
                </button>
              </div>
            )}

            <div className="space-y-2">
              {apiKeys.map((k) => {
                const revealed = Boolean(revealedKeyIds[k.id]);
                const masked = `${k.key.slice(0, 14)}••••••••••••${k.key.slice(-4)}`;
                return (
                  <div
                    key={k.id}
                    className={cn("p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>{k.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/25">
                          {k.service}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-cyan-400 truncate mt-0.5">
                        {revealed ? k.key : masked}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRevealedKeyIds((p) => ({ ...p, [k.id]: !p[k.id] }))}
                        className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
                      >
                        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(k.key, `key-${k.id}`, "API Key copied")}
                        className="px-2.5 py-1.5 rounded-lg border border-cyan-500/25 bg-cyan-500/10 text-cyan-400 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        {copiedId === `key-${k.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>Copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevokeKeyTarget(k)}
                        className="p-2 rounded-lg border border-rose-500/20 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* REST API Endpoint Reference */}
          <div className={cn("p-5 rounded-2xl border space-y-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <h3 className={cn("text-xs font-bold uppercase tracking-wider", isDark ? "text-white" : "text-slate-900")}>
              Available REST API v1 Endpoints
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {[
                { method: "GET", path: "/api/v1/whatsapp", desc: "List active WhatsApp gateways, paired devices, & daily quota." },
                { method: "POST", path: "/api/v1/whatsapp/send", desc: "Send OTP, text, photo, video, document, location, or contact." },
                { method: "POST", path: "/api/v1/whatsapp/broadcast", desc: "Anti-ban bulk broadcast (up to 250 numbers or group JIDs)." },
                { method: "GET", path: "/api/v1/whatsapp/groups", desc: "List joined WhatsApp groups & JIDs for broadcast." },
                { method: "POST", path: "/api/v1/whatsapp/check-number", desc: "Verify active WhatsApp phone numbers before sending." },
                { method: "GET / PATCH", path: "/api/v1/whatsapp/auto-reply", desc: "Read or update Keyword Rules, AI LLM, Group Access & RAG." },
              ].map((ep) => (
                <div
                  key={ep.path}
                  className={cn(
                    "p-3 rounded-xl border space-y-1",
                    isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                  )}
                >
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 font-bold">{ep.method}</span>
                    <span className={cn("font-semibold truncate", isDark ? "text-zinc-200" : "text-slate-800")}>{ep.path}</span>
                  </div>
                  <p className="text-[11px] text-zinc-400">{ep.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* macOS Terminal Code Snippets (adaptive Light/Dark matching AI Gateway Playground) */}
          <div
            className={cn(
              "rounded-2xl border overflow-hidden shadow-2xs",
              isDark ? "border-zinc-800 bg-[#0d1117]" : "border-slate-200 bg-white"
            )}
          >
            <div
              className={cn(
                "px-3.5 py-2.5 border-b flex items-center justify-between gap-2",
                isDark ? "border-white/[0.08] bg-[#161b22]" : "border-slate-200 bg-slate-50"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
                </div>
                <HorizontalScrollRow isDark={isDark} className="flex-1 min-w-0" innerClassName="gap-1">
                  {(["curl", "laravel", "node", "php", "python", "go"] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setSnippetLang(l)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors shrink-0 whitespace-nowrap",
                        snippetLang === l
                          ? "bg-cyan-400 text-slate-950"
                          : isDark
                            ? "text-zinc-400 hover:text-white"
                            : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {l}
                    </button>
                  ))}
                </HorizontalScrollRow>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={cn("h-4 w-px shrink-0", isDark ? "bg-white/10" : "bg-slate-200")} aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => copyText(snippets[snippetLang], `snip-${snippetLang}`, "Snippet copied")}
                  className={cn(
                    "text-xs font-bold hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap",
                    isDark ? "text-cyan-400" : "text-cyan-600"
                  )}
                >
                  {copiedId === `snip-${snippetLang}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Copy Code</span>
                </button>
              </div>
            </div>
            <pre
              className="p-4 text-xs font-mono overflow-x-auto leading-relaxed"
              style={{
                backgroundColor: isDark ? "#0d1117" : "#ffffff",
                color: isDark ? "#e6edf3" : "#0f172a",
              }}
            >
              <code>{snippets[snippetLang]}</code>
            </pre>
          </div>
        </div>
      )}

      {/* TAB 4: WEBHOOKS & TOOLS */}
      {tab === "tools" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Webhook Config */}
          <form
            onSubmit={handleSaveWebhook}
            className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}
          >
            <h2 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <Webhook className="w-4 h-4 text-cyan-400" />
              Webhook &amp; Anti-Ban Presence
            </h2>
            <Select
              value={selectedToolSessionId || ""}
              onChange={(val) => setSelectedToolSessionId(Number(val))}
              placeholder="Select WhatsApp device..."
              className="h-[42px]"
              options={(service.sessions || []).map((s: any) => ({
                value: s.id,
                label: `${s.label} (${s.phone || s.status})`,
              }))}
            />
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="Optional Webhook URL (e.g. https://yourapp.com/api/webhooks/whatsapp)"
              className={cn("w-full h-[42px] rounded-xl px-4 text-sm border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900")}
            />
            <input
              type="text"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="HMAC Signing Secret (X-Masdika-Signature)"
              className={cn("w-full h-[42px] rounded-xl px-4 text-sm font-mono border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900")}
            />
            <div>
              <AdminCheckbox
                checked={simulateTyping}
                onChange={setSimulateTyping}
                label={<span className="text-xs">Simulate &quot;typing...&quot; presence before sending (Anti-Ban)</span>}
              />
            </div>
            <div className="pt-1">
              <button
                type="submit"
                disabled={savingWebhook || !selectedToolSessionId}
                className="w-full sm:w-auto px-4 py-2.5 rounded-md text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center"
              >
                {savingWebhook ? "Saving..." : "Save Webhook Settings"}
              </button>
            </div>
          </form>

          {/* Check Number & Groups */}
          <div className={cn("p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <h2 className={cn("text-sm font-bold flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              Number Checker &amp; Joined Groups
            </h2>
            <textarea
              rows={3}
              value={checkPhonesInput}
              onChange={(e) => setCheckPhonesInput(e.target.value)}
              placeholder="Enter phone numbers separated by newline or comma (e.g. 08123456789, 62857...)"
              className={cn("w-full rounded-xl px-3.5 py-2 text-xs font-mono border", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
            />
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCheckNumbers}
                disabled={checkingNumbers || connectedSessions.length === 0}
                className="w-full sm:w-auto px-4 py-2.5 rounded-md text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center"
              >
                {checkingNumbers ? "Checking..." : "Check WA Numbers"}
              </button>
              <button
                type="button"
                onClick={handleFetchGroups}
                disabled={loadingGroups || connectedSessions.length === 0}
                className={cn(
                  "w-full sm:w-auto px-4 py-2.5 rounded-md text-xs font-bold border text-cyan-400 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5",
                  isDark ? "border-white/10 hover:bg-white/5" : "border-slate-200 hover:bg-slate-50 text-cyan-700"
                )}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{loadingGroups ? "Loading..." : "List Joined Groups"}</span>
              </button>
              {(checkPhonesInput.trim() || checkResults || groups) && (
                <button
                  type="button"
                  onClick={() => {
                    setCheckPhonesInput("");
                    setCheckResults(null);
                    setGroups(null);
                  }}
                  className={cn(
                    "w-full sm:w-auto px-3.5 py-2.5 rounded-xl text-xs font-bold border cursor-pointer inline-flex items-center justify-center gap-1.5",
                    isDark ? "border-rose-500/25 text-rose-400 hover:bg-rose-500/10" : "border-rose-200 text-rose-600 hover:bg-rose-50"
                  )}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {checkResults && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                {checkResults.map((r, i) => (
                  <div
                    key={i}
                    className={cn(
                      "flex items-center justify-between gap-2 p-2.5 rounded-xl border",
                      isDark ? "bg-white/[0.03] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                    )}
                  >
                    <span className="font-mono truncate">{r.query}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={r.registered ? "text-cyan-400 font-bold" : "text-rose-400 font-bold"}>
                        {r.registered ? "REGISTERED" : "NOT ON WA"}
                      </span>
                      <button
                        type="button"
                        title="Remove from list"
                        onClick={() => {
                          const next = checkResults.filter((_, idx) => idx !== i);
                          setCheckResults(next.length > 0 ? next : null);
                          setCheckPhonesInput(next.map((item) => item.query).join(", "));
                        }}
                        className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {groups && (
              <div className="space-y-2">
                {groups.length > 0 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={toolGroupSearch}
                      onChange={(e) => setToolGroupSearch(e.target.value)}
                      placeholder="Search group name or @g.us ID..."
                      className={cn(
                        "w-full rounded-xl pl-8 pr-8 py-2 text-xs border focus:outline-none focus:border-cyan-400 transition-colors",
                        isDark
                          ? "bg-black/40 border-white/10 text-white placeholder:text-zinc-500"
                          : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400"
                      )}
                    />
                    {toolGroupSearch && (
                      <button
                        type="button"
                        onClick={() => setToolGroupSearch("")}
                        aria-label="Clear group search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
                  {groups
                    .filter((g) => {
                      const q = toolGroupSearch.trim().toLowerCase();
                      return !q || String(g.name || "").toLowerCase().includes(q) || String(g.id || "").toLowerCase().includes(q);
                    })
                    .map((g) => (
                      <div
                        key={g.id}
                        className={cn(
                          "flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border",
                          isDark ? "bg-white/[0.03] border-white/[0.06]" : "bg-slate-50 border-slate-200"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <WaGroupAvatar group={g} size="sm" />
                          <span className="font-semibold truncate">{g.name}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[10px] text-zinc-400 truncate max-w-[180px]">{g.id}</span>
                          <button
                            type="button"
                            onClick={() => copyText(g.id, `grp-${g.id}`, "Group JID copied")}
                            className="p-1 rounded-lg text-cyan-400 hover:bg-cyan-500/10 cursor-pointer"
                            title="Copy Group JID"
                          >
                            {copiedId === `grp-${g.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            title="Remove from list"
                            onClick={() => {
                              const next = groups.filter((item) => item.id !== g.id);
                              setGroups(next.length > 0 ? next : null);
                            }}
                            className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: DELIVERY LOGS */}
      {tab === "logs" && (
        <div className={cn("rounded-2xl border overflow-hidden", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
          <div className={cn("p-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3", isDark ? "border-white/[0.08]" : "border-slate-200")}>
            <div>
              <h2 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                WhatsApp Delivery Logs
              </h2>
              <p className="text-[11px] text-zinc-400">
                Real-time OTP &amp; message telemetry (30-day retention).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => {
                    setLogSearch(e.target.value);
                    setLogsPage(1);
                  }}
                  placeholder="Search recipient, status..."
                  className={cn("pl-8 pr-3 py-1.5 rounded-xl text-xs border", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
              </div>
              <button
                type="button"
                onClick={loadLogs}
                className="p-2 rounded-md border border-white/10 text-cyan-400 hover:bg-white/5 cursor-pointer"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", loadingLogs && "animate-spin")} />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={cn("text-[10px] uppercase font-bold", isDark ? "bg-white/[0.02] text-zinc-400" : "bg-slate-50 text-slate-500")}>
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Preview / Error</th>
                  <th className="px-4 py-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-zinc-500">
                      No delivery logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredLogs
                    .slice((logsPage - 1) * LOGS_PER_PAGE, logsPage * LOGS_PER_PAGE)
                    .map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-bold uppercase border",
                            l.status === "SENT"
                              ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                              : l.status === "QUEUED"
                                ? "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                                : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                          )}
                        >
                          {l.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono">{l.messageType}</td>
                      <td className="px-4 py-3 font-mono">{l.recipient}</td>
                      <td className="px-4 py-3 max-w-md truncate text-zinc-400">
                        {l.error ? <span className="text-rose-400">{l.error}</span> : l.preview || "-"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-zinc-500">
                        {new Date(l.eventTime).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {Math.ceil(filteredLogs.length / LOGS_PER_PAGE) > 1 && (
            <div className={cn("p-4 border-t", isDark ? "border-white/[0.06]" : "border-slate-200")}>
              <Pagination
                currentPage={logsPage}
                totalPages={Math.ceil(filteredLogs.length / LOGS_PER_PAGE)}
                onPageChange={setLogsPage}
              />
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <ConfirmModal
        isOpen={Boolean(pendingBannerUpload)}
        onClose={() => !uploadingBanner && setPendingBannerUpload(null)}
        onConfirm={confirmBannerUpload}
        title="Upload OTP Banner Image?"
        description={`Image "${pendingBannerUpload?.filename || ""}" is ready (${aspectPreset}). Confirm to save it as your OTP banner.`}
        confirmText={uploadingBanner ? "Uploading..." : "Upload"}
        cancelText="Cancel"
        variant="success"
        isLoading={uploadingBanner}
      >
        {pendingBannerUpload?.dataUrl && (
          <div className={cn("mt-3 rounded-xl border overflow-hidden", isDark ? "bg-[#0a0a0c] border-white/10" : "bg-slate-50 border-slate-200")}>
            <img src={pendingBannerUpload.dataUrl} alt="Banner Preview" className="w-full max-h-44 object-contain" />
          </div>
        )}
      </ConfirmModal>
      <ConfirmModal
        isOpen={showRemoveBannerModal}
        onClose={() => !removingBanner && setShowRemoveBannerModal(false)}
        onConfirm={confirmRemoveBanner}
        title="Remove OTP Banner Image?"
        description="This will remove the banner image from your OTP template and switch to clean text-only OTPs."
        confirmText={removingBanner ? "Removing..." : "Remove Image"}
        cancelText="Cancel"
        variant="danger"
        isLoading={removingBanner}
      />
      <ConfirmModal
        isOpen={Boolean(deleteSessionTarget)}
        onClose={() => !deletingSession && setDeleteSessionTarget(null)}
        onConfirm={handleDeleteSession}
        title="Remove WhatsApp Device?"
        description={`Disconnect and remove "${deleteSessionTarget?.label}"? You will need to scan QR again to reconnect this number.`}
        confirmText={deletingSession ? "Removing..." : "Remove Device"}
        cancelText="Cancel"
        variant="danger"
        isLoading={deletingSession}
      />
      <ConfirmModal
        isOpen={Boolean(revokeKeyTarget)}
        onClose={() => !revokingKey && setRevokeKeyTarget(null)}
        onConfirm={handleRevokeKey}
        title="Revoke WhatsApp API Key?"
        description={`Applications using "${revokeKeyTarget?.name}" will immediately lose access.`}
        confirmText={revokingKey ? "Revoking..." : "Revoke Key"}
        cancelText="Cancel"
        variant="danger"
        isLoading={revokingKey}
      />
      <ConfirmModal
        isOpen={showTerminateModal}
        onClose={() => !terminating && setShowTerminateModal(false)}
        onConfirm={handleTerminateService}
        title="Terminate WhatsApp OTP Gateway?"
        description={`This will permanently disconnect all devices and terminate "${service.name}".`}
        confirmText={terminating ? "Terminating..." : "Yes, Terminate"}
        cancelText="Cancel"
        variant="danger"
        isLoading={terminating}
      />

      {/* Zero-Data-Loss Scale / Upgrade Plan Modal matching EmailScaleModal */}
      {showUpgradeModal && (() => {
        const targetPlan = plans.find((p) => p.id === selectedUpgradePlanId) || plans[0];
        const currentMonthly = service.monthlyPrice || 0;
        const netDelta = targetPlan.monthlyPrice - currentMonthly;
        const isTargetCurrent =
          targetPlan.name.toLowerCase() === String(service.planName || "").toLowerCase() ||
          String(service.planName || "").toLowerCase().startsWith(targetPlan.name.toLowerCase());

        return (
          <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div className={cn("w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]", isDark ? "bg-[#09090b] border-white/[0.12]" : "bg-white border-slate-200")}>
              {/* Header */}
              <div className={cn("px-5 py-4 border-b flex items-center justify-between gap-3", isDark ? "bg-[#0f1015] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                      Scale WhatsApp Gateway Resources
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Seamlessly upgrade device slots and daily OTP limits for <strong className={isDark ? "text-white" : "text-slate-900"}>{service.name}</strong> without data loss.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUpgradeModal(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
                {/* Zero-Data-Loss Banner */}
                <div className={cn("p-3.5 rounded-xl border flex items-start gap-3", isDark ? "bg-cyan-500/10 border-cyan-500/25" : "bg-cyan-50 border-cyan-200")}>
                  <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-0.5">
                    <div className="font-bold text-cyan-400">Zero-Data-Loss Rolling Upgrade</div>
                    <p className={cn("leading-relaxed", isDark ? "text-cyan-200/80" : "text-cyan-800")}>
                      Your paired WhatsApp devices, delivery logs, API keys, and custom banners are 100% preserved. Device slots and daily limits are updated dynamically.
                    </p>
                  </div>
                </div>

                {/* Tier Selection */}
                <div className="space-y-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    SELECT TARGET RESOURCE TIER
                  </div>
                  {plans.map((plan) => {
                    const isCurrent =
                      plan.name.toLowerCase() === String(service.planName || "").toLowerCase() ||
                      String(service.planName || "").toLowerCase().startsWith(plan.name.toLowerCase());
                    const tooFewDevices = plan.maxDevices < (service.sessions?.length || 0);
                    const selected = plan.id === selectedUpgradePlanId;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        disabled={tooFewDevices}
                        onClick={() => setSelectedUpgradePlanId(plan.id)}
                        className={cn(
                          "w-full p-3.5 rounded-xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                          selected
                            ? "bg-cyan-500/10 border-cyan-400"
                            : isDark
                              ? "bg-[#0a0a0c] border-white/[0.08] hover:border-white/20"
                              : "bg-slate-50 border-slate-200 hover:border-slate-300"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={cn(
                              "w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0",
                              selected ? "border-cyan-400" : "border-zinc-600"
                            )}
                          >
                            {selected && <div className="w-2 h-2 rounded-full bg-cyan-400" />}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={cn("text-xs sm:text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>
                                {plan.name}
                              </span>
                              {isCurrent && (
                                <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold border", isDark ? "bg-white/[0.08] text-zinc-300 border-white/10" : "bg-slate-200 text-slate-700 border-slate-300")}>
                                  Current Tier
                                </span>
                              )}
                              {plan.popular && !isCurrent && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                                  Popular
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400 mt-1">
                              <span className="inline-flex items-center gap-1">
                                <Smartphone className="w-3 h-3 text-cyan-400" />
                                {plan.maxDevices} {plan.maxDevices === 1 ? "Device" : "Devices"}
                              </span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1">
                                <Send className="w-3 h-3 text-cyan-400" />
                                {plan.dailySendLimit.toLocaleString("id-ID")} msgs/day
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className={cn("text-xs sm:text-sm font-black font-mono", isDark ? "text-white" : "text-slate-900")}>
                            {formatRupiah(plan.monthlyPrice)}
                            <span className="text-[10px] font-normal text-zinc-400">/mo</span>
                          </div>
                          <div className={cn("text-[10px] font-bold", tooFewDevices ? "text-rose-400" : "text-emerald-400")}>
                            • {tooFewDevices ? "Paired > Limit" : "Available"}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Price Adjustment Summary */}
                <div className={cn("p-4 rounded-xl border space-y-2 text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Current Tier ({formatWaPlanName(service.planName)}):</span>
                    <span className={cn("font-mono font-bold", isDark ? "text-zinc-200" : "text-slate-700")}>
                      {formatRupiah(currentMonthly)}/month
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Target Tier ({targetPlan.name}):</span>
                    <span className={cn("font-mono font-bold", isDark ? "text-zinc-200" : "text-slate-700")}>
                      {formatRupiah(targetPlan.monthlyPrice)}/month
                    </span>
                  </div>
                  <div className={cn("pt-2 border-t flex justify-between font-bold", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                    <span className={isDark ? "text-white" : "text-slate-900"}>Net Price Adjustment:</span>
                    <span className={cn("font-mono", netDelta > 0 ? "text-cyan-400" : netDelta < 0 ? "text-emerald-400" : "text-zinc-400")}>
                      {netDelta === 0
                        ? "No Change"
                        : `${netDelta > 0 ? "+" : "-"}${formatRupiah(Math.abs(netDelta))}/month`}
                    </span>
                  </div>
                </div>
              </div>

              <div className={cn("px-5 py-3.5 border-t flex items-center justify-end gap-2", isDark ? "bg-[#0f1015] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <button
                  type="button"
                  onClick={() => setShowUpgradeModal(false)}
                  className={cn("px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:text-white" : "border-slate-200 text-slate-700 hover:bg-slate-100")}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={upgradingPlan || !selectedUpgradePlanId || isTargetCurrent}
                  onClick={handleUpgradePlan}
                  className="px-5 py-2 rounded-md text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {upgradingPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrendingUp className="w-3.5 h-3.5" />}
                  <span>{upgradingPlan ? "Upgrading..." : "Confirm Scale"}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
