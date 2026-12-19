"use client";
import { useUpdateEffect, useUrlNumber, useUrlString, useUrlTab } from "@/lib/useUrlTab";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";

import { useState, useEffect } from "react";
import { Plus, Edit2, Trash2, Search, AlertCircle, Info, Hammer, AlertTriangle, FileText, AlignLeft, CheckCircle, UploadCloud, Check, RefreshCw } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { toast } from "sonner";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { motion } from "framer-motion";
import { AdminLoader } from "@/components/admin/AdminLoader";
import { Select } from "@/components/ui/Select";

const defaultFormData = {
  title: "",
  content: "",
  type: "INFO",
  isActive: true,
  imageUrl: "",
  actionUrl: "",
};

export default function AdminAnnouncementsPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
   
  const [announcements, setAnnouncements] = useState<any[]>([]);
   
  const [banners, setBanners] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useUrlString<string>("search", "");
  const [activeTab, setActiveTab] = useUrlTab<'berita' | 'banner'>('berita', { allowed: ['berita', 'banner'] as const });
  const [currentPage, setCurrentPage] = useUrlNumber("currentPage", 1);
  const ITEMS_PER_PAGE = 10;

  useUpdateEffect(() => {
    setCurrentPage(1);
  }, [activeTab, search]);

  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);

  const [isLegacyHtml, setIsLegacyHtml] = useState(false);
   
  const [structuredData, setStructuredData] = useState<any>({});

  const [showModal, setShowModal] = useState(false);
  const [showRemoveImageModal, setShowRemoveImageModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const [formData, setFormData] = useState(defaultFormData);

  const fetchAnnouncements = async () => {
    try {
      const res = await fetch('/api/admin/announcements');
      const data = await res.json();
      if (!data.error) {
        setAnnouncements(data);
      }
    } catch (err) {
      toast.error("Failed to load announcements");
    } finally {
      setLoading(false);
    }
  };

  const fetchBanners = async () => {
    try {
      const res = await fetch('/api/admin/banners');
      const data = await res.json();
      if (!data.error) setBanners(data);
    } catch (err) {
      toast.error("Failed to load banners");
    }
  };

  useEffect(() => {
    fetchAnnouncements();
    fetchBanners();
  }, []);

  const handleDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    try {
      const url = activeTab === 'banner' ? `/api/admin/banners/${deleteId}` : `/api/admin/announcements/${deleteId}`;
      const res = await fetch(url, { method: 'DELETE' });
      if (res.ok) {
        toast.success(activeTab === 'banner' ? "Banner deleted" : "Announcement deleted");
        if (activeTab === 'banner') fetchBanners();
        else fetchAnnouncements();
      } else {
        toast.error("Failed to delete item");
      }
    } catch (err) {
      toast.error("Something went wrong");
    } finally {
      setIsDeleting(false);
      setDeleteId(null);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!file.type.startsWith("image/")) {
        toast.error("Only image files are allowed for Banners.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.error("Maximum file size is 5MB.");
        return;
      }

      setIsUploading(true);
      const uploadData = new FormData();
      uploadData.append("file", file);
      uploadData.append("folder", "banners");

      const loadingToast = toast.loading("Uploading banner image...");
      try {
        const res = await fetch('/api/admin/upload', {
          method: 'POST',
          body: uploadData
        });
        const data = await res.json();

        if (res.ok && data.url) {
          setFormData({ ...formData, imageUrl: data.url });
          toast.success("Banner image uploaded successfully!", { id: loadingToast });
        } else {
          toast.error(data.error || "Failed to upload image", { id: loadingToast });
        }
      } catch (err) {
        toast.error("Network error during upload", { id: loadingToast });
      } finally {
        setIsUploading(false);
        // Clear input to allow re-uploading same file if deleted
        e.target.value = '';
      }
    }
  };

  const handleRemoveImage = async () => {
    const currentUrl = formData.imageUrl;

    // Optimistically clear the UI
    setFormData({ ...formData, imageUrl: "" });

    // If it's an uploaded file (not an external link), delete it from server
    if (currentUrl && currentUrl.startsWith('/uploads/')) {
      try {
        await fetch('/api/admin/upload', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: currentUrl })
        });
      } catch (err) {
        console.error("Failed to delete image from storage", err);
      }
    }
  };

  const handleToggleAnnouncement = async (id: number, currentStatus: boolean) => {
    try {
      const url = activeTab === 'banner' ? `/api/admin/banners/${id}` : `/api/admin/announcements/${id}`;
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentStatus })
      });
      if (res.ok) {
        toast.success(`Item ${!currentStatus ? 'activated' : 'disabled'}`);
        if (activeTab === 'banner') fetchBanners();
        else fetchAnnouncements();
      } else {
        toast.error("Failed to toggle item status");
      }
    } catch (err) {
      toast.error("An error occurred");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const base = activeTab === 'banner' ? '/api/admin/banners' : '/api/admin/announcements';
      const url = editingId ? `${base}/${editingId}` : base;

      let finalContent = formData.content;

      if (activeTab !== 'banner') {
        if (!isLegacyHtml) {
          if (formData.type === 'MAINTENANCE') {
            finalContent = `<!-- state:${JSON.stringify(structuredData)} -->
<p>Dear Customer,</p>
<p>${(structuredData.maintenanceDesc || '').replace(/\\n/g, '<br/>')}</p>
<table>
  <thead>
    <tr>
      <th style="width: 30%; text-align: left;">Item</th>
      <th style="text-align: left;">Keterangan</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Tanggal Mulai</td>
      <td>${structuredData.maintenanceStart ? new Date(structuredData.maintenanceStart).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }) : '-'}</td>
    </tr>
    <tr>
      <td>Tanggal Selesai</td>
      <td>${structuredData.maintenanceEnd ? new Date(structuredData.maintenanceEnd).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }) : '-'}</td>
    </tr>
    <tr>
      <td>Dampak Layanan</td>
      <td>${structuredData.maintenanceImpact || '-'}</td>
    </tr>
  </tbody>
</table>
<p>Demikian informasi ini kami sampaikan. Jika ada pertanyaan, jangan ragu menghubungi tim support kami.</p>
<p>Terima kasih,</p>`;
          } else {
            finalContent = `<!-- state:${JSON.stringify(structuredData)} -->
<p>${(structuredData.simpleContent || '').replace(/\\n/g, '<br/>')}</p>`;
          }
        } else {
          finalContent = structuredData.rawHtml || "";
        }
      } else {
        finalContent = "Banner Image";
      }

      const payload = {
        title: formData.title,
        content: finalContent,
        type: activeTab === 'banner' ? "BANNER" : formData.type,
        isActive: formData.isActive,
        imageUrl: formData.imageUrl,
        actionUrl: formData.actionUrl,
      };

      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        toast.success(`${activeTab === 'banner' ? 'Banner' : 'Announcement'} ${editingId ? 'updated' : 'created'}`);
        if (activeTab === 'banner') fetchBanners();
        else fetchAnnouncements();
        closeModal();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to save item");
      }
    } catch (err) {
      toast.error("Something went wrong");
    } finally {
      setIsSubmitting(false);
    }
  };

   
  const openModal = (announcement?: any) => {
    if (announcement) {
      setEditingId(announcement.id);
      
      let initialStructured = {};
      let isLegacy = false;
      const content = announcement.content || "";
      if (content.includes("<!-- state:")) {
        try {
           const stateJson = content.split("<!-- state:")[1].split("-->")[0].trim();
           initialStructured = JSON.parse(stateJson);
        } catch(e) {
           isLegacy = true;
           initialStructured = { rawHtml: content };
        }
      } else {
        isLegacy = false; // Auto-convert to fields
        
        let desc = content.replace(/<table[\s\S]*?<\/table>/gi, ''); // remove table
        desc = desc.replace(/<br\s*\/?>/gi, '\n'); // br to newline
        desc = desc.replace(/<[^>]+>/g, ''); // strip tags
        desc = desc.replace(/(?:Salam|Dear Customer),\s*\n\s*/i, ''); // remove greeting
        desc = desc.replace(/Demikian informasi[\s\S]*$/i, ''); // remove closing

        let maintenanceImpact = 'Mungkin terjadi interupsi layanan';
        
        if (announcement.type === 'MAINTENANCE') {
           const tableMatch = content.match(/<table[\s\S]*?<\/table>/i);
           if (tableMatch) {
              const impactMatch = tableMatch[0].match(/Dampak Layanan.*?<td[^>]*>([\s\S]*?)<\/td>/i);
              if (impactMatch) maintenanceImpact = impactMatch[1].replace(/<[^>]+>/g, '').trim();
           }
        }

        initialStructured = {
           maintenanceDesc: desc.trim(),
           simpleContent: desc.trim(),
           maintenanceStart: '', 
           maintenanceEnd: '',
           maintenanceImpact: maintenanceImpact
        };
      }

      setStructuredData(initialStructured);
      setIsLegacyHtml(isLegacy);

      setFormData({
        title: announcement.title,
        content: announcement.content,
        type: announcement.type,
        isActive: announcement.isActive,
        imageUrl: announcement.imageUrl || "",
        actionUrl: announcement.actionUrl || "",
      });
    } else {
      setEditingId(null);
      setStructuredData({});
      setIsLegacyHtml(false);
      setFormData({
        ...defaultFormData,
        type: activeTab === 'banner' ? 'INFO' : 'INFO'
      });
    }
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
  };

  const sourceList = activeTab === 'banner' ? banners : announcements;
  const filteredAnnouncements = sourceList.filter(a => {
    return a.title.toLowerCase().includes(search.toLowerCase());
  });

  const totalPages = Math.ceil(filteredAnnouncements.length / ITEMS_PER_PAGE);
  const paginatedAnnouncements = filteredAnnouncements.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredAnnouncements.length && filteredAnnouncements.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredAnnouncements.map(a => a.id));
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;

    setIsBulkDeleting(true);
    try {
      const base = activeTab === 'banner' ? '/api/admin/banners' : '/api/admin/announcements';
      await Promise.all(selectedIds.map(id => fetch(`${base}/${id}`, { method: 'DELETE' })));
      toast.success(`${selectedIds.length} items deleted successfully`);
      setSelectedIds([]);
      setShowBulkDeleteModal(false);
      if (activeTab === 'banner') fetchBanners();
      else fetchAnnouncements();
    } catch (err) {
      toast.error("Failed to delete some items");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.05 } }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'MAINTENANCE': return <Hammer className={cn("w-4 h-4", isDark ? "text-zinc-400" : "text-slate-500")} />;
      case 'WARNING': return <AlertTriangle className={cn("w-4 h-4", isDark ? "text-zinc-400" : "text-slate-500")} />;
      case 'BANNER': return <Info className={cn("w-4 h-4", isDark ? "text-zinc-400" : "text-slate-500")} />;
      default: return <Info className={cn("w-4 h-4", isDark ? "text-zinc-400" : "text-slate-500")} />;
    }
  };

  const totalCount = sourceList.length;
  const newsCount = announcements.length;
  const bannersCount = banners.length;
  const activeCount = sourceList.filter(a => a.isActive).length;
  const maintenanceCount = announcements.filter(a => a.type === 'MAINTENANCE').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            News & Announcements
          </h1>
          <p className={cn("text-sm font-medium mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
            Manage public broadcasts, maintenance notices, and customer dashboard banners.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <div className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 h-10 px-3.5 rounded-xl justify-center font-semibold text-xs flex items-center gap-2">
            <span>Total Items:</span>
            <span className="font-bold text-white">{totalCount}</span>
          </div>
          <button
            onClick={() => {
              if (activeTab === 'banner') fetchBanners();
              else fetchAnnouncements();
              toast.success("Refreshed");
            }}
            className={cn(
              "h-10 px-3.5 rounded-xl justify-center text-sm font-medium transition-all flex items-center gap-2 border",
              isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            <span>Refresh</span>
          </button>
          <button 
            onClick={() => openModal()} 
            className="col-span-2 sm:col-span-1 justify-center h-10 px-3.5 rounded-xl justify-center text-xs font-semibold transition-colors shrink-0 flex items-center justify-center gap-1.5 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{activeTab === 'banner' ? 'Create Banner' : 'Create News'}</span>
          </button>
        </div>
      </div>

      {/* Stat Cards Grid (GAMBAR 1 Style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>TOTAL NEWS & PROMOS</span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>{newsCount}</span>
            <span className={cn("text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-600")}>Broadcasts</span>
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>DASHBOARD BANNERS</span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <UploadCloud className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>{bannersCount}</span>
            <span className={cn("text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-600")}>Hero visuals</span>
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>ACTIVE & VISIBLE</span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700")}>
              <CheckCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>{activeCount}</span>
            <span className={cn("text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-600")}>Currently shown</span>
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>MAINTENANCE ALERTS</span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-amber-500/15 border-amber-500/25 text-amber-400" : "bg-amber-50 border-amber-200 text-amber-700")}>
              <Hammer className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>{maintenanceCount}</span>
            <span className={cn("text-xs font-medium", isDark ? "text-amber-400" : "text-amber-600")}>Notices</span>
          </div>
        </div>
      </div>

      {/* Filter and Control Bar (GAMBAR 1 Style) */}
      <div className={cn("p-4 rounded-2xl border flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        <HorizontalScrollRow
          isDark={isDark}
          className={cn("p-1 rounded-xl border w-fit max-w-full self-start", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}
          innerClassName="gap-1"
        >
          {[
            { key: 'berita', label: 'News & Promos', count: newsCount },
            { key: 'banner', label: 'Dashboard Banners', count: bannersCount },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as any)}
              className={cn(
                "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5",
                activeTab === tab.key
                  ? "bg-cyan-500 text-slate-950 shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
              )}
            >
              <span>{tab.label}</span>
              <span className={cn("px-1.5 py-0.2 rounded-full text-[10px]", activeTab === tab.key ? "bg-slate-950/20 text-slate-950 font-bold" : isDark ? "bg-white/10 text-zinc-300" : "bg-slate-200 text-slate-700")}>
                {tab.count}
              </span>
            </button>
          ))}
        </HorizontalScrollRow>

        <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
          {selectedIds.length > 0 && (
            <button
              onClick={() => setShowBulkDeleteModal(true)}
              disabled={isBulkDeleting}
              className={cn("px-3.5 py-2 rounded-xl text-xs font-bold transition-colors border flex items-center gap-2", isDark ? "bg-red-500/10 hover:bg-red-500/20 text-red-400 border-red-500/20" : "bg-red-50 hover:bg-red-100 text-red-600 border-red-200")}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete ({selectedIds.length})</span>
            </button>
          )}

          <div className="relative w-full sm:w-64">
            <Search className={cn("absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4", isDark ? "text-zinc-500" : "text-slate-400")} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={activeTab === 'banner' ? "Search banners..." : "Search news..."}
              className={cn("w-full pl-9 pr-4 py-2 text-xs md:text-sm rounded-xl border focus:outline-none focus:border-cyan-500 transition-colors", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400")}
            />
          </div>
        </div>
      </div>

      {/* Table Section */}
      <div className={cn("border rounded-2xl overflow-hidden relative z-10", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className={cn("border-b text-xs uppercase tracking-wider font-semibold", isDark ? "bg-[#0a0a0c] text-slate-400 border-white/[0.08]" : "bg-slate-50 text-slate-500 border-slate-200")}>
                <th className="px-3.5 py-2.5 w-12 text-center">
                  <div className="flex items-center">
                    {(() => {
                      const allSelected = paginatedAnnouncements.length > 0 && paginatedAnnouncements.every(a => selectedIds.includes(a.id));
                      return (
                        <label className="relative flex items-center justify-center cursor-pointer group">
                          <input type="checkbox" className="sr-only" checked={allSelected} onChange={toggleSelectAll} />
                          <div className={cn("w-5 h-5 rounded-md border transition-all flex items-center justify-center", allSelected ? "bg-cyan-400 border-cyan-400 text-slate-950" : (isDark ? "border-slate-700 bg-slate-900 hover:border-cyan-500" : "border-slate-300 bg-white hover:border-cyan-500"))}>
                            {allSelected && <CheckCircle className="w-3.5 h-3.5 text-slate-950" strokeWidth={3} />}
                          </div>
                        </label>
                      );
                    })()}
                  </div>
                </th>
                <th className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Title</th>
                {activeTab === 'berita' && (
                  <th className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Type</th>
                )}
                <th className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Status</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Date</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={cn("divide-y", isDark ? "divide-slate-800/80" : "divide-slate-200")}>
              {loading ? (
                <tr>
                  <td colSpan={activeTab === 'berita' ? 6 : 5} className="px-6 py-12">
                    <AdminLoader className="min-h-[200px]" />
                  </td>
                </tr>
              ) : paginatedAnnouncements.length === 0 ? (
                <tr>
                  <td colSpan={activeTab === 'berita' ? 6 : 5} className="px-6 py-16">
                    <div className="flex flex-col items-center justify-center text-center">
                      <div className={cn("w-16 h-16 rounded-full flex items-center justify-center mb-4 border", isDark ? "border-white/[0.08] bg-[#0a0a0c]" : "border-slate-200 bg-slate-50")}>
                        <AlertCircle className={cn("w-8 h-8", isDark ? "text-zinc-500" : "text-slate-400")} />
                      </div>
                      <h3 className={cn("font-bold mb-1", isDark ? "text-white" : "text-slate-900")}>No {activeTab === 'banner' ? 'Banners' : 'News'}</h3>
                      <p className={cn("text-sm max-w-sm", isDark ? "text-zinc-400" : "text-slate-600")}>No {activeTab === 'banner' ? 'banners' : 'news'} have been created or match your search.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedAnnouncements.map((announcement) => (
                  <tr key={announcement.id} className={cn("transition-colors group", selectedIds.includes(announcement.id) ? (isDark ? "bg-cyan-500/10" : "bg-cyan-50") : (isDark ? "hover:bg-white/5" : "hover:bg-slate-50/80"))}>
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center">
                        {(() => {
                          const isChecked = selectedIds.includes(announcement.id);
                          return (
                            <label className="relative flex items-center justify-center cursor-pointer group">
                              <input type="checkbox" className="sr-only" checked={isChecked} onChange={() => toggleSelect(announcement.id)} />
                              <div className={cn("w-5 h-5 rounded-md border transition-all flex items-center justify-center", isChecked ? "bg-cyan-400 border-cyan-400 text-slate-950" : (isDark ? "border-slate-700 bg-slate-900 hover:border-cyan-500" : "border-slate-300 bg-white hover:border-cyan-500"))}>
                                {isChecked && <CheckCircle className="w-3.5 h-3.5 text-slate-950" strokeWidth={3} />}
                              </div>
                            </label>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className={cn("font-semibold transition-colors", isDark ? "text-zinc-200 group-hover:text-white" : "text-slate-900 group-hover:text-cyan-700")}>{announcement.title}</div>
                      {activeTab === 'berita' && (
                        <div className={cn("text-xs truncate max-w-xs", isDark ? "text-zinc-400" : "text-slate-600")}>{announcement.content.replace(/<[^>]+>/g, '').substring(0, 50)}...</div>
                      )}
                      {activeTab === 'banner' && announcement.imageUrl && (
                        <div className={cn("text-xs truncate max-w-xs mt-1", isDark ? "text-zinc-500" : "text-slate-500")}>Image: {announcement.imageUrl.substring(0, 30)}...</div>
                      )}
                    </td>
                    {activeTab === 'berita' && (
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {getTypeIcon(announcement.type)}
                          <span className={cn("text-xs font-medium", isDark ? "text-zinc-400" : "text-slate-600")}>{announcement.type}</span>
                        </div>
                      </td>
                    )}
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <button
                        onClick={() => handleToggleAnnouncement(announcement.id, announcement.isActive)}
                        className={cn("px-3 py-1 text-[10px] font-bold rounded-full border transition-colors", announcement.isActive ? (isDark ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20" : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100") : (isDark ? "bg-zinc-500/10 text-zinc-400 border-zinc-500/20 hover:bg-zinc-500/20" : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"))}
                      >
                        {announcement.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                    <td className={cn("px-3.5 py-2.5 whitespace-nowrap text-xs", isDark ? "text-zinc-400" : "text-slate-600")}>
                      {new Date(announcement.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => openModal(announcement)}
                          className={cn("p-2 rounded-lg transition-all", isDark ? "text-zinc-400 hover:text-cyan-400 hover:bg-cyan-500/10" : "text-slate-500 hover:text-cyan-700 hover:bg-cyan-50")}
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteId(announcement.id)}
                          className={cn("p-2 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all", isDark ? "text-zinc-400" : "text-slate-500")}
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className={cn("p-4 border-t", isDark ? "bg-[#0a0a0c]/50 border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
            <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
          </div>
        )}
      </div>

      {/* Delete Modal */}
      <ConfirmModal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={handleDelete}
        title={activeTab === 'banner' ? "Delete Banner" : "Delete Announcement"}
        description={`Are you sure you want to delete this ${activeTab === 'banner' ? 'banner' : 'announcement'}? This action cannot be undone.`}
        confirmText="Delete"
        variant="danger"
        isLoading={isDeleting}
      />

      {/* Bulk Delete Modal */}
      <ConfirmModal
        isOpen={showBulkDeleteModal}
        onClose={() => setShowBulkDeleteModal(false)}
        onConfirm={handleBulkDelete}
        title={activeTab === 'banner' ? `Delete ${selectedIds.length} Banners?` : `Delete ${selectedIds.length} Announcements?`}
        description={`Are you sure you want to delete ${selectedIds.length} selected ${activeTab === 'banner' ? 'banners' : 'announcements'}? This action cannot be undone.`}
        confirmText={`Delete (${selectedIds.length})`}
        variant="danger"
        isLoading={isBulkDeleting}
      />

      <ConfirmModal
        isOpen={showRemoveImageModal}
        onClose={() => setShowRemoveImageModal(false)}
        onConfirm={async () => {
          setShowRemoveImageModal(false);
          await handleRemoveImage();
        }}
        title="Remove Image?"
        description="Are you sure you want to remove this image? If it was uploaded, it will be permanently deleted from the server."
        confirmText="Remove"
        variant="danger"
      />

      {/* Create/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className={cn("absolute inset-0 backdrop-blur-sm", isDark ? "bg-slate-950/80" : "bg-slate-900/50")} onClick={closeModal} />
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className={cn("relative w-full max-w-3xl border rounded-2xl overflow-hidden flex flex-col max-h-[90vh] shadow-2xl", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}
          >
            <div className={cn("p-4 sm:p-6 border-b flex items-center justify-between shrink-0", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                {editingId
                  ? (activeTab === 'banner' ? 'Edit Banner' : 'Edit Announcement')
                  : (activeTab === 'banner' ? 'Create Banner' : 'Create Announcement')}
              </h2>
              <button onClick={closeModal} className={cn("p-2 rounded-md hover:bg-white/5 transition-colors", isDark ? "text-zinc-400 hover:text-white" : "text-slate-500 hover:text-slate-900")}>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden">
              <div className="p-4 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6 custom-scrollbar">

                <div className="space-y-1.5">
                  <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>
                    {activeTab === 'banner' ? 'Banner Title (Internal)' : 'Title'} <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder={activeTab === 'banner' ? "E.g. Banner Lebaran 2026" : "E.g. Diskon 50% Hosting"}
                    className={cn("w-full border rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                  />
                </div>

                {activeTab === 'berita' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div className="space-y-1.5">
                        <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Type</label>
                        <Select
                          value={formData.type}
                          onChange={(val) => setFormData({ ...formData, type: val })}
                          options={[
                            { value: "INFO", label: "Info" },
                            { value: "MAINTENANCE", label: "Maintenance" },
                            { value: "WARNING", label: "Warning" }
                          ]}
                          placeholder="Type"
                          className={cn("w-full rounded-xl px-3.5 py-2 text-xs", isDark ? "border-white/[0.08] bg-[#0a0a0c] text-white" : "border-slate-200 bg-slate-50 text-slate-900")}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Status</label>
                        <label className={cn(
                          "flex items-center gap-3 cursor-pointer p-2.5 rounded-xl border transition-colors select-none",
                          isDark ? "bg-cyan-500/5 border-cyan-500/10 hover:bg-cyan-500/10" : "bg-cyan-50/50 border-cyan-200/60 hover:bg-cyan-50"
                        )}>
                          <div className="relative shrink-0">
                            <input
                              type="checkbox"
                              className="sr-only peer"
                              checked={formData.isActive}
                              onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                            />
                            <div className={cn(
                              "w-9 h-5 rounded-full peer peer-focus:outline-none transition-all",
                              "after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all",
                              "peer-checked:after:translate-x-full peer-checked:after:border-white peer-checked:bg-cyan-500",
                              isDark ? "bg-black/50" : "bg-slate-300"
                            )}></div>
                          </div>
                          <span className={cn("text-xs font-semibold", isDark ? "text-white" : "text-slate-900")}>{formData.isActive ? 'Active (Visible)' : 'Inactive (Hidden)'}</span>
                        </label>
                      </div>
                    </div>

                    {isLegacyHtml ? (
                      <div className="space-y-1.5">
                        <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Legacy Content (HTML) <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span></label>
                        <textarea
                          required
                          value={structuredData.rawHtml || ''}
                          onChange={(e) => setStructuredData({ ...structuredData, rawHtml: e.target.value })}
                          rows={6}
                          style={{ colorScheme: 'dark' }}
                          className={cn("w-full border rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-cyan-500 transition-all font-mono resize-none", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                        />
                      </div>
                    ) : (
                      <>
                        {formData.type === 'MAINTENANCE' ? (
                          <div className={cn("space-y-4 border p-4 rounded-xl", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                            <div className="space-y-1.5">
                              <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Maintenance Description <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span></label>
                              <textarea
                                required
                                value={structuredData.maintenanceDesc || ''}
                                onChange={(e) => setStructuredData({ ...structuredData, maintenanceDesc: e.target.value })}
                                placeholder="E.g. Kami informasikan bahwa tim NOC akan melaksanakan upgrade network..."
                                rows={3}
                                style={{ colorScheme: 'dark' }}
                                className={cn("w-full border rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-cyan-500 transition-all resize-none", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400")}
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Start Time <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span></label>
                                <input
                                  type="datetime-local"
                                  required
                                  value={structuredData.maintenanceStart || ''}
                                  onChange={(e) => setStructuredData({ ...structuredData, maintenanceStart: e.target.value })}
                                  className={cn("w-full border rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}
                                />
                              </div>
                              <div className="space-y-1.5">
                                <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>End Time <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span></label>
                                <input
                                  type="datetime-local"
                                  required
                                  value={structuredData.maintenanceEnd || ''}
                                  onChange={(e) => setStructuredData({ ...structuredData, maintenanceEnd: e.target.value })}
                                  className={cn("w-full border rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}
                                />
                              </div>
                            </div>
                            <div className="space-y-1.5">
                              <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Service Impact <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span></label>
                              <input
                                type="text"
                                required
                                value={structuredData.maintenanceImpact || ''}
                                onChange={(e) => setStructuredData({ ...structuredData, maintenanceImpact: e.target.value })}
                                placeholder="E.g. Jaringan mungkin terputus selama 15-30 menit"
                                className={cn("w-full border rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400")}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Content Message <span className={cn("", isDark ? "text-red-400" : "text-red-700")}>*</span></label>
                            <textarea
                              required
                              value={structuredData.simpleContent || ''}
                              onChange={(e) => setStructuredData({ ...structuredData, simpleContent: e.target.value })}
                              placeholder="Enter your announcement text here..."
                              rows={5}
                              style={{ colorScheme: 'dark' }}
                              className={cn("w-full border rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-cyan-500 transition-all resize-none", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                            />
                            <p className={cn("text-xs mt-1", isDark ? "text-zinc-500" : "text-slate-500")}>Paragraphs will be automatically formatted.</p>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}

                {activeTab === 'banner' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div className="space-y-1.5">
                        <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Image (Optional)</label>
                        {formData.imageUrl ? (
                          <div className={cn("relative w-full h-32 rounded-xl overflow-hidden border group", isDark ? "border-white/[0.08] bg-[#0a0a0c]" : "border-slate-200 bg-slate-50")}>
                            <img referrerPolicy="no-referrer" src={formData.imageUrl} alt="Banner Preview" className="w-full h-full object-contain" loading="lazy" decoding="async" />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <button
                                type="button"
                                onClick={() => setShowRemoveImageModal(true)}
                                className="p-2 bg-red-500/80 hover:bg-red-500 text-white rounded-lg transition-colors flex items-center gap-2 text-sm font-medium"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Remove Image
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <label className={`flex flex-col items-center justify-center w-full h-28 border-2 border-dashed ${isUploading ? 'border-cyan-500/50 bg-cyan-500/5' : isDark ? "border-white/[0.08] hover:border-cyan-500/50 hover:bg-white/5 bg-[#0a0a0c]" : "border-slate-300 hover:border-cyan-600 hover:bg-slate-50 bg-slate-50"} rounded-xl cursor-pointer transition-all group`}>
                              {isUploading ? (
                                <>
                                  <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                                  <span className={cn("text-sm font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>Uploading...</span>
                                </>
                              ) : (
                                <>
                                  <UploadCloud className={cn("w-5 h-5 mb-2 transition-colors", isDark ? "text-zinc-500 group-hover:text-cyan-400" : "text-slate-400 group-hover:text-cyan-700")} />
                                  <span className={cn("text-sm font-medium group-hover:text-cyan-400 transition-colors", isDark ? "text-zinc-400" : "text-slate-500")}>Click to upload banner image</span>
                                </>
                              )}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={handleBannerUpload}
                                disabled={isUploading}
                              />
                            </label>

                            <div className="flex items-center gap-3">
                              <div className={cn("flex-1 h-px", isDark ? "bg-slate-800" : "bg-slate-200")}></div>
                              <span className={cn("text-[10px] font-bold tracking-wider", isDark ? "text-zinc-500" : "text-slate-500")}>OR PASTE URL</span>
                              <div className={cn("flex-1 h-px", isDark ? "bg-slate-800" : "bg-slate-200")}></div>
                            </div>

                            <input
                              type="text"
                              value={formData.imageUrl}
                              onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
                              placeholder="https://..."
                              className={cn("w-full border rounded-xl px-4 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                            />
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Action Link (Optional)</label>
                        <input
                          type="text"
                          value={formData.actionUrl}
                          onChange={(e) => setFormData({ ...formData, actionUrl: e.target.value })}
                          placeholder="e.g. /dashboard/checkout"
                          className={cn("w-full border rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className={cn("text-sm font-medium", isDark ? "text-zinc-300" : "text-slate-600")}>Status</label>
                      <label className={cn(
                        "flex items-center gap-3 cursor-pointer p-3 rounded-xl border transition-colors select-none w-full sm:w-fit",
                        isDark ? "bg-cyan-500/5 border-cyan-500/10 hover:bg-cyan-500/10" : "bg-cyan-50/50 border-cyan-200/60 hover:bg-cyan-50"
                      )}>
                        <div className="relative shrink-0">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={formData.isActive}
                            onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                          />
                          <div className={cn(
                            "w-9 h-5 rounded-full peer peer-focus:outline-none transition-all",
                            "after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all",
                            "peer-checked:after:translate-x-full peer-checked:after:border-white peer-checked:bg-cyan-500",
                            isDark ? "bg-black/50" : "bg-slate-300"
                          )}></div>
                        </div>
                        <div>
                          <span className={cn("text-xs font-semibold block", isDark ? "text-white" : "text-slate-900")}>
                            {formData.isActive ? 'Active (Visible)' : 'Inactive (Hidden)'}
                          </span>
                          <span className={cn("text-[11px] block", isDark ? "text-zinc-400" : "text-slate-500")}>
                            {formData.isActive ? 'Banner is visible on the site' : 'Banner is hidden from public view'}
                          </span>
                        </div>
                      </label>
                    </div>
                  </>
                )}

              </div>

              <div className={cn("p-4 sm:p-6 border-t flex flex-col sm:flex-row items-center justify-end gap-3 shrink-0", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <button
                  type="button"
                  onClick={closeModal}
                  className={cn("w-full sm:w-auto px-3.5 py-2 rounded-md border font-medium text-xs transition-colors", isDark ? "border-white/[0.08] bg-[#0a0a0c] text-slate-300 hover:bg-slate-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}
                  disabled={isSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto px-3.5 py-2 bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 font-semibold text-xs rounded-md shadow-sm transition-all flex items-center gap-2 disabled:opacity-50 min-w-[120px] justify-center"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4" />
                  )}
                  {editingId ? "Update" : "Save"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}
