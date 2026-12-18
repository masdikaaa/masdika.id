"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Globe,
  Info,
  Mail,
  Server,
  Shield,
  ShieldAlert,
  Waypoints,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { FaqSection } from "@/components/ui/FaqSection";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import { GlowCtaCard } from "@/components/ui/GlowCtaCard";
import { cn } from "@/lib/utils";
import type {
  DailyUptimeBar,
  HealthState,
  ServiceStatusItem,
  SystemStatusSnapshot,
} from "@/lib/service-status";

const STATUS_FAQS: { q: string; a: string }[] = [
  {
    q: "How does Masdika Service Status monitor infrastructure in real time?",
    a: "Every refresh executes live non-cached probes across the main website, client portal, PostgreSQL cluster, Proxmox hypervisors, K3s edge nodes, storage, DNS, and messaging gateways with automatic latency measurement.",
  },
  {
    q: "What do the 90-day uptime bars represent?",
    a: "Each vertical bar represents one UTC calendar day over the past 90 days. Emerald indicates full operational health, amber indicates elevated latency or partial degradation, red indicates an outage, and neutral bars indicate days before telemetry began.",
  },
  {
    q: "How often does the status dashboard refresh automatically?",
    a: "The page automatically polls live telemetry every 30 seconds in the background. You can also trigger an immediate manual probe using the Refresh Status button at any time.",
  },
  {
    q: "Where can I inspect routing and latency to Sidoarjo Edge Datacenter?",
    a: "You can run live ICMP Ping, MTR, and Traceroute diagnostics directly from our Sidoarjo AS63859 edge router on the Masdika Looking Glass page.",
  },
];

function getStatusVisuals(status: HealthState) {
  switch (status) {
    case "OPERATIONAL":
      return {
        label: "Operational",
        textClass: "text-emerald-600 dark:text-emerald-400",
        bgClass: "bg-emerald-500",
        softBgClass: "bg-emerald-500/10 border-emerald-500/25",
        accentBorderClass: "border-l-emerald-500",
        icon: CheckCircle2,
      };
    case "DEGRADED":
      return {
        label: "Degraded",
        textClass: "text-amber-600 dark:text-amber-400",
        bgClass: "bg-amber-500",
        softBgClass: "bg-amber-500/10 border-amber-500/30",
        accentBorderClass: "border-l-amber-500",
        icon: AlertTriangle,
      };
    case "OUTAGE":
      return {
        label: "Major Outage",
        textClass: "text-rose-600 dark:text-rose-400",
        bgClass: "bg-rose-500",
        softBgClass: "bg-rose-500/10 border-rose-500/30",
        accentBorderClass: "border-l-rose-500",
        icon: ShieldAlert,
      };
  }
}

function getBarColorClass(status: DailyUptimeBar["status"]) {
  switch (status) {
    case "OPERATIONAL":
      return "bg-emerald-500/90 hover:bg-emerald-400";
    case "DEGRADED":
      return "bg-amber-500/90 hover:bg-amber-400";
    case "OUTAGE":
      return "bg-rose-500/90 hover:bg-rose-400";
    case "NO_DATA":
      return "bg-zinc-300/60 dark:bg-zinc-700/50 hover:bg-zinc-400/80 dark:hover:bg-zinc-600/80";
  }
}

function formatDateLabel(dateStr: string) {
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function ServiceUptimeRow({ service }: { service: ServiceStatusItem }) {
  const visuals = getStatusVisuals(service.status);
  const [hoveredBar, setHoveredBar] = useState<DailyUptimeBar | null>(null);

  return (
    <div className="p-4 sm:p-6 transition-colors hover:bg-[var(--surface-secondary)]/35">
      {/* Top row: Service name + latency + status */}
      <div className="flex items-start sm:items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <span className={cn("w-1 h-5 rounded-full shrink-0", visuals.bgClass)} />
          <h4 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate">
            {service.name}
          </h4>
          <span
            title={service.description}
            className="inline-flex items-center text-[var(--text-muted)] hover:text-cyan-500 transition-colors cursor-help shrink-0"
          >
            <Info className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <span className="hidden md:inline text-xs text-[var(--text-muted)]">
            {service.detail}
          </span>
          <span className={cn("text-xs sm:text-sm font-bold whitespace-nowrap", visuals.textClass)}>
            {visuals.label}
          </span>
        </div>
      </div>

      {/* 90-day uptime bars container */}
      <div className="relative rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-secondary)]/45 px-3 sm:px-3.5 pt-3 sm:pt-3.5 pb-2.5">
        {hoveredBar && (
          <div className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 whitespace-nowrap text-[11px] font-mono text-[var(--text-primary)] bg-[var(--surface)] border border-[var(--border-primary)] shadow-lg rounded-lg px-2.5 py-1">
            <span>{formatDateLabel(hoveredBar.date)}</span>
            <span className="text-[var(--text-muted)]">•</span>
            <span className="font-semibold">
              {hoveredBar.status === "NO_DATA"
                ? "No telemetry recorded"
                : `${hoveredBar.uptimePercent?.toFixed(2)}% uptime (${hoveredBar.checksCount} probe${hoveredBar.checksCount === 1 ? "" : "s"})`}
            </span>
          </div>
        )}

        {/* Mobile: last 30 days so bars stay wide and tappable */}
        <div
          className="grid sm:hidden gap-[3px] items-end h-8"
          style={{ gridTemplateColumns: `repeat(${Math.min(30, service.history.length)}, minmax(0, 1fr))` }}
          onMouseLeave={() => setHoveredBar(null)}
        >
          {service.history.slice(-30).map((bar) => (
            <div
              key={bar.date}
              onMouseEnter={() => setHoveredBar(bar)}
              onClick={() => setHoveredBar(bar)}
              className={cn(
                "h-full rounded-[3px] transition-colors duration-150 cursor-pointer",
                getBarColorClass(bar.status)
              )}
              aria-label={`${formatDateLabel(bar.date)}: ${bar.status}`}
            />
          ))}
        </div>

        {/* Desktop: full 90 days */}
        <div
          className="hidden sm:grid gap-[3px] items-end h-8"
          style={{ gridTemplateColumns: `repeat(${service.history.length}, minmax(0, 1fr))` }}
          onMouseLeave={() => setHoveredBar(null)}
        >
          {service.history.map((bar) => (
            <div
              key={bar.date}
              onMouseEnter={() => setHoveredBar(bar)}
              className={cn(
                "h-full rounded-[2px] transition-colors duration-150 cursor-pointer",
                getBarColorClass(bar.status)
              )}
              aria-label={`${formatDateLabel(bar.date)}: ${bar.status}`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 mt-2 text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)]">
          <span className="sm:hidden">30 Days Ago</span>
          <span className="hidden sm:inline">90 Days Ago</span>
          <span className="font-mono text-[var(--text-secondary)]">
            {service.uptimePercent !== null ? `${service.uptimePercent.toFixed(2)}% uptime` : "Live Telemetry"}
          </span>
          <span>Today</span>
        </div>
      </div>
    </div>
  );
}

export default function ServiceStatusPage() {
  const [snapshot, setSnapshot] = useState<SystemStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    core: true,
    compute: true,
    network: true,
  });
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [subscribeEmail, setSubscribeEmail] = useState("");
  const [subscribing, setSubscribing] = useState(false);
  const [subscribeSuccess, setSubscribeSuccess] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status", {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Status probe returned HTTP ${res.status}`);
      const data: SystemStatusSnapshot = await res.json();
      setSnapshot(data);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load live status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const timer = setInterval(fetchStatus, 30_000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("unsubscribed") === "1") {
      toast.success("You have been unsubscribed from Service Status email alerts.");
    }
  }, []);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subscribeEmail.trim()) return;
    setSubscribing(true);
    setSubscribeSuccess(null);
    try {
      const res = await fetch("/api/status/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: subscribeEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to subscribe");
        return;
      }
      setSubscribeSuccess(data.message || "Subscribed to Service Status alerts!");
      toast.success(data.message || "Subscribed to Service Status alerts!");
      setSubscribeEmail("");
    } catch {
      toast.error("Unable to subscribe right now. Please try again.");
    } finally {
      setSubscribing(false);
    }
  };

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const overallVisuals = snapshot
    ? getStatusVisuals(snapshot.overallStatus)
    : getStatusVisuals("OPERATIONAL");

  const updatedLabel = snapshot
    ? new Date(snapshot.updatedAt).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "Checking...";

  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 font-sans">
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">
        {/* ── 0. HERO (Consistent with Looking Glass & Public Pages) ── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-8 items-start w-full">
            {/* Left – Text & Actions */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl relative z-30 lg:pt-20"
            >
              <div className="mb-8">
                <Badge variant="brand" dot dotColor="bg-emerald-400" size="md" className="font-mono uppercase">
                  REAL-TIME INFRASTRUCTURE TELEMETRY
                </Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[70px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                System &amp; <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  Service Status.
                </span>
              </h1>

              <p className="text-lg md:text-xl mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Monitor live operational health, 90-day uptime history, and automated probe latency across the Masdika website, client portal, and cloud services.
              </p>

              <div className="grid grid-cols-1 sm:inline-grid sm:grid-cols-2 gap-4 w-full sm:w-auto">
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full justify-center"
                  onClick={() => {
                    setSubscribeSuccess(null);
                    setSubscribeOpen(true);
                  }}
                  leftIcon={<Bell className="w-4 h-4" />}
                >
                  Subscribe
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/lg"
                  className="w-full justify-center"
                  leftIcon={<Waypoints className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Looking Glass
                </Button>
              </div>
            </motion.div>

            {/* Right – Hero Avatar (service-status.webp) with Floating Badges */}
            <div className="relative flex items-center justify-center mt-6 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/service-status.webp"
                imageAlt="Masdika – Real-Time Service Status Dashboard"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  {
                    icon: Activity,
                    label: "Live Health",
                    value: snapshot
                      ? `${snapshot.summary.operational}/${snapshot.summary.total} Online`
                      : "Probing Nodes...",
                  },
                  {
                    icon: Globe,
                    label: "Uptime Ledger",
                    value:
                      snapshot?.summary.overallUptimePercent !== null && snapshot?.summary.overallUptimePercent !== undefined
                        ? `${snapshot.summary.overallUptimePercent.toFixed(2)}% Avg`
                        : "90-Day History",
                  },
                  {
                    icon: Zap,
                    label: "Auto-Refresh",
                    value: `Every ${snapshot?.refreshIntervalSeconds ?? 30}s`,
                  },
                  {
                    icon: Server,
                    label: "Core Region",
                    value: "Sidoarjo, ID",
                  },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── 1. OVERALL STATUS BANNER & LIVE SERVICES ─────────────── */}
        <section id="live-services" className="scroll-mt-24 py-10 sm:py-14 relative z-10">
          {/* Overall Status Card */}
          <div
            className={cn(
              "rounded-2xl border border-[var(--border-primary)] border-l-4 bg-[var(--surface)] p-5 sm:p-7 shadow-sm mb-8 transition-all",
              overallVisuals.accentBorderClass
            )}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                <div
                  className={cn(
                    "w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center shrink-0 mt-0.5",
                    overallVisuals.softBgClass,
                    overallVisuals.textClass
                  )}
                >
                  <overallVisuals.icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5 mb-1">
                    <h2 className="text-lg sm:text-2xl font-black text-[var(--text-primary)] tracking-tight">
                      {loading ? "Checking System Health..." : snapshot?.headline || "Status Unavailable"}
                    </h2>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <span className={cn("w-1.5 h-1.5 rounded-full animate-pulse", overallVisuals.bgClass)} />
                      LIVE
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {error
                      ? error
                      : snapshot?.subtitle || "Running automated real-time probes across all Masdika services."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 md:flex-col md:items-end md:gap-1.5 text-xs text-[var(--text-muted)] font-mono shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-500" />
                  Updated {updatedLabel}
                </span>
                {snapshot?.summary.overallUptimePercent !== null &&
                  snapshot?.summary.overallUptimePercent !== undefined && (
                    <span className="text-[var(--text-secondary)] font-semibold">
                      {snapshot.summary.overallUptimePercent.toFixed(2)}% Avg Uptime
                    </span>
                  )}
              </div>
            </div>
          </div>

          {/* Section Title */}
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
            <div>
              <span className="text-xs font-mono font-bold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-1.5 block">
                LIVE SERVICE COMPONENTS
              </span>
              <h3 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)] tracking-tight">
                Services &amp; 90-Day Uptime
              </h3>
            </div>

            {snapshot && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-semibold">
                  {snapshot.summary.operational} Operational
                </span>
                {snapshot.summary.degraded > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 font-semibold">
                    {snapshot.summary.degraded} Degraded
                  </span>
                )}
                {snapshot.summary.outage > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-semibold">
                    {snapshot.summary.outage} Outage
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Loading Skeleton */}
          {loading && !snapshot && (
            <div className="space-y-6">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-6 animate-pulse space-y-4"
                >
                  <div className="h-5 w-48 rounded bg-[var(--surface-secondary)]" />
                  <div className="h-20 w-full rounded-xl bg-[var(--surface-secondary)]" />
                  <div className="h-20 w-full rounded-xl bg-[var(--surface-secondary)]" />
                </div>
              ))}
            </div>
          )}

          {/* Service Groups */}
          {snapshot && (
            <div className="space-y-6">
              {snapshot.groups.map((group) => {
                const isOpen = openGroups[group.key] ?? true;
                const groupVisuals = getStatusVisuals(group.overallStatus);

                return (
                  <div
                    key={group.key}
                    className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] overflow-hidden shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      className={cn(
                        "w-full px-5 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-4 bg-[var(--surface-secondary)]/45 text-left cursor-pointer hover:bg-[var(--surface-secondary)]/75 transition-colors",
                        isOpen && "border-b border-[var(--border-subtle)]"
                      )}
                    >
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h4 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                            {group.title}
                          </h4>
                          <span
                            className={cn(
                              "inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border",
                              groupVisuals.softBgClass,
                              groupVisuals.textClass
                            )}
                          >
                            {groupVisuals.label}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                          {group.subtitle}
                        </p>
                      </div>

                      <ChevronDown
                        className={cn(
                          "w-5 h-5 text-[var(--text-muted)] shrink-0 transition-transform duration-200",
                          isOpen && "rotate-180"
                        )}
                      />
                    </button>

                    {isOpen && (
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {group.services.map((service) => (
                          <ServiceUptimeRow key={service.key} service={service} />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent Incidents Timeline (Last 14 Days) */}
          {snapshot && (
            <div className="mt-10 sm:mt-12">
              <div className="mb-4">
                <span className="text-xs font-mono font-bold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-1 block">
                  INCIDENT HISTORY
                </span>
                <h3 className="text-xl sm:text-2xl font-black text-[var(--text-primary)] tracking-tight">
                  Recent Incidents (Last 14 Days)
                </h3>
              </div>

              {snapshot.incidents.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-5 sm:p-6 flex items-center gap-3.5 text-sm text-[var(--text-secondary)]">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                  <span>No incidents reported in the last 14 days. All monitored services are operating normally.</span>
                </div>
              ) : (
                <div className="space-y-3">
                  {snapshot.incidents.map((incident) => {
                    const isResolved = incident.status === "RESOLVED";
                    const isMajor = incident.impact === "MAJOR";
                    return (
                      <div
                        key={incident.id}
                        className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-4 sm:p-5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h4 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                              {incident.title}
                            </h4>
                            <span
                              className={cn(
                                "inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border",
                                isResolved
                                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                                  : isMajor
                                  ? "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                                  : "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400"
                              )}
                            >
                              {isResolved ? "Resolved" : "Investigating"}
                            </span>
                          </div>
                          <span className="text-xs font-mono text-[var(--text-muted)]">
                            {new Date(incident.startedAt).toLocaleString("en-US", {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                          {incident.summary}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* ── 2. FAQ SECTION ───────────────────────────────────────── */}
        <FaqSection faqs={STATUS_FAQS} />

        {/* ── 3. BOTTOM CTA (Always final section above footer) ─────── */}
        <section className="pt-10 sm:pt-14 pb-0 relative z-10">
          <GlowCtaCard>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
              <div className="max-w-2xl space-y-3">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  MASDIKA INFRASTRUCTURE TRANSPARENCY
                </span>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-[var(--text-primary)] tracking-tight leading-tight">
                  Need Live Network Diagnostics?
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Test real-time ICMP ping, BGP routing hops, and download throughput directly from our Sidoarjo AS63859 edge router, or review our 99.9% uptime SLA.
                </p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-cyan-500" /> 30s automated probes
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-cyan-500" /> 90-day uptime ledger
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-cyan-500" /> 99.9% SLA backed
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Button variant="primary" size="lg" href="/lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
                  Open Looking Glass
                </Button>
                <Button variant="secondary" size="lg" href="/sla" leftIcon={<Shield className="w-4 h-4" />}>
                  View SLA Agreement
                </Button>
              </div>
            </div>
          </GlowCtaCard>
        </section>
      </main>

      {/* Subscribe Email Alert Modal */}
      <AnimatePresence>
        {subscribeOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setSubscribeOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-6 shadow-2xl relative"
            >
              <button
                type="button"
                onClick={() => setSubscribeOpen(false)}
                className="absolute right-4 top-4 p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-500 shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)]">
                    Subscribe to Status Alerts
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Get instant email updates when services go down or recover.
                  </p>
                </div>
              </div>

              {subscribeSuccess ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-600 dark:text-emerald-300 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-500" />
                    <p>{subscribeSuccess}</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setSubscribeOpen(false)}
                    className="w-full"
                  >
                    Done
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubscribe} className="space-y-4">
                  <div>
                    <label
                      htmlFor="status-subscribe-email"
                      className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-2"
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="status-subscribe-email"
                        type="email"
                        required
                        value={subscribeEmail}
                        onChange={(e) => setSubscribeEmail(e.target.value)}
                        placeholder="you@company.com"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[var(--border-primary)] bg-[var(--surface-secondary)]/60 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-cyan-500 transition-colors"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => setSubscribeOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={subscribing}
                      leftIcon={<Bell className="w-4 h-4" />}
                    >
                      {subscribing ? "Subscribing..." : "Subscribe"}
                    </Button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
