"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Archive,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Download,
  Edit3,
  Eye,
  FileText,
  Forward,
  HardDrive,
  Inbox,
  Mail,
  MailCheck,
  MailOpen,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { useUrlString } from "@/lib/useUrlTab";
import { AutoresponderModal } from "@/components/email/AutoresponderModal";
import { toast } from "sonner";
import "react-quill-new/dist/quill.snow.css";

const ReactQuill = dynamic(() => import("react-quill-new"), { ssr: false });

interface WebmailClientProps {
  serviceId: string;
  mailboxes: any[];
  selectedMailboxId: number | "";
  onSelectMailbox: (id: number) => void;
  isDark: boolean;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMailListTime(dateIso?: string | null): string {
  if (!dateIso) return "";
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const timeStr = `${hh}:${mm}`;
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) return `Today, ${timeStr}`;
  const day = d.getDate();
  const month = d.toLocaleString("en-US", { month: "short" });
  return `${day} ${month}, ${timeStr}`;
}

function formatMailDetailTime(dateIso?: string | null): string {
  if (!dateIso) return "";
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const day = d.getDate();
  const month = d.toLocaleString("en-US", { month: "short" });
  return `${day} ${month} ${d.getFullYear()}, ${hh}:${mm}`;
}

export function WebmailClient({
  serviceId,
  mailboxes,
  selectedMailboxId,
  onSelectMailbox,
  isDark,
}: WebmailClientProps) {
  const [folder, setFolder] = useUrlString<string>("folder", "INBOX");
  const [folders, setFolders] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [selectedUids, setSelectedUids] = useState<number[]>([]);
  const [activeMessage, setActiveMessage] = useState<any>(null);
  const [viewMode, setViewMode] = useState<"html" | "text">("html");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState(false);
  const [mailboxMenuOpen, setMailboxMenuOpen] = useState(false);
  const [msgPage, setMsgPage] = useState(1);
  const [deleteConfirm, setDeleteConfirm] = useState<{ uids: number[]; permanent: boolean } | null>(null);

  // Email Groups state
  const [groups, setGroups] = useState<Array<{ name: string; patterns: string[] }>>([]);
  const [showGroupsModal, setShowGroupsModal] = useState(false);
  const [editingGroupIdx, setEditingGroupIdx] = useState<number | null>(null);
  const [groupFormName, setGroupFormName] = useState("");
  const [groupFormPatterns, setGroupFormPatterns] = useState("");

  const MSGS_PER_PAGE = 10;
  const knownTopUidRef = useRef<number | null>(null);

  // Storage Monitor state
  const [usage, setUsage] = useState<{
    usedBytes: number;
    quotaBytes: number;
    quotaMb: number;
    percent: number;
    messageCount: number;
    folders: Record<string, { bytes: number; messages: number }>;
  } | null>(null);
  const [showStorageDetails, setShowStorageDetails] = useState(false);

  // Identity state (Roundcube style)
  const [identity, setIdentity] = useState<{
    displayName: string;
    organization: string;
    replyTo: string;
    signature: string;
  }>({
    displayName: "",
    organization: "",
    replyTo: "",
    signature: "",
  });
  const [showIdentityModal, setShowIdentityModal] = useState(false);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [showAutoresponderModal, setShowAutoresponderModal] = useState(false);

  // Recipient autocomplete state
  const [showToSuggestions, setShowToSuggestions] = useState(false);
  const [showContactPicker, setShowContactPicker] = useState(false);

  // Compose state
  const [showCompose, setShowCompose] = useState(false);
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeBcc, setComposeBcc] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeHtml, setComposeHtml] = useState("");
  const [composeEditorMode, setComposeEditorMode] = useState<"visual" | "raw" | "preview">("visual");
  const [composeInReplyTo, setComposeInReplyTo] = useState<string | undefined>(undefined);
  const [attachments, setAttachments] = useState<Array<{ filename: string; contentType: string; contentBase64: string; size: number }>>([]);
  const [sending, setSending] = useState(false);
  const [composeDraftUid, setComposeDraftUid] = useState<number | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSavedLabel, setDraftSavedLabel] = useState<string | null>(null);
  const composeInitialHtmlRef = useRef<string>("");
  const lastSavedDraftSnapshotRef = useRef<string>("");

  const quillModules = useMemo(
    () => ({
      toolbar: [
        [{ header: [1, 2, 3, false] }],
        ["bold", "italic", "underline", "strike"],
        [{ color: [] }, { background: [] }],
        [{ list: "ordered" }, { list: "bullet" }],
        ["link", "blockquote", "code-block"],
        ["clean"],
      ],
    }),
    []
  );

  const loadFolder = useCallback(
    async (targetFolder = folder, q = searchQuery, options?: { silent?: boolean }) => {
      if (!selectedMailboxId) return;
      const silent = options?.silent === true;
      if (!silent) {
        setLoadingList(true);
        setSelectedUids([]);
        setMessages([]);
        setMsgPage(1);
      }
      try {
        // For group folders, fetch INBOX messages and filter client-side
        const fetchFolder = targetFolder.startsWith("__group__") ? "INBOX" : targetFolder;
        const qs = new URLSearchParams({
          mailboxId: String(selectedMailboxId),
          folder: fetchFolder,
        });
        if (q.trim()) qs.set("q", q.trim());
        const res = await fetch(`/api/user/email/${serviceId}/webmail?${qs.toString()}`, { cache: "no-store" });
        const json = await res.json();
        if (res.ok && json.success) {
          const nextMsgs: any[] = json.messages || [];
          const nextTopUid = nextMsgs.length > 0 ? Number(nextMsgs[0].uid) : null;
          if (
            silent &&
            targetFolder.toUpperCase() === "INBOX" &&
            knownTopUidRef.current !== null &&
            nextTopUid !== null &&
            nextTopUid > knownTopUidRef.current
          ) {
            const newest = nextMsgs[0];
            toast.success(`New email from ${newest.fromName || newest.fromAddress || "Sender"}`);
          }
          if (!q.trim()) {
            knownTopUidRef.current = nextTopUid;
          }
          setFolders(json.folders || []);
          setMessages(nextMsgs);
          if (json.usage) setUsage(json.usage);
        } else if (!silent) {
          toast.error(json.error || "Failed to load mailbox");
        }
      } catch {
        if (!silent) toast.error("Failed to load mailbox");
      } finally {
        if (!silent) setLoadingList(false);
      }
    },
    [folder, searchQuery, selectedMailboxId, serviceId]
  );

  const currentMailbox = useMemo(() => {
    return mailboxes.find((m) => m.id === selectedMailboxId) || null;
  }, [mailboxes, selectedMailboxId]);

  // Load custom sender identity from DB (currentMailbox) with localStorage fallback
  useEffect(() => {
    if (!currentMailbox?.email) return;
    const hasDbIdentity =
      currentMailbox.displayName ||
      currentMailbox.organization ||
      currentMailbox.replyTo ||
      currentMailbox.signature;
    if (hasDbIdentity) {
      const next = {
        displayName: currentMailbox.displayName || currentMailbox.localPart || "",
        organization: currentMailbox.organization || "",
        replyTo: currentMailbox.replyTo || "",
        signature: currentMailbox.signature || "",
      };
      setIdentity(next);
      try {
        localStorage.setItem(`masdika_identity_${currentMailbox.email}`, JSON.stringify(next));
      } catch {}
      return;
    }
    try {
      const saved = localStorage.getItem(`masdika_identity_${currentMailbox.email}`);
      if (saved) {
        setIdentity(JSON.parse(saved));
      } else {
        setIdentity({
          displayName: currentMailbox.localPart || "",
          organization: "",
          replyTo: "",
          signature: "",
        });
      }
    } catch {}
  }, [currentMailbox]);

  // Load email groups from localStorage when mailbox changes
  useEffect(() => {
    if (!currentMailbox?.email) return;
    try {
      const saved = localStorage.getItem(`masdika_email_groups_${currentMailbox.email}`);
      setGroups(saved ? JSON.parse(saved) : []);
    } catch { setGroups([]); }
  }, [currentMailbox]);

  const saveGroups = useCallback((updated: Array<{ name: string; patterns: string[] }>) => {
    if (!currentMailbox?.email) return;
    setGroups(updated);
    localStorage.setItem(`masdika_email_groups_${currentMailbox.email}`, JSON.stringify(updated));
  }, [currentMailbox]);

  // Active group: when folder is __group__<name>, filter messages client-side
  const activeGroup = useMemo(() => {
    if (!folder.startsWith("__group__")) return null;
    const name = folder.slice("__group__".length);
    return groups.find(g => g.name === name) || null;
  }, [folder, groups]);

  const saveRecentRecipient = useCallback((addrListStr: string) => {
    if (!addrListStr) return;
    try {
      const existing = JSON.parse(localStorage.getItem("masdika_recent_recipients") || "[]");
      const parts = addrListStr.split(",").map((s) => s.trim()).filter(Boolean);
      const updated = [...existing];
      for (const p of parts) {
        const emailMatch = p.match(/<([^>]+)>/) || [null, p];
        const email = (emailMatch[1] || p).trim().toLowerCase();
        const name = p.replace(/<[^>]+>/, "").replace(/"/g, "").trim();
        if (email && email.includes("@")) {
          const idx = updated.findIndex((c: any) => c.email.toLowerCase() === email);
          if (idx >= 0) updated.splice(idx, 1);
          updated.unshift({ name: name || email.split("@")[0], email });
        }
      }
      localStorage.setItem("masdika_recent_recipients", JSON.stringify(updated.slice(0, 50)));
    } catch {}
  }, []);

  const allKnownContacts = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    const ownEmails = new Set(
      mailboxes.map((m) => m.email?.toLowerCase()).filter(Boolean) as string[]
    );
    if (currentMailbox?.email) {
      ownEmails.add(currentMailbox.email.toLowerCase());
    }
    for (const m of messages) {
      if (m.toAddress && !ownEmails.has(m.toAddress.toLowerCase())) {
        map.set(m.toAddress.toLowerCase(), { name: m.toName || m.toAddress, email: m.toAddress });
      }
      if (m.fromAddress && !ownEmails.has(m.fromAddress.toLowerCase())) {
        map.set(m.fromAddress.toLowerCase(), { name: m.fromName || m.fromAddress, email: m.fromAddress });
      }
    }
    try {
      const stored = JSON.parse(localStorage.getItem("masdika_recent_recipients") || "[]");
      for (const s of stored) {
        if (s.email && !ownEmails.has(s.email.toLowerCase())) {
          map.set(s.email.toLowerCase(), s);
        }
      }
    } catch {}
    return Array.from(map.values());
  }, [currentMailbox, mailboxes, messages]);

  const toSuggestions = useMemo(() => {
    if (!composeTo.trim()) return allKnownContacts.slice(0, 8);
    const lastPart = composeTo.split(",").pop()?.trim().toLowerCase() || "";
    if (!lastPart) return allKnownContacts.slice(0, 8);
    return allKnownContacts
      .filter((c) => c.email.toLowerCase().includes(lastPart) || c.name.toLowerCase().includes(lastPart))
      .slice(0, 8);
  }, [allKnownContacts, composeTo]);

  const addRecipient = (formattedAddr: string) => {
    const parts = composeTo.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0 && !composeTo.endsWith(",")) {
      parts.pop();
    }
    parts.push(formattedAddr);
    setComposeTo(parts.join(", ") + ", ");
  };

  const normalizedFolders = useMemo(() => {
    const list: any[] = [];
    const knownKeys = new Set<string>();
    const defaultList = [
      { path: "INBOX", name: "INBOX", unseen: 0 },
      { path: "Sent", name: "Sent", unseen: 0 },
      { path: "Drafts", name: "Drafts", unseen: 0 },
      { path: "Junk", name: "Junk", unseen: 0 },
      { path: "Trash", name: "Trash", unseen: 0 },
    ];
    for (const f of folders) {
      const cleanName = f.name.replace(/^\./, "");
      const lower = cleanName.toLowerCase();
      knownKeys.add(lower);
      list.push({ ...f, name: cleanName });
    }
    for (const d of defaultList) {
      if (!knownKeys.has(d.path.toLowerCase())) {
        list.push(d);
      }
    }
    return list;
  }, [folders]);

  useEffect(() => {
    if (selectedMailboxId) {
      knownTopUidRef.current = null;
      setActiveMessage(null);
      loadFolder(folder, "");
    }
  }, [selectedMailboxId, folder]);

  // Live auto-sync every 4 seconds while visible so incoming emails appear immediately without refreshing
  useEffect(() => {
    if (!selectedMailboxId) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (loadingList || sending) return;
      loadFolder(folder, searchQuery, { silent: true });
    }, 4000);
    return () => clearInterval(timer);
  }, [selectedMailboxId, folder, searchQuery, loadingList, sending, loadFolder]);

  const filteredMessages = useMemo(() => {
    // First apply group filter if in a group folder
    let base = messages;
    if (activeGroup) {
      base = messages.filter((m) => {
        const from = (m.fromAddress || "").toLowerCase();
        return activeGroup.patterns.some((p) => {
          const pat = p.toLowerCase().trim();
          return pat && (from === pat || from.includes(pat));
        });
      });
    }
    // Then apply search query
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (m) =>
        String(m.subject || "").toLowerCase().includes(q) ||
        String(m.fromName || "").toLowerCase().includes(q) ||
        String(m.fromAddress || "").toLowerCase().includes(q) ||
        String(m.toName || "").toLowerCase().includes(q) ||
        String(m.toAddress || "").toLowerCase().includes(q)
    );
  }, [messages, searchQuery, activeGroup]);

  const totalMsgPages = Math.max(1, Math.ceil(filteredMessages.length / MSGS_PER_PAGE));
  const paginatedMessages = filteredMessages.slice((msgPage - 1) * MSGS_PER_PAGE, msgPage * MSGS_PER_PAGE);

  const openMessage = async (uid: number) => {
    if (!selectedMailboxId) return;
    setLoadingMsg(true);
    try {
      const res = await fetch(
        `/api/user/email/${serviceId}/webmail?mailboxId=${selectedMailboxId}&folder=${encodeURIComponent(folder)}&uid=${uid}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (res.ok && json.message) {
        setActiveMessage(json.message);
        setViewMode(json.message.html ? "html" : "text");
        setMessages((prev) => prev.map((m) => (m.uid === uid ? { ...m, seen: true } : m)));
        if (folder.toLowerCase().includes("draft")) {
          openComposer("draft", json.message);
        }
      }
    } finally {
      setLoadingMsg(false);
    }
  };

  const runAction = async (action: string, uids: number[], destination?: string) => {
    if (!selectedMailboxId || uids.length === 0) return;
    const res = await fetch(`/api/user/email/${serviceId}/webmail`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, mailboxId: Number(selectedMailboxId), folder, uids, destination }),
    });
    if (!res.ok) {
      toast.error("Action failed");
      return;
    }
    if (action === "delete" || action === "move") {
      toast.success(action === "move" ? `Moved to ${destination}` : "Deleted");
      if (activeMessage && uids.includes(activeMessage.uid)) setActiveMessage(null);
      loadFolder();
    } else if (action === "markRead") {
      setMessages((prev) => prev.map((m) => (uids.includes(m.uid) ? { ...m, seen: true } : m)));
    } else if (action === "markUnread") {
      setMessages((prev) => prev.map((m) => (uids.includes(m.uid) ? { ...m, seen: false } : m)));
    } else if (action === "star" || action === "unstar") {
      const starred = action === "star";
      setMessages((prev) => prev.map((m) => (uids.includes(m.uid) ? { ...m, flagged: starred } : m)));
      if (activeMessage && uids.includes(activeMessage.uid)) {
        setActiveMessage((prev: any) => ({ ...prev, flagged: starred }));
      }
    }
  };

  const openComposer = (mode: "new" | "reply" | "replyAll" | "forward" | "draft", draftMsg?: any) => {
    setComposeEditorMode("visual");
    setAttachments([]);
    setDraftSavedLabel(null);
    let nextTo = "";
    let nextCc = "";
    let nextBcc = "";
    let nextSubject = "";
    let nextHtml = "";
    let nextDraftUid: number | null = null;
    let nextShowCcBcc = false;

    if (mode === "draft" && draftMsg) {
      nextTo = draftMsg.to || "";
      nextCc = draftMsg.cc || "";
      nextBcc = draftMsg.bcc || "";
      nextShowCcBcc = Boolean(nextCc || nextBcc);
      nextSubject = draftMsg.subject === "(No Subject)" ? "" : draftMsg.subject || "";
      nextHtml = draftMsg.html || (draftMsg.text ? `<p>${String(draftMsg.text).replace(/\n/g, "<br/>")}</p>` : "");
      nextDraftUid = draftMsg.uid || null;
      if (/<!doctype|<html\b|<table\b|<style\b/i.test(nextHtml)) {
        setComposeEditorMode("preview");
      }
      setComposeInReplyTo(undefined);
    } else if (mode === "new") {
      const sigHtml = identity.signature
        ? `<br/><br/><div style="font-family:sans-serif;font-size:12px;color:#64748b;border-top:1px solid #cbd5e1;padding-top:8px;">${identity.signature.replace(/\n/g, "<br/>")}</div>`
        : "";
      nextHtml = sigHtml;
      setComposeInReplyTo(undefined);
    } else if (activeMessage) {
      const origBody = activeMessage.html || `<pre>${activeMessage.text || ""}</pre>`;
      const quoteHeader = `<br/><br/><blockquote style="border-left:2px solid #22d3ee;padding-left:12px;color:#64748b;">On ${activeMessage.date ? new Date(activeMessage.date).toLocaleString() : ""}, ${activeMessage.from} wrote:<br/>${origBody}</blockquote>`;
      if (mode === "reply") {
        nextTo = activeMessage.fromAddress || activeMessage.from || "";
        nextSubject = activeMessage.subject?.startsWith("Re:") ? activeMessage.subject : `Re: ${activeMessage.subject}`;
        nextHtml = quoteHeader;
        setComposeInReplyTo(activeMessage.messageId || undefined);
      } else if (mode === "replyAll") {
        nextTo = activeMessage.fromAddress || activeMessage.from || "";
        nextCc = activeMessage.cc || "";
        nextShowCcBcc = Boolean(activeMessage.cc);
        nextSubject = activeMessage.subject?.startsWith("Re:") ? activeMessage.subject : `Re: ${activeMessage.subject}`;
        nextHtml = quoteHeader;
        setComposeInReplyTo(activeMessage.messageId || undefined);
      } else if (mode === "forward") {
        nextSubject = activeMessage.subject?.startsWith("Fwd:") ? activeMessage.subject : `Fwd: ${activeMessage.subject}`;
        nextHtml = `<br/><br/>---------- Forwarded message ---------<br/>From: ${activeMessage.from}<br/>Subject: ${activeMessage.subject}<br/><br/>${origBody}`;
        setComposeInReplyTo(undefined);
      }
    }

    setComposeDraftUid(nextDraftUid);
    setComposeTo(nextTo);
    setComposeCc(nextCc);
    setComposeBcc(nextBcc);
    setShowCcBcc(nextShowCcBcc);
    setComposeSubject(nextSubject);
    setComposeHtml(nextHtml);
    composeInitialHtmlRef.current = nextHtml;
    lastSavedDraftSnapshotRef.current = JSON.stringify({
      to: nextTo,
      cc: nextCc,
      bcc: nextBcc,
      subject: nextSubject,
      html: nextHtml,
      attCount: 0,
    });
    setShowCompose(true);
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    let currentTotalSize = attachments.reduce((sum, a) => sum + (a.size || 0), 0);
    const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB per file (Google standard)
    const MAX_TOTAL_SIZE = 25 * 1024 * 1024; // 25 MB total attachments

    for (const file of files) {
      if (file.size > MAX_FILE_SIZE) {
        toast.error(`${file.name} exceeds the 25 MB limit`);
        continue;
      }
      if (currentTotalSize + file.size > MAX_TOTAL_SIZE) {
        toast.error(`Total attachments exceed the 25 MB limit (Google standard)`);
        break;
      }
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      // Safe base64 encoding using chunks (avoids call stack overflow on large files)
      let b64 = "";
      const CHUNK = 8192;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        b64 += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      b64 = btoa(b64);
      currentTotalSize += file.size;
      setAttachments((prev) => [
        ...prev,
        {
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          contentBase64: b64,
          size: file.size,
        },
      ]);
    }
    // Reset input so same file can be re-selected
    e.target.value = "";
  };

  const getComposeSnapshot = useCallback(
    () =>
      JSON.stringify({
        to: composeTo,
        cc: composeCc,
        bcc: composeBcc,
        subject: composeSubject,
        html: composeHtml,
        attCount: attachments.length,
      }),
    [composeTo, composeCc, composeBcc, composeSubject, composeHtml, attachments.length]
  );

  const hasComposeContent = useCallback(() => {
    const plainBody = composeHtml
      .replace(/<p><br\s*\/?><\/p>/gi, "")
      .replace(/<br\s*\/?>/gi, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/<[^>]+>/g, "")
      .trim();
    const bodyChanged = composeHtml !== composeInitialHtmlRef.current && plainBody.length > 0;
    return Boolean(
      composeTo.trim() ||
        composeCc.trim() ||
        composeBcc.trim() ||
        composeSubject.trim() ||
        attachments.length > 0 ||
        bodyChanged
    );
  }, [composeTo, composeCc, composeBcc, composeSubject, composeHtml, attachments.length]);

  const saveDraft = useCallback(
    async ({ silent = false, closeAfter = false }: { silent?: boolean; closeAfter?: boolean } = {}) => {
      if (!selectedMailboxId || savingDraft || sending) {
        if (closeAfter) {
          setShowCompose(false);
          setShowToSuggestions(false);
        }
        return;
      }
      if (!hasComposeContent()) {
        if (!silent) toast.info("Write a recipient, subject, or message first to save a draft.");
        if (closeAfter) {
          setShowCompose(false);
          setShowToSuggestions(false);
        }
        return;
      }

      const snapshot = getComposeSnapshot();
      if (snapshot === lastSavedDraftSnapshotRef.current) {
        if (!silent) toast.success("Draft already saved");
        if (closeAfter) {
          setShowCompose(false);
          setShowToSuggestions(false);
        }
        return;
      }

      setSavingDraft(true);
      setDraftSavedLabel("Saving draft...");
      try {
        const res = await fetch(`/api/user/email/${serviceId}/webmail`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "saveDraft",
            mailboxId: Number(selectedMailboxId),
            draftUid: composeDraftUid || undefined,
            fromName: identity.displayName.trim() || undefined,
            replyTo: identity.replyTo.trim() || undefined,
            to: composeTo,
            cc: composeCc,
            bcc: composeBcc,
            subject: composeSubject,
            html: composeHtml,
            inReplyTo: composeInReplyTo,
            attachments: attachments.map(({ filename, contentType, contentBase64 }) => ({
              filename,
              contentType,
              contentBase64,
            })),
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setDraftSavedLabel("Draft save failed");
          if (!silent) toast.error(json.error || "Failed to save draft");
          return;
        }
        if (json.draftUid) setComposeDraftUid(Number(json.draftUid));
        lastSavedDraftSnapshotRef.current = snapshot;
        setDraftSavedLabel("Draft saved");
        if (!silent) {
          toast.success("Saved to Drafts");
        } else if (closeAfter) {
          toast.success("Saved to Drafts");
        }
        if (folder.toLowerCase().includes("draft")) {
          loadFolder(folder);
        }
        if (closeAfter) {
          setShowCompose(false);
          setShowToSuggestions(false);
        }
      } catch {
        setDraftSavedLabel("Draft save failed");
        if (!silent) toast.error("Failed to save draft");
      } finally {
        setSavingDraft(false);
      }
    },
    [
      selectedMailboxId,
      savingDraft,
      sending,
      hasComposeContent,
      getComposeSnapshot,
      serviceId,
      composeDraftUid,
      identity.displayName,
      identity.replyTo,
      composeTo,
      composeCc,
      composeBcc,
      composeSubject,
      composeHtml,
      composeInReplyTo,
      attachments,
      folder,
    ]
  );

  const handleCloseCompose = () => {
    const snapshot = getComposeSnapshot();
    if (hasComposeContent() && snapshot !== lastSavedDraftSnapshotRef.current) {
      saveDraft({ silent: true, closeAfter: true });
      return;
    }
    setShowCompose(false);
    setShowToSuggestions(false);
  };

  const handleDiscardDraft = async () => {
    if (composeDraftUid && selectedMailboxId) {
      await fetch(`/api/user/email/${serviceId}/webmail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          mailboxId: Number(selectedMailboxId),
          folder: "Drafts",
          uids: [composeDraftUid],
        }),
      }).catch(() => {});
      if (folder.toLowerCase().includes("draft")) {
        loadFolder(folder);
      }
      if (activeMessage?.uid === composeDraftUid) {
        setActiveMessage(null);
      }
      toast.info("Draft discarded");
    }
    setComposeDraftUid(null);
    setDraftSavedLabel(null);
    setShowCompose(false);
    setShowToSuggestions(false);
  };

  useEffect(() => {
    if (!showCompose || sending || savingDraft || !selectedMailboxId) return;
    if (!hasComposeContent()) return;
    const snapshot = getComposeSnapshot();
    if (snapshot === lastSavedDraftSnapshotRef.current) return;

    const timer = setTimeout(() => {
      saveDraft({ silent: true });
    }, 3500);
    return () => clearTimeout(timer);
  }, [showCompose, sending, savingDraft, selectedMailboxId, hasComposeContent, getComposeSnapshot, saveDraft]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMailboxId || !composeTo.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`/api/user/email/${serviceId}/webmail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          mailboxId: Number(selectedMailboxId),
          draftUid: composeDraftUid || undefined,
          fromName: identity.displayName.trim() || undefined,
          organization: identity.organization.trim() || undefined,
          replyTo: identity.replyTo.trim() || undefined,
          to: composeTo,
          cc: composeCc,
          bcc: composeBcc,
          subject: composeSubject,
          html: composeHtml,
          inReplyTo: composeInReplyTo,
          attachments: attachments.map(({ filename, contentType, contentBase64 }) => ({
            filename,
            contentType,
            contentBase64,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || "Failed to send email");
      toast.success("Email sent successfully & saved to Sent!");
      saveRecentRecipient(composeTo);
      if (composeCc) saveRecentRecipient(composeCc);
      if (composeBcc) saveRecentRecipient(composeBcc);
      setComposeDraftUid(null);
      setDraftSavedLabel(null);
      setShowCompose(false);
      if (folder === "Sent" || folder.toLowerCase().includes("draft")) loadFolder(folder);
    } finally {
      setSending(false);
    }
  };

  const toggleSelectAll = () => {
    if (filteredMessages.length > 0 && selectedUids.length === filteredMessages.length) setSelectedUids([]);
    else setSelectedUids(filteredMessages.map((m) => m.uid));
  };

  const toggleUid = (uid: number) => {
    setSelectedUids((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  };

  const getFolderIcon = (name: string) => {
    const n = name.toLowerCase();
    if (n === "inbox") return Inbox;
    if (n.includes("sent")) return Send;
    if (n.includes("draft")) return FileText;
    if (n.includes("junk") || n.includes("spam")) return ShieldAlert;
    if (n.includes("trash")) return Trash2;
    return Archive;
  };

  return (
    <div className="space-y-4">
      {/* Roundcube Top Toolbar */}
      <div className={cn("p-3 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-2.5", isDark ? "bg-[#101014]/80 border-white/[0.08]" : "bg-white border-slate-200 shadow-sm")}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full md:w-auto md:flex-1">
          <div className="relative w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setMailboxMenuOpen((o) => !o)}
              className={cn(
                "h-9 w-full sm:w-auto sm:min-w-[210px] rounded-xl px-3.5 text-xs font-mono border flex items-center justify-between gap-2 transition-all cursor-pointer",
                mailboxMenuOpen
                  ? "border-cyan-400 ring-1 ring-cyan-400/30"
                  : isDark
                  ? "border-white/[0.08] hover:border-white/20"
                  : "border-slate-200 hover:border-slate-300",
                isDark ? "bg-[#0a0a0c] text-white" : "bg-slate-50 text-slate-900"
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">
                  {mailboxes.find((m) => m.id === selectedMailboxId)?.email || "Select mailbox..."}
                </span>
              </span>
              <ChevronDown className={cn("w-3.5 h-3.5 shrink-0 transition-transform", mailboxMenuOpen && "rotate-180 text-cyan-400")} />
            </button>

            {mailboxMenuOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close mailbox selector"
                  className="fixed inset-0 z-30 cursor-default"
                  onClick={() => setMailboxMenuOpen(false)}
                />
                <div
                  className={cn(
                    "absolute left-0 right-0 top-full mt-1.5 rounded-xl border p-1.5 z-40 shadow-xl max-h-60 overflow-y-auto",
                    isDark ? "bg-[#09090b] border-white/[0.12] shadow-black/80" : "bg-white border-slate-200"
                  )}
                >
                  {mailboxes.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-zinc-500">No mailboxes yet</div>
                  ) : (
                    mailboxes.map((m) => {
                      const active = m.id === selectedMailboxId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onSelectMailbox(m.id);
                            setMailboxMenuOpen(false);
                          }}
                          className={cn(
                            "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer text-left",
                            active
                              ? "bg-cyan-500/15 text-cyan-400 font-bold"
                              : isDark
                              ? "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                              : "text-slate-700 hover:bg-slate-100"
                          )}
                        >
                          <span className="truncate">{m.email}</span>
                          {active && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadFolder(folder, searchQuery);
            }}
            className="relative w-full sm:w-64"
          >
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setMsgPage(1);
              }}
              placeholder="Search sender, recipient, subject..."
              className={cn(
                "h-9 pl-8 pr-8 rounded-xl text-xs border w-full sm:w-64 focus:outline-none focus:border-cyan-400",
                isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
              )}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  setMsgPage(1);
                  loadFolder(folder, "");
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-cyan-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
          <button
            type="button"
            onClick={() => loadFolder(folder, searchQuery)}
            disabled={loadingList || !selectedMailboxId}
            className="flex-1 md:flex-initial h-9 px-3.5 rounded-xl text-xs font-bold bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/20 cursor-pointer inline-flex items-center justify-center gap-1.5 transition-all"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loadingList && "animate-spin")} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => openComposer("new")}
            disabled={!selectedMailboxId}
            className="flex-1 md:flex-initial h-9 px-4 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shadow-sm transition-all"
          >
            <Send className="w-3.5 h-3.5" />
            Compose
          </button>
        </div>
      </div>

      {/* 3-Pane Responsive Webmail Layout (macOS Window Frame) */}
      <div className={cn("rounded-2xl border overflow-hidden", isDark ? "bg-[#0d0e12] border-white/[0.08]" : "bg-slate-50 border-slate-200 shadow-sm")}>
        {/* macOS Window Title Bar */}
        <div className={cn("px-4 py-2.5 border-b flex items-center justify-between gap-3", isDark ? "bg-[#121318] border-white/[0.08]" : "bg-slate-100/90 border-slate-200")}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
            </div>
            <span className={cn("text-[11px] font-mono truncate", isDark ? "text-zinc-400" : "text-slate-600")}>
              {currentMailbox?.email || "Webmail"}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentMailbox && (
              <button
                type="button"
                onClick={() => setShowAutoresponderModal(true)}
                className={cn(
                  "h-6 px-2.5 rounded-lg text-[10px] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors border",
                  currentMailbox.autoresponderEnabled
                    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                    : isDark
                    ? "bg-white/5 text-zinc-300 hover:text-white border-white/10"
                    : "bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
                )}
                title="Configure Out of Office (Autoresponder)"
              >
                <Bot className="w-3 h-3 text-cyan-400" />
                <span>Auto-reply{currentMailbox.autoresponderEnabled ? " (On)" : ""}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowIdentityModal(true)}
              className={cn(
                "h-6 px-2.5 rounded-lg text-[10px] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors border",
                isDark ? "bg-white/5 text-zinc-300 hover:text-white border-white/10" : "bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
              )}
              title="Sender Identity & Signature Settings"
            >
              <Edit3 className="w-3 h-3 text-cyan-400" />
              <span>Identity</span>
            </button>
            <span className={cn("text-[11px] font-mono shrink-0 pl-1", isDark ? "text-zinc-500" : "text-slate-500")}>
              {folder}
            </span>
          </div>
        </div>

        <div className="p-2.5 sm:p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:min-h-[560px]">
        {/* Left: Folders & Mailbox Storage Monitor */}
        <div className={cn(
          "lg:col-span-2 p-1.5 sm:p-2.5 rounded-xl border flex flex-col justify-between items-stretch gap-2.5 lg:gap-3 w-full min-w-0",
          isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
        )}>
          <div className="flex lg:flex-col items-center lg:items-stretch gap-1.5 w-full min-w-0 overflow-x-auto scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-0.5">
            <div className={cn("hidden lg:block px-2 py-1 text-[10px] font-bold uppercase tracking-wider", isDark ? "text-zinc-500" : "text-slate-400")}>Folders</div>
            {normalizedFolders.map((f) => {
              const Icon = getFolderIcon(f.name);
              const active = folder === f.path || folder === f.name;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setFolder(f.path)}
                  className={cn(
                    "h-9 px-3.5 rounded-xl text-xs font-semibold cursor-pointer transition-all shrink-0 inline-flex items-center justify-between gap-2 lg:w-full select-none",
                    active
                      ? "bg-cyan-500/15 text-cyan-400 font-bold border border-cyan-500/30 shadow-2xs"
                      : isDark
                      ? "text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{f.name}</span>
                  </span>
                  {f.unseen > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-400 text-slate-950">{f.unseen}</span>
                  )}
                </button>
              );
            })}

            {/* Email Groups Section (Outlook Style Categories/Rule Folders) */}
            <div className={cn("hidden lg:block pt-2 mt-1 border-t w-full", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <div className={cn("px-2 py-1 text-[10px] font-bold uppercase tracking-wider flex items-center justify-between", isDark ? "text-zinc-500" : "text-slate-400")}>
                <span>Groups</span>
                <button
                  type="button"
                  title="Manage Groups & Filters"
                  onClick={() => setShowGroupsModal(true)}
                  className="p-1 rounded-md hover:text-cyan-400 hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <Settings2 className="w-3 h-3" />
                </button>
              </div>

              {groups.map((g) => {
                const active = folder === `__group__${g.name}`;
                return (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => setFolder(`__group__${g.name}`)}
                    className={cn(
                      "h-8 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-all shrink-0 inline-flex items-center justify-between gap-2 w-full select-none mt-0.5",
                      active
                        ? "bg-cyan-500/15 text-cyan-400 font-bold border border-cyan-500/30 shadow-2xs"
                        : isDark
                        ? "text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
                    )}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Users className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">{g.name}</span>
                    </span>
                    <span className="text-[10px] text-zinc-500 font-mono">{g.patterns.length}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setEditingGroupIdx(null);
                  setGroupFormName("");
                  setGroupFormPatterns("");
                  setShowGroupsModal(true);
                }}
                className={cn(
                  "mt-1 w-full h-7 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer",
                  isDark ? "text-zinc-400 hover:text-cyan-400 hover:bg-white/[0.03]" : "text-slate-500 hover:text-cyan-600 hover:bg-slate-50"
                )}
              >
                <Plus className="w-3 h-3" />
                <span>New Group...</span>
              </button>
            </div>

            {/* Mobile Groups Buttons (Horizontal Pills) */}
            {groups.map((g) => {
              const active = folder === `__group__${g.name}`;
              return (
                <button
                  key={`mobile-${g.name}`}
                  type="button"
                  onClick={() => setFolder(`__group__${g.name}`)}
                  className={cn(
                    "lg:hidden h-9 px-3.5 rounded-xl text-xs font-semibold cursor-pointer transition-all shrink-0 inline-flex items-center gap-1.5 select-none",
                    active
                      ? "bg-cyan-500/15 text-cyan-400 font-bold border border-cyan-500/30"
                      : isDark
                      ? "text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
                  )}
                >
                  <Users className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">{g.name}</span>
                </button>
              );
            })}
          </div>

          {/* Mailbox Storage Monitor Widget (Roundcube / cPanel Style) */}
          {usage && (
            <div className={cn("pt-2 lg:pt-3 border-t w-full", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <div className={cn("p-2.5 rounded-xl border space-y-1.5 text-xs", isDark ? "bg-[#0a0a0c] border-white/[0.06]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center justify-between">
                  <span className={cn("flex items-center gap-1.5 font-bold text-[11px]", isDark ? "text-white" : "text-slate-900")}>
                    <HardDrive className={cn("w-3.5 h-3.5", isDark ? "text-cyan-400" : "text-cyan-600")} />
                    Storage
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowStorageDetails((v) => !v)}
                    className={cn(
                      "text-[10px] font-semibold cursor-pointer transition-colors px-1.5 py-0.5 rounded border flex items-center gap-1",
                      isDark
                        ? "text-cyan-400 hover:text-cyan-300 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20"
                        : "text-cyan-700 hover:text-cyan-800 bg-cyan-50 border-cyan-300 hover:bg-cyan-100/80 shadow-2xs"
                    )}
                  >
                    {showStorageDetails ? "Hide" : "Details"}
                  </button>
                </div>
                <div className={cn("w-full h-1.5 rounded-full overflow-hidden", isDark ? "bg-white/10" : "bg-slate-200")}>
                  <div
                    className={cn(
                      "h-full transition-all rounded-full",
                      usage.percent > 90
                        ? "bg-rose-500"
                        : usage.percent > 75
                        ? "bg-amber-400"
                        : isDark
                        ? "bg-cyan-400"
                        : "bg-cyan-600"
                    )}
                    style={{ width: `${Math.max(2, Math.min(100, usage.percent))}%` }}
                  />
                </div>
                <div className={cn("flex items-center justify-between text-[10px] font-mono", isDark ? "text-zinc-500" : "text-slate-500")}>
                  <span>{formatBytes(usage.usedBytes)} / {usage.quotaMb} MB</span>
                  <span className={cn(usage.percent > 90 ? "text-rose-500 font-bold" : usage.percent > 75 ? "text-amber-500 font-bold" : isDark ? "text-zinc-400" : "text-slate-600 font-semibold")}>
                    {usage.percent}%
                  </span>
                </div>
                {showStorageDetails && usage.folders && (
                  <div className={cn("pt-2 mt-1 border-t space-y-1 text-[10px] font-mono", isDark ? "border-white/[0.06] text-zinc-400" : "border-slate-200 text-slate-600")}>
                    {Object.entries(usage.folders).map(([name, info]: [string, any]) => (
                      <div key={name} className="flex justify-between items-center">
                        <span className="truncate">{name}:</span>
                        <span className="shrink-0">{formatBytes(info.bytes || 0)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Middle: Message List */}
        <div
          className={cn(
            "lg:col-span-4 rounded-2xl border flex flex-col overflow-hidden",
            activeMessage ? "hidden lg:flex" : "flex",
            isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
          )}
        >
          <div className={cn("px-3 py-2.5 border-b flex items-center justify-between gap-2 text-xs", isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50")}>
            <button
              type="button"
              onClick={toggleSelectAll}
              className="flex items-center gap-2.5 cursor-pointer select-none group"
            >
              <span
                className={cn(
                  "w-4 h-4 rounded-[5px] flex items-center justify-center border transition-all shrink-0",
                  filteredMessages.length > 0 && selectedUids.length === filteredMessages.length
                    ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-sm shadow-cyan-500/20"
                    : isDark
                    ? "bg-[#0a0a0c] border-white/20 group-hover:border-cyan-400/60"
                    : "bg-white border-slate-300 group-hover:border-cyan-500"
                )}
              >
                {filteredMessages.length > 0 && selectedUids.length === filteredMessages.length && (
                  <CheckCircle2 className="w-3 h-3 stroke-[2.5]" />
                )}
              </span>
              <span className="text-[11px] font-semibold text-zinc-400">
                {selectedUids.length > 0 ? `${selectedUids.length} selected` : `${filteredMessages.length} messages`}
              </span>
            </button>
            {selectedUids.length > 0 && (
              <div className="flex items-center gap-1">
                <button type="button" title="Mark Read" onClick={() => runAction("markRead", selectedUids)} className="p-1.5 rounded-lg hover:bg-cyan-500/15 text-cyan-400 cursor-pointer"><MailOpen className="w-3.5 h-3.5" /></button>
                <button type="button" title="Mark Unread" onClick={() => runAction("markUnread", selectedUids)} className="p-1.5 rounded-lg hover:bg-cyan-500/15 text-cyan-400 cursor-pointer"><MailCheck className="w-3.5 h-3.5" /></button>
                {folder.toLowerCase() === "trash" && (
                  <button type="button" title="Restore to Inbox" onClick={() => runAction("move", selectedUids, "INBOX")} className="p-1.5 rounded-lg hover:bg-emerald-500/15 text-emerald-400 cursor-pointer">
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title={folder.toLowerCase() === "trash" ? "Delete Forever" : "Move to Trash"}
                  onClick={() => {
                    if (folder.toLowerCase() === "trash") {
                      setDeleteConfirm({ uids: selectedUids, permanent: true });
                    } else {
                      setDeleteConfirm({ uids: selectedUids, permanent: false });
                    }
                  }}
                  className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className={cn("flex-1 overflow-y-auto max-h-[540px] divide-y", isDark ? "divide-white/[0.06]" : "divide-slate-200/80")}>
            {loadingList ? (
              <div className="py-20 flex flex-col items-center justify-center gap-2.5 text-zinc-500 text-xs">
                <RefreshCw className="w-5 h-5 text-cyan-400 animate-spin" />
                <span>Loading messages...</span>
              </div>
            ) : paginatedMessages.length === 0 ? (
              <div className="py-20 flex flex-col items-center justify-center gap-2.5 text-center px-4">
                <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center border", isDark ? "bg-[#141419] border-white/[0.08] text-zinc-500" : "bg-slate-100 border-slate-200 text-slate-400")}>
                  {(() => {
                    const fLower = folder.toLowerCase();
                    if (fLower.includes("draft")) return <FileText className="w-6 h-6 text-cyan-400/80" />;
                    if (fLower.includes("sent")) return <Send className="w-6 h-6 text-cyan-400/80" />;
                    if (fLower.includes("junk") || fLower.includes("spam")) return <ShieldAlert className="w-6 h-6 text-zinc-400" />;
                    if (fLower.includes("trash")) return <Trash2 className="w-6 h-6 text-rose-400/80" />;
                    if (folder.startsWith("__group__")) return <Users className="w-6 h-6 text-cyan-400/80" />;
                    return <Inbox className="w-6 h-6 text-cyan-400/80" />;
                  })()}
                </div>
                <div className="space-y-0.5">
                  <p className={cn("text-xs font-semibold", isDark ? "text-zinc-300" : "text-slate-700")}>
                    {searchQuery.trim()
                      ? `No results for "${searchQuery}"`
                      : folder.startsWith("__group__")
                      ? `No messages matching ${folder.slice(9)} group`
                      : `No messages in ${folder}`}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {folder.toLowerCase().includes("draft")
                      ? "Unsent draft emails will be saved here"
                      : folder.toLowerCase().includes("sent")
                      ? "Emails you send will appear here"
                      : folder.toLowerCase().includes("trash")
                      ? "Deleted emails are kept here until permanently deleted"
                      : "Your inbox is clear"}
                  </p>
                </div>
              </div>
            ) : (
              paginatedMessages.map((m) => {
                const isOutboundFolder = folder.toLowerCase().includes("sent") || folder.toLowerCase().includes("draft");
                const isDraftFolder = folder.toLowerCase().includes("draft");
                let partyLabel = m.fromName || m.fromAddress || "Unknown";
                if (isOutboundFolder) {
                  const target = m.toName || m.toAddress || "(No recipient)";
                  const extra = m.recipientCount && m.recipientCount > 1 ? ` (+${m.recipientCount - 1})` : "";
                  partyLabel = `To: ${target}${extra}`;
                }
                return (
                  <div
                    key={m.uid}
                    className={cn(
                      "px-3.5 py-3 flex items-start gap-2.5 transition-colors cursor-pointer",
                      activeMessage?.uid === m.uid
                        ? isDark
                          ? "bg-cyan-500/10 border-l-2 border-l-cyan-400"
                          : "bg-cyan-50 border-l-2 border-l-cyan-500"
                        : isDark
                        ? "hover:bg-white/[0.03]"
                        : "hover:bg-slate-50"
                    )}
                  >
                    <button
                      type="button"
                      aria-label="Select message"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleUid(m.uid);
                      }}
                      className={cn(
                        "mt-0.5 w-4 h-4 rounded-[5px] flex items-center justify-center border transition-all shrink-0 cursor-pointer",
                        selectedUids.includes(m.uid)
                          ? "bg-cyan-400 border-cyan-400 text-slate-950 shadow-sm shadow-cyan-500/20"
                          : isDark
                          ? "bg-[#0a0a0c] border-white/20 hover:border-cyan-400/60"
                          : "bg-white border-slate-300 hover:border-cyan-500"
                      )}
                    >
                      {selectedUids.includes(m.uid) && <CheckCircle2 className="w-3 h-3 stroke-[2.5]" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        runAction(m.flagged ? "unstar" : "star", [m.uid]);
                      }}
                      className="mt-0.5 shrink-0 cursor-pointer"
                    >
                      <Star className={cn("w-3.5 h-3.5", m.flagged ? "fill-amber-400 text-amber-400" : "text-zinc-500")} />
                    </button>
                    <div className="min-w-0 flex-1" onClick={() => openMessage(m.uid)}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("text-xs truncate flex items-center gap-1.5", !m.seen ? "font-bold text-cyan-400" : isDark ? "text-zinc-300" : "text-slate-700")}>
                          {!m.seen && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />}
                          {isDraftFolder && (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/25">
                              Draft
                            </span>
                          )}
                          <span className="truncate">{partyLabel}</span>
                        </span>
                        <span className={cn("text-[10px] font-mono shrink-0", isDark ? "text-zinc-400" : "text-slate-500")}>
                          {formatMailListTime(m.date)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className={cn("text-xs truncate", !m.seen ? "font-bold" : "", isDark ? "text-white" : "text-slate-900")}>{m.subject}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {m.size > 0 && (
                            <span className="text-[10px] text-zinc-500 hidden sm:inline">{formatBytes(m.size)}</span>
                          )}
                          {m.hasAttachments && <Paperclip className="w-3 h-3 text-cyan-400 shrink-0" />}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {filteredMessages.length > 0 && (
            <div className={cn("px-3 py-2 border-t flex items-center justify-between gap-2", isDark ? "border-white/[0.08] bg-[#0c0c0e]" : "border-slate-200 bg-slate-50")}>
              <span className={cn("text-[11px] font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
                {(msgPage - 1) * MSGS_PER_PAGE + 1}-{Math.min(msgPage * MSGS_PER_PAGE, filteredMessages.length)} of {filteredMessages.length}
              </span>
              <Pagination
                compact
                currentPage={msgPage}
                totalPages={totalMsgPages}
                onPageChange={setMsgPage}
              />
            </div>
          )}
        </div>

        {/* Right: Reading Pane */}
        <div
          className={cn(
            "lg:col-span-6 rounded-2xl border flex flex-col overflow-hidden",
            !activeMessage ? "hidden lg:flex" : "flex",
            isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
          )}
        >
          {loadingMsg ? (
            <div className="flex-1 flex items-center justify-center py-20">
              <RefreshCw className="w-6 h-6 text-cyan-400 animate-spin" />
            </div>
          ) : activeMessage ? (
            <div className="flex flex-col h-full">
              {/* Message Header & Actions */}
              <div className={cn("p-4 border-b space-y-3", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveMessage(null)}
                      className={cn("lg:hidden p-1.5 rounded-lg border shrink-0 cursor-pointer mt-0.5", isDark ? "border-white/10 text-zinc-300" : "border-slate-200 text-slate-700")}
                      title="Back to message list"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <h3 className={cn("text-base font-bold leading-snug break-words", isDark ? "text-white" : "text-slate-900")}>{activeMessage.subject}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {folder.toLowerCase().includes("draft") && (
                      <button
                        type="button"
                        title="Edit & Resume Draft"
                        onClick={() => openComposer("draft", activeMessage)}
                        className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 border border-cyan-500/30 cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold mr-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Edit Draft</span>
                      </button>
                    )}
                    <button type="button" title="Reply" onClick={() => openComposer("reply")} className="p-2 rounded-lg hover:bg-cyan-500/15 text-cyan-400 cursor-pointer"><Reply className="w-4 h-4" /></button>
                    <button type="button" title="Reply All" onClick={() => openComposer("replyAll")} className="p-2 rounded-lg hover:bg-cyan-500/15 text-cyan-400 cursor-pointer"><ReplyAll className="w-4 h-4" /></button>
                    <button type="button" title="Forward" onClick={() => openComposer("forward")} className="p-2 rounded-lg hover:bg-cyan-500/15 text-cyan-400 cursor-pointer"><Forward className="w-4 h-4" /></button>
                    {folder.toLowerCase() === "trash" ? (
                      <button
                        type="button"
                        title="Restore to Inbox"
                        onClick={() => runAction("move", [activeMessage.uid], "INBOX")}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Restore</span>
                      </button>
                    ) : folder.toLowerCase() === "junk" ? (
                      <button
                        type="button"
                        title="Not Junk (Move to Inbox)"
                        onClick={() => runAction("move", [activeMessage.uid], "INBOX")}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Not Junk</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        title="Mark Junk"
                        onClick={() => runAction("move", [activeMessage.uid], "Junk")}
                        className="p-2 rounded-lg hover:bg-amber-500/15 text-amber-400 cursor-pointer"
                      >
                        <ShieldAlert className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      title={folder.toLowerCase() === "trash" ? "Delete Forever" : "Move to Trash"}
                      onClick={() => {
                        if (folder.toLowerCase() === "trash") {
                          setDeleteConfirm({ uids: [activeMessage.uid], permanent: true });
                        } else {
                          setDeleteConfirm({ uids: [activeMessage.uid], permanent: false });
                        }
                      }}
                      className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className={cn("truncate", isDark ? "text-zinc-300" : "text-slate-700")}><b>From:</b> {activeMessage.from}</div>
                    <div className={cn("truncate", isDark ? "text-zinc-400" : "text-slate-500")}><b>To:</b> {activeMessage.to}</div>
                    {activeMessage.cc && <div className={cn("truncate", isDark ? "text-zinc-400" : "text-slate-500")}><b>CC:</b> {activeMessage.cc}</div>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-zinc-500">{formatMailDetailTime(activeMessage.date)}</span>
                    {activeMessage.html && (
                      <div className={cn("inline-flex rounded-lg p-0.5 border text-[11px]", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                        <button onClick={() => setViewMode("html")} className={cn("px-2 py-0.5 rounded-md font-bold cursor-pointer", viewMode === "html" ? "bg-cyan-400 text-slate-950" : "text-zinc-400")}>HTML</button>
                        <button onClick={() => setViewMode("text")} className={cn("px-2 py-0.5 rounded-md font-bold cursor-pointer", viewMode === "text" ? "bg-cyan-400 text-slate-950" : "text-zinc-400")}>Text</button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Attachments */}
                {activeMessage.attachments?.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {activeMessage.attachments.map((att: any) => (
                      <a
                        key={att.index}
                        href={`/api/user/email/${serviceId}/webmail?mailboxId=${selectedMailboxId}&folder=${encodeURIComponent(folder)}&uid=${activeMessage.uid}&attachmentIndex=${att.index}`}
                        className={cn("px-2.5 py-1.5 rounded-xl border text-xs flex items-center gap-2 transition-colors", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-200 hover:border-cyan-400" : "bg-slate-50 border-slate-200 text-slate-800 hover:border-cyan-500")}
                      >
                        <Paperclip className="w-3.5 h-3.5 text-cyan-400" />
                        <span className="truncate max-w-[160px] font-medium">{att.filename}</span>
                        <span className="text-[10px] text-zinc-500">{formatBytes(att.size)}</span>
                        <Download className="w-3.5 h-3.5 text-cyan-400" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {/* Message Body (HTML Sandboxed Iframe or Plain Text) */}
              <div className="flex-1 overflow-auto">
                {viewMode === "html" && activeMessage.html ? (
                  <iframe
                    title="Email HTML Body"
                    sandbox="allow-popups"
                    srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;background:#ffffff;word-break:break-word;}img{max-width:100%;height:auto;}a{color:#0891b2;}</style></head><body>${activeMessage.html}</body></html>`}
                    className="w-full h-full min-h-[420px] bg-white border-0"
                  />
                ) : (
                  <pre className={cn("p-4 text-sm whitespace-pre-wrap font-sans leading-relaxed", isDark ? "text-zinc-200" : "text-slate-800")}>
                    {activeMessage.text || "(Empty message)"}
                  </pre>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center py-20 text-zinc-500 text-xs gap-2">
              <Inbox className="w-8 h-8 text-zinc-600" />
              <span>Select a message to read</span>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Rich HTML Compose Modal */}
      {showCompose && (
        <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleSend}
            className={cn(
              "w-full max-w-3xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh]",
              isDark ? "bg-[#09090b] border-white/[0.12] shadow-black/90" : "bg-white border-slate-200 shadow-slate-900/15"
            )}
          >
            {/* Modal Header */}
            <div className={cn("px-5 py-3.5 border-b flex items-center justify-between gap-3", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50/90 border-slate-200")}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={cn("w-8 h-8 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
                  <Send className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className={cn("text-sm font-bold leading-tight", isDark ? "text-white" : "text-slate-900")}>
                      {composeDraftUid ? "Edit Draft" : "New Message"}
                    </h3>
                    {draftSavedLabel && (
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap",
                          draftSavedLabel.includes("failed")
                            ? "bg-rose-500/10 text-rose-400 border-rose-500/25"
                            : isDark
                              ? "bg-white/[0.04] text-zinc-400 border-white/[0.08]"
                              : "bg-slate-100 text-slate-500 border-slate-200"
                        )}
                      >
                        {draftSavedLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={cn("text-[11px] font-mono truncate", isDark ? "text-zinc-300" : "text-slate-700")}>
                      From: {identity.displayName ? `"${identity.displayName}" <${currentMailbox?.email || ""}>` : currentMailbox?.email || "-"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowIdentityModal(true)}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-400 hover:underline cursor-pointer shrink-0"
                      title="Edit Sender Identity & Signature (Roundcube Style)"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit Identity</span>
                    </button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseCompose}
                aria-label="Close compose modal"
                title="Close (auto-saves draft if edited)"
                className={cn(
                  "p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0",
                  isDark ? "border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.06]" : "border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                )}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
              <div className="relative">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      required
                      value={composeTo}
                      onChange={(e) => {
                        setComposeTo(e.target.value);
                        setShowToSuggestions(true);
                      }}
                      onFocus={() => setShowToSuggestions(true)}
                      placeholder="To (type name or email to autocomplete...)"
                      className={cn(
                        "w-full rounded-xl px-3.5 py-2.5 text-sm border focus:outline-none focus:border-cyan-400 transition-colors",
                        isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white"
                      )}
                    />
                    {/* Roundcube-Style Autocomplete Recipient Suggestions */}
                    {showToSuggestions && toSuggestions.length > 0 && (
                      <div className={cn("absolute left-0 right-0 top-full mt-1.5 rounded-xl border p-1 z-50 shadow-2xl max-h-56 overflow-y-auto", isDark ? "bg-[#09090b] border-white/[0.12] shadow-black/90" : "bg-white border-slate-200 shadow-slate-200")}>
                        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                          Suggested Contacts
                        </div>
                        {toSuggestions.map((c) => (
                          <button
                            key={c.email}
                            type="button"
                            onClick={() => {
                              addRecipient(c.name && c.name !== c.email ? `"${c.name}" <${c.email}>` : c.email);
                              setShowToSuggestions(false);
                            }}
                            className={cn(
                              "w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer text-left",
                              isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-100"
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 text-[11px] font-bold flex items-center justify-center shrink-0">
                                {(c.name || c.email).slice(0, 1).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className={cn("font-medium truncate", isDark ? "text-white" : "text-slate-900")}>
                                  {c.name || c.email}
                                </div>
                                <div className="text-[10px] font-mono text-zinc-500 truncate">{c.email}</div>
                              </div>
                            </div>
                            <span className="text-[10px] text-cyan-400 font-mono shrink-0">+ Add</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowContactPicker(true)}
                    title="Address Book / Past Recipients"
                    className={cn(
                      "p-2.5 rounded-xl border transition-all cursor-pointer shrink-0 inline-flex items-center gap-1",
                      isDark ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 hover:border-cyan-500/30" : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
                    )}
                  >
                    <Users className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCcBcc(!showCcBcc)}
                    className={cn(
                      "px-3 py-2.5 rounded-xl text-xs font-bold border transition-all shrink-0 cursor-pointer",
                      showCcBcc
                        ? "bg-cyan-400 text-slate-950 border-cyan-400"
                        : isDark
                        ? "bg-white/[0.03] border-white/[0.08] text-cyan-400 hover:border-cyan-500/30"
                        : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
                    )}
                  >
                    CC / BCC
                  </button>
                </div>
              </div>

              {showCcBcc && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={composeCc}
                    onChange={(e) => setComposeCc(e.target.value)}
                    placeholder="CC recipients"
                    className={cn(
                      "rounded-xl px-3.5 py-2.5 text-sm border focus:outline-none focus:border-cyan-400",
                      isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white"
                    )}
                  />
                  <input
                    type="text"
                    value={composeBcc}
                    onChange={(e) => setComposeBcc(e.target.value)}
                    placeholder="BCC recipients"
                    className={cn(
                      "rounded-xl px-3.5 py-2.5 text-sm border focus:outline-none focus:border-cyan-400",
                      isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white"
                    )}
                  />
                </div>
              )}

              <input
                type="text"
                required
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Subject"
                className={cn(
                  "w-full rounded-xl px-3.5 py-2.5 text-sm border focus:outline-none focus:border-cyan-400 transition-colors",
                  isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white"
                )}
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <span className={cn("text-[11px] font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-500")}>
                  Message Body
                </span>
                <div
                  className={cn(
                    "grid grid-cols-3 w-full sm:w-auto sm:inline-flex items-center rounded-lg p-0.5 border",
                    isDark ? "bg-white/[0.02] border-white/[0.08]" : "bg-slate-100 border-slate-200"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        composeEditorMode !== "visual" &&
                        /<!doctype|<html\b|<table\b|<style\b/i.test(composeHtml)
                      ) {
                        toast.warning("Full HTML/table template detected. Use HTML Preview to preserve layout, or clear it first.");
                        setComposeEditorMode("preview");
                        return;
                      }
                      setComposeEditorMode("visual");
                    }}
                    className={cn(
                      "px-2 py-1.5 sm:px-2.5 sm:py-1 rounded-md text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      composeEditorMode === "visual"
                        ? "bg-cyan-500 text-slate-950 shadow-xs"
                        : isDark
                          ? "text-zinc-400 hover:text-zinc-200"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Edit3 className="w-3 h-3 shrink-0" />
                    <span>Visual<span className="hidden sm:inline"> Editor</span></span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposeEditorMode("raw")}
                    className={cn(
                      "px-2 py-1.5 sm:px-2.5 sm:py-1 rounded-md text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      composeEditorMode === "raw"
                        ? "bg-cyan-500 text-slate-950 shadow-xs"
                        : isDark
                          ? "text-zinc-400 hover:text-zinc-200"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Code2 className="w-3 h-3 shrink-0" />
                    <span>Raw HTML</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposeEditorMode("preview")}
                    className={cn(
                      "px-2 py-1.5 sm:px-2.5 sm:py-1 rounded-md text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      composeEditorMode === "preview"
                        ? "bg-cyan-500 text-slate-950 shadow-xs"
                        : isDark
                          ? "text-zinc-400 hover:text-zinc-200"
                          : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Eye className="w-3 h-3 shrink-0" />
                    <span><span className="hidden sm:inline">HTML </span>Preview</span>
                  </button>
                </div>
              </div>

              {composeEditorMode === "raw" ? (
                <textarea
                  rows={14}
                  value={composeHtml}
                  onChange={(e) => setComposeHtml(e.target.value)}
                  placeholder="<!DOCTYPE html><html>...</html> — Paste responsive HTML & inline CSS here..."
                  className={cn(
                    "w-full rounded-xl px-3.5 py-3 text-xs font-mono border focus:outline-none focus:border-cyan-400 leading-relaxed",
                    isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              ) : composeEditorMode === "preview" ? (
                <div
                  className={cn(
                    "rounded-xl overflow-hidden border",
                    isDark ? "border-white/[0.1] bg-[#030712]" : "border-slate-200 bg-slate-100"
                  )}
                >
                  <iframe
                    title="Webmail HTML Email Preview"
                    srcDoc={
                      composeHtml?.trim()
                        ? composeHtml
                        : '<div style="font-family:sans-serif;color:#64748b;padding:32px;text-align:center;">No HTML content yet. Switch to <b>Raw HTML</b> to paste your template.</div>'
                    }
                    sandbox="allow-same-origin allow-popups"
                    className="w-full min-h-[420px] border-none bg-white"
                  />
                </div>
              ) : (
                <div
                  className={cn(
                    "webmail-quill rounded-xl overflow-hidden border",
                    isDark ? "quill-dark-theme border-white/[0.1]" : "border-slate-200"
                  )}
                >
                  <ReactQuill
                    theme="snow"
                    value={composeHtml}
                    onChange={setComposeHtml}
                    modules={quillModules}
                    placeholder="Write your message..."
                  />
                </div>
              )}

              {/* Attachment chips */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <label
                  className={cn(
                    "px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer inline-flex items-center gap-1.5 transition-colors",
                    isDark
                      ? "border-cyan-500/25 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/15"
                      : "border-cyan-200 bg-cyan-50 text-cyan-700 hover:bg-cyan-100"
                  )}
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  Attach Files (max 25 MB)
                  <input type="file" multiple onChange={handleFileAttach} className="hidden" />
                </label>
                {attachments.map((att, idx) => (
                  <span
                    key={idx}
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 border",
                      isDark ? "bg-white/[0.04] border-white/[0.08] text-zinc-200" : "bg-slate-100 border-slate-200 text-slate-800"
                    )}
                  >
                    <span className="truncate max-w-[160px] font-medium">{att.filename}</span>
                    <span className="text-[10px] text-zinc-500">{formatBytes(att.size)}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {/* Footer */}
            <div className={cn("px-3 sm:px-5 py-3 border-t flex items-center justify-between gap-2", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50/90 border-slate-200")}>
              <button
                type="button"
                onClick={handleDiscardDraft}
                disabled={sending || savingDraft}
                title="Discard draft"
                className={cn(
                  "px-2.5 sm:px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0",
                  isDark
                    ? "border-rose-500/20 text-rose-400 hover:bg-rose-500/10"
                    : "border-rose-200 text-rose-600 hover:bg-rose-50"
                )}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Discard</span>
              </button>

              <div className="flex items-center justify-end gap-1.5 sm:gap-2 min-w-0">
                <button
                  type="button"
                  onClick={handleCloseCompose}
                  disabled={sending || savingDraft}
                  className={cn(
                    "px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap",
                    isDark
                      ? "border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.05]"
                      : "border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-white"
                  )}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => saveDraft({ silent: false })}
                  disabled={sending || savingDraft}
                  className={cn(
                    "px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap",
                    isDark
                      ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20"
                      : "border-cyan-200 bg-cyan-50 text-cyan-700 hover:bg-cyan-100"
                  )}
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>{savingDraft ? "Saving..." : "Save Draft"}</span>
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="px-3 sm:px-5 py-2 rounded-xl text-[11px] sm:text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>{sending ? "Sending..." : "Send"}<span className="hidden sm:inline">{sending ? "" : " Email"}</span></span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Roundcube-Style Sender Identity Settings Modal */}
      {showIdentityModal && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className={cn("w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col", isDark ? "bg-[#09090b] border-white/[0.12]" : "bg-white border-slate-200")}>
            <div className={cn("px-5 py-3.5 border-b flex items-center justify-between gap-3", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-cyan-400" />
                <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>Sender Identity &amp; Signature Settings</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIdentityModal(false)}
                className="p-1.5 rounded-lg border text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className={cn("font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>Display Name</label>
                <input
                  type="text"
                  value={identity.displayName}
                  onChange={(e) => setIdentity((prev) => ({ ...prev, displayName: e.target.value }))}
                  placeholder="e.g. Masdika.ID or Andika Ferdi"
                  className={cn("w-full h-9 rounded-xl px-3 border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
                <p className="text-[10px] text-zinc-500">The friendly name shown to recipients in their inbox (e.g. &quot;Masdika.ID&quot; &lt;{currentMailbox?.email}&gt;).</p>
              </div>
              <div className="space-y-1.5">
                <label className={cn("font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>Email Address</label>
                <input
                  type="text"
                  disabled
                  value={currentMailbox?.email || ""}
                  className={cn("w-full h-9 rounded-xl px-3 border font-mono opacity-70 cursor-not-allowed", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400" : "bg-slate-100 border-slate-200 text-slate-500")}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className={cn("font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>Organization (Optional)</label>
                  <input
                    type="text"
                    value={identity.organization}
                    onChange={(e) => setIdentity((prev) => ({ ...prev, organization: e.target.value }))}
                    placeholder="e.g. Acme Corp"
                    className={cn("w-full h-9 rounded-xl px-3 border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={cn("font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>Reply-To (Optional)</label>
                  <input
                    type="email"
                    value={identity.replyTo}
                    onChange={(e) => setIdentity((prev) => ({ ...prev, replyTo: e.target.value }))}
                    placeholder="e.g. support@domain.com"
                    className={cn("w-full h-9 rounded-xl px-3 border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={cn("font-semibold block", isDark ? "text-zinc-300" : "text-slate-700")}>Signature (Optional)</label>
                <textarea
                  rows={4}
                  value={identity.signature}
                  onChange={(e) => setIdentity((prev) => ({ ...prev, signature: e.target.value }))}
                  placeholder="Optional email signature..."
                  className={cn("w-full rounded-xl p-3 border font-mono text-xs focus:outline-none focus:border-cyan-400", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                />
              </div>
            </div>
            <div className={cn("px-5 py-3 border-t flex justify-end gap-2", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <button
                type="button"
                onClick={() => setShowIdentityModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingIdentity}
                onClick={async () => {
                  if (!currentMailbox?.email || !selectedMailboxId) return;
                  setSavingIdentity(true);
                  try {
                    const res = await fetch(`/api/user/email/${serviceId}/webmail`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "saveIdentity",
                        mailboxId: Number(selectedMailboxId),
                        displayName: identity.displayName,
                        organization: identity.organization,
                        replyTo: identity.replyTo,
                        signature: identity.signature,
                      }),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      toast.error(json.error || "Failed to save identity");
                      return;
                    }
                    const savedIdentity = json.identity || identity;
                    setIdentity(savedIdentity);
                    currentMailbox.displayName = savedIdentity.displayName;
                    currentMailbox.organization = savedIdentity.organization;
                    currentMailbox.replyTo = savedIdentity.replyTo;
                    currentMailbox.signature = savedIdentity.signature;
                    localStorage.setItem(`masdika_identity_${currentMailbox.email}`, JSON.stringify(savedIdentity));
                    toast.success("Identity & signature saved!");
                    setShowIdentityModal(false);
                  } catch {
                    toast.error("Failed to save identity");
                  } finally {
                    setSavingIdentity(false);
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer shadow-sm disabled:opacity-50"
              >
                {savingIdentity ? "Saving..." : "Save Identity"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Address Book / Past Contacts Picker Modal (Roundcube Style) */}
      {showContactPicker && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className={cn("w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]", isDark ? "bg-[#09090b] border-white/[0.12]" : "bg-white border-slate-200")}>
            <div className={cn("px-5 py-3.5 border-b flex items-center justify-between gap-3", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-400" />
                <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>Address Book &amp; Past Recipients</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowContactPicker(false)}
                className="p-1.5 rounded-lg border text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-white/[0.06] space-y-1">
              {allKnownContacts.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">No past contacts found yet. They will automatically be recorded as you send and receive emails.</div>
              ) : (
                allKnownContacts.map((c) => (
                  <div key={c.email} className="pt-2 pb-2 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-cyan-500/15 text-cyan-400 text-xs font-bold flex items-center justify-center shrink-0">
                        {(c.name || c.email).slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className={cn("font-medium truncate", isDark ? "text-white" : "text-slate-900")}>{c.name || c.email}</div>
                        <div className="text-[11px] font-mono text-zinc-500 truncate">{c.email}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        addRecipient(c.name && c.name !== c.email ? `"${c.name}" <${c.email}>` : c.email);
                        setShowContactPicker(false);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/20 cursor-pointer shrink-0"
                    >
                      + Insert
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Outlook-Style Email Groups / Smart Filter Folders Modal */}
      {showGroupsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className={cn("w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh]", isDark ? "bg-[#09090b] border-white/[0.12]" : "bg-white border-slate-200")}>
            <div className={cn("px-5 py-3.5 border-b flex items-center justify-between gap-3", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-400" />
                <h3 className={cn("text-sm font-bold", isDark ? "text-white" : "text-slate-900")}>Manage Email Groups &amp; Rules</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowGroupsModal(false);
                  setEditingGroupIdx(null);
                }}
                className="p-1.5 rounded-lg border text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {/* Form to create/edit group */}
              <div className={cn("p-3.5 rounded-xl border space-y-3", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="font-semibold text-cyan-400">
                  {editingGroupIdx !== null ? `Edit Group: ${groups[editingGroupIdx]?.name}` : "Create New Email Group"}
                </div>
                <div className="space-y-1">
                  <label className={cn("block text-[11px] font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>Group Name</label>
                  <input
                    type="text"
                    value={groupFormName}
                    onChange={(e) => setGroupFormName(e.target.value)}
                    placeholder="e.g. Abuse, Clients, Billing, Alerts"
                    className={cn("w-full h-9 rounded-xl px-3 border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#09090b] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}
                  />
                </div>
                <div className="space-y-1">
                  <label className={cn("block text-[11px] font-medium", isDark ? "text-zinc-300" : "text-slate-700")}>Filter Rule (Sender Emails or Domains)</label>
                  <input
                    type="text"
                    value={groupFormPatterns}
                    onChange={(e) => setGroupFormPatterns(e.target.value)}
                    placeholder="e.g. abuse@, security@domain.com, @github.com (comma separated)"
                    className={cn("w-full h-9 rounded-xl px-3 border focus:outline-none focus:border-cyan-400", isDark ? "bg-[#09090b] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}
                  />
                  <p className="text-[10px] text-zinc-500">
                    Any incoming emails whose sender address matches these keywords or domains will automatically appear in this group folder.
                  </p>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  {editingGroupIdx !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGroupIdx(null);
                        setGroupFormName("");
                        setGroupFormPatterns("");
                      }}
                      className="px-3 py-1.5 rounded-lg border text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const trimmedName = groupFormName.trim();
                      if (!trimmedName) {
                        toast.error("Please enter a group name");
                        return;
                      }
                      const patterns = groupFormPatterns
                        .split(",")
                        .map((p) => p.trim())
                        .filter(Boolean);
                      if (patterns.length === 0) {
                        toast.error("Please specify at least one sender email or pattern");
                        return;
                      }

                      const updated = [...groups];
                      if (editingGroupIdx !== null) {
                        updated[editingGroupIdx] = { name: trimmedName, patterns };
                        toast.success(`Group '${trimmedName}' updated!`);
                      } else {
                        if (groups.some((g) => g.name.toLowerCase() === trimmedName.toLowerCase())) {
                          toast.error("A group with this name already exists");
                          return;
                        }
                        updated.push({ name: trimmedName, patterns });
                        toast.success(`Group '${trimmedName}' created!`);
                      }
                      saveGroups(updated);
                      setEditingGroupIdx(null);
                      setGroupFormName("");
                      setGroupFormPatterns("");
                    }}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer shadow-sm"
                  >
                    {editingGroupIdx !== null ? "Save Group" : "+ Add Group"}
                  </button>
                </div>
              </div>

              {/* Existing Groups List */}
              <div className="space-y-2">
                <div className={cn("font-semibold text-xs", isDark ? "text-zinc-300" : "text-slate-700")}>
                  Active Groups ({groups.length})
                </div>
                {groups.length === 0 ? (
                  <div className="p-4 text-center text-xs text-zinc-500 border border-dashed rounded-xl">
                    No custom email groups yet. Create one above to automatically group emails from specific senders or domains (like Abuse, Billing, or Clients).
                  </div>
                ) : (
                  groups.map((g, idx) => (
                    <div
                      key={g.name}
                      className={cn(
                        "p-3 rounded-xl border flex items-center justify-between gap-3",
                        isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200"
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-bold text-cyan-400">
                          <Users className="w-3.5 h-3.5" />
                          <span>{g.name}</span>
                        </div>
                        <div className="text-[11px] text-zinc-400 font-mono mt-0.5 truncate">
                          Filters: {g.patterns.join(", ")}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGroupIdx(idx);
                            setGroupFormName(g.name);
                            setGroupFormPatterns(g.patterns.join(", "));
                          }}
                          className="px-2.5 py-1 rounded-lg border text-[11px] text-cyan-400 hover:bg-cyan-500/10 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = groups.filter((_, i) => i !== idx);
                            saveGroups(updated);
                            if (folder === `__group__${g.name}`) {
                              setFolder("INBOX");
                            }
                            toast.success(`Group '${g.name}' deleted`);
                          }}
                          className="p-1 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          title="Delete Group"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className={cn("px-5 py-3 border-t flex justify-end", isDark ? "bg-[#141419] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <button
                type="button"
                onClick={() => {
                  setShowGroupsModal(false);
                  setEditingGroupIdx(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={async () => {
          if (!deleteConfirm) return;
          const uids = deleteConfirm.uids;
          const permanent = deleteConfirm.permanent;
          setDeleteConfirm(null);
          if (permanent) {
            await runAction("delete", uids);
          } else {
            await runAction("move", uids, "Trash");
          }
        }}
        title={
          deleteConfirm?.permanent
            ? deleteConfirm.uids.length > 1
              ? `Delete ${deleteConfirm.uids.length} Messages Permanently?`
              : "Delete Message Permanently?"
            : deleteConfirm && deleteConfirm.uids.length > 1
            ? `Move ${deleteConfirm.uids.length} Messages to Trash?`
            : "Move Message to Trash?"
        }
        description={
          deleteConfirm?.permanent
            ? "This action cannot be undone. Deleted emails cannot be recovered."
            : "The selected message(s) will be moved to the Trash folder. You can restore them back to Inbox anytime."
        }
        confirmText={deleteConfirm?.permanent ? "Delete Forever" : "Move to Trash"}
        variant={deleteConfirm?.permanent ? "danger" : "warning"}
      />

      {/* Autoresponder / Out of Office Modal */}
      {showAutoresponderModal && currentMailbox && (
        <AutoresponderModal
          mailbox={currentMailbox}
          serviceId={serviceId}
          isDark={isDark}
          onClose={() => setShowAutoresponderModal(false)}
          onSaved={(mbId, autoresponder) => {
            currentMailbox.autoresponderEnabled = autoresponder.enabled;
            currentMailbox.autoresponderSubject = autoresponder.subject;
            currentMailbox.autoresponderBody = autoresponder.body;
            currentMailbox.autoresponderStartDate = autoresponder.startDate;
            currentMailbox.autoresponderEndDate = autoresponder.endDate;
          }}
        />
      )}
    </div>
  );
}
