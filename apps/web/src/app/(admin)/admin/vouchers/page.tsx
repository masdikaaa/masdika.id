"use client";

import { useUrlNumber, useUrlTab } from "@/lib/useUrlTab";
import { useState, useEffect, useMemo } from "react";
import {
  Plus,
  Trash2,
  Ticket,
  X,
  RefreshCw,
  Pencil,
  CheckCircle,
  Sparkles,
  Percent,
  Tag,
  Gift,
  Wallet,
  Layers,
  ChevronDown,
  ChevronUp,
  Zap,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { HorizontalScrollRow } from "@/components/ui/HorizontalScrollRow";
import { Pagination } from "@/components/ui/Pagination";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { AdminLoader } from "@/components/admin/AdminLoader";
import {
  VOUCHER_SERVICE_CATALOG,
  VoucherCatalogServiceDefinition,
  VoucherServiceType,
  VoucherTargetScope,
  formatVoucherScopesSummary,
  normalizeTargetScopes,
} from "@/lib/voucher-catalog";

type AdminVoucherTab = "vouchers" | "ai-vouchers" | "promos" | "claimable" | "topup-bonus";

export default function AdminVouchersPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [activeTab, setActiveTab] = useUrlTab<AdminVoucherTab>("vouchers", {
    allowed: ["vouchers", "ai-vouchers", "promos", "claimable", "topup-bonus"] as const,
  });

  const [vouchers, setVouchers] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<VoucherCatalogServiceDefinition[]>(VOUCHER_SERVICE_CATALOG);
  const [deletingVoucherId, setDeletingVoucherId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [promos, setPromos] = useState<any[]>([]);
  const [isPromoModalOpen, setIsPromoModalOpen] = useState(false);
  const [promoModalKind, setPromoModalKind] = useState<"PROMO" | "CLAIMABLE" | "TOPUP_BONUS">("PROMO");
  const [editingPromoId, setEditingPromoId] = useState<number | null>(null);
  const [deletingPromoId, setDeletingPromoId] = useState<number | null>(null);
  const [selectedPromoIds, setSelectedPromoIds] = useState<number[]>([]);
  const [isBulkPromoDeleting, setIsBulkPromoDeleting] = useState(false);

  const [newPromo, setNewPromo] = useState({
    title: "",
    description: "",
    image: "",
    link: "",
    isActive: true,
    isReward: false,
    promoType: "CLAIMABLE" as "CLAIMABLE" | "TOPUP_BONUS",
    minTopupAmount: 0,
    rewardAmount: 0,
    maxClaims: 0,
    validUntil: "",
  });

  const [currentPage, setCurrentPage] = useUrlNumber("currentPage", 1);
  const itemsPerPage = 10;

  // Voucher Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showRemoveImageModal, setShowRemoveImageModal] = useState(false);
  const [selectedVoucherIds, setSelectedVoucherIds] = useState<number[]>([]);
  const [isBulkVoucherDeleting, setIsBulkVoucherDeleting] = useState(false);
  const [showBulkVoucherDeleteModal, setShowBulkVoucherDeleteModal] = useState(false);
  const [showBulkPromoDeleteModal, setShowBulkPromoDeleteModal] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState<number | null>(null);

  const [newVoucher, setNewVoucher] = useState<{
    code: string;
    description: string;
    appliesTo: "SERVICE" | "AI_CREDIT";
    discountType: "PERCENTAGE" | "FIXED";
    discountPercent: number;
    discountAmount: number;
    minTopupAmount: number;
    maxBonusAmount: number;
    durationMode: "FIRST_MONTH" | "RECURRING";
    newUsersOnly: boolean;
    scopeMode: "ALL" | "SPECIFIC";
    targetScopes: VoucherTargetScope[];
    maxUses: number;
    validUntil: string;
  }>({
    code: "",
    description: "",
    appliesTo: "SERVICE",
    discountType: "PERCENTAGE",
    discountPercent: 10,
    discountAmount: 10000,
    minTopupAmount: 0,
    maxBonusAmount: 0,
    durationMode: "FIRST_MONTH",
    newUsersOnly: false,
    scopeMode: "ALL",
    targetScopes: [],
    maxUses: 0,
    validUntil: "",
  });

  const [expandedServices, setExpandedServices] = useState<Record<string, boolean>>({});

  const fetchPromos = async () => {
    try {
      const res = await fetch("/api/admin/promos");
      const data = await res.json();
      if (data.success) {
        setPromos(data.data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchVouchers = async () => {
    try {
      const res = await fetch("/api/admin/vouchers");
      const data = await res.json();
      if (data.success) {
        setVouchers(data.data || []);
        if (Array.isArray(data.catalog) && data.catalog.length > 0) {
          setCatalog(data.catalog);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    Promise.all([fetchVouchers(), fetchPromos()]).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSelectedPromoIds([]);
    setSelectedVoucherIds([]);
  }, [activeTab]);

  // Split promos into dedicated menus
  const promoBanners = useMemo(() => promos.filter((p) => !p.isReward), [promos]);
  const claimableRewards = useMemo(
    () => promos.filter((p) => p.isReward && p.promoType !== "TOPUP_BONUS"),
    [promos]
  );
  const topupBonuses = useMemo(
    () => promos.filter((p) => p.isReward && p.promoType === "TOPUP_BONUS"),
    [promos]
  );

  const activePromoList = useMemo(() => {
    if (activeTab === "promos") return promoBanners;
    if (activeTab === "claimable") return claimableRewards;
    if (activeTab === "topup-bonus") return topupBonuses;
    return [];
  }, [activeTab, promoBanners, claimableRewards, topupBonuses]);

  const handleToggleVoucher = async (id: number, currentStatus: boolean) => {
    try {
      const res = await fetch(`/api/admin/vouchers/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentStatus }),
      });
      if (res.ok) {
        toast.success("Voucher status updated");
        fetchVouchers();
      }
    } catch {
      toast.error("Error updating voucher");
    }
  };

  const confirmDeleteVoucher = async () => {
    if (deletingVoucherId === null) return;
    const id = deletingVoucherId;
    try {
      const res = await fetch(`/api/admin/vouchers/${id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Voucher deleted");
        fetchVouchers();
      }
    } catch {
      toast.error("Error deleting voucher");
    } finally {
      setDeletingVoucherId(null);
    }
  };

  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newVoucher.appliesTo === "SERVICE" && newVoucher.scopeMode === "SPECIFIC" && newVoucher.targetScopes.length === 0) {
      toast.error("Please select at least one target service or switch to All Services.");
      return;
    }

    const isEdit = editingVoucherId !== null;
    const toastId = toast.loading(isEdit ? "Updating voucher..." : "Creating voucher...");
    try {
      const url = isEdit ? `/api/admin/vouchers/${editingVoucherId}` : "/api/admin/vouchers";
      const method = isEdit ? "PUT" : "POST";

      const payload: any = {
        code: newVoucher.code,
        description: newVoucher.description,
        discountType: newVoucher.discountType,
        discountPercent: newVoucher.discountType === "PERCENTAGE" ? newVoucher.discountPercent : 0,
        discountAmount: newVoucher.discountType === "FIXED" ? newVoucher.discountAmount : 0,
        appliesTo: newVoucher.appliesTo,
        newUsersOnly: Boolean(newVoucher.newUsersOnly),
        ...(newVoucher.appliesTo === "AI_CREDIT"
          ? {
              minTopupAmount: Math.max(0, Number(newVoucher.minTopupAmount) || 0),
              maxBonusAmount: newVoucher.discountType === "PERCENTAGE" ? Math.max(0, Number(newVoucher.maxBonusAmount) || 0) : 0,
            }
          : {
              durationMode: newVoucher.durationMode,
              targetScopes: newVoucher.scopeMode === "SPECIFIC" ? newVoucher.targetScopes : [],
            }),
        maxUses: newVoucher.maxUses,
        validUntil: newVoucher.validUntil ? new Date(newVoucher.validUntil).toISOString() : null,
      };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(isEdit ? "Voucher updated!" : "Voucher created!", { id: toastId });
        closeVoucherModal();
        fetchVouchers();
      } else {
        toast.error(data.error || "Failed to save voucher", { id: toastId });
      }
    } catch {
      toast.error("Error saving voucher", { id: toastId });
    }
  };

  const toggleSelectAllVouchers = () => {
    if (selectedVoucherIds.length === paginatedVouchers.length && paginatedVouchers.length > 0) {
      setSelectedVoucherIds([]);
    } else {
      setSelectedVoucherIds(paginatedVouchers.map((v) => v.id));
    }
  };

  const toggleSelectVoucher = (id: number) => {
    setSelectedVoucherIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };

  const handleBulkVoucherDelete = async () => {
    if (selectedVoucherIds.length === 0) return;

    setIsBulkVoucherDeleting(true);
    try {
      await Promise.all(
        selectedVoucherIds.map((id) => fetch(`/api/admin/vouchers/${id}`, { method: "DELETE" }))
      );
      toast.success(`${selectedVoucherIds.length} vouchers deleted successfully`);
      setSelectedVoucherIds([]);
      setShowBulkVoucherDeleteModal(false);
      fetchVouchers();
    } catch {
      toast.error("Failed to delete some vouchers");
    } finally {
      setIsBulkVoucherDeleting(false);
    }
  };

  const resetVoucherForm = (appliesTo: "SERVICE" | "AI_CREDIT" = "SERVICE") => {
    setNewVoucher({
      code: "",
      description: "",
      appliesTo,
      discountType: "PERCENTAGE",
      discountPercent: 10,
      discountAmount: 10000,
      minTopupAmount: 0,
      maxBonusAmount: 0,
      durationMode: "FIRST_MONTH",
      newUsersOnly: false,
      scopeMode: "ALL",
      targetScopes: [],
      maxUses: 0,
      validUntil: "",
    });
    setExpandedServices({});
  };

  const closeVoucherModal = () => {
    setIsModalOpen(false);
    setEditingVoucherId(null);
    resetVoucherForm(activeTab === "ai-vouchers" ? "AI_CREDIT" : "SERVICE");
  };

  const handleEditVoucher = (v: any) => {
    const isAi = String(v.appliesTo || "").toUpperCase() === "AI_CREDIT";
    const parsedScopes = isAi ? [] : normalizeTargetScopes(v.targetScopes);
    const expanded: Record<string, boolean> = {};
    parsedScopes.forEach((s) => {
      if (s.plans.length > 0) expanded[s.service] = true;
    });

    setEditingVoucherId(v.id);
    setNewVoucher({
      code: v.code,
      description: v.description || "",
      appliesTo: isAi ? "AI_CREDIT" : "SERVICE",
      discountType: v.discountType === "FIXED" ? "FIXED" : "PERCENTAGE",
      discountPercent: v.discountPercent || 10,
      discountAmount: v.discountAmount || 10000,
      minTopupAmount: Number(v.aiConfig?.minTopupAmount || 0),
      maxBonusAmount: Number(v.aiConfig?.maxBonusAmount || 0),
      durationMode: v.durationMode === "FIRST_MONTH" ? "FIRST_MONTH" : "RECURRING",
      newUsersOnly: Boolean(v.newUsersOnly),
      scopeMode: parsedScopes.length > 0 ? "SPECIFIC" : "ALL",
      targetScopes: parsedScopes,
      maxUses: v.maxUses,
      validUntil: v.validUntil ? new Date(v.validUntil).toISOString().split("T")[0] : "",
    });
    setExpandedServices(expanded);
    setIsModalOpen(true);
  };

  const toggleServiceScope = (service: VoucherServiceType, customSpecs: boolean) => {
    setNewVoucher((prev) => {
      const exists = prev.targetScopes.some((s) => s.service === service);
      if (exists) {
        return {
          ...prev,
          targetScopes: prev.targetScopes.filter((s) => s.service !== service),
        };
      }
      if (!customSpecs) {
        setExpandedServices((ex) => ({ ...ex, [service]: true }));
      }
      return {
        ...prev,
        targetScopes: [...prev.targetScopes, { service, plans: [] }],
      };
    });
  };

  const togglePlanScope = (service: VoucherServiceType, planCode: string) => {
    setNewVoucher((prev) => {
      const existing = prev.targetScopes.find((s) => s.service === service);
      if (!existing) {
        return {
          ...prev,
          targetScopes: [...prev.targetScopes, { service, plans: [planCode] }],
        };
      }
      const hasPlan = existing.plans.includes(planCode);
      const nextPlans = hasPlan
        ? existing.plans.filter((p) => p !== planCode)
        : [...existing.plans, planCode];
      return {
        ...prev,
        targetScopes: prev.targetScopes.map((s) =>
          s.service === service ? { ...s, plans: nextPlans } : s
        ),
      };
    });
  };

  const clearPlansForService = (service: VoucherServiceType) => {
    setNewVoucher((prev) => ({
      ...prev,
      targetScopes: prev.targetScopes.map((s) =>
        s.service === service ? { ...s, plans: [] } : s
      ),
    }));
  };

  const openPromoModal = (kind: "PROMO" | "CLAIMABLE" | "TOPUP_BONUS") => {
    setEditingPromoId(null);
    setPromoModalKind(kind);
    setNewPromo({
      title: "",
      description: "",
      image: "",
      link: "",
      isActive: true,
      isReward: kind !== "PROMO",
      promoType: kind === "TOPUP_BONUS" ? "TOPUP_BONUS" : "CLAIMABLE",
      minTopupAmount: kind === "TOPUP_BONUS" ? 50000 : 0,
      rewardAmount: kind === "PROMO" ? 0 : 10000,
      maxClaims: 0,
      validUntil: "",
    });
    setIsPromoModalOpen(true);
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const isEdit = editingPromoId !== null;
    const toastId = toast.loading(isEdit ? "Updating item..." : "Saving item...");
    try {
      const url = isEdit ? `/api/admin/promos/${editingPromoId}` : "/api/admin/promos";
      const method = isEdit ? "PUT" : "POST";

      const isReward = promoModalKind !== "PROMO";
      const promoType = promoModalKind === "TOPUP_BONUS" ? "TOPUP_BONUS" : "CLAIMABLE";

      const payload: any = {
        ...newPromo,
        isReward,
        promoType,
        minTopupAmount: promoType === "TOPUP_BONUS" ? newPromo.minTopupAmount : 0,
        rewardAmount: isReward ? newPromo.rewardAmount : 0,
        validUntil: newPromo.validUntil ? new Date(newPromo.validUntil).toISOString() : null,
      };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(isEdit ? "Updated successfully!" : "Created successfully!", { id: toastId });
        setIsPromoModalOpen(false);
        setEditingPromoId(null);
        fetchPromos();
      } else {
        toast.error(data.error || "Failed to save", { id: toastId });
      }
    } catch {
      toast.error("Error saving item", { id: toastId });
    }
  };

  const handleEditPromo = (p: any) => {
    const kind: "PROMO" | "CLAIMABLE" | "TOPUP_BONUS" = !p.isReward
      ? "PROMO"
      : p.promoType === "TOPUP_BONUS"
      ? "TOPUP_BONUS"
      : "CLAIMABLE";

    setEditingPromoId(p.id);
    setPromoModalKind(kind);
    setNewPromo({
      title: p.title,
      description: p.description,
      image: p.image || "",
      link: p.link || "",
      isActive: p.isActive,
      isReward: Boolean(p.isReward),
      promoType: p.promoType === "TOPUP_BONUS" ? "TOPUP_BONUS" : "CLAIMABLE",
      minTopupAmount: p.minTopupAmount || 0,
      rewardAmount: p.rewardAmount || 0,
      maxClaims: p.maxClaims || 0,
      validUntil: p.validUntil ? new Date(p.validUntil).toISOString().split("T")[0] : "",
    });
    setIsPromoModalOpen(true);
  };

  const handlePromoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!file.type.startsWith("image/")) {
        toast.error("Only image files are allowed.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.error("Maximum file size is 5MB.");
        return;
      }
      const uploadData = new FormData();
      uploadData.append("file", file);
      uploadData.append("folder", "promo");

      const loadingToast = toast.loading("Uploading image...");
      try {
        const res = await fetch("/api/admin/upload", {
          method: "POST",
          body: uploadData,
        });
        const data = await res.json();
        if (data.url) {
          setNewPromo((prev) => ({ ...prev, image: data.url }));
          toast.success("Image uploaded successfully!", { id: loadingToast });
        } else {
          toast.error(data.error || "Failed to upload image.", { id: loadingToast });
        }
      } catch {
        toast.error("An error occurred.", { id: loadingToast });
      }
    }
  };

  const handleRemoveImage = async () => {
    const currentUrl = newPromo.image;
    setNewPromo({ ...newPromo, image: "" });

    if (currentUrl && currentUrl.startsWith("/uploads/")) {
      try {
        await fetch("/api/admin/upload", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: currentUrl }),
        });
      } catch (err) {
        console.error("Failed to delete image from storage", err);
      }
    }
  };

  const handleTogglePromo = async (id: number, currentStatus: boolean) => {
    const toastId = toast.loading("Updating status...");
    try {
      const res = await fetch(`/api/admin/promos/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentStatus }),
      });
      if (res.ok) {
        toast.success("Status updated!", { id: toastId });
        fetchPromos();
      } else {
        toast.error("Failed to update status", { id: toastId });
      }
    } catch {
      toast.error("An error occurred", { id: toastId });
    }
  };

  const confirmDeletePromo = async () => {
    if (deletingPromoId === null) return;
    const toastId = toast.loading("Deleting item...");
    try {
      const res = await fetch(`/api/admin/promos/${deletingPromoId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success("Deleted successfully!", { id: toastId });
        setDeletingPromoId(null);
        fetchPromos();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to delete item.", { id: toastId });
      }
    } catch {
      toast.error("An error occurred while deleting.", { id: toastId });
    }
  };

  const toggleSelectAllPromos = () => {
    if (selectedPromoIds.length === activePromoList.length && activePromoList.length > 0) {
      setSelectedPromoIds([]);
    } else {
      setSelectedPromoIds(activePromoList.map((p) => p.id));
    }
  };

  const toggleSelectPromo = (id: number) => {
    setSelectedPromoIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };

  const handleBulkPromoDelete = async () => {
    if (selectedPromoIds.length === 0) return;

    setIsBulkPromoDeleting(true);
    try {
      await Promise.all(
        selectedPromoIds.map((id) => fetch(`/api/admin/promos/${id}`, { method: "DELETE" }))
      );
      toast.success(`${selectedPromoIds.length} items deleted successfully`);
      setSelectedPromoIds([]);
      setShowBulkPromoDeleteModal(false);
      fetchPromos();
    } catch {
      toast.error("Failed to delete some items");
    } finally {
      setIsBulkPromoDeleting(false);
    }
  };

  const generateRandomCode = () => {
    const code = "PROMO-" + Math.random().toString(36).substring(2, 8).toUpperCase();
    setNewVoucher((prev) => ({ ...prev, code }));
  };

  const serviceVouchers = useMemo(
    () => vouchers.filter((v) => String(v.appliesTo || "SERVICE").toUpperCase() !== "AI_CREDIT"),
    [vouchers]
  );
  const aiVouchers = useMemo(
    () => vouchers.filter((v) => String(v.appliesTo || "").toUpperCase() === "AI_CREDIT"),
    [vouchers]
  );
  const activeVoucherList = activeTab === "ai-vouchers" ? aiVouchers : serviceVouchers;
  const totalPages = Math.ceil(activeVoucherList.length / itemsPerPage);
  const paginatedVouchers = activeVoucherList.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const tabMeta: Record<"promos" | "claimable" | "topup-bonus", {
    title: string;
    subtitle: string;
    buttonLabel: string;
    emptyText: string;
    kind: "PROMO" | "CLAIMABLE" | "TOPUP_BONUS";
  }> = {
    promos: {
      title: "Promo Banners & Announcements",
      subtitle: "Publish promotional banners, seasonal campaigns, and announcements on the customer Promo hub.",
      buttonLabel: "New Promo Banner",
      emptyText: "No promo banners found. Create one to get started!",
      kind: "PROMO",
    },
    claimable: {
      title: "Claimable Balance Rewards",
      subtitle: "Configure one-click free balance rewards that customers can claim on the Promo & Rewards page.",
      buttonLabel: "New Claimable Reward",
      emptyText: "No claimable rewards found. Create one to reward your customers!",
      kind: "CLAIMABLE",
    },
    "topup-bonus": {
      title: "Top-Up Balance Bonuses",
      subtitle: "Reward customers with automatic bonus balance when they complete a wallet top-up above the minimum threshold.",
      buttonLabel: "New Top-Up Bonus",
      emptyText: "No top-up bonuses configured yet.",
      kind: "TOPUP_BONUS",
    },
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row md:items-end justify-between gap-6 mb-6">
        <div>
          <h1 className={cn("text-xl sm:text-2xl font-bold mb-1 tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            Vouchers &amp; Rewards
          </h1>
          <p className={cn("text-sm font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>
            Manage service discount voucher codes, promotional banners, claimable rewards, and automatic top-up bonuses.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
          <div className={cn("h-10 px-3.5 rounded-xl inline-flex items-center justify-center whitespace-nowrap font-semibold text-xs border", isDark ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" : "bg-cyan-50 text-cyan-700 border-cyan-200")}>
            Total Items: {vouchers.length + promos.length}
          </div>
          <button
            onClick={() => {
              fetchVouchers();
              fetchPromos();
            }}
            className={cn("h-10 px-3.5 rounded-xl justify-center text-sm font-medium transition-all flex items-center gap-2 border", isDark ? "border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Discount Vouchers
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Ticket className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {vouchers.length}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            {vouchers.filter((v) => v.isActive).length} active service codes
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Promo Banners
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {promoBanners.length}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            {promoBanners.filter((p) => p.isActive).length} active campaigns
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Claimable Rewards
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Gift className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {claimableRewards.length}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            {claimableRewards.filter((p) => p.isActive).length} active rewards
          </div>
        </div>

        <div className={cn("relative overflow-hidden rounded-2xl border p-3.5 sm:p-5 transition-colors", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <div className="flex items-start justify-between gap-2 mb-2.5 sm:mb-3">
            <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-w-0 leading-snug", isDark ? "text-zinc-400" : "text-slate-500")}>
              Top-Up Bonuses
            </span>
            <div className={cn("w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center shrink-0", isDark ? "bg-cyan-500/15 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-600")}>
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className={cn("text-xl sm:text-2xl font-bold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
            {topupBonuses.length}
          </div>
          <div className={cn("mt-2 text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>
            {topupBonuses.filter((p) => p.isActive).length} active bonus rules
          </div>
        </div>
      </div>

      {/* Dedicated 4-Tab Bar (Horizontal swipeable without scrollbar) */}
      <div className={cn("p-2.5 sm:p-3 rounded-2xl border", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        <HorizontalScrollRow
          isDark={isDark}
          className={cn("p-1 rounded-xl border w-full sm:w-fit max-w-full", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}
          innerClassName="flex-nowrap gap-1.5"
        >
          <button
            onClick={() => setActiveTab("vouchers")}
            className={cn(
              "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap",
              activeTab === "vouchers"
                ? "bg-cyan-500 text-slate-950 shadow-sm"
                : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
            )}
          >
            <Ticket className="w-3.5 h-3.5 shrink-0" />
            <span>Discount Vouchers</span>
            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-bold", activeTab === "vouchers" ? "bg-slate-950/20 text-slate-950" : isDark ? "bg-white/10 text-zinc-400" : "bg-slate-200 text-slate-700")}>
              {serviceVouchers.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("ai-vouchers")}
            className={cn(
              "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap",
              activeTab === "ai-vouchers"
                ? "bg-cyan-500 text-slate-950 shadow-sm"
                : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
            )}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>AI Vouchers</span>
            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-bold", activeTab === "ai-vouchers" ? "bg-slate-950/20 text-slate-950" : isDark ? "bg-white/10 text-zinc-400" : "bg-slate-200 text-slate-700")}>
              {aiVouchers.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("claimable")}
            className={cn(
              "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap",
              activeTab === "claimable"
                ? "bg-cyan-500 text-slate-950 shadow-sm"
                : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
            )}
          >
            <Gift className="w-3.5 h-3.5 shrink-0" />
            <span>Claimable Rewards</span>
            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-bold", activeTab === "claimable" ? "bg-slate-950/20 text-slate-950" : isDark ? "bg-white/10 text-zinc-400" : "bg-slate-200 text-slate-700")}>
              {claimableRewards.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("topup-bonus")}
            className={cn(
              "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap",
              activeTab === "topup-bonus"
                ? "bg-cyan-500 text-slate-950 shadow-sm"
                : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
            )}
          >
            <Wallet className="w-3.5 h-3.5 shrink-0" />
            <span>Top-Up Bonuses</span>
            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-bold", activeTab === "topup-bonus" ? "bg-slate-950/20 text-slate-950" : isDark ? "bg-white/10 text-zinc-400" : "bg-slate-200 text-slate-700")}>
              {topupBonuses.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("promos")}
            className={cn(
              "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap",
              activeTab === "promos"
                ? "bg-cyan-500 text-slate-950 shadow-sm"
                : isDark ? "text-zinc-400 hover:text-white hover:bg-white/5" : "text-slate-600 hover:text-slate-900 hover:bg-white"
            )}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Promo Banners</span>
            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-bold", activeTab === "promos" ? "bg-slate-950/20 text-slate-950" : isDark ? "bg-white/10 text-zinc-400" : "bg-slate-200 text-slate-700")}>
              {promoBanners.length}
            </span>
          </button>
        </HorizontalScrollRow>
      </div>

      {loading ? (
        <AdminLoader className="min-h-[300px] py-16" />
      ) : activeTab === "vouchers" || activeTab === "ai-vouchers" ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
            <div>
              <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                {activeTab === "ai-vouchers" ? "AI Credit Bonus Vouchers" : "Service Discount Vouchers"}
              </h2>
              <p className={cn("text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
                {activeTab === "ai-vouchers"
                  ? "Create voucher codes that grant extra AI Credit Balance when customers top up their AI Gateway balance (isolated from Main Wallet & service discounts)."
                  : "Create promo discount codes for Cloud VPS (KVM) or specific plans across any Masdika Cloud service."}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
              {selectedVoucherIds.length > 0 && (
                <button
                  onClick={() => setShowBulkVoucherDeleteModal(true)}
                  disabled={isBulkVoucherDeleting}
                  className={cn("font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-colors w-full sm:w-auto disabled:opacity-50 border", isDark ? "bg-red-500/20 border-red-500/30 hover:bg-red-500/30 hover:text-red-300 text-red-400" : "bg-red-50 border-red-200 hover:bg-red-100 hover:text-red-800 text-red-700")}
                >
                  {isBulkVoucherDeleting ? <div className="w-4 h-4 border-2 border-red-500 border-t-transparent rounded-full animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Delete Selected ({selectedVoucherIds.length})
                </button>
              )}
              <button
                onClick={() => {
                  setEditingVoucherId(null);
                  resetVoucherForm(activeTab === "ai-vouchers" ? "AI_CREDIT" : "SERVICE");
                  setIsModalOpen(true);
                }}
                className="px-4 py-2 text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 w-full sm:w-auto cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {activeTab === "ai-vouchers" ? "New AI Voucher" : "New Discount Voucher"}
              </button>
            </div>
          </div>

          <div className={cn("border rounded-2xl overflow-hidden shadow-sm", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
            <div className="overflow-x-auto">
              <table className={cn("w-full text-left text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
                <thead className={cn("border-b text-xs uppercase font-semibold", isDark ? "bg-[#0a0a0c] text-slate-400 border-white/[0.08]" : "bg-slate-50 text-slate-500 border-slate-200")}>
                  <tr className="whitespace-nowrap">
                    <th className="px-3.5 py-2.5 w-10">
                      <div className="flex items-center">
                        {(() => {
                          const isChecked = paginatedVouchers.length > 0 && selectedVoucherIds.length === paginatedVouchers.length;
                          return (
                            <label className="relative flex items-center justify-center cursor-pointer group">
                              <input type="checkbox" className="sr-only" checked={isChecked} onChange={toggleSelectAllVouchers} />
                              <div className={cn("w-5 h-5 rounded-md border transition-all flex items-center justify-center group-hover:border-cyan-400", isChecked ? "bg-cyan-500 border-cyan-500" : (isDark ? "border-slate-700 bg-[#0a0a0c]" : "border-slate-300 bg-white"))}>
                                {isChecked && <CheckCircle className="w-3.5 h-3.5 text-black" strokeWidth={3} />}
                              </div>
                            </label>
                          );
                        })()}
                      </div>
                    </th>
                    <th className="px-3.5 py-2.5 font-semibold">Code</th>
                    <th className="px-3.5 py-2.5 font-semibold">{activeTab === "ai-vouchers" ? "AI Bonus" : "Discount"}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{activeTab === "ai-vouchers" ? "Min Top-Up & Cap" : "Eligible Services & Plans"}</th>
                    <th className="px-3.5 py-2.5 font-semibold">Usage Limit</th>
                    <th className="px-3.5 py-2.5 font-semibold">Valid Until</th>
                    <th className="px-3.5 py-2.5 font-semibold">Status</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={cn("divide-y whitespace-nowrap", isDark ? "divide-slate-800/80" : "divide-slate-200")}>
                  {paginatedVouchers.map((v) => {
                    const isFixed = v.discountType === "FIXED";
                    const discountText = isFixed
                      ? `Rp ${Number(v.discountAmount || 0).toLocaleString("id-ID")}`
                      : `${v.discountPercent}%`;
                    const scopeSummary = formatVoucherScopesSummary(v.targetScopes);

                    return (
                      <tr key={v.id} className={cn("transition-colors", isDark ? "hover:bg-white/5" : "hover:bg-slate-50/80", selectedVoucherIds.includes(v.id) ? (isDark ? "bg-cyan-500/10" : "bg-cyan-50") : "")}>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center">
                            {(() => {
                              const isChecked = selectedVoucherIds.includes(v.id);
                              return (
                                <label className="relative flex items-center justify-center cursor-pointer group">
                                  <input type="checkbox" className="sr-only" checked={isChecked} onChange={() => toggleSelectVoucher(v.id)} />
                                  <div className={cn("w-5 h-5 rounded-md border transition-all flex items-center justify-center group-hover:border-cyan-400", isChecked ? "bg-cyan-500 border-cyan-500" : (isDark ? "border-slate-700 bg-[#0a0a0c]" : "border-slate-300 bg-white"))}>
                                    {isChecked && <CheckCircle className="w-3.5 h-3.5 text-black" strokeWidth={3} />}
                                  </div>
                                </label>
                              );
                            })()}
                          </div>
                        </td>
                        <td className={cn("px-3.5 py-2.5 font-bold font-mono", isDark ? "text-white" : "text-slate-900")}>
                          <div className="flex items-center gap-2">
                            <span>{v.code}</span>
                            {v.newUsersOnly && (
                              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold border", isDark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-700")}>
                                New Users Only
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={cn("px-3.5 py-2.5 font-semibold", isDark ? "text-emerald-400" : "text-emerald-700")}>
                          {activeTab === "ai-vouchers" ? `+${discountText}` : discountText}
                        </td>
                        <td className="px-3.5 py-2.5 max-w-[280px]">
                          {activeTab === "ai-vouchers" ? (
                            <div className={cn("truncate text-xs font-medium", isDark ? "text-cyan-300" : "text-cyan-700")}>
                              {Number(v.aiConfig?.minTopupAmount || 0) > 0
                                ? `Min Rp ${Number(v.aiConfig.minTopupAmount).toLocaleString("id-ID")}`
                                : "Min Rp 10.000"}
                              {v.discountType === "PERCENTAGE" && Number(v.aiConfig?.maxBonusAmount || 0) > 0
                                ? ` • Cap Rp ${Number(v.aiConfig.maxBonusAmount).toLocaleString("id-ID")}`
                                : ""}
                            </div>
                          ) : (
                            <div className={cn("truncate text-xs font-medium", isDark ? "text-cyan-300" : "text-cyan-700")} title={scopeSummary}>
                              {scopeSummary}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {v.currentUses} / {v.maxUses === 0 ? "∞" : v.maxUses}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {v.validUntil ? new Date(v.validUntil).toLocaleDateString() : "Never expires"}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {v.maxUses > 0 && v.currentUses >= v.maxUses ? (
                            <span className={cn("px-3 py-1 rounded-full text-xs font-semibold bg-zinc-500/20 cursor-not-allowed", isDark ? "text-zinc-400" : "text-slate-500")}>
                              Fully Claimed
                            </span>
                          ) : (
                            <button
                              onClick={() => handleToggleVoucher(v.id, v.isActive)}
                              className={cn(
                                "px-3 py-1 rounded-full text-xs font-semibold transition-colors",
                                v.isActive ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"
                              )}
                            >
                              {v.isActive ? "Active" : "Disabled"}
                            </button>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => handleEditVoucher(v)} className={cn("p-2 rounded-lg transition-colors border", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-white" : "bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-900")}>
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => setDeletingVoucherId(v.id)} className="p-2 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white rounded-lg transition-colors">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {vouchers.length === 0 && (
                    <tr>
                      <td colSpan={8} className={cn("px-6 py-12 text-center", isDark ? "text-zinc-500" : "text-slate-500")}>
                        No service discount vouchers found. Create one to get started!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className={cn("p-4 border-t", isDark ? "bg-[#0c0c0e] border-white/[0.08]" : "bg-white border-slate-200")}>
                <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Shared dedicated table for Promos / Claimable Rewards / Top-Up Bonuses */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
            <div>
              <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                {tabMeta[activeTab].title}
              </h2>
              <p className={cn("text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
                {tabMeta[activeTab].subtitle}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
              {selectedPromoIds.length > 0 && (
                <button
                  onClick={() => setShowBulkPromoDeleteModal(true)}
                  disabled={isBulkPromoDeleting}
                  className={cn("font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-colors w-full sm:w-auto disabled:opacity-50 border", isDark ? "bg-red-500/20 border-red-500/30 hover:bg-red-500/30 hover:text-red-300 text-red-400" : "bg-red-50 border-red-200 hover:bg-red-100 hover:text-red-800 text-red-700")}
                >
                  {isBulkPromoDeleting ? <div className="w-4 h-4 border-2 border-red-500 border-t-transparent rounded-full animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Delete Selected ({selectedPromoIds.length})
                </button>
              )}
              <button
                onClick={() => openPromoModal(tabMeta[activeTab].kind)}
                className="px-4 py-2 text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 w-full sm:w-auto cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {tabMeta[activeTab].buttonLabel}
              </button>
            </div>
          </div>

          <div className={cn("border rounded-2xl overflow-hidden shadow-sm", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
            <div className="overflow-x-auto">
              <table className={cn("w-full text-left text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>
                <thead className={cn("border-b text-xs uppercase font-semibold", isDark ? "bg-[#0a0a0c] text-slate-400 border-white/[0.08]" : "bg-slate-50 text-slate-500 border-slate-200")}>
                  <tr className="whitespace-nowrap">
                    <th className="px-3.5 py-2.5 w-10">
                      <div className="flex items-center">
                        {(() => {
                          const isChecked = activePromoList.length > 0 && selectedPromoIds.length === activePromoList.length;
                          return (
                            <label className="relative flex items-center justify-center cursor-pointer group">
                              <input type="checkbox" className="sr-only" checked={isChecked} onChange={toggleSelectAllPromos} />
                              <div className={cn("w-5 h-5 rounded-md border transition-all flex items-center justify-center group-hover:border-cyan-400", isChecked ? "bg-cyan-500 border-cyan-500" : (isDark ? "border-slate-700 bg-[#0a0a0c]" : "border-slate-300 bg-white"))}>
                                {isChecked && <CheckCircle className="w-3.5 h-3.5 text-black" strokeWidth={3} />}
                              </div>
                            </label>
                          );
                        })()}
                      </div>
                    </th>
                    <th className="px-3.5 py-2.5 font-semibold">Image</th>
                    <th className="px-3.5 py-2.5 font-semibold">Title</th>
                    {activeTab === "topup-bonus" && <th className="px-3.5 py-2.5 font-semibold">Min Top-Up</th>}
                    {activeTab !== "promos" && <th className="px-3.5 py-2.5 font-semibold">Balance Reward</th>}
                    {activeTab !== "promos" && <th className="px-3.5 py-2.5 font-semibold">Claims</th>}
                    {activeTab === "promos" && <th className="px-3.5 py-2.5 font-semibold">Link</th>}
                    <th className="px-3.5 py-2.5 font-semibold">Status</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={cn("divide-y whitespace-nowrap", isDark ? "divide-slate-800/80" : "divide-slate-200")}>
                  {activePromoList.map((p) => (
                    <tr key={p.id} className={cn("transition-colors", isDark ? "hover:bg-white/5" : "hover:bg-slate-50/80", selectedPromoIds.includes(p.id) ? (isDark ? "bg-cyan-500/10" : "bg-cyan-50") : "")}>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center">
                          {(() => {
                            const isChecked = selectedPromoIds.includes(p.id);
                            return (
                              <label className="relative flex items-center justify-center cursor-pointer group">
                                <input type="checkbox" className="sr-only" checked={isChecked} onChange={() => toggleSelectPromo(p.id)} />
                                <div className={cn("w-5 h-5 rounded-md border transition-all flex items-center justify-center group-hover:border-cyan-400", isChecked ? "bg-cyan-500 border-cyan-500" : (isDark ? "border-slate-700 bg-[#0a0a0c]" : "border-slate-300 bg-white"))}>
                                  {isChecked && <CheckCircle className="w-3.5 h-3.5 text-black" strokeWidth={3} />}
                                </div>
                              </label>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        {p.image ? (
                          <img referrerPolicy="no-referrer" src={p.image} alt={p.title} className={cn("w-12 h-12 object-cover rounded-lg border", isDark ? "border-white/[0.08]" : "border-slate-200")} loading="lazy" decoding="async" />
                        ) : (
                          <div className={cn("w-12 h-12 rounded-lg border flex items-center justify-center text-xs", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                            No img
                          </div>
                        )}
                      </td>
                      <td className={cn("px-3.5 py-2.5 font-bold max-w-[260px]", isDark ? "text-white" : "text-slate-900")}>
                        <div className="truncate">{p.title}</div>
                        <div className={cn("text-xs font-normal truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                          {p.description}
                        </div>
                      </td>
                      {activeTab === "topup-bonus" && (
                        <td className={cn("px-3.5 py-2.5 font-mono font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                          Rp {(p.minTopupAmount || 0).toLocaleString("id-ID")}
                        </td>
                      )}
                      {activeTab !== "promos" && (
                        <td className={cn("px-3.5 py-2.5 font-mono font-bold", isDark ? "text-emerald-400" : "text-emerald-700")}>
                          +Rp {(p.rewardAmount || 0).toLocaleString("id-ID")}
                        </td>
                      )}
                      {activeTab !== "promos" && (
                        <td className="px-3.5 py-2.5">
                          <span className={cn(isDark ? "text-zinc-300" : "text-slate-600")}>
                            {p.currentClaims} / {p.maxClaims === 0 ? "∞" : p.maxClaims}
                          </span>
                        </td>
                      )}
                      {activeTab === "promos" && (
                        <td className="px-3.5 py-2.5 truncate max-w-[160px]">
                          {p.link ? (
                            <a href={p.link} target="_blank" rel="noopener noreferrer" className={cn("hover:underline", isDark ? "text-cyan-400" : "text-cyan-700")}>
                              {p.link}
                            </a>
                          ) : (
                            "-"
                          )}
                        </td>
                      )}
                      <td className="px-3.5 py-2.5">
                        {p.isReward && p.maxClaims > 0 && p.currentClaims >= p.maxClaims ? (
                          <span className={cn("px-3 py-1 rounded-full text-xs font-semibold bg-zinc-500/20 cursor-not-allowed", isDark ? "text-zinc-400" : "text-slate-500")}>
                            Fully Claimed
                          </span>
                        ) : (
                          <button
                            onClick={() => handleTogglePromo(p.id, p.isActive)}
                            className={cn(
                              "px-3 py-1 rounded-full text-xs font-semibold transition-colors",
                              p.isActive ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"
                            )}
                          >
                            {p.isActive ? "Active" : "Disabled"}
                          </button>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button onClick={() => handleEditPromo(p)} className={cn("p-2 rounded-lg transition-colors border", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-white" : "bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-900")}>
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => setDeletingPromoId(p.id)} className="p-2 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white rounded-lg transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {activePromoList.length === 0 && (
                    <tr>
                      <td colSpan={8} className={cn("px-6 py-12 text-center", isDark ? "text-zinc-500" : "text-slate-500")}>
                        {tabMeta[activeTab].emptyText}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Service Discount Voucher Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className={cn("border rounded-2xl w-full max-w-2xl overflow-hidden my-8 shadow-2xl", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}>
            <div className={cn("flex justify-between items-center p-6 border-b", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <div>
                <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                  {editingVoucherId
                    ? newVoucher.appliesTo === "AI_CREDIT"
                      ? "Edit AI Credit Voucher"
                      : "Edit Service Discount Voucher"
                    : newVoucher.appliesTo === "AI_CREDIT"
                      ? "Create AI Credit Voucher"
                      : "Create Service Discount Voucher"}
                </h2>
                <p className={cn("text-xs mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                  {newVoucher.appliesTo === "AI_CREDIT"
                    ? "Grant bonus AI Credit Balance when customers top up AI Gateway. Cannot be used on Main Wallet or cloud services."
                    : "Apply percentage or fixed Rupiah discounts on Cloud VPS (KVM) or specific service plans."}
                </p>
              </div>
              <button onClick={closeVoucherModal} className={cn("transition-colors", isDark ? "text-zinc-400 hover:text-white" : "text-slate-500 hover:text-slate-900")}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveVoucher} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                    Voucher Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={newVoucher.code}
                      onChange={(e) => setNewVoucher({ ...newVoucher, code: e.target.value.toUpperCase() })}
                      className={cn("flex-1 border rounded-xl px-3.5 py-2 uppercase focus:outline-none focus:border-cyan-500 transition-all font-mono", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                      placeholder="e.g. KVM1212"
                    />
                    <button type="button" onClick={generateRandomCode} title="Generate Random Code" className={cn("p-2.5 rounded-md border transition-colors", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-300 hover:bg-white/5" : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100")}>
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                    Valid Until (Optional)
                  </label>
                  <input
                    type="date"
                    value={newVoucher.validUntil}
                    onChange={(e) => setNewVoucher({ ...newVoucher, validUntil: e.target.value })}
                    className={cn("block w-full min-w-0 max-w-full box-border border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all [appearance:none] [-webkit-appearance:none] [&::-webkit-date-and-time-value]:text-left", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white [color-scheme:dark]" : "bg-slate-50 border-slate-200 text-slate-900 [color-scheme:light]")}
                  />
                </div>
              </div>

              <div>
                <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                  Short Description (Optional)
                </label>
                <input
                  type="text"
                  value={newVoucher.description}
                  onChange={(e) => setNewVoucher({ ...newVoucher, description: e.target.value })}
                  className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                  placeholder="Short promotional note for this voucher..."
                />
              </div>

              {/* Discount Type & Value */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                    {newVoucher.appliesTo === "AI_CREDIT" ? "Bonus Type" : "Discount Type"}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNewVoucher({ ...newVoucher, discountType: "PERCENTAGE" })}
                      className={cn(
                        "py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                        newVoucher.discountType === "PERCENTAGE"
                          ? "bg-cyan-500/15 border-cyan-500 text-cyan-400"
                          : isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600"
                      )}
                    >
                      Percent (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewVoucher({ ...newVoucher, discountType: "FIXED" })}
                      className={cn(
                        "py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                        newVoucher.discountType === "FIXED"
                          ? "bg-cyan-500/15 border-cyan-500 text-cyan-400"
                          : isDark ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400" : "bg-slate-50 border-slate-200 text-slate-600"
                      )}
                    >
                      Fixed (Rp)
                    </button>
                  </div>
                </div>

                <div>
                  <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                    {newVoucher.discountType === "PERCENTAGE"
                      ? newVoucher.appliesTo === "AI_CREDIT"
                        ? "Bonus (%)"
                        : "Discount (%)"
                      : newVoucher.appliesTo === "AI_CREDIT"
                        ? "Bonus Amount (Rp)"
                        : "Discount Amount (Rp/mo)"}
                  </label>
                  {newVoucher.discountType === "PERCENTAGE" ? (
                    <input
                      type="number"
                      required
                      min="1"
                      max={newVoucher.appliesTo === "AI_CREDIT" ? 500 : 100}
                      value={newVoucher.discountPercent}
                      onChange={(e) => setNewVoucher({ ...newVoucher, discountPercent: parseInt(e.target.value) || 0 })}
                      className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                    />
                  ) : (
                    <input
                      type="number"
                      required
                      min="1"
                      value={newVoucher.discountAmount}
                      onChange={(e) => setNewVoucher({ ...newVoucher, discountAmount: parseInt(e.target.value) || 0 })}
                      className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                    />
                  )}
                </div>

                <div>
                  <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                    Max Uses (0=unlimited)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={newVoucher.maxUses}
                    onChange={(e) => setNewVoucher({ ...newVoucher, maxUses: parseInt(e.target.value) || 0 })}
                    className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                  />
                </div>
              </div>

              {/* New Registrations Only & 1x Per User Guard (applies to both AI & Discount Vouchers) */}
              <div className={cn("rounded-xl border p-3.5 flex items-center justify-between gap-4", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div>
                  <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                    New Registrations Only (1x Use Per User)
                  </div>
                  <div className={cn("text-[11px] mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                    When enabled, only newly registered accounts with no prior paid invoices or voucher claims can redeem this voucher. All vouchers are strictly limited to 1 claim per user.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={newVoucher.newUsersOnly}
                  onClick={() => setNewVoucher({ ...newVoucher, newUsersOnly: !newVoucher.newUsersOnly })}
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                    newVoucher.newUsersOnly ? "bg-cyan-500" : isDark ? "bg-zinc-700" : "bg-slate-300"
                  )}
                >
                  <span
                    className={cn(
                      "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition",
                      newVoucher.newUsersOnly ? "translate-x-5" : "translate-x-0"
                    )}
                  />
                </button>
              </div>

              {newVoucher.appliesTo === "AI_CREDIT" ? (
                <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-4", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                  <div>
                    <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                      Min AI Top-Up (Rp, 0=min Rp 10.000)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={newVoucher.minTopupAmount}
                      onChange={(e) => setNewVoucher({ ...newVoucher, minTopupAmount: parseInt(e.target.value) || 0 })}
                      className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                    />
                  </div>
                  {newVoucher.discountType === "PERCENTAGE" && (
                    <div>
                      <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                        Max Bonus Cap (Rp, 0=unlimited)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={newVoucher.maxBonusAmount}
                        onChange={(e) => setNewVoucher({ ...newVoucher, maxBonusAmount: parseInt(e.target.value) || 0 })}
                        className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                      />
                    </div>
                  )}
                </div>
              ) : (
              <>
              {/* Billing Duration Mode */}
              <div>
                <label className={cn("block text-sm font-medium mb-1.5", isDark ? "text-zinc-300" : "text-slate-600")}>
                  Discount Duration
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewVoucher({ ...newVoucher, durationMode: "FIRST_MONTH" })}
                    className={cn(
                      "p-3 rounded-xl border text-left transition-all cursor-pointer",
                      newVoucher.durationMode === "FIRST_MONTH"
                        ? "bg-cyan-500/15 border-cyan-500 text-cyan-400"
                        : isDark
                        ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-zinc-200"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <div className="text-xs font-bold">First Month Only (1 Month)</div>
                    <div className={cn("text-[11px] mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                      Discounted for the first 30 days; returns to normal price from month 2+.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewVoucher({ ...newVoucher, durationMode: "RECURRING" })}
                    className={cn(
                      "p-3 rounded-xl border text-left transition-all cursor-pointer",
                      newVoucher.durationMode === "RECURRING"
                        ? "bg-cyan-500/15 border-cyan-500 text-cyan-400"
                        : isDark
                        ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-400 hover:text-zinc-200"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <div className="text-xs font-bold">Recurring (Forever)</div>
                    <div className={cn("text-[11px] mt-0.5", isDark ? "text-zinc-400" : "text-slate-500")}>
                      Discount applies to every monthly renewal &amp; ongoing PAYG cycle.
                    </div>
                  </button>
                </div>
              </div>

              {/* Service & Plan Target Scope Selector */}
              <div className={cn("border-t pt-4 space-y-3", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className={cn("text-sm font-semibold flex items-center gap-1.5", isDark ? "text-white" : "text-slate-900")}>
                      <Layers className="w-4 h-4 text-cyan-400" />
                      Eligible Services &amp; Plans
                    </label>
                    <p className={cn("text-xs", isDark ? "text-zinc-400" : "text-slate-500")}>
                      Restrict this voucher to Cloud VPS (KVM custom specs) or specific fixed plans.
                    </p>
                  </div>
                  <div className={cn("inline-flex p-1 rounded-xl border", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-100 border-slate-200")}>
                    <button
                      type="button"
                      onClick={() => setNewVoucher({ ...newVoucher, scopeMode: "ALL", targetScopes: [] })}
                      className={cn(
                        "px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                        newVoucher.scopeMode === "ALL"
                          ? "bg-cyan-500 text-slate-950"
                          : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600"
                      )}
                    >
                      All Services
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewVoucher({ ...newVoucher, scopeMode: "SPECIFIC" })}
                      className={cn(
                        "px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                        newVoucher.scopeMode === "SPECIFIC"
                          ? "bg-cyan-500 text-slate-950"
                          : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600"
                      )}
                    >
                      Specific Services / Plans
                    </button>
                  </div>
                </div>

                {newVoucher.scopeMode === "SPECIFIC" && (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {catalog.map((svcDef) => {
                      const scope = newVoucher.targetScopes.find((s) => s.service === svcDef.service);
                      const isSelected = Boolean(scope);
                      const isExpanded = Boolean(expandedServices[svcDef.service]);

                      return (
                        <div
                          key={svcDef.service}
                          className={cn(
                            "rounded-xl border p-3 transition-all",
                            isSelected
                              ? isDark
                                ? "border-cyan-500/40 bg-cyan-500/5"
                                : "border-cyan-400 bg-cyan-50/50"
                              : isDark
                              ? "border-white/[0.08] bg-[#0a0a0c]"
                              : "border-slate-200 bg-slate-50"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={isSelected}
                                onChange={() => toggleServiceScope(svcDef.service, svcDef.customSpecs)}
                              />
                              <div
                                className={cn(
                                  "w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all",
                                  isSelected
                                    ? "bg-cyan-500 border-cyan-500"
                                    : isDark ? "border-slate-600 bg-[#0a0a0c]" : "border-slate-300 bg-white"
                                )}
                              >
                                {isSelected && <CheckCircle className="w-3 h-3 text-slate-950" strokeWidth={3} />}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                                    {svcDef.label}
                                  </span>
                                  {svcDef.customSpecs ? (
                                    <span className={cn("text-[10px] px-2 py-0.5 rounded-full font-semibold border", isDark ? "bg-amber-500/10 text-amber-300 border-amber-500/20" : "bg-amber-50 text-amber-700 border-amber-200")}>
                                      Custom Specs (No Plan Filter)
                                    </span>
                                  ) : isSelected ? (
                                    <span className={cn("text-[10px] px-2 py-0.5 rounded-full font-semibold border", isDark ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/20" : "bg-cyan-100 text-cyan-800 border-cyan-200")}>
                                      {scope!.plans.length === 0 ? "All Plans" : `${scope!.plans.length} plan(s) selected`}
                                    </span>
                                  ) : null}
                                </div>
                                <p className={cn("text-[11px] truncate", isDark ? "text-zinc-500" : "text-slate-500")}>
                                  {svcDef.description}
                                </p>
                              </div>
                            </label>

                            {!svcDef.customSpecs && svcDef.plans.length > 0 && isSelected && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedServices((prev) => ({
                                    ...prev,
                                    [svcDef.service]: !prev[svcDef.service],
                                  }))
                                }
                                className={cn("p-1.5 rounded-lg border text-xs flex items-center gap-1 cursor-pointer", isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-white")}
                              >
                                <span className="text-[11px] font-medium">Plans</span>
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                            )}
                          </div>

                          {!svcDef.customSpecs && isSelected && isExpanded && svcDef.plans.length > 0 && (
                            <div className={cn("mt-2.5 pt-2.5 border-t space-y-2", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                              <div className="flex items-center justify-between text-[11px]">
                                <span className={isDark ? "text-zinc-400" : "text-slate-600"}>
                                  Select specific plans (leave all unchecked to allow every plan in {svcDef.label}):
                                </span>
                                {scope!.plans.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => clearPlansForService(svcDef.service)}
                                    className="text-cyan-400 hover:underline font-semibold cursor-pointer"
                                  >
                                    Reset to All Plans
                                  </button>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {svcDef.plans.map((pl) => {
                                  const checked = scope!.plans.includes(pl.code);
                                  return (
                                    <button
                                      key={pl.code}
                                      type="button"
                                      onClick={() => togglePlanScope(svcDef.service, pl.code)}
                                      className={cn(
                                        "px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer",
                                        checked
                                          ? "bg-cyan-500 text-slate-950 border-cyan-500"
                                          : isDark
                                          ? "bg-[#0c0c0e] border-white/[0.08] text-zinc-300 hover:border-cyan-500/40"
                                          : "bg-white border-slate-200 text-slate-700 hover:border-cyan-500"
                                      )}
                                      title={pl.sublabel}
                                    >
                                      {pl.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              </>
              )}

              <div className="pt-2">
                <button type="submit" className="w-full font-bold py-3 rounded-md transition-all bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-sm cursor-pointer">
                  {editingVoucherId
                    ? newVoucher.appliesTo === "AI_CREDIT"
                      ? "Update AI Voucher"
                      : "Update Service Voucher"
                    : newVoucher.appliesTo === "AI_CREDIT"
                      ? "Create AI Voucher"
                      : "Create Service Voucher"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tailored Modal for Promo Banner / Claimable Reward / Top-Up Bonus */}
      {isPromoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className={cn("border rounded-2xl w-full max-w-md overflow-hidden my-8 shadow-2xl", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white" : "bg-white border-slate-200 text-slate-900")}>
            <div className={cn("flex justify-between items-center p-6 border-b", isDark ? "border-white/[0.08]" : "border-slate-200")}>
              <h2 className={cn("text-sm sm:text-base font-bold", isDark ? "text-white" : "text-slate-900")}>
                {editingPromoId
                  ? promoModalKind === "TOPUP_BONUS"
                    ? "Edit Top-Up Bonus"
                    : promoModalKind === "CLAIMABLE"
                    ? "Edit Claimable Reward"
                    : "Edit Promo Banner"
                  : promoModalKind === "TOPUP_BONUS"
                  ? "Create Top-Up Bonus"
                  : promoModalKind === "CLAIMABLE"
                  ? "Create Claimable Reward"
                  : "Create Promo Banner"}
              </h2>
              <button onClick={() => setIsPromoModalOpen(false)} className={cn("transition-colors", isDark ? "text-zinc-400 hover:text-white" : "text-slate-500 hover:text-slate-900")}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePromo} className="p-6 space-y-4">
              <div>
                <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Title</label>
                <input
                  type="text"
                  required
                  value={newPromo.title}
                  onChange={(e) => setNewPromo({ ...newPromo, title: e.target.value })}
                  className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                  placeholder={promoModalKind === "TOPUP_BONUS" ? "e.g. Top-Up Rp 50.000 Bonus" : "e.g. Year-End Balance Gift"}
                />
              </div>

              <div>
                <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Short Description</label>
                <textarea
                  required
                  rows={2}
                  value={newPromo.description}
                  onChange={(e) => setNewPromo({ ...newPromo, description: e.target.value })}
                  className={cn("w-full border rounded-xl px-3.5 py-2 resize-none focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                  placeholder="Short promotional description..."
                />
              </div>

              <div>
                <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Image (Optional)</label>
                {newPromo.image ? (
                  <div className={cn("relative w-full h-32 rounded-xl overflow-hidden border", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                    <img referrerPolicy="no-referrer" src={newPromo.image} alt="Promo" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    <button type="button" onClick={() => setShowRemoveImageModal(true)} className="absolute top-2 right-2 p-1.5 bg-black/60 hover:bg-rose-500 rounded-lg transition-colors text-white">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <label className={cn("flex flex-col items-center justify-center w-full h-24 border-2 border-dashed hover:border-cyan-500/50 rounded-xl cursor-pointer transition-colors group", isDark ? "border-white/[0.08] bg-[#0a0a0c]" : "border-slate-200 bg-slate-50")}>
                    <span className={cn("text-sm font-medium group-hover:text-cyan-400", isDark ? "text-zinc-400" : "text-slate-500")}>Click to upload image</span>
                    <span className={cn("text-[10px] mt-1", isDark ? "text-zinc-500" : "text-slate-500")}>Recommended: Ratio 2:1 (Max 5MB)</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handlePromoUpload} />
                  </label>
                )}
              </div>

              <div>
                <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Target URL (Optional)</label>
                <input
                  type="url"
                  value={newPromo.link}
                  onChange={(e) => setNewPromo({ ...newPromo, link: e.target.value })}
                  className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400")}
                  placeholder="https://..."
                />
              </div>

              {promoModalKind !== "PROMO" && (
                <div className={cn("border-t pt-4 space-y-4", isDark ? "border-white/[0.08]" : "border-slate-200")}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {promoModalKind === "TOPUP_BONUS" && (
                      <div className="sm:col-span-2">
                        <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Minimum Top-Up (Rp)</label>
                        <input
                          type="number"
                          min="1"
                          required
                          placeholder="e.g. 50000"
                          value={newPromo.minTopupAmount}
                          onChange={(e) => setNewPromo({ ...newPromo, minTopupAmount: parseInt(e.target.value) || 0 })}
                          className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                        />
                        <p className={cn("text-[11px] mt-1", isDark ? "text-zinc-400" : "text-slate-500")}>
                          Automatically credited once per user when a paid top-up reaches this net amount.
                        </p>
                      </div>
                    )}
                    <div>
                      <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>
                        {promoModalKind === "TOPUP_BONUS" ? "Bonus Balance (Rp)" : "Reward Amount (Rp Balance)"}
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={newPromo.rewardAmount}
                        onChange={(e) => setNewPromo({ ...newPromo, rewardAmount: parseInt(e.target.value) || 0 })}
                        className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                      />
                    </div>
                    <div>
                      <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Max Claims (0=unlimited)</label>
                      <input
                        type="number"
                        min="0"
                        value={newPromo.maxClaims}
                        onChange={(e) => setNewPromo({ ...newPromo, maxClaims: parseInt(e.target.value) || 0 })}
                        className={cn("w-full border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white" : "bg-slate-50 border-slate-200 text-slate-900")}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={cn("block text-sm font-medium mb-1", isDark ? "text-zinc-300" : "text-slate-600")}>Valid Until (Optional)</label>
                      <input
                        type="date"
                        value={newPromo.validUntil}
                        onChange={(e) => setNewPromo({ ...newPromo, validUntil: e.target.value })}
                        className={cn("block w-full min-w-0 max-w-full box-border border rounded-xl px-3.5 py-2 focus:outline-none focus:border-cyan-500 transition-all [appearance:none] [-webkit-appearance:none] [&::-webkit-date-and-time-value]:text-left", isDark ? "bg-[#0a0a0c] border-white/[0.08] text-white [color-scheme:dark]" : "bg-slate-50 border-slate-200 text-slate-900 [color-scheme:light]")}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4">
                <button type="submit" className="w-full font-bold py-3 rounded-md transition-all bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-sm cursor-pointer">
                  {editingPromoId ? "Save Changes" : "Create Item"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Modals */}
      <ConfirmModal
        isOpen={deletingVoucherId !== null}
        onClose={() => setDeletingVoucherId(null)}
        onConfirm={confirmDeleteVoucher}
        title="Delete Voucher"
        description="Are you sure you want to delete this voucher? This action cannot be undone."
        confirmText="Delete"
        variant="danger"
      />

      <ConfirmModal
        isOpen={deletingPromoId !== null}
        onClose={() => setDeletingPromoId(null)}
        onConfirm={confirmDeletePromo}
        title="Delete Item"
        description="Are you sure you want to delete this item? This action cannot be undone."
        confirmText="Delete"
        variant="danger"
      />

      <ConfirmModal
        isOpen={showBulkVoucherDeleteModal}
        onClose={() => setShowBulkVoucherDeleteModal(false)}
        onConfirm={handleBulkVoucherDelete}
        title={`Delete ${selectedVoucherIds.length} Vouchers?`}
        description={`Are you sure you want to delete ${selectedVoucherIds.length} selected vouchers? This action cannot be undone.`}
        confirmText={`Delete (${selectedVoucherIds.length})`}
        variant="danger"
        isLoading={isBulkVoucherDeleting}
      />

      <ConfirmModal
        isOpen={showBulkPromoDeleteModal}
        onClose={() => setShowBulkPromoDeleteModal(false)}
        onConfirm={handleBulkPromoDelete}
        title={`Delete ${selectedPromoIds.length} Items?`}
        description={`Are you sure you want to delete ${selectedPromoIds.length} selected items? This action cannot be undone.`}
        confirmText={`Delete (${selectedPromoIds.length})`}
        variant="danger"
        isLoading={isBulkPromoDeleting}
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
    </div>
  );
}
