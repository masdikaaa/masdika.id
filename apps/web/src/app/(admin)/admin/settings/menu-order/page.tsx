"use client";
import { cn } from "@/lib/utils";

import { useState, useEffect } from "react";
import { Reorder } from "framer-motion";
import { GripVertical, Calendar, Briefcase, Users, FileText, BookOpen, Save, RotateCcw, UploadCloud, Code, Compass, User, Server, LayoutDashboard, Star, Database, Cloud, Box , RefreshCw , Settings, Terminal, CodeXml, Rocket, Boxes, Sparkles, AppWindow, Mail, HardDrive, Smartphone } from "lucide-react";
import { SiKubernetes } from "react-icons/si";
import { useTheme } from "@/components/ThemeProvider";
import { toast } from "sonner";

const MENU_META: Record<string, { label: string; description: string; icon: React.ElementType; color: string; bg: string }> = {
  events:    { label: "Events & Webinars",  description: "Join the latest tech events and learn from the experts.",       icon: Calendar,  color: "text-cyan-400", bg: "bg-cyan-500/10" },
  vacancies: { label: "Job Vacancies",       description: "Discover the best career opportunities in the tech industry.", icon: Briefcase, color: "text-cyan-400",   bg: "bg-cyan-500/10"   },
  community: { label: "Community",           description: "Connect and discuss with other developers in the community.",   icon: Users,     color: "text-cyan-400", bg: "bg-cyan-500/10" },
  blog:      { label: "Blog & Articles",     description: "Read our latest technical insights and tutorials.",            icon: FileText,  color: "text-cyan-400", bg: "bg-cyan-500/10" },
  series:    { label: "Series",              description: "Structured learning paths covering networking, cloud, DevOps.", icon: BookOpen,  color: "text-cyan-400",   bg: "bg-cyan-500/10"   },
  "ai-gateway": { label: "AI Gateway", description: "Unified multi-model AI API gateway with 70+ AI models & Rupiah Pay-As-You-Go.", icon: Sparkles, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  upload:    { label: "File CDN",       description: "Securely upload temporary files up to 100MB.",                 icon: UploadCloud, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  "object-storage": { label: "Object Storage", description: "S3-compatible buckets with IAM keys and presigned URLs.", icon: HardDrive, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  vps:       { label: "Cloud VPS",           description: "High-performance virtual private servers.",                    icon: Terminal,     color: "text-cyan-400", bg: "bg-cyan-500/10" },
  "app-catalog": { label: "App Catalog",     description: "1-Click automated deployment for Docker & AI stacks.",          icon: Rocket,    color: "text-cyan-400", bg: "bg-cyan-500/10" },
  "managed-db":  { label: "Managed DB",      description: "High-performance managed MySQL, MariaDB, PostgreSQL & MongoDB.", icon: Database,  color: "text-cyan-400", bg: "bg-cyan-500/10" },
  "app-platform": { label: "App Platform",   description: "Git-to-Container PaaS with BuildKit, CI/CD webhooks & live Linux PTY.", icon: AppWindow, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  "managed-apps": { label: "Managed Apps",   description: "Deploy Hermes Agent, 9Router, n8n, OpenCode, OpenClaw & OmniRoute on Kubernetes.", icon: Boxes, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  email:         { label: "Email & SMTP",   description: "Enterprise mailboxes, 2048-bit DKIM rotation, DMARC wizard & high deliverability relay.", icon: Mail, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  "whatsapp-otp": { label: "WhatsApp OTP",  description: "Multi-session WhatsApp OTP gateway with branded cards, anti-ban jitter & REST API.", icon: Smartphone, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  about:     { label: "About",               description: "Learn more about who we are and what we do.",                  icon: User,      color: "text-cyan-400", bg: "bg-cyan-500/10" },
  services:  { label: "Services",            description: "Professional services tailored for your needs.",               icon: Server,    color: "text-cyan-400", bg: "bg-cyan-500/10" },
  portfolio: { label: "Portfolio",           description: "A showcase of our past projects and achievements.",            icon: LayoutDashboard, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  skills:    { label: "Skills",              description: "Our technical capabilities and core competencies.",            icon: Compass,      color: "text-cyan-400", bg: "bg-cyan-500/10" },
};

const DEFAULT_ORDER  = ['events', 'vacancies', 'community', 'blog', 'series'];
const DEFAULT_BADGES = { events: 'New', vacancies: 'New', series: 'New' } as Record<string, string | false>;

const DEFAULT_DEV_ORDER  = ['ai-gateway', 'object-storage', 'upload', 'vps', 'app-catalog', 'managed-db', 'app-platform', 'managed-apps', 'email', 'whatsapp-otp'];
const DEFAULT_DEV_BADGES = { 'ai-gateway': 'New', 'object-storage': 'New', upload: 'New', vps: 'Premium', 'app-catalog': '1-Click', 'managed-db': 'New', 'app-platform': 'New', 'managed-apps': 'New', email: 'New', 'whatsapp-otp': 'New' } as Record<string, string | false>;

const DEFAULT_COMPANY_ORDER  = ['about', 'services', 'portfolio', 'skills'];
const DEFAULT_COMPANY_BADGES = {} as Record<string, string | false>;

export default function MenuOrderPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [order,   setOrder]   = useState<string[]>(DEFAULT_ORDER);
  const [badges,  setBadges]  = useState<Record<string, string | false>>(DEFAULT_BADGES);
  
  const [devOrder, setDevOrder] = useState<string[]>(DEFAULT_DEV_ORDER);
  const [devBadges, setDevBadges] = useState<Record<string, string | false>>(DEFAULT_DEV_BADGES);

  const [companyOrder, setCompanyOrder] = useState<string[]>(DEFAULT_COMPANY_ORDER);
  const [companyBadges, setCompanyBadges] = useState<Record<string, string | false>>(DEFAULT_COMPANY_BADGES);

  const [saving,  setSaving]  = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/settings/menu-order')
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data.order)) {
          const validOrder = data.order.filter((k: string) => DEFAULT_ORDER.includes(k));
          const missing = DEFAULT_ORDER.filter(k => !validOrder.includes(k));
          setOrder([...validOrder, ...missing]);
        }
        if (data.badges && typeof data.badges === 'object') {
          const clean: Record<string, string | false> = {};
          for (const k of DEFAULT_ORDER) {
            if (data.badges[k] !== undefined) clean[k] = data.badges[k];
          }
          setBadges(prev => ({ ...prev, ...clean }));
        }
        
        if (Array.isArray(data.devOrder)) {
          const validDevOrder = data.devOrder.filter((k: string) => DEFAULT_DEV_ORDER.includes(k));
          const missingItems = DEFAULT_DEV_ORDER.filter(id => !validDevOrder.includes(id));
          setDevOrder([...validDevOrder, ...missingItems]);
        }
        if (data.devBadges && typeof data.devBadges === 'object') {
          const cleanDev: Record<string, string | false> = {};
          for (const k of DEFAULT_DEV_ORDER) {
            if (data.devBadges[k] !== undefined) cleanDev[k] = data.devBadges[k];
          }
          setDevBadges(prev => ({ ...DEFAULT_DEV_BADGES, ...prev, ...cleanDev }));
        }
        
        if (Array.isArray(data.companyOrder)) {
          const validCompanyOrder = data.companyOrder.filter((k: string) => DEFAULT_COMPANY_ORDER.includes(k));
          const missingCompany = DEFAULT_COMPANY_ORDER.filter(id => !validCompanyOrder.includes(id));
          setCompanyOrder([...validCompanyOrder, ...missingCompany]);
        }
        if (data.companyBadges && typeof data.companyBadges === 'object') {
          const cleanCompany: Record<string, string | false> = {};
          for (const k of DEFAULT_COMPANY_ORDER) {
            if (data.companyBadges[k] !== undefined) cleanCompany[k] = data.companyBadges[k];
          }
          setCompanyBadges(prev => ({ ...prev, ...cleanCompany }));
        }
        
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const toggleBadge = (key: string, listType: 'explore' | 'dev' | 'company') => {
    const isEnabled = (prev: Record<string, string | false>) => prev[key] !== false && prev[key] !== undefined;
    const defaultText = 'New';
    if (listType === 'dev') {
      setDevBadges(prev => ({ ...prev, [key]: isEnabled(prev) ? false : defaultText }));
    } else if (listType === 'company') {
      setCompanyBadges(prev => ({ ...prev, [key]: isEnabled(prev) ? false : defaultText }));
    } else {
      setBadges(prev => ({ ...prev, [key]: isEnabled(prev) ? false : defaultText }));
    }
  };

  const updateBadgeText = (key: string, listType: 'explore' | 'dev' | 'company', text: string) => {
    if (listType === 'dev') {
      setDevBadges(prev => ({ ...prev, [key]: text }));
    } else if (listType === 'company') {
      setCompanyBadges(prev => ({ ...prev, [key]: text }));
    } else {
      setBadges(prev => ({ ...prev, [key]: text }));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings/menu-order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order, badges, devOrder, devBadges, companyOrder, companyBadges }),
      });
      if (res.ok) {
        toast.success('Menu config saved! Changes appear on the navbar.');
      } else {
        const errData = await res.json().catch(() => null);
        toast.error(errData?.error || 'Failed to save');
      }
    } catch {
      toast.error('Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setOrder(DEFAULT_ORDER);
    setBadges(DEFAULT_BADGES);
    setDevOrder(DEFAULT_DEV_ORDER);
    setDevBadges(DEFAULT_DEV_BADGES);
    setCompanyOrder(DEFAULT_COMPANY_ORDER);
    setCompanyBadges(DEFAULT_COMPANY_BADGES);
    toast.info('Reset to default — click Save to apply.');
  };

  if (loading) return (
    <div className="min-h-[60vh] w-full flex items-center justify-center">
      <RefreshCw className={cn("w-10 h-10 animate-spin", isDark ? "text-cyan-500" : "text-cyan-700")} />
    </div>
  );

  const renderList = (currentOrder: string[], currentBadges: Record<string, string | false>, setOrderFn: any, listType: 'explore' | 'dev' | 'company') => (
    <div className="space-y-4">
      {/* Column headers — hidden on mobile */}
      <div className={cn("hidden sm:flex items-center gap-3 px-4 pb-2 border-b text-xs text-zinc-500 font-medium uppercase tracking-wider", isDark ? "border-white/5" : "border-slate-200")}>
        <span className="w-5 shrink-0" />
        <span className="w-6 shrink-0" />
        <span className="w-10 shrink-0" />
        <span className="flex-1">Menu Item</span>
        <span className="w-48 shrink-0 text-right">Badge Settings</span>
      </div>

      <Reorder.Group axis="y" values={currentOrder} onReorder={setOrderFn} className="flex flex-col gap-3">
        {currentOrder.filter(k => MENU_META[k]).map((key, idx) => {
          const meta = MENU_META[key];
          if (!meta) return null;
          const hasBadge = currentBadges[key] !== false && currentBadges[key] !== undefined;
          return (
            <Reorder.Item
              key={key}
              value={key}
              className={cn("flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 sm:p-4 rounded-xl border cursor-grab active:cursor-grabbing active:scale-[1.01] transition-colors select-none", isDark ? "bg-[#0a0a0c] border-white/[0.08] hover:border-slate-700" : "bg-slate-50 border-slate-200 hover:border-slate-300")}
            >
              <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
                <GripVertical className="w-5 h-5 text-zinc-500 shrink-0" />

                <span className={cn("w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0", isDark ? "bg-slate-800 text-slate-400" : "bg-slate-200 text-slate-600")}>
                  {idx + 1}
                </span>

                <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.bg} ${meta.color}`}>
                  <meta.icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>

                <div className="flex-1 min-w-0">
                  <p className={cn("font-bold text-sm leading-tight truncate sm:whitespace-normal", isDark ? "text-white" : "text-slate-900")}>{meta.label}</p>
                  <p className="text-xs text-zinc-500 line-clamp-1 mt-0.5 hidden sm:block">{meta.description}</p>
                </div>
              </div>

              {/* Badge settings right column */}
              <div className="flex items-center gap-2 shrink-0 sm:w-48 justify-end pl-11 sm:pl-0 w-full sm:w-auto">
                {hasBadge && (
                  <input
                    type="text"
                    value={typeof currentBadges[key] === 'string' ? (currentBadges[key] as string) : 'New'}
                    onChange={(e) => updateBadgeText(key, listType, e.target.value)}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={cn("px-2 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-bold uppercase tracking-wider shrink-0 w-16 sm:w-24 outline-none focus:border-cyan-400/50 focus:bg-cyan-500/20 transition-colors text-center", isDark ? "text-cyan-400" : "text-cyan-700")}
                    maxLength={12}
                  />
                )}
                <button
                  type="button"
                  onClick={() => toggleBadge(key, listType)}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn("shrink-0 px-3 w-16 sm:w-20 py-1.5 rounded-lg text-xs font-bold border transition-all whitespace-nowrap",
                    hasBadge
                      ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400 hover:bg-red-500/15 hover:border-red-500/30 hover:text-red-400'
                      : isDark
                        ? 'bg-slate-800/60 border-slate-700/60 text-slate-400 hover:bg-cyan-500/10 hover:border-cyan-500/30 hover:text-cyan-400'
                        : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-cyan-50 hover:border-cyan-200 hover:text-cyan-700'
                  )}
                >
                  {hasBadge ? 'Hide' : '+ Add'}
                </button>
              </div>
            </Reorder.Item>
          );
        })}
      </Reorder.Group>
    </div>
  );

  return (
    <div className="max-w-3xl">
      <div className="mb-6 sm:mb-8">
        <h1 className={cn("text-xl sm:text-2xl font-bold mb-2 tracking-tight", isDark ? "text-white" : "text-slate-900")}>
          Menu Order Configuration
        </h1>
        <p className={cn("text-xs sm:text-sm", isDark ? "text-zinc-400" : "text-slate-500")}>Drag to reorder dropdown items. Toggle the "New" badge on each item.</p>
      </div>

      <div className="space-y-6 sm:space-y-8">
        <div className={cn("rounded-2xl border p-4 sm:p-6", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <h2 className={cn("text-sm sm:text-base font-bold mb-4 sm:mb-6 flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <div className={cn("w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center", isDark ? "text-cyan-400" : "text-cyan-700")}>
              <Compass className="w-5 h-5" />
            </div>
            Explore Menu
          </h2>
          {renderList(order, badges, setOrder, 'explore')}
        </div>

        <div className={cn("rounded-2xl border p-4 sm:p-6", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <h2 className={cn("text-sm sm:text-base font-bold mb-4 sm:mb-6 flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <div className={cn("w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center", isDark ? "text-cyan-400" : "text-cyan-700")}>
              <Code className="w-5 h-5" />
            </div>
            Developers Menu
          </h2>
          {renderList(devOrder, devBadges, setDevOrder, 'dev')}
        </div>

        <div className={cn("rounded-2xl border p-4 sm:p-6", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <h2 className={cn("text-sm sm:text-base font-bold mb-4 sm:mb-6 flex items-center gap-2", isDark ? "text-white" : "text-slate-900")}>
            <div className={cn("w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center", isDark ? "text-cyan-400" : "text-cyan-700")}>
              <Briefcase className="w-5 h-5" />
            </div>
            Profile Menu
          </h2>
          {renderList(companyOrder, companyBadges, setCompanyOrder, 'company')}
        </div>

        <div className={cn("rounded-2xl border p-4 sm:p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
          <button onClick={handleReset}
            className={cn("flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors", isDark ? "border-white/[0.08] text-slate-300 hover:bg-slate-800" : "border-slate-200 text-slate-700 hover:bg-slate-100")}>
            <RotateCcw className="w-4 h-4" /> Reset to Default
          </button>
          <button onClick={handleSave} disabled={saving}
            className="flex items-center justify-center gap-2 px-6 py-2.5 font-semibold text-xs rounded-lg bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-sm disabled:opacity-50 transition-all">
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save All Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
