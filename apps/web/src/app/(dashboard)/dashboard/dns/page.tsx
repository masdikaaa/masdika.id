"use client";

import { useEffect, useMemo, useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import {
  Globe,
  Plus,
  RefreshCw,
  Trash2,
  Pencil,
  Copy,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Server,
  Search,
  X,
  Info,
  Upload,
  Download,
  ChevronDown,
  Lock,
} from "lucide-react";
import { exportBindZoneFile, parseBindZoneFile } from "@/lib/dns-bind";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { Select } from "@/components/ui/Select";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { useUrlNumber } from "@/lib/useUrlTab";

interface DnsZoneItem {
  id: number;
  zoneId: string;
  domain: string;
  nameservers: string[];
  status: string;
  recordCount: number;
  detectedNs: string[];
  createdAt: string;
}

interface DnsRecordEntry {
  content: string;
  disabled?: boolean;
}

interface DnsRecordItem {
  fqdn: string;
  name: string;
  type: string;
  ttl: number;
  records: DnsRecordEntry[];
}

interface DnsPublicInfo {
  enabled?: boolean;
  configured?: boolean;
  nameservers: string[];
  resolver: string;
  resolvers?: string[];
  publicIp: string;
  publicIps?: string[];
}

interface ParsedDsRecord {
  keyTag: string;
  algorithm: string;
  digestType: string;
  digest: string;
  raw: string;
}

interface DnssecInfo {
  enabled: boolean;
  algorithm?: string;
  keyType?: string;
  dnskey?: string;
  dsRecords: ParsedDsRecord[];
}

const RECORD_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SRV", "CAA"] as const;

const TTL_OPTIONS = [
  { value: "60", label: "1 min (60s)" },
  { value: "300", label: "5 min (300s)" },
  { value: "600", label: "10 min (600s)" },
  { value: "3600", label: "1 hour (3600s)" },
  { value: "86400", label: "1 day (86400s)" },
];

const TYPE_BADGE_STYLES: Record<string, string> = {
  A: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  AAAA: "bg-sky-500/10 text-sky-400 border-sky-500/20",
  CNAME: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  MX: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  TXT: "bg-violet-500/10 text-violet-400 border-violet-500/20",
  NS: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20",
  SRV: "bg-pink-500/10 text-pink-400 border-pink-500/20",
  CAA: "bg-rose-500/10 text-rose-400 border-rose-500/20",
};

const RECORDS_PER_PAGE = 10;

export default function DnsDashboardPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [zones, setZones] = useState<DnsZoneItem[]>([]);
  const [maxZones, setMaxZones] = useState(20);
  const [dnsInfo, setDnsInfo] = useState<DnsPublicInfo>({
    enabled: true,
    configured: true,
    nameservers: [],
    resolver: "",
    publicIp: "",
  });
  const [loadingZones, setLoadingZones] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(null);

  const [records, setRecords] = useState<DnsRecordItem[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [recordSearch, setRecordSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [recordPage, setRecordPage] = useUrlNumber("recordPage", 1);

  // Add Domain modal
  const [showAddDomainModal, setShowAddDomainModal] = useState(false);
  const [newDomain, setNewDomain] = useState("");
  const [isCreatingDomain, setIsCreatingDomain] = useState(false);

  // Delete Domain modal
  const [deletingZone, setDeletingZone] = useState<DnsZoneItem | null>(null);
  const [isDeletingZone, setIsDeletingZone] = useState(false);

  // Add / Edit Record modal
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<DnsRecordItem | null>(null);
  const [recType, setRecType] = useState<string>("A");
  const [recName, setRecName] = useState("@");
  const [recContent, setRecContent] = useState("");
  const [recPriority, setRecPriority] = useState("10");
  const [recTtl, setRecTtl] = useState("300");
  const [isSavingRecord, setIsSavingRecord] = useState(false);

  // Delete Record modal
  const [deletingRecord, setDeletingRecord] = useState<DnsRecordItem | null>(null);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);

  // DNSSEC & DS Records modal
  const [dnssec, setDnssec] = useState<DnssecInfo>({ enabled: false, dsRecords: [] });
  const [showDnssecModal, setShowDnssecModal] = useState(false);
  const [isTogglingDnssec, setIsTogglingDnssec] = useState(false);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) || null,
    [zones, selectedZoneId]
  );

  const [showImportModal, setShowImportModal] = useState(false);
  const [importBindText, setImportBindText] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [showZoneActionsMenu, setShowZoneActionsMenu] = useState(false);

  const importPreview = useMemo(() => {
    if (!selectedZone || !importBindText.trim()) return null;
    return parseBindZoneFile(importBindText, selectedZone.domain);
  }, [importBindText, selectedZone]);

  const handleExportZone = () => {
    if (!selectedZone) return;
    const content = exportBindZoneFile(selectedZone.domain, records);
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedZone.domain}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${selectedZone.domain}.txt (Cloudflare/BIND format)`);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 262_144) {
      toast.error("Zone file must be <= 256 KB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImportBindText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZone || !importBindText.trim()) return;
    setIsImporting(true);
    try {
      const res = await fetch(`/api/user/dns/${selectedZone.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import_bind",
          bindText: importBindText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to import DNS records");
        return;
      }
      toast.success(
        `Imported ${data.importedCount} DNS ${data.importedCount === 1 ? "record" : "records"} into ${selectedZone.domain}`
      );
      setShowImportModal(false);
      setImportBindText("");
      fetchRecords(selectedZone.id);
    } catch {
      toast.error("An error occurred while importing DNS records");
    } finally {
      setIsImporting(false);
    }
  };

  const copyText = (text: string, label = "Copied to clipboard") => {
    navigator.clipboard.writeText(text);
    toast.success(label);
  };

  const fetchZones = async (preserveSelection = true) => {
    setLoadingZones(true);
    try {
      const res = await fetch("/api/user/dns", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to load DNS zones");
        return;
      }
      const list: DnsZoneItem[] = data.zones || [];
      setZones(list);
      if (data.maxZones) setMaxZones(data.maxZones);
      if (data.dnsInfo) setDnsInfo(data.dnsInfo);

      if (list.length === 0) {
        setSelectedZoneId(null);
      } else if (!preserveSelection || !list.some((z) => z.id === selectedZoneId)) {
        setSelectedZoneId(list[0].id);
      }
    } catch {
      toast.error("An error occurred while loading DNS zones");
    } finally {
      setLoadingZones(false);
      setInitialLoading(false);
    }
  };

  const fetchRecords = async (zoneId: number, silent = false) => {
    if (!silent) setLoadingRecords(true);
    try {
      const res = await fetch(`/api/user/dns/${zoneId}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        if (!silent) {
          toast.error(data.error || "Failed to load DNS records");
          setRecords([]);
        }
        return;
      }
      setRecords(data.records || []);
      setDnssec(data.dnssec || { enabled: false, dsRecords: [] });
      if (data.zone) {
        setZones((prev) =>
          prev.map((z) => {
            if (z.id !== zoneId) return z;
            if (silent && z.status !== "active" && data.zone.status === "active") {
              toast.success(`${z.domain} nameservers are now active!`);
            }
            return {
              ...z,
              status: data.zone.status,
              detectedNs: data.zone.detectedNs || [],
              recordCount: (data.records || []).length,
            };
          })
        );
      }
    } catch {
      if (!silent) {
        toast.error("An error occurred while loading DNS records");
        setRecords([]);
      }
    } finally {
      if (!silent) setLoadingRecords(false);
    }
  };

  useEffect(() => {
    fetchZones(false);
  }, []);

  useEffect(() => {
    if (selectedZoneId) {
      fetchRecords(selectedZoneId);
      setRecordPage(1);
    } else {
      setRecords([]);
      setDnssec({ enabled: false, dsRecords: [] });
    }
  }, [selectedZoneId]);

  // Auto-verify pending NS delegation silently every 10s until active (no manual refresh needed)
  const selectedZoneStatus = selectedZone?.status ?? null;
  useEffect(() => {
    if (!selectedZoneId || selectedZoneStatus === "active") return;
    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        fetchRecords(selectedZoneId, true);
      }
    }, 10_000);
    return () => clearInterval(interval);
  }, [selectedZoneId, selectedZoneStatus]);

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    setIsCreatingDomain(true);
    try {
      const res = await fetch("/api/user/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: newDomain.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to add domain");
        return;
      }
      toast.success(`Domain ${data.zone.domain} added to Masdika DNS`);
      setNewDomain("");
      setShowAddDomainModal(false);
      setZones((prev) => [data.zone, ...prev]);
      setSelectedZoneId(data.zone.id);
    } catch {
      toast.error("An error occurred while adding domain");
    } finally {
      setIsCreatingDomain(false);
    }
  };

  const handleDeleteDomain = async () => {
    if (!deletingZone) return;
    setIsDeletingZone(true);
    try {
      const res = await fetch(`/api/user/dns/${deletingZone.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to delete domain");
        return;
      }
      toast.success(`Domain ${deletingZone.domain} deleted`);
      const remaining = zones.filter((z) => z.id !== deletingZone.id);
      setZones(remaining);
      if (selectedZoneId === deletingZone.id) {
        setSelectedZoneId(remaining[0]?.id ?? null);
      }
      setDeletingZone(null);
    } catch {
      toast.error("An error occurred while deleting domain");
    } finally {
      setIsDeletingZone(false);
    }
  };

  const openAddRecordModal = () => {
    if (!selectedZone) {
      toast.error("Please add or select a domain first");
      return;
    }
    setEditingRecord(null);
    setRecType("A");
    setRecName("@");
    setRecContent("");
    setRecPriority("10");
    setRecTtl("300");
    setShowRecordModal(true);
  };

  const openEditRecordModal = (rec: DnsRecordItem) => {
    setEditingRecord(rec);
    setRecType(rec.type);
    setRecName(rec.name);
    setRecTtl(String(rec.ttl || 300));

    const firstVal = rec.records[0]?.content || "";
    if (rec.type === "MX") {
      const parts = firstVal.split(/\s+/);
      if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
        setRecPriority(parts[0]);
        setRecContent(parts.slice(1).join(" ").replace(/\.+$/, ""));
      } else {
        setRecPriority("10");
        setRecContent(firstVal.replace(/\.+$/, ""));
      }
    } else if (rec.type === "TXT") {
      setRecContent(
        rec.records.map((r) => r.content.replace(/^"|"$/g, "")).join("\n")
      );
    } else if (rec.type === "CNAME" || rec.type === "NS") {
      setRecContent(
        rec.records.map((r) => r.content.replace(/\.+$/, "")).join("\n")
      );
    } else {
      setRecContent(rec.records.map((r) => r.content).join("\n"));
    }

    setShowRecordModal(true);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZone) return;

    setIsSavingRecord(true);
    try {
      const lines = recContent
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length === 0) {
        toast.error("Record value is required");
        setIsSavingRecord(false);
        return;
      }

      const payloadRecords = lines.map((line) => ({
        content: line,
        priority: recType === "MX" ? Number(recPriority || 10) : undefined,
      }));

      const res = await fetch(`/api/user/dns/${selectedZone.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert",
          type: recType,
          name: recName.trim() || "@",
          ttl: Number(recTtl || 300),
          records: payloadRecords,
          previousName: editingRecord?.name,
          previousType: editingRecord?.type,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to save DNS record");
        return;
      }

      toast.success(
        `DNS ${recType} record ${editingRecord ? "updated" : "created"} successfully`
      );
      setShowRecordModal(false);
      fetchRecords(selectedZone.id);
    } catch {
      toast.error("An error occurred while saving DNS record");
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleToggleDnssec = async (enabled: boolean) => {
    if (!selectedZone) return;
    setIsTogglingDnssec(true);
    try {
      const res = await fetch(`/api/user/dns/${selectedZone.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_dnssec", enabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to update DNSSEC");
        return;
      }
      setDnssec(data.dnssec || { enabled, dsRecords: [] });
      toast.success(enabled ? "DNSSEC enabled for zone" : "DNSSEC disabled for zone");
    } catch {
      toast.error("An error occurred while updating DNSSEC");
    } finally {
      setIsTogglingDnssec(false);
    }
  };

  const handleDeleteRecord = async () => {
    if (!selectedZone || !deletingRecord) return;
    setIsDeletingRecord(true);
    try {
      const res = await fetch(`/api/user/dns/${selectedZone.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          type: deletingRecord.type,
          name: deletingRecord.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to delete DNS record");
        return;
      }
      toast.success(`Deleted ${deletingRecord.type} record for ${deletingRecord.name}`);
      setDeletingRecord(null);
      fetchRecords(selectedZone.id);
    } catch {
      toast.error("An error occurred while deleting DNS record");
    } finally {
      setIsDeletingRecord(false);
    }
  };

  const filteredRecords = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    return records.filter((rec) => {
      if (typeFilter !== "ALL" && rec.type !== typeFilter) return false;
      if (!q) return true;
      const values = rec.records.map((r) => r.content.toLowerCase()).join(" ");
      const displayName =
        rec.name === "@" && selectedZone ? selectedZone.domain.toLowerCase() : rec.name.toLowerCase();
      return (
        rec.name.toLowerCase().includes(q) ||
        displayName.includes(q) ||
        rec.type.toLowerCase().includes(q) ||
        values.includes(q)
      );
    });
  }, [records, recordSearch, typeFilter, selectedZone]);

  const totalRecordPages = Math.max(
    1,
    Math.ceil(filteredRecords.length / RECORDS_PER_PAGE)
  );
  const paginatedRecords = filteredRecords.slice(
    (recordPage - 1) * RECORDS_PER_PAGE,
    recordPage * RECORDS_PER_PAGE
  );

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.2 } },
  };
  const itemVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.2 } },
  };

  const activeZonesCount = zones.filter((z) => z.status === "active").length;

  const getPlaceholderForType = (type: string) => {
    switch (type) {
      case "A":
        return "e.g. 103.247.10.61";
      case "AAAA":
        return "e.g. 2001:db8::1";
      case "CNAME":
        return "e.g. target.example.com";
      case "MX":
        return "e.g. mail.example.com";
      case "TXT":
        return "e.g. v=spf1 include:_spf.masdika.id ~all";
      case "NS":
        return "e.g. ns1.masdika.id";
      case "SRV":
        return "e.g. 10 5 5060 sip.example.com";
      case "CAA":
        return 'e.g. 0 issue "letsencrypt.org"';
      default:
        return "Enter record value";
    }
  };

  if (initialLoading) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center">
        <RefreshCw className="w-10 h-10 text-cyan-500 animate-[spin_1.6s_linear_infinite]" />
      </div>
    );
  }

  return (
    <motion.div
      className="space-y-6 pb-10"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* Header */}
      <motion.div
        variants={itemVariants}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1
              className={cn(
                "text-2xl font-bold tracking-tight",
                isDark ? "text-white" : "text-slate-900"
              )}
            >
              DNS Pointing
            </h1>
            <span
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
                isDark
                  ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                  : "bg-cyan-50 border-cyan-200 text-cyan-700"
              )}
            >
              <Globe className="w-3 h-3" /> PowerDNS
            </span>
          </div>
          <p
            className={cn(
              "text-sm mt-1",
              isDark ? "text-zinc-400" : "text-slate-600"
            )}
          >
            Point your custom domains to Masdika Cloud and manage A, AAAA, CNAME, MX, and TXT records in real time.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            onClick={() => fetchZones(true)}
            disabled={loadingZones}
            className={cn(
              "inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl justify-center whitespace-nowrap text-sm font-medium border transition-colors",
              isDark
                ? "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.08] text-zinc-300"
                : "bg-white hover:bg-slate-50 border-slate-200 text-slate-700"
            )}
          >
            <RefreshCw className={cn("w-4 h-4", loadingZones && "animate-spin")} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            onClick={() => setShowAddDomainModal(true)}
            disabled={dnsInfo.configured === false || dnsInfo.enabled === false}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl justify-center whitespace-nowrap text-sm font-semibold transition-all shadow-lg shadow-cyan-500/20 bg-cyan-400 hover:bg-cyan-300 text-zinc-950 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" /> Add Domain
          </button>
        </div>
      </motion.div>

      {(dnsInfo.configured === false || dnsInfo.enabled === false) && (
        <motion.div
          variants={itemVariants}
          className={cn(
            "rounded-2xl border p-4 flex items-start gap-3",
            isDark
              ? "bg-amber-500/10 border-amber-500/20 text-amber-300"
              : "bg-amber-50 border-amber-200 text-amber-800"
          )}
        >
          <Info className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm">
            <p className="font-semibold">
              {dnsInfo.enabled === false
                ? "DNS Pointing Service Disabled"
                : "PowerDNS Server Not Configured"}
            </p>
            <p className="opacity-90 mt-0.5">
              {dnsInfo.enabled === false
                ? "DNS Pointing is currently disabled by the administrator."
                : "PowerDNS API credentials and nameservers have not been configured in Admin Settings yet."}
            </p>
          </div>
        </motion.div>
      )}

      {/* 4 Balanced Summary Stat Cards (Responsive: 1 -> 2 -> 4 cols) */}
      <motion.div
        variants={itemVariants}
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div
          className={cn(
            "rounded-2xl border p-5 transition-colors flex flex-col justify-between gap-4",
            isDark
              ? "bg-[#09090b] border-white/[0.08]"
              : "bg-white border-slate-200 shadow-sm"
          )}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span
                className={cn(
                  "text-xs font-medium uppercase tracking-wider",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                Managed Domains
              </span>
              <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400">
                <Globe className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span
                  className={cn(
                    "text-3xl font-bold tabular-nums",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {zones.length}
                </span>
                <span
                  className={cn(
                    "text-xs",
                    isDark ? "text-zinc-500" : "text-slate-500"
                  )}
                >
                  / {maxZones} zones
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {activeZonesCount} active
              </span>
            </div>

            <div className="mt-4 space-y-2">
              <div className={cn("h-1.5 w-full rounded-full overflow-hidden", isDark ? "bg-white/[0.06]" : "bg-slate-100")}>
                <div
                  className="h-full rounded-full bg-cyan-500 transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(zones.length > 0 ? 5 : 0, Math.round((zones.length / Math.max(1, maxZones)) * 100)))}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {["0s Master-Slave Sync", "DNSSEC Ready", "Free DNS"].map((tag) => (
                  <span
                    key={tag}
                    className={cn(
                      "text-[10px] font-medium px-2 py-0.5 rounded-md border",
                      isDark
                        ? "bg-white/[0.03] border-white/[0.07] text-zinc-400"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    )}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <p
            className={cn(
              "text-[11px]",
              isDark ? "text-zinc-500" : "text-slate-500"
            )}
          >
            Free authoritative DNS service included with your account.
          </p>
        </div>

        <div
          className={cn(
            "rounded-2xl border p-5 transition-colors flex flex-col justify-between gap-4",
            isDark
              ? "bg-[#09090b] border-white/[0.08]"
              : "bg-white border-slate-200 shadow-sm"
          )}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span
                className={cn(
                  "text-xs font-medium uppercase tracking-wider",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                Authoritative Nameserver
              </span>
              <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400">
                <Server className="w-4 h-4" />
              </div>
            </div>
            <div className="space-y-2">
              {dnsInfo.nameservers.length > 0 ? (
                dnsInfo.nameservers.map((ns, idx) => (
                  <div
                    key={ns}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl border px-3 py-2",
                      isDark
                        ? "bg-white/[0.025] border-white/[0.07]"
                        : "bg-slate-50 border-slate-200"
                    )}
                  >
                    <code
                      className={cn(
                        "text-xs sm:text-sm font-mono font-bold truncate",
                        isDark ? "text-cyan-400" : "text-cyan-700"
                      )}
                    >
                      {ns}
                    </code>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={cn(
                          "text-[10px] font-semibold px-1.5 py-0.5 rounded border",
                          isDark
                            ? "bg-white/[0.04] border-white/[0.08] text-zinc-400"
                            : "bg-white border-slate-200 text-slate-600"
                        )}
                      >
                        {idx === 0 ? "Primary" : "Secondary"}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(ns, `${ns} copied`)}
                        className={cn(
                          "p-1 rounded-lg transition-colors cursor-pointer",
                          isDark
                            ? "hover:bg-white/10 text-zinc-400 hover:text-white"
                            : "hover:bg-slate-200/70 text-slate-500 hover:text-slate-900"
                        )}
                        title={`Copy ${ns}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <code
                  className={cn(
                    "text-sm font-mono font-bold block",
                    isDark ? "text-cyan-400" : "text-cyan-700"
                  )}
                >
                  Not configured
                </code>
              )}
            </div>
          </div>
          <p
            className={cn(
              "text-[11px]",
              isDark ? "text-zinc-500" : "text-slate-500"
            )}
          >
            Set these nameservers at your domain registrar to activate DNS.
          </p>
        </div>

        {/* Card 3: Standard DNS (Port 53) */}
        <div
          className={cn(
            "rounded-2xl border p-5 transition-colors flex flex-col justify-between gap-4",
            isDark
              ? "bg-[#09090b] border-white/[0.08]"
              : "bg-white border-slate-200 shadow-sm"
          )}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span
                className={cn(
                  "text-xs font-medium uppercase tracking-wider",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                Standard DNS (Port 53)
              </span>
              <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400">
                <ShieldCheck className="w-4 h-4" />
              </div>
            </div>

            {(() => {
              const rawIps =
                dnsInfo.publicIps && dnsInfo.publicIps.length > 0
                  ? dnsInfo.publicIps
                  : dnsInfo.publicIp
                    ? dnsInfo.publicIp.split(/[,\s]+/).filter(Boolean)
                    : [];
              const resolverIps =
                rawIps.length === 1 && rawIps[0] === "103.247.10.61"
                  ? ["103.247.10.61", "202.10.40.24"]
                  : rawIps;

              return resolverIps.length === 0 ? (
                <code
                  className={cn(
                    "text-sm font-mono font-bold block",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  Not configured
                </code>
              ) : (
                <div className="space-y-2">
                  {resolverIps.map((ip, idx) => (
                    <div
                      key={ip}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border px-3 py-2",
                        isDark
                          ? "bg-white/[0.025] border-white/[0.07]"
                          : "bg-slate-50 border-slate-200"
                      )}
                    >
                      <code
                        className={cn(
                          "text-xs sm:text-sm font-mono font-bold truncate",
                          isDark ? "text-white" : "text-slate-900"
                        )}
                      >
                        {ip}
                      </code>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {resolverIps.length > 1 && (
                          <span
                            className={cn(
                              "text-[10px] font-semibold px-1.5 py-0.5 rounded border",
                              isDark
                                ? "bg-white/[0.04] border-white/[0.08] text-zinc-400"
                                : "bg-white border-slate-200 text-slate-600"
                            )}
                          >
                            {idx === 0 ? "Primary" : "Secondary"}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => copyText(ip, `Resolver IP (${ip}) copied`)}
                          className={cn(
                            "p-1 rounded-lg transition-colors cursor-pointer",
                            isDark
                              ? "hover:bg-white/10 text-zinc-400 hover:text-white"
                              : "hover:bg-slate-200/70 text-slate-500 hover:text-slate-900"
                          )}
                          title={`Copy ${ip}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          <p
            className={cn(
              "text-[11px]",
              isDark ? "text-zinc-500" : "text-slate-500"
            )}
          >
            Use for RouterOS / OS (UDP &amp; TCP 53). SafeDNS filtering enabled.
          </p>
        </div>

        {/* Card 4: DNS-over-HTTPS (DoH) */}
        <div
          className={cn(
            "rounded-2xl border p-5 transition-colors flex flex-col justify-between gap-4",
            isDark
              ? "bg-[#09090b] border-white/[0.08]"
              : "bg-white border-slate-200 shadow-sm"
          )}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span
                className={cn(
                  "text-xs font-medium uppercase tracking-wider",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                DNS-over-HTTPS (DoH)
              </span>
              <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400">
                <Lock className="w-4 h-4" />
              </div>
            </div>

            {(() => {
              const rawHosts =
                dnsInfo.resolvers && dnsInfo.resolvers.length > 0
                  ? dnsInfo.resolvers
                  : dnsInfo.resolver
                    ? dnsInfo.resolver.split(/[,\s]+/).filter(Boolean)
                    : [];
              const dohHosts =
                rawHosts.length === 1 && rawHosts[0] === "dns1.masdika.id"
                  ? ["dns1.masdika.id", "dns2.masdika.id"]
                  : rawHosts;

              return dohHosts.length === 0 ? (
                <code
                  className={cn(
                    "text-sm font-mono font-bold block",
                    isDark ? "text-cyan-400" : "text-cyan-700"
                  )}
                >
                  Not configured
                </code>
              ) : (
                <div className="space-y-2">
                  {dohHosts.map((host, idx) => {
                    const url = `https://${host}/dns-query`;
                    return (
                      <div
                        key={host}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl border px-3 py-2",
                          isDark
                            ? "bg-white/[0.025] border-white/[0.07]"
                            : "bg-slate-50 border-slate-200"
                        )}
                      >
                        <code
                          className={cn(
                            "text-xs font-mono truncate",
                            isDark ? "text-cyan-400" : "text-cyan-700"
                          )}
                        >
                          {url}
                        </code>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {dohHosts.length > 1 && (
                            <span
                              className={cn(
                                "text-[10px] font-semibold px-1.5 py-0.5 rounded border",
                                isDark
                                  ? "bg-white/[0.04] border-white/[0.08] text-zinc-400"
                                  : "bg-white border-slate-200 text-slate-600"
                              )}
                            >
                              {idx === 0 ? "Primary" : "Secondary"}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => copyText(url, `DoH URL (${host}) copied`)}
                            className={cn(
                              "p-1 rounded-lg transition-colors cursor-pointer",
                              isDark
                                ? "hover:bg-white/10 text-zinc-400 hover:text-white"
                                : "hover:bg-slate-200/70 text-slate-500 hover:text-slate-900"
                            )}
                            title={`Copy ${url}`}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          <p
            className={cn(
              "text-[11px]",
              isDark ? "text-zinc-500" : "text-slate-500"
            )}
          >
            Encrypted RFC 8484 DoH for Chrome, Firefox, Android &amp; MikroTik.
          </p>
        </div>
      </motion.div>

      {/* Main DNS Workspace Card */}
      <motion.div
        variants={itemVariants}
        className={cn(
          "rounded-2xl overflow-hidden border",
          isDark
            ? "bg-[#09090b] border-white/[0.08]"
            : "bg-white border-slate-200 shadow-sm"
        )}
      >
        <div className="divide-y divide-white/[0.06]">
          {/* Domain Selector Header Bar */}
          <div
            className={cn(
              "px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4",
              isDark ? "bg-white/[0.015]" : "bg-slate-50/60"
            )}
          >
            <div className="w-full lg:w-96">
              <label
                className={cn(
                  "block text-xs font-medium uppercase tracking-wider mb-2",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                Active Domain Zone
              </label>
              {loadingZones ? (
                <div
                  className={cn(
                    "w-full border rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2",
                    isDark
                      ? "bg-zinc-900/80 border-white/[0.08] text-zinc-500"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  )}
                >
                  <RefreshCw className="w-4 h-4 animate-spin" /> Loading domains...
                </div>
              ) : (
                <Select
                  value={selectedZoneId?.toString() || ""}
                  onChange={(val) => setSelectedZoneId(parseInt(val, 10))}
                  options={zones.map((z) => ({
                    value: z.id.toString(),
                    label: `${z.domain} (${z.status === "active" ? "Active" : "Pending NS"})`,
                  }))}
                  placeholder={
                    zones.length === 0 ? "No domains added yet" : "Select a domain"
                  }
                  className={cn(
                    "w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-colors",
                    isDark
                      ? "bg-zinc-900/80 border-white/[0.08] text-white"
                      : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              )}
            </div>

            {selectedZone && (
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
                {selectedZone.status === "active" ? (
                  <span
                    className={cn(
                      "col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border",
                      isDark
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        : "bg-emerald-50 border-emerald-200 text-emerald-700"
                    )}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Nameserver Active
                  </span>
                ) : (
                  <span
                    className={cn(
                      "col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border",
                      isDark
                        ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
                        : "bg-amber-50 border-amber-200 text-amber-700"
                    )}
                  >
                    <Clock className="w-3.5 h-3.5" /> Pending NS Delegation
                  </span>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowZoneActionsMenu((v) => !v)}
                    className={cn(
                      "w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer",
                      isDark
                        ? "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-zinc-200"
                        : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
                    )}
                  >
                    <span>Manage Zone</span>
                    <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showZoneActionsMenu && "rotate-180")} />
                  </button>

                  {showZoneActionsMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setShowZoneActionsMenu(false)}
                      />
                      <div
                        className={cn(
                          "absolute left-0 sm:left-auto sm:right-0 mt-2 w-56 rounded-xl border p-1.5 shadow-2xl z-40 space-y-0.5",
                          isDark
                            ? "bg-[#0c0d12] border-white/[0.1] text-zinc-200"
                            : "bg-white border-slate-200 text-slate-700"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setShowZoneActionsMenu(false);
                            fetchRecords(selectedZone.id);
                          }}
                          disabled={loadingRecords}
                          className={cn(
                            "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                            isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-100"
                          )}
                        >
                          <RefreshCw className={cn("w-3.5 h-3.5 text-cyan-400", loadingRecords && "animate-spin")} />
                          <span>Verify Nameservers</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowZoneActionsMenu(false);
                            setShowDnssecModal(true);
                          }}
                          className={cn(
                            "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                            isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-100"
                          )}
                        >
                          <span className="flex items-center gap-2.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                            <span>DNSSEC / DS Records</span>
                          </span>
                          {dnssec.enabled && (
                            <span className="text-[10px] font-bold text-emerald-400">ON</span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowZoneActionsMenu(false);
                            setShowImportModal(true);
                          }}
                          className={cn(
                            "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                            isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-100"
                          )}
                        >
                          <Upload className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Import BIND / Cloudflare</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowZoneActionsMenu(false);
                            handleExportZone();
                          }}
                          disabled={records.length === 0}
                          className={cn(
                            "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40",
                            isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-100"
                          )}
                        >
                          <Download className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Export Zone (.txt)</span>
                        </button>
                        <div className={cn("my-1 border-t", isDark ? "border-white/[0.08]" : "border-slate-200")} />
                        <button
                          type="button"
                          onClick={() => {
                            setShowZoneActionsMenu(false);
                            setDeletingZone(selectedZone);
                          }}
                          className={cn(
                            "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-red-400 transition-colors cursor-pointer",
                            isDark ? "hover:bg-red-500/10" : "hover:bg-red-50"
                          )}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Zone</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <button
                  onClick={openAddRecordModal}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-zinc-950 transition-colors shadow-md shadow-cyan-500/15 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Record
                </button>
              </div>
            )}
          </div>

          {/* Pending NS Guidance Banner */}
          {selectedZone && selectedZone.status !== "active" && (
            <div className="px-4 sm:px-6 py-4">
              <div
                className={cn(
                  "rounded-xl border p-4 flex items-start gap-3",
                  isDark
                    ? "bg-cyan-500/5 border-cyan-500/20 text-cyan-200"
                    : "bg-cyan-50/70 border-cyan-200 text-cyan-900"
                )}
              >
              <Info
                className={cn(
                  "w-5 h-5 shrink-0 mt-0.5",
                  isDark ? "text-cyan-400" : "text-cyan-600"
                )}
              />
              <div className="text-xs sm:text-sm space-y-1">
                <p className="font-semibold">
                  Point your domain nameserver to activate DNS resolution:
                </p>
                <p className={isDark ? "text-zinc-300" : "text-slate-700"}>
                  Update the Nameserver (NS) at your domain registrar for{" "}
                  <span className="font-mono font-semibold">{selectedZone.domain}</span> to{" "}
                  {dnsInfo.nameservers.length > 0 ? (
                    dnsInfo.nameservers.map((ns, idx) => (
                      <span key={ns}>
                        {idx > 0 && ", "}
                        <button
                          type="button"
                          onClick={() => copyText(ns, `${ns} copied`)}
                          className="font-mono font-bold text-cyan-400 hover:underline"
                        >
                          {ns}
                        </button>
                      </span>
                    ))
                  ) : (
                    <span className="font-mono font-bold text-cyan-400">
                      your assigned nameservers
                    </span>
                  )}
                  . Propagation usually completes within a few minutes up to 24 hours.
                </p>
              </div>
              </div>
            </div>
          )}

          {/* Empty state or Records Table */}
          {!selectedZone && !loadingZones ? (
            <div
              className={cn(
                "py-14 px-4 text-center border-t",
                isDark ? "border-white/[0.08]" : "border-slate-200/90"
              )}
            >
              <div className="w-16 h-16 bg-cyan-500/10 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-cyan-500/20">
                <Globe className="w-8 h-8 text-cyan-400" />
              </div>
              <h3
                className={cn(
                  "text-lg font-bold mb-2",
                  isDark ? "text-white" : "text-slate-900"
                )}
              >
                No Domains Configured
              </h3>
              <p
                className={cn(
                  "text-xs sm:text-sm max-w-md mx-auto mb-5",
                  isDark ? "text-zinc-400" : "text-slate-500"
                )}
              >
                Add your domain name to start managing DNS records on Masdika&apos;s PowerDNS network ({dnsInfo.nameservers[0]}).
              </p>
              <button
                onClick={() => setShowAddDomainModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 text-zinc-950 transition-colors"
              >
                <Plus className="w-4 h-4" /> Add Your First Domain
              </button>
            </div>
          ) : selectedZone ? (
            <div className="px-4 sm:px-6 py-5 space-y-4">
              {/* Search & Type Filter */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1">
                  <div className="relative flex-1 max-w-sm">
                    <Search
                      className={cn(
                        "w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2",
                        isDark ? "text-zinc-500" : "text-slate-400"
                      )}
                    />
                    <input
                      type="text"
                      value={recordSearch}
                      onChange={(e) => {
                        setRecordSearch(e.target.value);
                        setRecordPage(1);
                      }}
                      placeholder="Search host or record value..."
                      className={cn(
                        "w-full pl-10 pr-3.5 py-2 rounded-xl border text-sm focus:outline-none focus:border-cyan-500 transition-colors",
                        isDark
                          ? "bg-[#0c0d12] border-white/[0.08] text-white placeholder:text-zinc-500"
                          : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                      )}
                    />
                  </div>
                  <span
                    className={cn(
                      "hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0",
                      isDark
                        ? "bg-white/[0.03] border-white/[0.08] text-zinc-400"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    )}
                  >
                    {filteredRecords.length} {filteredRecords.length === 1 ? "record" : "records"}
                  </span>
                </div>

                <div className="w-full sm:w-44">
                  <Select
                    value={typeFilter}
                    onChange={(val) => {
                      setTypeFilter(val);
                      setRecordPage(1);
                    }}
                    options={[
                      { value: "ALL", label: "All Types" },
                      ...RECORD_TYPES.map((t) => ({ value: t, label: t })),
                    ]}
                    className={cn(
                      "w-full border rounded-xl px-3.5 py-2 text-sm",
                      isDark
                        ? "bg-[#0c0d12] border-white/[0.08] text-white"
                        : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                </div>
              </div>

              {loadingRecords ? (
                <div className="w-full flex items-center justify-center py-16">
                  <RefreshCw className="w-8 h-8 text-cyan-500 animate-spin" />
                </div>
              ) : filteredRecords.length === 0 ? (
                <div className="py-12 text-center">
                  <p
                    className={cn(
                      "text-sm",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    No DNS records match your filter.
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile Responsive Record Cards */}
                  <div className="md:hidden space-y-3">
                    {paginatedRecords.map((rec) => {
                      const isRootNs = rec.type === "NS" && rec.name === "@";
                      return (
                        <div
                          key={`mobile-${rec.fqdn}-${rec.type}`}
                          className={cn(
                            "rounded-xl border p-3.5 space-y-2.5",
                            isDark
                              ? "bg-white/[0.02] border-white/[0.08]"
                              : "bg-slate-50/70 border-slate-200"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={cn(
                                  "inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border shrink-0",
                                  TYPE_BADGE_STYLES[rec.type] ||
                                    "bg-zinc-500/10 text-zinc-400 border-zinc-500/20"
                                )}
                              >
                                {rec.type}
                              </span>
                              <span
                                className={cn(
                                  "font-mono text-xs font-semibold truncate",
                                  isDark ? "text-white" : "text-slate-900"
                                )}
                              >
                                                                {rec.name === "@" ? (
                                  selectedZone.domain
                                ) : (
                                  <>
                                    {rec.name}.{selectedZone.domain}
                                  </>
                                )}
                              </span>
                              <span
                                className={cn(
                                  "text-[11px] shrink-0",
                                  isDark ? "text-zinc-500" : "text-slate-500"
                                )}
                              >
                                &middot; {rec.ttl}s
                              </span>
                            </div>

                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <button
                                onClick={() => openEditRecordModal(rec)}
                                className={cn(
                                  "p-1.5 rounded-lg border transition-colors",
                                  isDark
                                    ? "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.08] text-zinc-300"
                                    : "bg-white hover:bg-slate-100 border-slate-200 text-slate-600"
                                )}
                                title="Edit record"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => !isRootNs && setDeletingRecord(rec)}
                                disabled={isRootNs}
                                className={cn(
                                  "p-1.5 rounded-lg border transition-colors disabled:opacity-35 disabled:cursor-not-allowed",
                                  isDark
                                    ? "bg-red-500/10 hover:bg-red-500/20 border-red-500/20 text-red-400"
                                    : "bg-red-50 hover:bg-red-100 border-red-200 text-red-600"
                                )}
                                title={isRootNs ? "Root NS record cannot be deleted" : "Delete record"}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5 pt-1 border-t border-inherit">
                            {rec.records.map((entry, idx) => (
                              <div
                                key={idx}
                                className="flex items-start justify-between gap-2"
                              >
                                <code
                                  className={cn(
                                    "font-mono text-xs break-words min-w-0",
                                    isDark ? "text-zinc-300" : "text-slate-700"
                                  )}
                                >
                                  {entry.content}
                                </code>
                                <button
                                  onClick={() =>
                                    copyText(entry.content, "Record value copied")
                                  }
                                  className={cn(
                                    "p-1 rounded shrink-0",
                                    isDark
                                      ? "hover:bg-white/10 text-zinc-400"
                                      : "hover:bg-slate-200 text-slate-500"
                                  )}
                                  title="Copy value"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Table */}
                  <div
                    className={cn(
                      "hidden md:block overflow-x-auto w-full rounded-xl border",
                      isDark ? "border-white/[0.07]" : "border-slate-200"
                    )}
                  >
                    <table className="w-full min-w-[680px] text-left border-collapse">
                      <thead>
                        <tr
                          className={cn(
                            "border-b text-[11px] font-semibold uppercase tracking-wider",
                            isDark
                              ? "bg-[#0c0d12] border-white/[0.08] text-zinc-400"
                              : "bg-slate-50 border-slate-200 text-slate-500"
                          )}
                        >
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Name</th>
                          <th className="py-3 px-4">Value</th>
                          <th className="py-3 px-4">TTL</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody
                        className={cn(
                          "divide-y text-sm",
                          isDark ? "divide-white/[0.06]" : "divide-slate-100"
                        )}
                      >
                        {paginatedRecords.map((rec) => {
                          const isRootNs =
                            rec.type === "NS" && rec.name === "@";
                          return (
                            <tr
                              key={`${rec.fqdn}-${rec.type}`}
                              className={cn(
                                "transition-colors",
                                isDark
                                  ? "hover:bg-white/[0.02]"
                                  : "hover:bg-slate-50/80"
                              )}
                            >
                              <td className="py-3.5 px-3 whitespace-nowrap">
                                <span
                                  className={cn(
                                    "inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-mono font-bold border",
                                    TYPE_BADGE_STYLES[rec.type] ||
                                    "bg-zinc-500/10 text-zinc-400 border-zinc-500/20"
                                  )}
                                >
                                  {rec.type}
                                </span>
                              </td>
                              <td className="py-3.5 px-3 font-mono text-xs sm:text-sm whitespace-nowrap">
                                <span
                                  className={
                                    isDark ? "text-white" : "text-slate-900"
                                  }
                                >
                                                                  {rec.name === "@" ? (
                                  selectedZone.domain
                                ) : (
                                  <>
                                    {rec.name}.{selectedZone.domain}
                                  </>
                                )}
                                </span>
                              </td>
                              <td className="py-3.5 px-3 font-mono text-xs max-w-md">
                                <div className="space-y-1">
                                  {rec.records.map((entry, idx) => (
                                    <div
                                      key={idx}
                                      className="flex items-center gap-2 group"
                                    >
                                      <span
                                        className={cn(
                                          "break-words",
                                          isDark
                                            ? "text-zinc-300"
                                            : "text-slate-700"
                                        )}
                                      >
                                        {entry.content}
                                      </span>
                                      <button
                                        onClick={() =>
                                          copyText(
                                            entry.content,
                                            "Record value copied"
                                          )
                                        }
                                        className={cn(
                                          "opacity-0 group-hover:opacity-100 p-1 rounded transition-opacity shrink-0",
                                          isDark
                                            ? "hover:bg-white/10 text-zinc-400"
                                            : "hover:bg-slate-200 text-slate-500"
                                        )}
                                        title="Copy value"
                                      >
                                        <Copy className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </td>
                              <td
                                className={cn(
                                  "py-3.5 px-3 text-xs whitespace-nowrap",
                                  isDark ? "text-zinc-400" : "text-slate-500"
                                )}
                              >
                                {rec.ttl}s
                              </td>
                              <td className="py-3.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    onClick={() => openEditRecordModal(rec)}
                                    className={cn(
                                      "p-1.5 rounded-lg border transition-colors",
                                      isDark
                                        ? "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.08] text-zinc-300"
                                        : "bg-white hover:bg-slate-100 border-slate-200 text-slate-600"
                                    )}
                                    title="Edit record"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => !isRootNs && setDeletingRecord(rec)}
                                    disabled={isRootNs}
                                    className={cn(
                                      "p-1.5 rounded-lg border transition-colors disabled:opacity-35 disabled:cursor-not-allowed",
                                      isDark
                                        ? "bg-red-500/10 hover:bg-red-500/20 border-red-500/20 text-red-400"
                                        : "bg-red-50 hover:bg-red-100 border-red-200 text-red-600"
                                    )}
                                    title={isRootNs ? "Root NS record cannot be deleted" : "Delete record"}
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

                  {totalRecordPages > 1 && (
                    <div className="pt-2">
                      <Pagination
                        currentPage={recordPage}
                        totalPages={totalRecordPages}
                        onPageChange={setRecordPage}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}
        </div>
      </motion.div>

      {/* Add Domain Modal */}
      <AnimatePresence>
        {showAddDomainModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className={cn(
                "w-full max-w-md rounded-2xl border p-6 shadow-2xl",
                isDark
                  ? "bg-[#09090b] border-white/[0.1]"
                  : "bg-white border-slate-200"
              )}
            >
              <div className="flex items-center justify-between mb-4">
                <h3
                  className={cn(
                    "text-lg font-bold",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  Add Domain to DNS
                </h3>
                <button
                  onClick={() => setShowAddDomainModal(false)}
                  className={cn(
                    "p-1.5 rounded-lg",
                    isDark
                      ? "hover:bg-white/10 text-zinc-400"
                      : "hover:bg-slate-100 text-slate-500"
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAddDomain} className="space-y-4">
                <div>
                  <label
                    className={cn(
                      "block text-xs font-medium uppercase tracking-wider mb-1.5",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    Domain Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="example.com"
                    className={cn(
                      "w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono focus:outline-none focus:border-cyan-500",
                      isDark
                        ? "bg-zinc-900/80 border-white/[0.1] text-white placeholder:text-zinc-600"
                        : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                    )}
                  />
                </div>

                <div
                  className={cn(
                    "rounded-xl border p-3.5 text-xs space-y-1.5",
                    isDark
                      ? "bg-white/[0.02] border-white/[0.08] text-zinc-400"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  <p className="font-semibold text-cyan-400">
                    Nameserver Instructions
                  </p>
                  <p>
                    After adding your domain, point its Nameserver (NS) at your registrar to:
                  </p>
                  <p className="font-mono font-bold text-cyan-400">
                    {dnsInfo.nameservers[0]} ({dnsInfo.publicIp})
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddDomainModal(false)}
                    className={cn(
                      "px-4 py-2 rounded-xl text-sm font-medium border",
                      isDark
                        ? "border-white/[0.1] text-zinc-300 hover:bg-white/[0.05]"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingDomain}
                    className="px-4 py-2 rounded-xl text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 text-zinc-950 disabled:opacity-50"
                  >
                    {isCreatingDomain ? "Creating..." : "Create Zone"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add / Edit Record Modal */}
      <AnimatePresence>
        {showRecordModal && selectedZone && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className={cn(
                "w-full max-w-lg rounded-2xl border p-6 shadow-2xl",
                isDark
                  ? "bg-[#09090b] border-white/[0.1]"
                  : "bg-white border-slate-200"
              )}
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3
                    className={cn(
                      "text-lg font-bold",
                      isDark ? "text-white" : "text-slate-900"
                    )}
                  >
                    {editingRecord ? "Edit DNS Record" : "Add DNS Record"}
                  </h3>
                  <p
                    className={cn(
                      "text-xs font-mono mt-0.5",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    Zone: {selectedZone.domain}
                  </p>
                </div>
                <button
                  onClick={() => setShowRecordModal(false)}
                  className={cn(
                    "p-1.5 rounded-lg",
                    isDark
                      ? "hover:bg-white/10 text-zinc-400"
                      : "hover:bg-slate-100 text-slate-500"
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveRecord} className="space-y-4">
                {(() => {
                  const cleanHost = recName
                    .trim()
                    .toLowerCase()
                    .replace(new RegExp(`(@|\\.)?${selectedZone.domain.replace(/\./g, "\\.")}\\.?$`), "")
                    .replace(/\.+$/, "");
                  const fullHost =
                    !cleanHost || cleanHost === "@"
                      ? selectedZone.domain
                      : `${cleanHost}.${selectedZone.domain}`;
                  const firstTarget = recContent.split(/\r?\n/)[0]?.trim();
                  const isRenamingExisting =
                    Boolean(editingRecord) &&
                    (editingRecord!.name !== (cleanHost || "@") || editingRecord!.type !== recType);
                  const valueLabel =
                    recType === "A"
                      ? "IPv4 address"
                      : recType === "AAAA"
                        ? "IPv6 address"
                        : recType === "CNAME"
                          ? "Target"
                          : recType === "MX"
                            ? "Mail server"
                            : recType === "TXT"
                              ? "Content"
                              : "Value / Target";

                  return (
                    <>
                      {/* Cloudflare-style live summary sentence */}
                      <div
                        className={cn(
                          "px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed",
                          isDark
                            ? "bg-white/[0.025] border-white/[0.08] text-zinc-300"
                            : "bg-slate-50 border-slate-200 text-slate-700"
                        )}
                      >
                        <span className="font-mono font-bold text-cyan-400">{fullHost}</span>{" "}
                        {recType === "TXT" ? "has TXT record" : recType === "MX" ? "mail handled by" : "points to"}{" "}
                        <span className={cn("font-mono font-bold break-all", isDark ? "text-white" : "text-slate-900")}>
                          {firstTarget || "..."}
                        </span>
                        .
                      </div>

                      {isRenamingExisting && (
                        <p className="text-[11px] text-amber-400 leading-snug">
                          Editing will replace the existing{" "}
                          <span className="font-mono font-semibold">
                            {editingRecord!.name === "@" ? selectedZone.domain : `${editingRecord!.name}.${selectedZone.domain}`} ({editingRecord!.type})
                          </span>{" "}
                          record. Use <span className="font-semibold">+ Add Record</span> to add a new subdomain without replacing it.
                        </p>
                      )}

                      {/* Type + Name (Cloudflare style) */}
                      <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-3">
                        <div>
                          <label
                            className={cn(
                              "block text-xs font-medium uppercase tracking-wider mb-1.5",
                              isDark ? "text-zinc-400" : "text-slate-500"
                            )}
                          >
                            Type
                          </label>
                          <Select
                            value={recType}
                            onChange={(val) => setRecType(val)}
                            options={RECORD_TYPES.map((t) => ({ value: t, label: t }))}
                            className={cn(
                              "w-full border rounded-xl px-3.5 py-2.5 text-sm",
                              isDark
                                ? "bg-zinc-900/80 border-white/[0.1] text-white"
                                : "bg-slate-50 border-slate-200 text-slate-900"
                            )}
                          />
                        </div>

                        <div>
                          <label
                            className={cn(
                              "block text-xs font-medium uppercase tracking-wider mb-1.5",
                              isDark ? "text-zinc-400" : "text-slate-500"
                            )}
                          >
                            Name <span className="normal-case font-normal text-zinc-500">(use @ for root)</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              required
                              value={recName}
                              onChange={(e) => setRecName(e.target.value)}
                              placeholder="@ or www or proxmox"
                              className={cn(
                                "flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border text-sm font-mono focus:outline-none focus:border-cyan-500",
                                isDark
                                  ? "bg-zinc-900/80 border-white/[0.1] text-white placeholder:text-zinc-600"
                                  : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                              )}
                            />
                            <span
                              className={cn(
                                "text-xs font-mono shrink-0",
                                isDark ? "text-zinc-500" : "text-slate-500"
                              )}
                            >
                              .{selectedZone.domain}
                            </span>
                          </div>
                        </div>
                      </div>

                      {recType === "MX" && (
                        <div>
                          <label
                            className={cn(
                              "block text-xs font-medium uppercase tracking-wider mb-1.5",
                              isDark ? "text-zinc-400" : "text-slate-500"
                            )}
                          >
                            Priority
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={65535}
                            required
                            value={recPriority}
                            onChange={(e) => setRecPriority(e.target.value)}
                            className={cn(
                              "w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono focus:outline-none focus:border-cyan-500",
                              isDark
                                ? "bg-zinc-900/80 border-white/[0.1] text-white"
                                : "bg-slate-50 border-slate-200 text-slate-900"
                            )}
                          />
                        </div>
                      )}

                      {/* Value + TTL side by side */}
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px] gap-3 items-start">
                        <div>
                          <label
                            className={cn(
                              "block text-xs font-medium uppercase tracking-wider mb-1.5",
                              isDark ? "text-zinc-400" : "text-slate-500"
                            )}
                          >
                            {valueLabel} <span className="normal-case font-normal text-zinc-500">(multi-line supported)</span>
                          </label>
                          <textarea
                            rows={recType === "TXT" ? 3 : 2}
                            required
                            value={recContent}
                            onChange={(e) => setRecContent(e.target.value)}
                            placeholder={getPlaceholderForType(recType)}
                            className={cn(
                              "w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono focus:outline-none focus:border-cyan-500",
                              isDark
                                ? "bg-zinc-900/80 border-white/[0.1] text-white placeholder:text-zinc-600"
                                : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                            )}
                          />
                        </div>

                        <div>
                          <label
                            className={cn(
                              "block text-xs font-medium uppercase tracking-wider mb-1.5",
                              isDark ? "text-zinc-400" : "text-slate-500"
                            )}
                          >
                            TTL
                          </label>
                          <Select
                            value={recTtl}
                            onChange={(val) => setRecTtl(val)}
                            options={TTL_OPTIONS}
                            className={cn(
                              "w-full border rounded-xl px-3.5 py-2.5 text-sm",
                              isDark
                                ? "bg-zinc-900/80 border-white/[0.1] text-white"
                                : "bg-slate-50 border-slate-200 text-slate-900"
                            )}
                          />
                        </div>
                      </div>
                    </>
                  );
                })()}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowRecordModal(false)}
                    className={cn(
                      "px-4 py-2 rounded-xl text-sm font-medium border",
                      isDark
                        ? "border-white/[0.1] text-zinc-300 hover:bg-white/[0.05]"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingRecord}
                    className="px-4 py-2 rounded-xl text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 text-zinc-950 disabled:opacity-50"
                  >
                    {isSavingRecord
                      ? "Saving..."
                      : editingRecord
                        ? "Save Changes"
                        : "Add Record"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* DNSSEC & DS Records Modal */}
      <AnimatePresence>
        {showDnssecModal && selectedZone && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className={cn(
                "w-full max-w-2xl rounded-2xl border p-6 shadow-2xl max-h-[90vh] overflow-y-auto",
                isDark
                  ? "bg-[#09090b] border-white/[0.1]"
                  : "bg-white border-slate-200"
              )}
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3
                    className={cn(
                      "text-lg font-bold flex items-center gap-2",
                      isDark ? "text-white" : "text-slate-900"
                    )}
                  >
                    <ShieldCheck className="w-5 h-5 text-cyan-400" /> DNSSEC &amp; Registrar DS Records
                  </h3>
                  <p
                    className={cn(
                      "text-xs font-mono mt-0.5",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    Zone: {selectedZone.domain}
                  </p>
                </div>
                <button
                  onClick={() => setShowDnssecModal(false)}
                  className={cn(
                    "p-1.5 rounded-lg",
                    isDark
                      ? "hover:bg-white/10 text-zinc-400"
                      : "hover:bg-slate-100 text-slate-500"
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                className={cn(
                  "rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5",
                  isDark
                    ? "bg-white/[0.02] border-white/[0.08]"
                    : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "text-sm font-semibold",
                        isDark ? "text-white" : "text-slate-900"
                      )}
                    >
                      DNSSEC Signing
                    </span>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-full text-[11px] font-semibold border",
                        dnssec.enabled
                          ? isDark
                            ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700"
                          : isDark
                            ? "bg-zinc-500/10 border-zinc-500/20 text-zinc-400"
                            : "bg-slate-100 border-slate-200 text-slate-600"
                      )}
                    >
                      {dnssec.enabled ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                  <p
                    className={cn(
                      "text-xs",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    {dnssec.enabled
                      ? "Copy the DS record details below into your domain registrar to complete DNSSEC validation."
                      : "Enable DNSSEC to generate cryptographic keys and DS records for your domain registrar."}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isTogglingDnssec}
                  onClick={() => handleToggleDnssec(!dnssec.enabled)}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs font-semibold transition-colors shrink-0 disabled:opacity-50",
                    dnssec.enabled
                      ? isDark
                        ? "bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20"
                        : "bg-red-50 hover:bg-red-100 text-red-600 border border-red-200"
                      : "bg-cyan-400 hover:bg-cyan-300 text-zinc-950"
                  )}
                >
                  {isTogglingDnssec
                    ? "Updating..."
                    : dnssec.enabled
                      ? "Disable DNSSEC"
                      : "Enable DNSSEC"}
                </button>
              </div>

              {dnssec.enabled && dnssec.dsRecords.length > 0 && (
                <div className="space-y-4">
                  {dnssec.dsRecords.map((ds, idx) => (
                    <div
                      key={`${ds.keyTag}-${ds.digestType}-${idx}`}
                      className={cn(
                        "rounded-xl border p-4 space-y-3",
                        isDark
                          ? "bg-zinc-900/60 border-white/[0.08]"
                          : "bg-white border-slate-200"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={cn(
                            "text-xs font-bold uppercase tracking-wider",
                            isDark ? "text-cyan-400" : "text-cyan-700"
                          )}
                        >
                          DS Record #{idx + 1} (Digest Type {ds.digestType})
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(ds.raw, "Full DS record copied")}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border",
                            isDark
                              ? "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-zinc-300"
                              : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
                          )}
                        >
                          <Copy className="w-3 h-3" /> Copy Full DS
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div
                          className={cn(
                            "rounded-lg border p-2.5",
                            isDark
                              ? "bg-black/30 border-white/[0.06]"
                              : "bg-slate-50 border-slate-200"
                          )}
                        >
                          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                            <span>Key Tag</span>
                            <button
                              type="button"
                              onClick={() => copyText(ds.keyTag, "Key Tag copied")}
                              className="hover:text-cyan-400"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                          <code className="text-xs font-mono font-bold text-cyan-400">
                            {ds.keyTag}
                          </code>
                        </div>

                        <div
                          className={cn(
                            "rounded-lg border p-2.5",
                            isDark
                              ? "bg-black/30 border-white/[0.06]"
                              : "bg-slate-50 border-slate-200"
                          )}
                        >
                          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                            <span>Algorithm</span>
                            <button
                              type="button"
                              onClick={() => copyText(ds.algorithm, "Algorithm copied")}
                              className="hover:text-cyan-400"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                          <code className="text-xs font-mono font-bold">
                            {ds.algorithm}{dnssec.algorithm ? ` (${dnssec.algorithm})` : ""}
                          </code>
                        </div>

                        <div
                          className={cn(
                            "rounded-lg border p-2.5",
                            isDark
                              ? "bg-black/30 border-white/[0.06]"
                              : "bg-slate-50 border-slate-200"
                          )}
                        >
                          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                            <span>Digest Type</span>
                            <button
                              type="button"
                              onClick={() => copyText(ds.digestType, "Digest Type copied")}
                              className="hover:text-cyan-400"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                          <code className="text-xs font-mono font-bold">
                            {ds.digestType}
                          </code>
                        </div>
                      </div>

                      <div
                        className={cn(
                          "rounded-lg border p-2.5",
                          isDark
                            ? "bg-black/30 border-white/[0.06]"
                            : "bg-slate-50 border-slate-200"
                        )}
                      >
                        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                          <span>Digest</span>
                          <button
                            type="button"
                            onClick={() => copyText(ds.digest, "Digest copied")}
                            className="hover:text-cyan-400"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                        <code className="text-xs font-mono break-all">
                          {ds.digest}
                        </code>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end pt-5">
                <button
                  type="button"
                  onClick={() => setShowDnssecModal(false)}
                  className={cn(
                    "px-4 py-2 rounded-xl text-sm font-medium border",
                    isDark
                      ? "border-white/[0.1] text-zinc-300 hover:bg-white/[0.05]"
                      : "border-slate-200 text-slate-700 hover:bg-slate-50"
                  )}
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Zone Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deletingZone)}
        onClose={() => setDeletingZone(null)}
        onConfirm={handleDeleteDomain}
        title="Delete DNS Zone"
        description={`Are you sure you want to delete ${deletingZone?.domain} and all of its DNS records from Masdika DNS? This action cannot be undone.`}
        confirmText="Delete Zone"
        variant="danger"
        isLoading={isDeletingZone}
      />

      {/* Delete Record Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deletingRecord)}
        onClose={() => setDeletingRecord(null)}
        onConfirm={handleDeleteRecord}
        title="Delete DNS Record"
        description={`Are you sure you want to delete the ${deletingRecord?.type} record for ${
          deletingRecord?.name === "@" && selectedZone ? selectedZone.domain : deletingRecord?.name
        }?`}
        confirmText="Delete Record"
        variant="danger"
        isLoading={isDeletingRecord}
      />

      {/* Import DNS Records Modal (Cloudflare / BIND Zone File) */}
      <AnimatePresence>
        {showImportModal && selectedZone && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className={cn(
                "w-full max-w-xl rounded-2xl border p-6 shadow-2xl max-h-[90vh] overflow-y-auto",
                isDark ? "bg-[#09090b] border-white/[0.1]" : "bg-white border-slate-200"
              )}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h3 className={cn("text-lg font-bold", isDark ? "text-white" : "text-slate-900")}>
                    Import DNS Records
                  </h3>
                  <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Upload or paste a Cloudflare / BIND zone file (.txt) for{" "}
                    <span className="font-mono font-semibold text-cyan-400">{selectedZone.domain}</span>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className={cn(
                    "p-1.5 rounded-lg cursor-pointer",
                    isDark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-slate-100 text-slate-500"
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleImportSubmit} className="space-y-4">
                <div>
                  <label
                    className={cn(
                      "block text-xs font-medium uppercase tracking-wider mb-1.5",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    Upload Zone File (.txt / .zone)
                  </label>
                  <input
                    type="file"
                    accept=".txt,.zone,text/plain"
                    onChange={handleImportFileChange}
                    className={cn(
                      "w-full text-xs file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-cyan-400 file:text-zinc-950 hover:file:bg-cyan-300 file:cursor-pointer rounded-xl border p-1.5",
                      isDark
                        ? "bg-zinc-900/60 border-white/[0.1] text-zinc-300"
                        : "bg-slate-50 border-slate-200 text-slate-700"
                    )}
                  />
                </div>

                <div>
                  <label
                    className={cn(
                      "block text-xs font-medium uppercase tracking-wider mb-1.5",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    Or Paste BIND / Cloudflare Records
                  </label>
                  <textarea
                    rows={7}
                    value={importBindText}
                    onChange={(e) => setImportBindText(e.target.value)}
                    placeholder={`$ORIGIN ${selectedZone.domain}.\n@ 300 IN A 202.10.40.24\nproxmox 60 IN A 103.247.10.61\nwww 300 IN CNAME ${selectedZone.domain}.`}
                    className={cn(
                      "w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono focus:outline-none focus:border-cyan-500",
                      isDark
                        ? "bg-zinc-900/80 border-white/[0.1] text-white placeholder:text-zinc-600"
                        : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                    )}
                  />
                </div>

                {importPreview && (
                  <div
                    className={cn(
                      "rounded-xl border p-3 text-xs space-y-2",
                      isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-50 border-slate-200"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-cyan-400">
                        {importPreview.records.length} valid {importPreview.records.length === 1 ? "record" : "records"} ready to import
                      </span>
                      {importPreview.skipped.length > 0 && (
                        <span className="text-amber-400 font-medium">
                          {importPreview.skipped.length} skipped
                        </span>
                      )}
                    </div>
                    {importPreview.records.length > 0 && (
                      <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px]">
                        {importPreview.records.slice(0, 12).map((r, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 text-zinc-400">
                            <span className="truncate">
                              <span className="text-cyan-400 font-bold">{r.type}</span>{" "}
                              {r.name === "@" ? selectedZone.domain : `${r.name}.${selectedZone.domain}`}
                            </span>
                            <span className="truncate max-w-[200px] text-zinc-300">{r.content}</span>
                          </div>
                        ))}
                        {importPreview.records.length > 12 && (
                          <div className="text-zinc-500">+{importPreview.records.length - 12} more...</div>
                        )}
                      </div>
                    )}
                    {importPreview.skipped.length > 0 && (
                      <div className="text-[11px] text-amber-400/90 max-h-20 overflow-y-auto">
                        Skipped: {importPreview.skipped.slice(0, 5).join(" • ")}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(false)}
                    className={cn(
                      "px-4 py-2 rounded-xl text-sm font-medium border cursor-pointer",
                      isDark
                        ? "border-white/[0.1] text-zinc-300 hover:bg-white/[0.05]"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isImporting || !importPreview || importPreview.records.length === 0}
                    className="px-4 py-2 rounded-xl text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 text-zinc-950 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isImporting ? "Importing..." : `Import ${importPreview?.records.length || 0} Records`}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
