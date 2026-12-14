"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Copy,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Inbox,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { formatRupiah } from "@/lib/billing";
import { formatEmailStorageLabel, OFFICIAL_EMAIL_SERVICE_PLANS } from "@/lib/email-service-plans";
import { toast } from "sonner";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { SmtpGuideTab } from "@/components/email/SmtpGuideTab";
import { WebmailClient } from "@/components/email/WebmailClient";
import { EmailMonitoringChart } from "@/components/email/EmailMonitoringChart";
import { DmarcWizardModal } from "@/components/email/DmarcWizardModal";
import { DkimRotationModal } from "@/components/email/DkimRotationModal";
import { AutoresponderModal } from "@/components/email/AutoresponderModal";
import { EmailScaleModal } from "@/components/email/EmailScaleModal";
import { useUrlTab } from "@/lib/useUrlTab";

type TabId = "domains" | "mailboxes" | "guide" | "webmail" | "logs";

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function EmailServiceDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[50vh] flex items-center justify-center">
          <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
        </div>
      }
    >
      <EmailServiceDetailContent />
    </Suspense>
  );
}

function EmailServiceDetailContent() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const serviceId = params?.id;

  const [tab, setTab] = useUrlTab<TabId>("domains", {
    allowed: ["domains", "mailboxes", "guide", "webmail", "logs"],
  });
  const [loading, setLoading] = useState(true);
  const [service, setService] = useState<any>(null);
  const [endpoints, setEndpoints] = useState({ smtpHost: "smtp.masdikacloud.my.id", smtpPort: 587, imapHost: "smtp.masdikacloud.my.id", imapPort: 993, publicIp: "" });

  // Domain Form
  const [newDomain, setNewDomain] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);

  // Mailbox Form
  const [mbDomainId, setMbDomainId] = useState<number | "">("");
  const [mbDomainOpen, setMbDomainOpen] = useState(false);
  const [mbLocalPart, setMbLocalPart] = useState("");
  const [mbPassword, setMbPassword] = useState("");
  const [mbDisableStrictFromCheck, setMbDisableStrictFromCheck] = useState(false);
  const [mbDiscardIncoming, setMbDiscardIncoming] = useState(false);
  const [showMbPassword, setShowMbPassword] = useState(false);
  const [addingMb, setAddingMb] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<number, string>>({});

  // Webmail State
  const [selectedMailboxId, setSelectedMailboxId] = useState<number | "">("");
  const [folder, setFolder] = useState("INBOX");
  const [folders, setFolders] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [activeMessage, setActiveMessage] = useState<any>(null);
  const [loadingMail, setLoadingMail] = useState(false);
  const [showCompose, setShowCompose] = useState(false);
  const [composeTo, setComposeTo] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [sendingMail, setSendingMail] = useState(false);

  // Logs State
  const [logs, setLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsFilter, setLogsFilter] = useState<"all" | "Delivery" | "Reception" | "Bounce">("all");
  const [logsSearch, setLogsSearch] = useState("");
  const [logsPage, setLogsPage] = useState(1);
  const LOGS_PER_PAGE = 10;

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (logsFilter === "Bounce" && l.type !== "Bounce" && l.type !== "TransientFailure") return false;
      if (logsFilter !== "all" && logsFilter !== "Bounce" && l.type !== logsFilter) return false;
      if (logsSearch.trim()) {
        const q = logsSearch.toLowerCase();
        return (
          String(l.sender || "").toLowerCase().includes(q) ||
          String(l.recipient || "").toLowerCase().includes(q) ||
          String(l.message || "").toLowerCase().includes(q) ||
          String(l.friendlyMessage || "").toLowerCase().includes(q) ||
          String(l.rawMessage || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, logsFilter, logsSearch]);

  const logsTotalPages = Math.max(1, Math.ceil(filteredLogs.length / LOGS_PER_PAGE));
  const paginatedLogs = filteredLogs.slice((logsPage - 1) * LOGS_PER_PAGE, logsPage * LOGS_PER_PAGE);

  // Delete & Terminate modals
  const [deleteDomainTarget, setDeleteDomainTarget] = useState<{ id: number; domain: string } | null>(null);
  const [deletingDomain, setDeletingDomain] = useState(false);
  const [deleteMailboxTarget, setDeleteMailboxTarget] = useState<{ id: number; email: string } | null>(null);
  const [deletingMailbox, setDeletingMailbox] = useState(false);
  const [showTerminate, setShowTerminate] = useState(false);
  const [terminating, setTerminating] = useState(false);

  // Change Mailbox Password Modal
  const [changePasswordTarget, setChangePasswordTarget] = useState<{
    id: number;
    email: string;
    disableStrictFromCheck?: boolean;
    discardIncoming?: boolean;
  } | null>(null);
  const [newMailboxPassword, setNewMailboxPassword] = useState("");
  const [editDisableStrictFromCheck, setEditDisableStrictFromCheck] = useState(false);
  const [editDiscardIncoming, setEditDiscardIncoming] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  // Upgrade Plan Modal
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [selectedPlanForUpgrade, setSelectedPlanForUpgrade] = useState<string>("");
  const [upgrading, setUpgrading] = useState(false);

  // DMARC Wizard, DKIM Rotation & Autoresponder Modals
  const [dmarcWizardDomain, setDmarcWizardDomain] = useState<any | null>(null);
  const [dkimRotationDomain, setDkimRotationDomain] = useState<any | null>(null);
  const [autoresponderMailbox, setAutoresponderMailbox] = useState<any | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changePasswordTarget) return;
    const trimmedPass = newMailboxPassword.trim();
    if (trimmedPass.length > 0 && trimmedPass.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/mailboxes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mailboxId: changePasswordTarget.id,
          ...(trimmedPass.length >= 8 ? { password: trimmedPass } : {}),
          disableStrictFromCheck: editDisableStrictFromCheck,
          discardIncoming: editDiscardIncoming,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to update mailbox settings");
        return;
      }
      toast.success(data.message || "Mailbox settings updated successfully!");
      if (trimmedPass.length >= 8 && revealedPasswords[changePasswordTarget.id]) {
        setRevealedPasswords((prev) => ({ ...prev, [changePasswordTarget.id]: trimmedPass }));
      }
      setChangePasswordTarget(null);
      setNewMailboxPassword("");
      await loadService();
    } catch {
      toast.error("Failed to update mailbox settings");
    } finally {
      setChangingPassword(false);
    }
  };

  const handleUpgradePlan = async (targetPlanName: string) => {
    if (!serviceId || !targetPlanName) return;
    setUpgrading(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/upgrade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planName: targetPlanName }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to upgrade email service");
        return;
      }
      toast.success(data.message || `Successfully upgraded to ${targetPlanName}!`);
      setShowUpgradeModal(false);
      loadService();
    } catch {
      toast.error("An unexpected error occurred while upgrading");
    } finally {
      setUpgrading(false);
    }
  };

  const loadService = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}`, { cache: "no-store" });
      const json = await res.json();
      if (json.success) {
        setService(json.data);
        setEndpoints({
          smtpHost: json.smtpHost,
          smtpPort: json.smtpPort,
          imapHost: json.imapHost,
          imapPort: json.imapPort,
          publicIp: json.publicIp,
        });
        if (json.data.domains?.length > 0 && !mbDomainId) {
          setMbDomainId(json.data.domains[0].id);
        }
        if (json.data.mailboxes?.length > 0 && !selectedMailboxId) {
          setSelectedMailboxId(json.data.mailboxes[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (serviceId) loadService();
  }, [serviceId]);

  useEffect(() => {
    if (service?.name) {
      const tabNames: Record<TabId, string> = {
        domains: "Domains & DNS",
        mailboxes: "Mailboxes & SMTP",
        guide: "SMTP Docs",
        webmail: "Webmail",
        logs: "Delivery Logs",
      };
      const sub = tabNames[tab] ? ` (${tabNames[tab]})` : "";
      document.title = `${service.name}${sub} - Email & SMTP Relay`;
    }
  }, [service?.name, tab]);

  const copyText = (val: string, label: string) => {
    navigator.clipboard.writeText(val);
    toast.success(`${label} copied`);
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    setAddingDomain(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/domains`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: newDomain.trim() }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to add domain");
      toast.success("Domain added & DKIM key generated!");
      setNewDomain("");
      await loadService();
    } finally {
      setAddingDomain(false);
    }
  };

  const handleVerifyDns = async (domainId: number) => {
    const t = toast.loading("Checking MX, SPF & DKIM records...");
    const res = await fetch(`/api/user/email/${serviceId}/domains`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domainId }),
    });
    const json = await res.json();
    if (res.ok && json.data?.dnsVerified) {
      toast.success("All DNS records (MX, SPF, DKIM) verified!", { id: t });
    } else {
      const c = json.checks || {};
      toast.error(`DNS incomplete - MX: ${c.mxOk ? "OK" : "Missing"}, SPF: ${c.spfOk ? "OK" : "Missing"}, DKIM: ${c.dkimOk ? "OK" : "Missing"}`, { id: t });
    }
    loadService();
  };

  const handleDeleteDomain = async () => {
    if (!deleteDomainTarget) return;
    setDeletingDomain(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/domains?domainId=${deleteDomainTarget.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(`Domain ${deleteDomainTarget.domain} removed`);
        setDeleteDomainTarget(null);
        loadService();
      } else {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error || "Failed to remove domain");
      }
    } finally {
      setDeletingDomain(false);
    }
  };

  const handleCreateMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mbDomainId || !mbLocalPart.trim() || !mbPassword) return;
    setAddingMb(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/mailboxes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domainId: Number(mbDomainId),
          localPart: mbLocalPart.trim(),
          password: mbPassword,
          disableStrictFromCheck: mbDisableStrictFromCheck,
          discardIncoming: mbDiscardIncoming,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to create mailbox");
      toast.success(`Mailbox ${json.data.email} created!`);
      setMbLocalPart("");
      setMbPassword("");
      setMbDisableStrictFromCheck(false);
      setMbDiscardIncoming(false);
      await loadService();
    } finally {
      setAddingMb(false);
    }
  };

  const handleRevealPassword = async (mailboxId: number) => {
    if (revealedPasswords[mailboxId]) {
      const copy = { ...revealedPasswords };
      delete copy[mailboxId];
      setRevealedPasswords(copy);
      return;
    }
    const res = await fetch(`/api/user/email/${serviceId}/mailboxes?mailboxId=${mailboxId}`);
    const json = await res.json();
    if (res.ok && json.password) {
      setRevealedPasswords((prev) => ({ ...prev, [mailboxId]: json.password }));
    }
  };

  const handleDeleteMailbox = async () => {
    if (!deleteMailboxTarget) return;
    setDeletingMailbox(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/mailboxes?mailboxId=${deleteMailboxTarget.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(`Mailbox ${deleteMailboxTarget.email} deleted`);
        if (selectedMailboxId === deleteMailboxTarget.id) setSelectedMailboxId("");
        setDeleteMailboxTarget(null);
        loadService();
      } else {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error || "Failed to delete mailbox");
      }
    } finally {
      setDeletingMailbox(false);
    }
  };

  const loadWebmail = async (mbId = selectedMailboxId, targetFolder = folder) => {
    if (!mbId) return;
    setLoadingMail(true);
    setActiveMessage(null);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/webmail?mailboxId=${mbId}&folder=${encodeURIComponent(targetFolder)}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setFolders(json.folders || []);
        setMessages(json.messages || []);
      } else {
        toast.error(json.error || "Failed to load mailbox");
      }
    } finally {
      setLoadingMail(false);
    }
  };

  const openMessage = async (uid: number) => {
    if (!selectedMailboxId) return;
    setLoadingMail(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/webmail?mailboxId=${selectedMailboxId}&folder=${encodeURIComponent(folder)}&uid=${uid}`);
      const json = await res.json();
      if (res.ok && json.message) {
        setActiveMessage(json.message);
        setMessages((prev) => prev.map((m) => (m.uid === uid ? { ...m, seen: true } : m)));
      }
    } finally {
      setLoadingMail(false);
    }
  };

  const handleSendWebmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMailboxId || !composeTo.trim()) return;
    setSendingMail(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/webmail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          mailboxId: Number(selectedMailboxId),
          to: composeTo,
          subject: composeSubject,
          text: composeBody,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to send email");
      toast.success("Email sent successfully!");
      setShowCompose(false);
      setComposeTo("");
      setComposeSubject("");
      setComposeBody("");
    } finally {
      setSendingMail(false);
    }
  };

  const handleDeleteWebmailMsg = async (uid: number) => {
    if (!selectedMailboxId) return;
    const res = await fetch(`/api/user/email/${serviceId}/webmail`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", mailboxId: Number(selectedMailboxId), folder, uid }),
    });
    if (res.ok) {
      toast.success("Message deleted");
      setActiveMessage(null);
      loadWebmail();
    }
  };

  const loadLogs = async (silent = false) => {
    if (!silent) setLoadingLogs(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/logs`);
      const json = await res.json();
      if (json.success) setLogs(json.logs || []);
    } finally {
      if (!silent) setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (tab === "webmail" && selectedMailboxId) loadWebmail();
  }, [tab, selectedMailboxId, folder]);

  useEffect(() => {
    if (tab !== "logs" || !serviceId) return;
    loadLogs(false);

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        loadLogs(true);
      }
    }, 4000);

    return () => clearInterval(interval);
  }, [tab, serviceId]);

  const handleTerminate = async () => {
    setTerminating(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Email & SMTP service terminated.");
        router.push("/dashboard/email");
      } else {
        toast.error("Failed to terminate service");
      }
    } finally {
      setTerminating(false);
      setShowTerminate(false);
    }
  };

  if (loading || !service) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full">
      <div className="space-y-4">
        {/* Back Button */}
        <div>
          <Link
            href="/dashboard/email"
            className={cn(
              "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-xl transition-all border w-fit cursor-pointer",
              isDark
                ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
                : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
            )}
          >
            <ChevronLeft className="w-4 h-4" />
            Back to Email &amp; SMTP
          </Link>
        </div>

        {/* Hero Header Card */}
        <div
          className={cn(
            "rounded-2xl border p-5 sm:p-6 shadow-2xs transition-colors",
            isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-white border-slate-200/90"
          )}
        >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5 sm:w-6 sm:h-6 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight truncate", isDark ? "text-white" : "text-slate-900")}>
                  {service.name}
                </h1>
                <span
                  className={cn(
                    "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border shrink-0",
                    service.status === "SUSPENDED"
                      ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                      : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                  )}
                >
                  {service.status === "SUSPENDED" ? "Suspended (Grace Period)" : service.status}
                </span>
              </div>
              <div className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs mt-1.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                <span className={cn("font-semibold", isDark ? "text-zinc-200" : "text-slate-700")}>{service.planName}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    Storage: {formatBytes(service.totalUsedBytes || 0)} / {formatEmailStorageLabel(service.planName, service.storageGb, service.storageMb)}
                  </span>
                </span>
                <span>•</span>
                <span>{Number(service.dailySendLimit || 300).toLocaleString("en-US")} emails/day</span>
                <span>•</span>
                <span className="font-mono">
                  {service.billingMode === "MONTHLY" ? `${formatRupiah(service.monthlyPrice)}/mo` : `${formatRupiah(service.hourlyRate)}/hr (PAYG)`}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
            <button
              type="button"
              disabled={service.status === "SUSPENDED"}
              onClick={() => {
                setSelectedPlanForUpgrade(service.planName);
                setShowUpgradeModal(true);
              }}
              className={cn(
                "h-9 px-3.5 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm w-full sm:w-auto",
                service.status === "SUSPENDED"
                  ? "bg-zinc-800 text-zinc-500 cursor-not-allowed border border-white/5 opacity-60"
                  : "bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
              )}
            >
              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              <span>Upgrade Plan</span>
            </button>
            <button
              type="button"
              disabled={service.status === "SUSPENDED"}
              onClick={() => setTab("webmail")}
              className={cn(
                "h-9 px-3.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap w-full sm:w-auto",
                service.status === "SUSPENDED"
                  ? "bg-zinc-800 text-zinc-500 cursor-not-allowed border-white/5 opacity-60"
                  : "bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20 cursor-pointer"
              )}
            >
              <Inbox className="w-3.5 h-3.5 shrink-0" />
              <span>Open Webmail</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTerminate(true)}
              className="col-span-2 sm:col-span-1 h-9 px-3.5 rounded-xl text-xs font-bold bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap w-full sm:w-auto"
            >
              <Trash2 className="col-span-2 sm:col-span-1 w-3.5 h-3.5 shrink-0" />
              <span>Terminate Service</span>
            </button>
          </div>
        </div>
      </div>

      {/* Suspended Grace Period Banner */}
      {service.status === "SUSPENDED" && (
        <div
          className={cn(
            "p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm",
            isDark ? "bg-amber-500/10 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-200 text-amber-900"
          )}
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm">
                Service Suspended (3-Day Grace Period)
              </h3>
              <p className={cn("text-xs mt-1 leading-relaxed", isDark ? "text-amber-300/80" : "text-amber-800/90")}>
                {service.suspendReason || "Insufficient balance for hourly billing. Outbound SMTP and mailbox access are temporarily frozen."}
                {service.terminationDate && (
                  <span className="block mt-1 font-semibold">
                    Permanent deletion scheduled on: {new Date(service.terminationDate).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                )}
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/billing"
            className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-all shrink-0 shadow-sm cursor-pointer whitespace-nowrap"
          >
            Top Up Balance
          </Link>
        </div>
      )}
      </div>

      {/* Segmented Pill Tab Bar matching Masdika Cloud */}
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
            { id: "domains", label: "Domains & DNS", icon: Globe, count: service.domains?.length ?? 0 },
            { id: "mailboxes", label: "Mailboxes & SMTP", icon: KeyRound, count: service.mailboxes?.length ?? 0 },
            { id: "guide", label: "SMTP Docs", icon: BookOpen },
            { id: "webmail", label: "Webmail", icon: Inbox },
            { id: "logs", label: "Delivery Logs", icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as TabId)}
                className={cn(
                  "inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap select-none shrink-0",
                  active
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : isDark
                    ? "text-zinc-400 hover:text-white hover:bg-white/5"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
                )}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                {typeof t.count === "number" && (
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none",
                      active
                        ? "bg-slate-950/15 text-slate-950"
                        : isDark
                        ? "bg-white/[0.07] text-zinc-400"
                        : "bg-slate-200 text-slate-600"
                    )}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </HorizontalScrollRow>

        <div className={cn("hidden lg:flex items-center gap-2 text-[11px] font-mono px-2", isDark ? "text-zinc-400" : "text-slate-500")}>
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span>SMTP {endpoints.smtpHost}:{endpoints.smtpPort}</span>
        </div>
      </div>

      {/* Tab 1: Domains & DNS */}
      {tab === "domains" && (
        <div className="space-y-5">
          {/* Info Banner: Default masdikacloud.my.id + Optional Custom Domain */}
          <div
            className={cn(
              "p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs",
              isDark ? "bg-cyan-500/[0.05] border-cyan-500/20 text-cyan-200" : "bg-cyan-50 border-cyan-200 text-cyan-900"
            )}
          >
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm">Default Domain Ready: @masdikacloud.my.id</p>
                <p className={cn("mt-1 leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
                  You can create mailboxes immediately using <span className="font-mono font-semibold text-cyan-400">@masdikacloud.my.id</span>. Adding your own custom domain is optional - just configure the MX, SPF, DKIM, and DMARC records below.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setTab("guide")}
                className={cn(
                  "h-10 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer w-full sm:w-auto inline-flex items-center justify-center gap-1.5 whitespace-nowrap",
                  isDark
                    ? "border-cyan-500/20 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20"
                    : "border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50 shadow-2xs"
                )}
              >
                <BookOpen className="w-3.5 h-3.5" />
                DNS &amp; Security Guide
              </button>
              <button
                type="button"
                onClick={() => setTab("mailboxes")}
                className="h-10 px-4 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all cursor-pointer w-full sm:w-auto inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm"
              >
                Create Mailbox →
              </button>
            </div>
          </div>

          <form onSubmit={handleAddDomain} className={cn("p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="relative flex-1 min-w-0 w-full">
              <Globe className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                disabled={service.status === "SUSPENDED"}
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder={service.status === "SUSPENDED" ? "Service is suspended - top up balance to add domains" : "Add custom domain (e.g. mail.yourdomain.com)"}
                className={cn(
                  "w-full h-11 pl-10 pr-4 rounded-xl text-sm border focus:outline-none transition-all shadow-inner",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900",
                  service.status === "SUSPENDED" ? "opacity-60 cursor-not-allowed" : "focus:border-cyan-400"
                )}
              />
            </div>
            <button
              type="submit"
              disabled={addingDomain || service.status === "SUSPENDED"}
              className={cn(
                "h-11 px-5 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-2 shrink-0 shadow-sm w-full sm:w-auto whitespace-nowrap",
                service.status === "SUSPENDED"
                  ? "bg-zinc-800 text-zinc-500 cursor-not-allowed border border-white/5 opacity-60"
                  : "bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50"
              )}
            >
              <Plus className="w-4 h-4" />
              {addingDomain ? "Generating DKIM..." : "Add Custom Domain"}
            </button>
          </form>

          {service.domains?.map((dom: any) => {
            const isSystem = dom.isSystemDefault || dom.domain === "masdikacloud.my.id";
            return (
              <div key={dom.id} className={cn("p-4 sm:p-5 rounded-2xl border space-y-4", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Globe className="w-5 h-5 text-cyan-400 shrink-0" />
                    <span className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>{dom.domain}</span>
                    {isSystem && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                        System Domain (Default)
                      </span>
                    )}
                    <span className={cn("px-2.5 py-0.5 rounded-full text-[10px] font-bold border", dom.dnsVerified ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" : "bg-amber-500/15 text-amber-400 border-amber-500/30")}>
                      {dom.dnsVerified ? "DNS Verified" : "DNS Pending"}
                    </span>
                  </div>
                  {!isSystem && (
                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
                      <button
                        type="button"
                        disabled={service.status === "SUSPENDED"}
                        onClick={() => setDmarcWizardDomain(dom)}
                        className={cn(
                          "h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors border w-full sm:w-auto",
                          service.status === "SUSPENDED"
                            ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                            : isDark
                            ? "bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20 cursor-pointer"
                            : "bg-cyan-50 hover:bg-cyan-100 text-cyan-700 border-cyan-200 cursor-pointer"
                        )}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        DMARC Wizard
                      </button>
                      <button
                        type="button"
                        disabled={service.status === "SUSPENDED"}
                        onClick={() => setDkimRotationDomain(dom)}
                        className={cn(
                          "h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors border w-full sm:w-auto",
                          service.status === "SUSPENDED"
                            ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                            : isDark
                            ? "border-white/10 hover:border-cyan-400/40 text-zinc-300 hover:text-white cursor-pointer"
                            : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 shadow-2xs cursor-pointer"
                        )}
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
                        Rotate DKIM
                      </button>
                      <button
                        type="button"
                        disabled={service.status === "SUSPENDED"}
                        onClick={() => handleVerifyDns(dom.id)}
                        className={cn(
                          "h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors border w-full sm:w-auto",
                          service.status === "SUSPENDED"
                            ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                            : isDark
                            ? "bg-white/10 hover:bg-white/15 text-white border-white/15 cursor-pointer"
                            : "bg-slate-900 hover:bg-slate-800 text-white border-slate-900 shadow-xs cursor-pointer"
                        )}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        Verify DNS
                      </button>
                      <button
                        type="button"
                        disabled={service.status === "SUSPENDED"}
                        onClick={() => setDeleteDomainTarget({ id: dom.id, domain: dom.domain })}
                        className={cn(
                          "h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center whitespace-nowrap transition-colors border w-full sm:w-auto",
                          service.status === "SUSPENDED"
                            ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                            : isDark
                            ? "bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border-rose-500/20 cursor-pointer"
                            : "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 cursor-pointer"
                        )}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>

                {isSystem ? (
                  <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                    Managed by Masdika Cloud - MX, SPF, DKIM, and DMARC records are pre-configured and verified automatically.
                  </p>
                ) : (
                  <div className="space-y-3 text-xs">
                    <p className={cn("text-[11px] font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
                      Add these 4 DNS records at your domain registrar (Cloudflare, Namecheap, etc.), then click <span className="text-cyan-400 font-bold">Verify DNS</span>:
                    </p>
                    <div className="grid grid-cols-1 gap-3">
                      {[
                        { label: "MX (Priority 10)", host: dom.domain, value: dom.mxRecord, copyValue: String(dom.mxRecord || "").replace(/^10\s+/, "") },
                        { label: "TXT (SPF)", host: dom.domain, value: dom.spfRecord },
                        { label: "TXT (DKIM)", host: `${dom.dkimSelector}._domainkey.${dom.domain}`, value: dom.dkimPublicKey },
                        { label: "TXT (DMARC)", host: `_dmarc.${dom.domain}`, value: dom.dmarcRecord },
                      ].map((rec) => (
                        <div
                          key={rec.label}
                          className={cn(
                            "rounded-2xl border overflow-hidden shadow-sm transition-all",
                            isDark ? "bg-[#0b0d12] border-white/[0.08]" : "bg-white border-slate-200"
                          )}
                        >
                          {/* macOS Traffic Lights Header Bar */}
                          <div className={cn("px-3.5 sm:px-4 py-2 border-b flex items-center justify-between gap-2.5 sm:gap-3", isDark ? "bg-[#12151e] border-white/[0.06]" : "bg-slate-100 border-slate-200")}>
                            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56] shrink-0" />
                                <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e] shrink-0" />
                                <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f] shrink-0" />
                              </div>
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0 whitespace-nowrap">
                                {rec.label}
                              </span>
                              <span className={cn("font-mono text-[11px] truncate hidden sm:inline", isDark ? "text-zinc-400" : "text-slate-600")} title={rec.host}>
                                {rec.host}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {rec.label.includes("DMARC") && (
                                <button
                                  type="button"
                                  onClick={() => setDmarcWizardDomain(dom)}
                                  className={cn(
                                    "hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors",
                                    isDark
                                      ? "text-cyan-400 hover:text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20"
                                      : "text-cyan-700 hover:text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200"
                                  )}
                                  title="Open DMARC Security Wizard"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>Wizard</span>
                                </button>
                              )}
                              {rec.label.includes("DKIM") && (
                                <button
                                  type="button"
                                  onClick={() => setDkimRotationDomain(dom)}
                                  className={cn(
                                    "hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors",
                                    isDark
                                      ? "text-zinc-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10"
                                      : "text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 shadow-2xs"
                                  )}
                                  title="Rotate DKIM Key & Selector"
                                >
                                  <RefreshCw className="w-3 h-3 text-cyan-400" />
                                  <span>Rotate</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => copyText(rec.copyValue || rec.value, rec.label)}
                                className={cn(
                                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors shrink-0",
                                  isDark
                                    ? "text-cyan-400 hover:text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20"
                                    : "text-cyan-700 hover:text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200"
                                )}
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </button>
                            </div>
                          </div>

                          {/* Hostname info on mobile */}
                          <div className={cn("px-3.5 py-1.5 border-b flex items-center justify-between text-[11px] font-mono sm:hidden", isDark ? "border-white/[0.04] bg-white/[0.02]" : "border-slate-200 bg-slate-50")}>
                            <span className={cn(isDark ? "text-zinc-500" : "text-slate-500")}>Host:</span>
                            <span className={cn("truncate max-w-[220px]", isDark ? "text-zinc-300" : "text-slate-800")}>{rec.host}</span>
                          </div>

                          {/* Horizontally scrollable code block without truncation */}
                          <div className={cn("p-3 sm:p-3.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", isDark ? "bg-[#0b0d12]" : "bg-slate-50")}>
                            <code className={cn("text-xs font-mono whitespace-pre block select-all", isDark ? "text-zinc-100" : "text-slate-900")}>
                              {rec.value}
                            </code>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 2: Mailboxes & SMTP Auth */}
      {tab === "mailboxes" && (
        <div className="space-y-5">
          <div className={cn("p-4 rounded-2xl border grid grid-cols-1 md:grid-cols-2 gap-4 text-xs", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-cyan-400 uppercase text-[11px]">SMTP Outbound (Nodemailer / Laravel / App)</div>
                <p className={cn("font-mono mt-1 truncate", isDark ? "text-zinc-200" : "text-slate-800")}>
                  {endpoints.smtpHost} • Port {endpoints.smtpPort} (STARTTLS)
                </p>
                <p className={cn("text-[11px] mt-0.5 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Username: full mailbox email • Password: mailbox password
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setTab("guide")}
                  className="h-8 px-3 rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3 h-3" /> Docs
                </button>
                <button
                  type="button"
                  onClick={() => copyText(endpoints.smtpHost, "SMTP Host")}
                  className="h-8 w-8 rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center justify-center cursor-pointer"
                  title="Copy SMTP Host"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-cyan-400 uppercase text-[11px]">IMAP Inbound (Outlook / Thunderbird)</div>
                <p className={cn("font-mono mt-1 truncate", isDark ? "text-zinc-200" : "text-slate-800")}>
                  {endpoints.imapHost} • Port {endpoints.imapPort} (SSL/TLS)
                </p>
                <p className={cn("text-[11px] mt-0.5 truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Anti-Blacklist Pacing Active • Safe for large campaigns
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(endpoints.imapHost, "IMAP Host")}
                className="h-8 w-8 rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 inline-flex items-center justify-center shrink-0 cursor-pointer"
                title="Copy IMAP Host"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <form onSubmit={handleCreateMailbox} className={cn("p-4 sm:p-5 rounded-2xl border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
            <input
              type="text"
              disabled={service.status === "SUSPENDED"}
              value={mbLocalPart}
              onChange={(e) => setMbLocalPart(e.target.value)}
              placeholder="username (e.g. noreply)"
              required
              className={cn(
                "h-10 rounded-xl px-3.5 text-sm border focus:outline-none transition-all",
                isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900",
                service.status === "SUSPENDED" ? "opacity-60 cursor-not-allowed" : "focus:border-cyan-400"
              )}
            />

            {/* Styled Custom Domain Dropdown */}
            <div className="relative">
              <button
                type="button"
                disabled={service.status === "SUSPENDED"}
                onClick={() => setMbDomainOpen((o) => !o)}
                className={cn(
                  "w-full h-10 rounded-xl px-3.5 text-sm border flex items-center justify-between gap-2 transition-all",
                  service.status === "SUSPENDED"
                    ? "opacity-60 cursor-not-allowed border-white/[0.08]"
                    : mbDomainOpen
                    ? "border-cyan-400 ring-1 ring-cyan-400/30 cursor-pointer"
                    : isDark
                    ? "border-white/[0.08] hover:border-white/20 cursor-pointer"
                    : "border-slate-200 hover:border-slate-300 cursor-pointer",
                  isDark ? "bg-[#0a0a0c] text-white" : "bg-slate-50 text-slate-900"
                )}
              >
                <span className="flex items-center gap-2 truncate">
                  <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate font-mono text-xs sm:text-sm">
                    {service.domains?.find((d: any) => d.id === mbDomainId)?.domain
                      ? `@${service.domains.find((d: any) => d.id === mbDomainId).domain}`
                      : "Select domain..."}
                  </span>
                </span>
                <ChevronDown className={cn("w-4 h-4 shrink-0 transition-transform", mbDomainOpen && "rotate-180 text-cyan-400", isDark ? "text-zinc-400" : "text-slate-500")} />
              </button>

              {mbDomainOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close domain menu"
                    className="fixed inset-0 z-30 cursor-default"
                    onClick={() => setMbDomainOpen(false)}
                  />
                  <div
                    className={cn(
                      "absolute left-0 right-0 top-full mt-1.5 rounded-xl border p-1.5 z-40 shadow-xl max-h-60 overflow-y-auto",
                      isDark ? "bg-[#09090b] border-white/[0.12] shadow-black/80" : "bg-white border-slate-200"
                    )}
                  >
                    {service.domains?.map((d: any) => {
                      const selected = d.id === mbDomainId;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            setMbDomainId(d.id);
                            setMbDomainOpen(false);
                          }}
                          className={cn(
                            "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer text-left",
                            selected
                              ? "bg-cyan-500/15 text-cyan-400 font-bold"
                              : isDark
                              ? "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                              : "text-slate-700 hover:bg-slate-100"
                          )}
                        >
                          <span className="truncate">@{d.domain}</span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {(d.isSystemDefault || d.domain === "masdikacloud.my.id") && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-sans font-bold bg-cyan-500/15 text-cyan-400">
                                Default
                              </span>
                            )}
                            {selected && <Check className="w-3.5 h-3.5 text-cyan-400" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <input
                type={showMbPassword ? "text" : "password"}
                disabled={service.status === "SUSPENDED"}
                value={mbPassword}
                onChange={(e) => setMbPassword(e.target.value)}
                placeholder="Password (min 8 chars)"
                required
                className={cn(
                  "w-full h-10 rounded-xl pl-3.5 pr-10 text-sm border focus:outline-none transition-all",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900",
                  service.status === "SUSPENDED" ? "opacity-60 cursor-not-allowed" : "focus:border-cyan-400"
                )}
              />
              <button
                type="button"
                disabled={service.status === "SUSPENDED"}
                onClick={() => setShowMbPassword((v) => !v)}
                aria-label={showMbPassword ? "Hide password" : "Show password"}
                className={cn(
                  "absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg transition-colors",
                  service.status === "SUSPENDED" ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                  isDark ? "text-zinc-400 hover:text-cyan-400" : "text-slate-500 hover:text-cyan-600"
                )}
              >
                {showMbPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={addingMb || !service.domains?.length || !mbDomainId || service.status === "SUSPENDED"}
              className={cn(
                "h-10 px-4 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap",
                service.status === "SUSPENDED"
                  ? "bg-zinc-800 text-zinc-500 cursor-not-allowed border border-white/5 opacity-60"
                  : "bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50"
              )}
            >
              <Plus className="w-4 h-4" />
              {addingMb ? "Creating..." : "Create Mailbox"}
            </button>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
              <button
                type="button"
                disabled={service.status === "SUSPENDED"}
                onClick={() => setMbDisableStrictFromCheck((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-2 text-xs font-medium select-none",
                  service.status === "SUSPENDED" ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                  isDark ? "text-zinc-300" : "text-slate-700"
                )}
              >
                <span
                  className={cn(
                    "w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0",
                    mbDisableStrictFromCheck
                      ? "bg-cyan-400 border-cyan-400 text-slate-950"
                      : isDark
                      ? "bg-[#09090b] border-white/20"
                      : "bg-white border-slate-300"
                  )}
                >
                  {mbDisableStrictFromCheck && <CheckCircle2 className="w-3.5 h-3.5" />}
                </span>
                <span>Disable strict &quot;From&quot; header check</span>
              </button>
              <button
                type="button"
                disabled={service.status === "SUSPENDED"}
                onClick={() => setMbDiscardIncoming((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-2 text-xs font-medium select-none",
                  service.status === "SUSPENDED" ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                  isDark ? "text-zinc-300" : "text-slate-700"
                )}
              >
                <span
                  className={cn(
                    "w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0",
                    mbDiscardIncoming
                      ? "bg-cyan-400 border-cyan-400 text-slate-950"
                      : isDark
                      ? "bg-[#09090b] border-white/20"
                      : "bg-white border-slate-300"
                  )}
                >
                  {mbDiscardIncoming && <CheckCircle2 className="w-3.5 h-3.5" />}
                </span>
                <span className="inline-flex items-center gap-1">
                  Discard all incoming email
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                </span>
              </button>
            </div>
          </form>

          <div className="space-y-2.5">
            {service.mailboxes?.map((mb: any) => (
              <div key={mb.id} className={cn("p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className={cn("text-sm font-bold font-mono", isDark ? "text-white" : "text-slate-900")}>{mb.email}</span>
                    <button onClick={() => copyText(mb.email, "Email")} className="text-cyan-400 hover:text-cyan-300 cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>
                    {mb.autoresponderEnabled && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        Auto-reply Active
                      </span>
                    )}
                    {mb.disableStrictFromCheck && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                        Flexible From
                      </span>
                    )}
                    {mb.discardIncoming && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> Discard Incoming
                      </span>
                    )}
                  </div>
                  <div className={cn("text-xs mt-1 font-mono flex items-center gap-2", isDark ? "text-zinc-400" : "text-slate-500")}>
                    <span>Password: {revealedPasswords[mb.id] || "••••••••••••"}</span>
                    <button
                      type="button"
                      disabled={service.status === "SUSPENDED"}
                      onClick={() => handleRevealPassword(mb.id)}
                      className={cn(
                        "text-cyan-400 hover:text-cyan-300",
                        service.status === "SUSPENDED" ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                      )}
                    >
                      {revealedPasswords[mb.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {revealedPasswords[mb.id] && (
                      <button onClick={() => copyText(revealedPasswords[mb.id], "Password")} className="text-cyan-400 hover:text-cyan-300 cursor-pointer">
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-2 text-xs">
                    {(() => {
                      const sharedQuotaMb = service.planStorageMb || mb.quotaMb || 500;
                      const quotaBytes = sharedQuotaMb * 1024 * 1024;
                      const pct = quotaBytes > 0 ? Math.min(100, Math.round(((mb.usedBytes || 0) / quotaBytes) * 1000) / 10) : 0;
                      return (
                        <>
                          <div className={cn("flex items-center gap-1.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                            <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Storage:</span>
                            <span className={cn("font-semibold font-mono", isDark ? "text-zinc-300" : "text-slate-800")}>
                              {formatBytes(mb.usedBytes || 0)} / {sharedQuotaMb} MB
                            </span>
                            <span className={cn("text-[10px] px-1.5 py-0.5 rounded border", isDark ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
                              Shared Pool
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <div className={cn("w-20 h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/10" : "bg-slate-200")}>
                              <div
                                className={cn(
                                  "h-full rounded-full transition-colors",
                                  pct > 90 ? "bg-rose-500" : pct > 75 ? "bg-amber-400" : "bg-cyan-400"
                                )}
                                style={{ width: `${Math.max(2, pct)}%` }}
                              />
                            </div>
                            <span className={cn("text-[10px] font-mono", pct > 90 ? "text-rose-400 font-bold" : "text-zinc-500")}>
                              {pct}%
                            </span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={service.status === "SUSPENDED"}
                    onClick={() => setAutoresponderMailbox(mb)}
                    className={cn(
                      "h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors border w-full sm:w-auto",
                      service.status === "SUSPENDED"
                        ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                        : mb.autoresponderEnabled
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                        : isDark
                        ? "border-white/10 hover:border-cyan-400/40 text-zinc-300 hover:text-white cursor-pointer"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 shadow-2xs cursor-pointer"
                    )}
                  >
                    <Bot className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">{mb.autoresponderEnabled ? "Auto-reply (On)" : "Autoresponder"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={service.status === "SUSPENDED"}
                    onClick={() => {
                      setChangePasswordTarget({
                        id: mb.id,
                        email: mb.email,
                        disableStrictFromCheck: Boolean(mb.disableStrictFromCheck),
                        discardIncoming: Boolean(mb.discardIncoming),
                      });
                      setEditDisableStrictFromCheck(Boolean(mb.disableStrictFromCheck));
                      setEditDiscardIncoming(Boolean(mb.discardIncoming));
                      setNewMailboxPassword("");
                    }}
                    className={cn(
                      "h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors border w-full sm:w-auto",
                      service.status === "SUSPENDED"
                        ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                        : isDark
                        ? "border-white/10 hover:border-cyan-400/40 text-zinc-300 hover:text-white cursor-pointer"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 shadow-2xs cursor-pointer"
                    )}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">Settings</span>
                  </button>
                  <button
                    type="button"
                    disabled={service.status === "SUSPENDED"}
                    onClick={() => { setSelectedMailboxId(mb.id); setTab("webmail"); }}
                    className={cn(
                      "h-9 px-3.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center whitespace-nowrap w-full sm:w-auto",
                      service.status === "SUSPENDED"
                        ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                        : isDark
                        ? "bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border-cyan-500/20 cursor-pointer"
                        : "bg-cyan-50 hover:bg-cyan-100 text-cyan-700 border-cyan-200 cursor-pointer"
                    )}
                  >
                    Open Webmail
                  </button>
                  <button
                    type="button"
                    disabled={service.status === "SUSPENDED"}
                    onClick={() => setDeleteMailboxTarget({ id: mb.id, email: mb.email })}
                    className={cn(
                      "h-9 px-3.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center whitespace-nowrap w-full sm:w-auto",
                      service.status === "SUSPENDED"
                        ? "bg-zinc-800/60 text-zinc-500 border-white/5 cursor-not-allowed opacity-60"
                        : isDark
                        ? "bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border-rose-500/20 cursor-pointer"
                        : "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 cursor-pointer"
                    )}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: SMTP Relay Credentials & Integration Guide */}
      {tab === "guide" && (
        <SmtpGuideTab
          smtpHost={endpoints.smtpHost}
          smtpPort={endpoints.smtpPort}
          imapHost={endpoints.imapHost}
          imapPort={endpoints.imapPort}
          publicIp={endpoints.publicIp}
          sampleEmail={service.mailboxes?.[0]?.email || `noreply@${service.domains?.[0]?.domain || "masdikacloud.my.id"}`}
          dailySendLimit={Number(service.dailySendLimit || 300)}
          planName={service.planName}
          isDark={isDark}
          onGoMailboxes={() => setTab("mailboxes")}
        />
      )}

      {/* Tab 3: Built-in Roundcube-Style Webmail */}
      {tab === "webmail" && (
        service.status === "SUSPENDED" ? (
          <div
            className={cn(
              "rounded-2xl border p-12 text-center space-y-4 shadow-sm",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
            )}
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div>
              <h3 className={cn("text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                Webmail Locked During Suspension
              </h3>
              <p className={cn("text-xs mt-1.5 max-w-md mx-auto leading-relaxed", isDark ? "text-zinc-400" : "text-slate-500")}>
                Webmail and IMAP sync are temporarily unavailable because this service is suspended (3-Day Grace Period). Please top up your account balance to reactivate your mailboxes and resume messaging.
              </p>
            </div>
            <Link
              href="/dashboard/billing"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-all shadow-md cursor-pointer"
            >
              Top Up Account Balance
            </Link>
          </div>
        ) : (
          <WebmailClient
            serviceId={String(serviceId)}
            mailboxes={service.mailboxes || []}
            selectedMailboxId={selectedMailboxId}
            onSelectMailbox={(id) => setSelectedMailboxId(id)}
            isDark={isDark}
          />
        )
      )}

      {/* Tab 4: Delivery Logs & Telemetry */}
      {tab === "logs" && (
        <div className="space-y-5">
          <EmailMonitoringChart
            logs={logs}
            dailySendLimit={Number(service.dailySendLimit || 300)}
            planName={service.planName}
          />
          <div className={cn("rounded-2xl border overflow-hidden", isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200 shadow-2xs")}>
          {/* Header & Filter Bar */}
          <div className={cn("p-4 sm:p-5 border-b space-y-3", isDark ? "border-white/[0.08]" : "border-slate-200")}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                    Delivery Logs
                  </h3>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Live
                  </span>
                </div>
                <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Real-time SMTP reception, outbound queue, and remote server status telemetry (30-day retention).
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadLogs(false)}
                className={cn(
                  "h-9 px-3.5 rounded-xl text-xs font-bold border transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 self-start sm:self-auto shrink-0 whitespace-nowrap",
                  isDark ? "bg-white/[0.04] border-white/[0.08] text-cyan-400 hover:bg-white/[0.08]" : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
                )}
              >
                <RefreshCw className={cn("w-3.5 h-3.5", loadingLogs && "animate-spin")} />
                Refresh
              </button>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Segmented Filter Pills */}
              <HorizontalScrollRow
                isDark={isDark}
                className={cn(
                  "p-1 rounded-xl border w-fit max-w-full self-start",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200"
                )}
                innerClassName="gap-1"
              >
                {[
                  { id: "all", label: "All Events", count: logs.length },
                  { id: "Delivery", label: "Delivered", count: logs.filter((l) => l.type === "Delivery").length },
                  { id: "Reception", label: "In Relay / Received", count: logs.filter((l) => l.type === "Reception").length },
                  { id: "Bounce", label: "Bounce / Retrying", count: logs.filter((l) => l.type === "Bounce" || l.type === "TransientFailure").length },
                ].map((f) => {
                  const active = logsFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setLogsFilter(f.id as any);
                        setLogsPage(1);
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap select-none",
                        active
                          ? "bg-cyan-400 text-slate-950 shadow-sm"
                          : isDark
                          ? "text-zinc-400 hover:text-white hover:bg-white/5"
                          : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
                      )}
                    >
                      <span>{f.label}</span>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none",
                          active ? "bg-slate-950/15 text-slate-950" : isDark ? "bg-white/[0.07] text-zinc-400" : "bg-slate-200 text-slate-600"
                        )}
                      >
                        {f.count}
                      </span>
                    </button>
                  );
                })}
              </HorizontalScrollRow>

              {/* Search Input */}
              <div className="relative w-full md:w-72">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={logsSearch}
                  onChange={(e) => {
                    setLogsSearch(e.target.value);
                    setLogsPage(1);
                  }}
                  placeholder="Search sender, recipient, SMTP response..."
                  className={cn(
                    "w-full pl-9 pr-3.5 py-2 rounded-xl text-xs border focus:outline-none focus:border-cyan-400",
                    isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>
            </div>
          </div>

          {loadingLogs ? (
            <div className="p-12 flex justify-center">
              <RefreshCw className="w-7 h-7 text-cyan-400 animate-spin" />
            </div>
          ) : paginatedLogs.length === 0 ? (
            <div className="p-12 text-center space-y-1.5">
              <Activity className="w-7 h-7 text-zinc-500 mx-auto opacity-60" />
              <p className={cn("text-xs font-semibold", isDark ? "text-zinc-400" : "text-slate-600")}>
                No delivery logs found
              </p>
              <p className="text-[11px] text-zinc-500">Send or receive an email to inspect live delivery telemetry.</p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className={cn("border-b text-[11px] uppercase tracking-wider", isDark ? "border-white/[0.08] bg-white/[0.02] text-zinc-400" : "border-slate-200 bg-slate-50 text-slate-500")}>
                      <th className="py-3 px-4 font-bold">Event</th>
                      <th className="py-3 px-4 font-bold">Sender</th>
                      <th className="py-3 px-4 font-bold">Recipient</th>
                      <th className="py-3 px-4 font-bold">SMTP Response</th>
                      <th className="py-3 px-4 font-bold text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className={cn("divide-y", isDark ? "divide-white/[0.06]" : "divide-slate-100")}>
                    {paginatedLogs.map((l, idx) => {
                      const isDelivery = l.type === "Delivery";
                      const isBounce = l.type === "Bounce";
                      const isRetry = l.type === "TransientFailure";

                      const badgeCls = isDelivery
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : isBounce
                        ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                        : isRetry
                        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                        : "bg-cyan-500/15 text-cyan-400 border-cyan-500/30";

                      const displayType = isDelivery
                        ? "DELIVERED"
                        : isBounce
                        ? "BOUNCED"
                        : isRetry
                        ? "RETRYING"
                        : "RECEIVED";

                      const primaryMsg = l.friendlyMessage || l.message || (l.type === "Reception" ? "Accepted into relay queue" : "-");
                      const rawDetail = l.rawMessage && l.rawMessage !== primaryMsg ? l.rawMessage : null;

                      return (
                        <tr key={`${l.id}-${idx}`} className={cn("transition-colors", isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50/80")}>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={cn("px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border", badgeCls)}>
                              {displayType}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] truncate max-w-[190px]">{l.sender || "-"}</td>
                          <td className="py-3 px-4 font-mono text-[11px] truncate max-w-[210px]">{l.recipient || "-"}</td>
                          <td className={cn("py-3 px-4 font-mono text-[11px] max-w-[340px]", isDark ? "text-zinc-300" : "text-slate-700")} title={l.rawMessage || l.message || ""}>
                            <div className="flex items-center gap-1.5">
                              {l.code ? <span className="font-bold text-cyan-400 shrink-0">[{l.code}]</span> : null}
                              <span className="truncate">{primaryMsg}</span>
                            </div>
                            {rawDetail && (
                              <div className="text-[10px] text-zinc-500 truncate mt-0.5 font-mono" title={rawDetail}>
                                Remote: {rawDetail}
                              </div>
                            )}
                          </td>
                          <td className={cn("py-3 px-4 text-right text-[11px] whitespace-nowrap font-mono", isDark ? "text-zinc-400" : "text-slate-500")}>
                            {l.eventTime ? new Date(l.eventTime).toLocaleString() : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className={cn("md:hidden divide-y", isDark ? "divide-white/[0.06]" : "divide-slate-100")}>
                {paginatedLogs.map((l, idx) => {
                  const isDelivery = l.type === "Delivery";
                  const isBounce = l.type === "Bounce";
                  const isRetry = l.type === "TransientFailure";

                  const badgeCls = isDelivery
                    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                    : isBounce
                    ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                    : isRetry
                    ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                    : "bg-cyan-500/15 text-cyan-400 border-cyan-500/30";

                  const displayType = isDelivery
                    ? "DELIVERED"
                    : isBounce
                    ? "BOUNCED"
                    : isRetry
                    ? "RETRYING"
                    : "RECEIVED";

                  const primaryMsg = l.friendlyMessage || l.message || (l.type === "Reception" ? "Accepted into relay queue" : "-");
                  const rawDetail = l.rawMessage && l.rawMessage !== primaryMsg ? l.rawMessage : null;

                  return (
                    <div key={`${l.id}-mob-${idx}`} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border", badgeCls)}>
                          {displayType}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          {l.eventTime ? new Date(l.eventTime).toLocaleString() : "-"}
                        </span>
                      </div>
                      <div className="space-y-1 font-mono text-[11px]">
                        <div className="flex items-start gap-1.5">
                          <span className="text-zinc-500 shrink-0">From:</span>
                          <span className={cn("break-all", isDark ? "text-zinc-300" : "text-slate-800")}>{l.sender || "-"}</span>
                        </div>
                        <div className="flex items-start gap-1.5">
                          <span className="text-cyan-400 shrink-0">To:</span>
                          <span className={cn("break-all font-semibold", isDark ? "text-zinc-200" : "text-slate-900")}>{l.recipient || "-"}</span>
                        </div>
                      </div>
                      <div className={cn("p-2.5 rounded-xl border text-[11px] font-mono break-all leading-relaxed", isDark ? "bg-black/40 border-white/[0.06] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600")}>
                        <div className="flex items-start gap-1.5">
                          {l.code ? <span className="font-bold text-cyan-400 shrink-0">[{l.code}]</span> : null}
                          <span className="leading-snug">{primaryMsg}</span>
                        </div>
                        {rawDetail && (
                          <div className="text-[10px] text-zinc-500 mt-1 pt-1 border-t border-white/[0.06] font-mono">
                            Remote: {rawDetail}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Footer */}
              <div className={cn("px-4 py-3 border-t flex flex-col sm:flex-row items-center justify-between gap-3", isDark ? "bg-[#0c0c0e] border-white/[0.08]" : "bg-slate-50/80 border-slate-200")}>
                <span className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Showing {(logsPage - 1) * LOGS_PER_PAGE + 1}-{Math.min(logsPage * LOGS_PER_PAGE, filteredLogs.length)} of {filteredLogs.length} events
                </span>
                <Pagination currentPage={logsPage} totalPages={logsTotalPages} onPageChange={setLogsPage} />
              </div>
            </>
          )}
          </div>
        </div>
      )}

      {/* Upgrade Plan Modal (Aligned with Managed App Scale Modal) */}
      {showUpgradeModal && service && (
        <EmailScaleModal
          isOpen={showUpgradeModal}
          onClose={() => setShowUpgradeModal(false)}
          service={service}
          onSuccess={() => {
            loadService();
          }}
          isDark={isDark}
        />
      )}

      {/* Change Mailbox Password Modal */}
      {changePasswordTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className={cn("w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden flex flex-col", isDark ? "bg-[#09090b] border-white/[0.12]" : "bg-white border-slate-200")}>
            <div className={cn("px-5 py-4 border-b flex items-center justify-between gap-3", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>Mailbox Settings &amp; Password</h3>
              </div>
              <button
                type="button"
                disabled={changingPassword}
                onClick={() => setChangePasswordTarget(null)}
                className="p-1.5 rounded-lg border text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword}>
              <div className="p-5 space-y-4 text-xs">
                <div>
                  <span className={cn("font-medium text-[11px] block", isDark ? "text-zinc-400" : "text-slate-500")}>Mailbox Address</span>
                  <span className={cn("font-mono font-bold text-sm", isDark ? "text-white" : "text-slate-900")}>{changePasswordTarget.email}</span>
                </div>
                <div className="space-y-1.5">
                  <label className={cn("font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>New Password (optional)</label>
                  <input
                    type="password"
                    minLength={8}
                    maxLength={128}
                    value={newMailboxPassword}
                    onChange={(e) => setNewMailboxPassword(e.target.value)}
                    placeholder="Leave empty to keep current password"
                    className={cn(
                      "w-full h-10 rounded-xl px-3 border focus:outline-none focus:border-cyan-400 font-mono text-xs",
                      isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                  <p className="text-[10px] text-zinc-500">
                    When filled, password is updated immediately on SMTP submission relay and Dovecot IMAP.
                  </p>
                </div>
                <div className={cn("rounded-xl border p-3.5 space-y-2.5", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                  <button
                    type="button"
                    onClick={() => setEditDisableStrictFromCheck((v) => !v)}
                    className={cn("flex items-center gap-2.5 text-xs font-medium cursor-pointer select-none w-full text-left", isDark ? "text-zinc-200" : "text-slate-800")}
                  >
                    <span
                      className={cn(
                        "w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0",
                        editDisableStrictFromCheck
                          ? "bg-cyan-400 border-cyan-400 text-slate-950"
                          : isDark
                          ? "bg-[#09090b] border-white/20"
                          : "bg-white border-slate-300"
                      )}
                    >
                      {editDisableStrictFromCheck && <CheckCircle2 className="w-3.5 h-3.5" />}
                    </span>
                    <span>Disable strict &quot;From&quot; header check</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditDiscardIncoming((v) => !v)}
                    className={cn("flex items-center gap-2.5 text-xs font-medium cursor-pointer select-none w-full text-left", isDark ? "text-zinc-200" : "text-slate-800")}
                  >
                    <span
                      className={cn(
                        "w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0",
                        editDiscardIncoming
                          ? "bg-cyan-400 border-cyan-400 text-slate-950"
                          : isDark
                          ? "bg-[#09090b] border-white/20"
                          : "bg-white border-slate-300"
                      )}
                    >
                      {editDiscardIncoming && <CheckCircle2 className="w-3.5 h-3.5" />}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      Discard all incoming email
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    </span>
                  </button>
                </div>
              </div>
              <div className={cn("px-5 py-3 border-t flex items-center justify-end gap-2", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <button
                  type="button"
                  disabled={changingPassword}
                  onClick={() => setChangePasswordTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={changingPassword || (newMailboxPassword.trim().length > 0 && newMailboxPassword.trim().length < 8)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm"
                >
                  {changingPassword ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Settings</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteDomainTarget)}
        onClose={() => !deletingDomain && setDeleteDomainTarget(null)}
        onConfirm={handleDeleteDomain}
        title="Delete Custom Domain?"
        description={
          deleteDomainTarget
            ? `This will permanently remove ${deleteDomainTarget.domain}, its DKIM signing keys, and any mailboxes linked to this domain.`
            : ""
        }
        confirmText={deletingDomain ? "Deleting..." : "Delete Domain"}
        variant="danger"
      />

      <ConfirmModal
        isOpen={Boolean(deleteMailboxTarget)}
        onClose={() => !deletingMailbox && setDeleteMailboxTarget(null)}
        onConfirm={handleDeleteMailbox}
        title="Delete Mailbox?"
        description={
          deleteMailboxTarget
            ? `This will permanently delete ${deleteMailboxTarget.email} and all stored emails in this mailbox. This action cannot be undone.`
            : ""
        }
        confirmText={deletingMailbox ? "Deleting..." : "Delete Mailbox"}
        variant="danger"
      />

      <ConfirmModal
        isOpen={showTerminate}
        onClose={() => setShowTerminate(false)}
        onConfirm={handleTerminate}
        title="Terminate Email & SMTP Service?"
        description="This will permanently delete all domains, DKIM keys, and mailboxes for this service."
        confirmText={terminating ? "Terminating..." : "Terminate"}
        variant="danger"
      />

      {/* DMARC Policy Wizard Modal */}
      {dmarcWizardDomain && (
        <DmarcWizardModal
          domain={dmarcWizardDomain}
          serviceId={serviceId}
          isDark={isDark}
          onClose={() => setDmarcWizardDomain(null)}
          onUpdated={(updatedDom) => {
            setService((prev: any) => {
              if (!prev) return prev;
              return {
                ...prev,
                domains: prev.domains.map((d: any) =>
                  d.id === updatedDom.id ? { ...d, ...updatedDom } : d
                ),
              };
            });
          }}
        />
      )}

      {/* DKIM Rotation Modal */}
      {dkimRotationDomain && (
        <DkimRotationModal
          domain={dkimRotationDomain}
          serviceId={serviceId}
          isDark={isDark}
          onClose={() => setDkimRotationDomain(null)}
          onRotated={(updatedDom) => {
            setService((prev: any) => {
              if (!prev) return prev;
              return {
                ...prev,
                domains: prev.domains.map((d: any) =>
                  d.id === updatedDom.id ? { ...d, ...updatedDom } : d
                ),
              };
            });
          }}
        />
      )}

      {/* Autoresponder / Out of Office Modal */}
      {autoresponderMailbox && (
        <AutoresponderModal
          mailbox={autoresponderMailbox}
          serviceId={serviceId}
          isDark={isDark}
          onClose={() => setAutoresponderMailbox(null)}
          onSaved={(mbId, autoresponder) => {
            setService((prev: any) => {
              if (!prev) return prev;
              return {
                ...prev,
                mailboxes: prev.mailboxes.map((mb: any) =>
                  mb.id === mbId
                    ? {
                        ...mb,
                        autoresponderEnabled: autoresponder.enabled,
                        autoresponderSubject: autoresponder.subject,
                        autoresponderBody: autoresponder.body,
                        autoresponderStartDate: autoresponder.startDate,
                        autoresponderEndDate: autoresponder.endDate,
                      }
                    : mb
                ),
              };
            });
          }}
        />
      )}
    </div>
  );
}
