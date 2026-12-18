import net from "node:net";
import { prisma } from "@/lib/prisma";
import { sendStatusAlertEmail } from "@/lib/email";

export type HealthState = "OPERATIONAL" | "DEGRADED" | "OUTAGE";
export type DayUptimeState = HealthState | "NO_DATA";
export type ServiceGroupKey = "core" | "compute" | "network";

export interface DailyUptimeBar {
  date: string;
  status: DayUptimeState;
  uptimePercent: number | null;
  checksCount: number;
}

export interface ServiceStatusItem {
  key: string;
  name: string;
  description: string;
  group: ServiceGroupKey;
  status: HealthState;
  latencyMs: number | null;
  uptimePercent: number | null;
  detail: string;
  history: DailyUptimeBar[];
}

export interface ServiceStatusGroup {
  key: ServiceGroupKey;
  title: string;
  subtitle: string;
  overallStatus: HealthState;
  services: ServiceStatusItem[];
}

export interface IncidentEntry {
  id: string;
  title: string;
  status: "INVESTIGATING" | "RESOLVED" | "MAINTENANCE";
  impact: "MINOR" | "MAJOR" | "MAINTENANCE";
  serviceName: string;
  startedAt: string;
  resolvedAt: string | null;
  durationMinutes: number | null;
  summary: string;
}

export interface SystemStatusSnapshot {
  overallStatus: HealthState;
  headline: string;
  subtitle: string;
  updatedAt: string;
  refreshIntervalSeconds: number;
  summary: {
    total: number;
    operational: number;
    degraded: number;
    outage: number;
    averageLatencyMs: number | null;
    overallUptimePercent: number | null;
  };
  groups: ServiceStatusGroup[];
  incidents: IncidentEntry[];
}

interface ProbeResult {
  key: string;
  name: string;
  description: string;
  group: ServiceGroupKey;
  status: HealthState;
  latencyMs: number | null;
  detail: string;
}

const CACHE_TTL_MS = 20_000;
const FORCE_REFRESH_COOLDOWN_MS = 5_000;
const PERSIST_INTERVAL_MS = 5 * 60_000;
const PROBE_TIMEOUT_MS = 2_500;
const DAYS_WINDOW = 90;

let cachedSnapshot: { data: SystemStatusSnapshot; fetchedAt: number } | null = null;
let lastForceRefreshAt = 0;
let lastPersistedAt = 0;

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatWibDateKey(date: Date): string {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const day = String(wib.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function computeGroupOverallStatus(statuses: HealthState[]): HealthState {
  if (statuses.length === 0) return "OPERATIONAL";
  const outageCount = statuses.filter((s) => s === "OUTAGE").length;
  // Only classify an entire group as Major Outage if at least half of its services are down
  if (outageCount > 0 && outageCount >= Math.ceil(statuses.length / 2)) {
    return "OUTAGE";
  }
  if (outageCount > 0 || statuses.includes("DEGRADED")) {
    return "DEGRADED";
  }
  return "OPERATIONAL";
}

export function computeSystemOverallStatus(services: Array<{ group: ServiceGroupKey; status: HealthState }>): {
  overallStatus: HealthState;
  headline: string;
  subtitle: string;
} {
  const outageCount = services.filter((s) => s.status === "OUTAGE").length;
  const degradedCount = services.filter((s) => s.status === "DEGRADED").length;
  const coreOutageCount = services.filter((s) => s.group === "core" && s.status === "OUTAGE").length;
  const majorThreshold = Math.max(2, Math.ceil(services.length * 0.4));

  // Major System Outage only if >= 2 core services are down OR >= 40% of all services are down
  if (coreOutageCount >= 2 || outageCount >= majorThreshold) {
    return {
      overallStatus: "OUTAGE",
      headline: "Major System Outage",
      subtitle: `${outageCount} service${outageCount > 1 ? "s are" : " is"} currently experiencing a sustained outage. Our engineers are investigating.`,
    };
  }

  if (outageCount > 0 || degradedCount > 0) {
    const affected = outageCount + degradedCount;
    return {
      overallStatus: "DEGRADED",
      headline: "Partial System Degradation",
      subtitle: `${affected} service${affected > 1 ? "s are" : " is"} experiencing elevated latency or a brief disruption.`,
    };
  }

  return {
    overallStatus: "OPERATIONAL",
    headline: "All Systems Operational",
    subtitle: "Website, client portal, compute clusters, storage, and edge networks are running normally.",
  };
}

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_PROBE = 5;

export function build90DayUptimeBars(
  samples: Array<{ status: string; checkedAt: Date }>,
  todayStatus: HealthState,
  now: Date = new Date()
): { bars: DailyUptimeBar[]; uptimePercent: number | null } {
  const byDate = new Map<string, Array<HealthState>>();

  for (const sample of samples) {
    const key = formatWibDateKey(new Date(sample.checkedAt));
    const normalized: HealthState =
      sample.status === "OUTAGE"
        ? "OUTAGE"
        : sample.status === "DEGRADED"
        ? "DEGRADED"
        : "OPERATIONAL";
    const list = byDate.get(key) ?? [];
    list.push(normalized);
    byDate.set(key, list);
  }

  const todayKey = formatWibDateKey(now);
  const todayList = byDate.get(todayKey) ?? [];
  todayList.push(todayStatus);
  byDate.set(todayKey, todayList);

  const bars: DailyUptimeBar[] = [];
  let recordedUptimeSum = 0;
  let recordedDays = 0;
  const nowWib = new Date(now.getTime() + WIB_OFFSET_MS);

  for (let offset = DAYS_WINDOW - 1; offset >= 0; offset--) {
    const d = new Date(Date.UTC(nowWib.getUTCFullYear(), nowWib.getUTCMonth(), nowWib.getUTCDate() - offset));
    const dateKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const entries = byDate.get(dateKey);

    if (!entries || entries.length === 0) {
      bars.push({
        date: dateKey,
        status: "NO_DATA",
        uptimePercent: null,
        checksCount: 0,
      });
      continue;
    }

    let outageCount = 0;
    let degradedCount = 0;
    for (const s of entries) {
      if (s === "DEGRADED") degradedCount++;
      else if (s === "OUTAGE") outageCount++;
    }

    // Time-weighted 24-hour SLA math (like Statuspage / Cloudflare):
    // Each persisted probe represents a 5-minute window; if a day has only 1 outage sample (e.g. legacy hourly),
    // treat 100% failed day as full outage, otherwise weight against 1,440 minutes/day.
    const allFailed = outageCount === entries.length;
    const downtimeMinutes = allFailed
      ? MINUTES_PER_DAY
      : Math.min(
          MINUTES_PER_DAY,
          outageCount * MINUTES_PER_PROBE + degradedCount * (MINUTES_PER_PROBE * 0.25)
        );

    const isBriefTodayBlip =
      offset === 0 &&
      todayStatus === "OPERATIONAL" &&
      outageCount === 0 &&
      degradedCount <= 12;

    const uptimePercent = isBriefTodayBlip
      ? 100
      : Math.round(((MINUTES_PER_DAY - downtimeMinutes) / MINUTES_PER_DAY) * 10000) / 100;

    let dayStatus: HealthState = "OPERATIONAL";
    if (!isBriefTodayBlip) {
      // OUTAGE on a daily bar only if the service was down for the full 24h day (0% uptime / all probes failed)
      if (uptimePercent === 0 && !(offset === 0 && todayStatus === "OPERATIONAL")) {
        dayStatus = "OUTAGE";
      } else if (
        uptimePercent < 98.0 ||
        (offset === 0 && todayStatus === "DEGRADED")
      ) {
        dayStatus = "DEGRADED";
      }
    }

    recordedUptimeSum += uptimePercent;
    recordedDays++;

    bars.push({
      date: dateKey,
      status: dayStatus,
      uptimePercent,
      checksCount: entries.length,
    });
  }

  const uptimePercent =
    recordedDays > 0 ? Math.round((recordedUptimeSum / recordedDays) * 100) / 100 : null;

  return { bars, uptimePercent };
}

export function synthesizeRecentIncidents(
  samples: Array<{ serviceKey: string; status: string; message: string | null; checkedAt: Date }>,
  serviceNameMap: Map<string, string>,
  liveServices: Array<{ key: string; name: string; status: HealthState; detail: string }>,
  now: Date = new Date()
): IncidentEntry[] {
  const fourteenDaysAgo = now.getTime() - 14 * 24 * 60 * 60 * 1000;
  const recent = samples.filter((s) => new Date(s.checkedAt).getTime() >= fourteenDaysAgo);

  const byService = new Map<string, typeof recent>();
  for (const s of recent) {
    const arr = byService.get(s.serviceKey) ?? [];
    arr.push(s);
    byService.set(s.serviceKey, arr);
  }

  const incidents: IncidentEntry[] = [];

  for (const [serviceKey, list] of byService.entries()) {
    const serviceName = serviceNameMap.get(serviceKey) || serviceKey;
    let streak: typeof list = [];

    const flushStreak = (isOngoing: boolean) => {
      const outageCount = streak.filter((s) => s.status === "OUTAGE").length;
      const degradedCount = streak.filter((s) => s.status === "DEGRADED").length;
      // Only surface real incidents (>= 2 outage checks or >= 12 degraded checks = ~1h)
      if (outageCount < 2 && degradedCount < 12) {
        streak = [];
        return;
      }
      const start = new Date(streak[0].checkedAt);
      const end = new Date(streak[streak.length - 1].checkedAt);
      const durationMinutes = Math.max(5, Math.round((end.getTime() - start.getTime()) / 60000));
      const isMajor = outageCount >= 6; // >= 30 mins of outage
      incidents.push({
        id: `${serviceKey}-${start.getTime()}`,
        title: isMajor ? `${serviceName} Service Disruption` : `${serviceName} Elevated Latency`,
        status: isOngoing ? "INVESTIGATING" : "RESOLVED",
        impact: isMajor ? "MAJOR" : "MINOR",
        serviceName,
        startedAt: start.toISOString(),
        resolvedAt: isOngoing ? null : end.toISOString(),
        durationMinutes: isOngoing ? null : durationMinutes,
        summary: isOngoing
          ? `Investigating ${isMajor ? "service disruption" : "intermittent latency"} on ${serviceName}.`
          : `Resolved after ${durationMinutes} min. Service is operating normally.`,
      });
      streak = [];
    };

    for (const sample of list) {
      if (sample.status === "OUTAGE" || sample.status === "DEGRADED") {
        streak.push(sample);
      } else if (streak.length > 0) {
        flushStreak(false);
      }
    }
    if (streak.length > 0) {
      const live = liveServices.find((s) => s.key === serviceKey);
      const stillActive = live ? live.status !== "OPERATIONAL" : false;
      flushStreak(stillActive);
    }
  }

  return incidents
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, 10);
}

async function timedProbe<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T; latencyMs: number } | { ok: false; error: unknown; latencyMs: number }> {
  const start = Date.now();
  try {
    const value = await Promise.race([
      fn(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Probe timeout")), PROBE_TIMEOUT_MS)
      ),
    ]);
    return { ok: true, value, latencyMs: Math.max(1, Date.now() - start) };
  } catch (error) {
    return { ok: false, error, latencyMs: Math.max(1, Date.now() - start) };
  }
}

async function probeHttpEndpoint(url: string): Promise<{ ok: boolean; statusCode: number; latencyMs: number }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
      headers: { "User-Agent": "Masdika-Status-Probe/1.0" },
    });
    return {
      ok: res.status >= 200 && res.status < 500,
      statusCode: res.status,
      latencyMs: Math.max(1, Date.now() - start),
    };
  } finally {
    clearTimeout(timer);
  }
}

const OUTAGE_ESCALATION_MS = 24 * 60 * 60 * 1000;
const firstFailureAtMap = new Map<string, number>();

export function stabilizeProbeStatus(
  key: string,
  rawStatus: HealthState,
  historicalSamples: Array<{ status: string; checkedAt: Date }> = [],
  nowMs: number = Date.now()
): HealthState {
  if (rawStatus !== "OUTAGE") {
    firstFailureAtMap.delete(key);
    return rawStatus;
  }

  let firstFailMs = firstFailureAtMap.get(key);
  if (firstFailMs === undefined) {
    // Check historical samples in reverse to find how long the uninterrupted failure streak has lasted
    let streakStart: number | null = null;
    for (let i = historicalSamples.length - 1; i >= 0; i--) {
      if (historicalSamples[i].status === "OPERATIONAL") break;
      streakStart = new Date(historicalSamples[i].checkedAt).getTime();
    }
    firstFailMs = streakStart ?? nowMs;
    firstFailureAtMap.set(key, firstFailMs);
  }

  // Only escalate to Major Outage if the service has been continuously down for >= 24 hours
  return nowMs - firstFailMs >= OUTAGE_ESCALATION_MS ? "OUTAGE" : "DEGRADED";
}

function parseHostPort(rawHost: string, defaultPort: number): { host: string; port: number } {
  try {
    if (rawHost.includes("://")) {
      const u = new URL(rawHost);
      return { host: u.hostname, port: u.port ? Number(u.port) : defaultPort };
    }
    const [h, p] = rawHost.split(":");
    return { host: h.trim(), port: p ? Number(p) : defaultPort };
  } catch {
    return { host: rawHost.trim(), port: defaultPort };
  }
}

async function probeTcpPort(host: string, port: number): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: PROBE_TIMEOUT_MS });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve({ ok, latencyMs: Math.max(1, Date.now() - start) });
    };
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

async function runAllProbes(): Promise<ProbeResult[]> {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://masdika.id";

  // Load configured service endpoints from Setting table in one query
  const endpointSettings = await prisma.setting
    .findMany({
      where: {
        key: {
          in: [
            "rustfs_endpoint",
            "wa_gateway_url",
            "wa_gateway_enabled",
            "ai_gateway_enabled",
            "ai_gateway_upstream_url",
            "smtp_host",
            "smtp_port",
          ],
        },
      },
      select: { key: true, value: true },
    })
    .catch(() => []);

  const settingsMap = new Map(endpointSettings.map((s) => [s.key, s.value]));
  const rustfsEndpoint = settingsMap.get("rustfs_endpoint") || process.env.RUSTFS_ENDPOINT || "";
  const waGatewayUrl = settingsMap.get("wa_gateway_url") || process.env.WA_GATEWAY_URL || "";
  const aiUpstreamUrl = settingsMap.get("ai_gateway_upstream_url") || process.env.AI_GATEWAY_UPSTREAM_URL || "";
  const smtpHost = settingsMap.get("smtp_host") || process.env.SMTP_HOST || "";
  const smtpPort = Number(settingsMap.get("smtp_port") || process.env.SMTP_PORT || 587);

  // 1. Primary DB probe (used by portal & core services)
  const dbProbe = await timedProbe(async () => {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  });

  const dbHealthy = dbProbe.ok;
  const dbLatency = dbProbe.latencyMs;

  const [
    websiteProbe,
    paymentProbe,
    ticketProbe,
    vpsProbe,
    natVpsProbe,
    appPlatformProbe,
    managedAppsProbe,
    managedDbProbe,
    objectStorageProbe,
    cdnProbe,
    dnsProbe,
    emailProbe,
    waProbe,
    aiProbe,
  ] = await Promise.all([
    // Main Website HTTP probe (try local Next.js listener first to avoid K8s hairpin NAT timeout, then external URL)
    timedProbe(async () => {
      const localPort = process.env.PORT || "3000";
      try {
        return await probeHttpEndpoint(`http://127.0.0.1:${localPort}/api/health`);
      } catch {
        return await probeHttpEndpoint(`${siteUrl.replace(/\/$/, "")}/api/health`);
      }
    }),

    // Payment & Billing
    timedProbe(async () => {
      const methods = await prisma.paymentMethod.count({ where: { isActive: true } });
      return { methods };
    }),

    // Ticketing & Support
    timedProbe(async () => {
      await prisma.supportTicket.count();
      return true;
    }),

    // Cloud VPS (Proxmox VE) — real TCP check on active Proxmox nodes + job queue
    timedProbe(async () => {
      const servers = await prisma.proxmoxServer.findMany({
        where: { isActive: true },
        select: { id: true, host: true },
      });
      const failedJobs = await prisma.backgroundJob.count({
        where: { type: "PROVISION_VPS", status: "FAILED", updatedAt: { gte: oneHourAgo } },
      });
      let reachableNodes = 0;
      if (servers.length > 0) {
        const checks = await Promise.all(
          servers.map((srv) => {
            const { host, port } = parseHostPort(srv.host, 8006);
            return probeTcpPort(host, port);
          })
        );
        reachableNodes = checks.filter((c) => c.ok).length;
      }
      return { activeNodes: servers.length, reachableNodes, failedJobs };
    }),

    // NAT VPS (K3s Edge)
    timedProbe(async () => {
      await prisma.natVpsService.count({ where: { status: "RUNNING" } });
      return true;
    }),

    // App Platform (PaaS)
    timedProbe(async () => {
      const failedDeploys = await prisma.appPlatformDeployment.count({
        where: { status: "FAILED", updatedAt: { gte: oneHourAgo } },
      });
      return { failedDeploys };
    }),

    // Managed Apps
    timedProbe(async () => {
      await prisma.appService.count({ where: { status: "RUNNING" } });
      return true;
    }),

    // Managed Databases
    timedProbe(async () => {
      await prisma.databaseService.count({ where: { status: "RUNNING" } });
      return true;
    }),

    // Object Storage (S3 / RustFS) — real HTTP probe when endpoint configured
    timedProbe(async () => {
      await prisma.objectStorageService.count({ where: { status: "RUNNING" } });
      if (rustfsEndpoint) {
        const http = await probeHttpEndpoint(rustfsEndpoint);
        return { probedHttp: true, httpOk: http.ok, latencyMs: http.latencyMs };
      }
      return { probedHttp: false, httpOk: true, latencyMs: null as number | null };
    }),

    // File & Edge CDN — real HTTP probe against RustFS/CDN origin when configured
    timedProbe(async () => {
      await prisma.cdnBucket.count();
      if (rustfsEndpoint) {
        const http = await probeHttpEndpoint(rustfsEndpoint);
        return { probedHttp: true, httpOk: http.ok, latencyMs: http.latencyMs };
      }
      return { probedHttp: false, httpOk: true, latencyMs: null as number | null };
    }),

    // DNS & Looking Glass
    timedProbe(async () => {
      await prisma.dnsZone.count();
      return true;
    }),

    // Email & SMTP Relay — real TCP probe if SMTP host configured + 1h delivery error rate
    timedProbe(async () => {
      const [recentLogs, failedLogs] = await Promise.all([
        prisma.emailDeliveryLog.count({ where: { eventTime: { gte: oneHourAgo } } }),
        prisma.emailDeliveryLog.count({
          where: { eventTime: { gte: oneHourAgo }, type: { in: ["BOUNCE", "TRANSIENTFAILURE"] } },
        }),
      ]);
      let smtpOk = true;
      if (smtpHost) {
        const tcp = await probeTcpPort(smtpHost, Number.isFinite(smtpPort) ? smtpPort : 587);
        smtpOk = tcp.ok;
      }
      return { recentLogs, failedLogs, smtpOk };
    }),

    // WhatsApp OTP Gateway — real HTTP probe if WA_GATEWAY_URL configured + 1h error rate
    timedProbe(async () => {
      const [recentLogs, failedLogs] = await Promise.all([
        prisma.whatsAppDeliveryLog.count({ where: { eventTime: { gte: oneHourAgo } } }),
        prisma.whatsAppDeliveryLog.count({
          where: { eventTime: { gte: oneHourAgo }, status: "FAILED" },
        }),
      ]);
      let gatewayOk = true;
      if (waGatewayUrl) {
        const http = await probeHttpEndpoint(waGatewayUrl);
        gatewayOk = http.ok;
      }
      return { recentLogs, failedLogs, gatewayOk };
    }),

    // AI Gateway & API Hub — real HTTP probe to upstream URL + 1h error rate
    timedProbe(async () => {
      const [activeModels, recentRequests, failedRequests] = await Promise.all([
        prisma.aiModel.count({ where: { isActive: true } }),
        prisma.aiUsageLog.count({ where: { createdAt: { gte: oneHourAgo } } }),
        prisma.aiUsageLog.count({ where: { createdAt: { gte: oneHourAgo }, statusCode: { gte: 500 } } }),
      ]);
      let upstreamOk = true;
      if (aiUpstreamUrl) {
        const http = await probeHttpEndpoint(aiUpstreamUrl);
        upstreamOk = http.ok;
      }
      return {
        enabled: settingsMap.get("ai_gateway_enabled") !== "false",
        activeModels,
        recentRequests,
        failedRequests,
        upstreamOk,
      };
    }),
  ]);

  const results: ProbeResult[] = [];

  // Core Platform
  results.push({
    key: "main-website",
    name: "Masdika Main Website",
    description: "Public marketing pages, documentation, and edge web routing (masdika.id).",
    group: "core",
    status: websiteProbe.ok && websiteProbe.value.ok
      ? websiteProbe.value.latencyMs > 1200 ? "DEGRADED" : "OPERATIONAL"
      : dbHealthy ? "DEGRADED" : "OUTAGE",
    latencyMs: websiteProbe.ok ? websiteProbe.value.latencyMs : websiteProbe.latencyMs,
    detail: websiteProbe.ok && websiteProbe.value.ok
      ? `HTTP ${websiteProbe.value.statusCode} • Sidoarjo Edge`
      : "Direct probe fallback active",
  });

  results.push({
    key: "client-portal",
    name: "Masdika Client Portal",
    description: "Customer dashboard, authentication, IAM, and workspace APIs.",
    group: "core",
    status: !dbHealthy ? "OUTAGE" : dbLatency > 800 ? "DEGRADED" : "OPERATIONAL",
    latencyMs: dbLatency,
    detail: dbHealthy ? "Auth & Dashboard Ready" : "Database connection degraded",
  });

  results.push({
    key: "payment-system",
    name: "Payment & Billing Engine",
    description: "Top-up checkout, automated PAYG hourly billing, and invoice generation.",
    group: "core",
    status: !paymentProbe.ok ? "OUTAGE" : paymentProbe.value.methods === 0 ? "DEGRADED" : "OPERATIONAL",
    latencyMs: paymentProbe.latencyMs,
    detail: paymentProbe.ok
      ? "Checkout & Billing Ready"
      : "Billing probe failed",
  });

  results.push({
    key: "ticketing-channel",
    name: "Ticketing & Support Channel",
    description: "Customer support tickets, incident updates, and live helpdesk routing.",
    group: "core",
    status: ticketProbe.ok ? "OPERATIONAL" : "OUTAGE",
    latencyMs: ticketProbe.latencyMs,
    detail: ticketProbe.ok ? "Helpdesk Queue Ready" : "Support subsystem unreachable",
  });

  // Cloud Compute & Containers
  results.push({
    key: "cloud-vps",
    name: "Cloud VPS (Proxmox VE)",
    description: "Dedicated KVM virtual machines with NVMe storage and private VPC.",
    group: "compute",
    status: !vpsProbe.ok
      ? "OUTAGE"
      : vpsProbe.value.activeNodes === 0 ||
        vpsProbe.value.reachableNodes === 0 ||
        vpsProbe.value.failedJobs >= 5
      ? "DEGRADED"
      : "OPERATIONAL",
    latencyMs: vpsProbe.latencyMs,
    detail: vpsProbe.ok
      ? vpsProbe.value.reachableNodes > 0
        ? "Hypervisor Cluster Online"
        : "Hypervisor nodes unreachable"
      : "Hypervisor cluster probe failed",
  });

  results.push({
    key: "nat-vps",
    name: "NAT VPS (K3s Edge)",
    description: "Lightweight isolated containers with port forwarding and custom domains.",
    group: "compute",
    status: natVpsProbe.ok ? "OPERATIONAL" : "OUTAGE",
    latencyMs: natVpsProbe.latencyMs,
    detail: natVpsProbe.ok ? "K3s Edge Cluster Online" : "NAT VPS probe failed",
  });

  results.push({
    key: "app-platform",
    name: "App Platform (PaaS)",
    description: "Git-to-Container deployments with BuildKit CI/CD and auto-SSL.",
    group: "compute",
    status: !appPlatformProbe.ok
      ? "OUTAGE"
      : appPlatformProbe.value.failedDeploys >= 5
      ? "DEGRADED"
      : "OPERATIONAL",
    latencyMs: appPlatformProbe.latencyMs,
    detail: appPlatformProbe.ok
      ? "BuildKit & PaaS Ready"
      : "App Platform probe failed",
  });

  results.push({
    key: "managed-apps",
    name: "Managed Applications",
    description: "1-Click AI agents, workflow engines, and gateways with zero-downtime scaling.",
    group: "compute",
    status: managedAppsProbe.ok ? "OPERATIONAL" : "OUTAGE",
    latencyMs: managedAppsProbe.latencyMs,
    detail: managedAppsProbe.ok ? "Container Runtime Online" : "Managed Apps probe failed",
  });

  results.push({
    key: "managed-db",
    name: "Managed Databases",
    description: "Isolated MySQL, PostgreSQL, Redis, and MongoDB clusters.",
    group: "compute",
    status: managedDbProbe.ok ? "OPERATIONAL" : "OUTAGE",
    latencyMs: managedDbProbe.latencyMs,
    detail: managedDbProbe.ok ? "Database Engine Online" : "Database probe failed",
  });

  // Storage, Network & APIs
  results.push({
    key: "object-storage",
    name: "Object Storage (S3)",
    description: "S3-compatible object buckets, IAM credentials, and presigned URLs.",
    group: "network",
    status: !objectStorageProbe.ok
      ? "OUTAGE"
      : !objectStorageProbe.value.httpOk
      ? "DEGRADED"
      : "OPERATIONAL",
    latencyMs: objectStorageProbe.ok && objectStorageProbe.value.latencyMs !== null
      ? objectStorageProbe.value.latencyMs
      : objectStorageProbe.latencyMs,
    detail: objectStorageProbe.ok
      ? objectStorageProbe.value.httpOk
        ? "S3 API & Buckets Ready"
        : "S3 endpoint degraded"
      : "Object Storage probe failed",
  });

  results.push({
    key: "file-cdn",
    name: "File & Edge CDN",
    description: "Global edge asset caching and high-throughput media delivery.",
    group: "network",
    status: !cdnProbe.ok ? "OUTAGE" : !cdnProbe.value.httpOk ? "DEGRADED" : "OPERATIONAL",
    latencyMs: cdnProbe.ok && cdnProbe.value.latencyMs !== null
      ? cdnProbe.value.latencyMs
      : cdnProbe.latencyMs,
    detail: cdnProbe.ok
      ? cdnProbe.value.httpOk
        ? "Edge Asset Delivery Ready"
        : "CDN origin degraded"
      : "CDN probe failed",
  });

  results.push({
    key: "dns-looking-glass",
    name: "DNS & AS63859 Edge",
    description: "Authoritative DNS zones, BGP peering, and Sidoarjo Looking Glass.",
    group: "network",
    status: dnsProbe.ok ? "OPERATIONAL" : "OUTAGE",
    latencyMs: dnsProbe.latencyMs,
    detail: dnsProbe.ok ? "AS63859 BGP & DNS Online" : "DNS probe failed",
  });

  const emailErrorRate =
    emailProbe.ok && emailProbe.value.recentLogs >= 10
      ? emailProbe.value.failedLogs / emailProbe.value.recentLogs
      : 0;
  results.push({
    key: "email-smtp",
    name: "Email & SMTP Relay",
    description: "Transactional SMTP relay, DKIM signing, and webmail delivery.",
    group: "network",
    status: !emailProbe.ok
      ? "OUTAGE"
      : !emailProbe.value.smtpOk || emailErrorRate > 0.35
      ? "DEGRADED"
      : "OPERATIONAL",
    latencyMs: emailProbe.latencyMs,
    detail: emailProbe.ok
      ? emailProbe.value.smtpOk
        ? "KumoMTA & SMTP Ready"
        : "SMTP port unreachable"
      : "SMTP relay probe failed",
  });

  const waErrorRate =
    waProbe.ok && waProbe.value.recentLogs >= 10
      ? waProbe.value.failedLogs / waProbe.value.recentLogs
      : 0;
  results.push({
    key: "whatsapp-otp",
    name: "WhatsApp OTP Gateway",
    description: "Multi-device WhatsApp messaging API and OTP verification webhook.",
    group: "network",
    status: !waProbe.ok
      ? "OUTAGE"
      : !waProbe.value.gatewayOk || waErrorRate > 0.35
      ? "DEGRADED"
      : "OPERATIONAL",
    latencyMs: waProbe.latencyMs,
    detail: waProbe.ok
      ? waProbe.value.gatewayOk
        ? "Multi-Device API Online"
        : "Gateway API unreachable"
      : "WhatsApp gateway probe failed",
  });

  const aiErrorRate =
    aiProbe.ok && aiProbe.value.recentRequests >= 10
      ? aiProbe.value.failedRequests / aiProbe.value.recentRequests
      : 0;
  results.push({
    key: "ai-gateway",
    name: "AI Gateway",
    description: "Unified multi-model LLM routing, token metering, and budget guard.",
    group: "network",
    status: !aiProbe.ok
      ? "OUTAGE"
      : !aiProbe.value.enabled || !aiProbe.value.upstreamOk || aiProbe.value.activeModels === 0 || aiErrorRate > 0.35
      ? "DEGRADED"
      : "OPERATIONAL",
    latencyMs: aiProbe.latencyMs,
    detail: aiProbe.ok
      ? aiProbe.value.upstreamOk
        ? "LLM Router & Gateway Online"
        : "Upstream AI provider degraded"
      : "AI Gateway probe failed",
  });

  return results;
}

const GROUP_META: Record<ServiceGroupKey, { title: string; subtitle: string }> = {
  core: {
    title: "Core Website & Client Portal",
    subtitle: "Public web presence, customer dashboard, billing engine, and support channels.",
  },
  compute: {
    title: "Cloud Compute & Containers",
    subtitle: "Hypervisors, Kubernetes edge nodes, PaaS deployments, and managed databases.",
  },
  network: {
    title: "Storage, Network & APIs",
    subtitle: "S3 object storage, CDN, DNS/BGP edge, messaging relays, and AI Gateway.",
  },
};

export async function getLiveSystemStatus(forceRefresh = false): Promise<SystemStatusSnapshot> {
  const nowMs = Date.now();
  const canBypassCache = forceRefresh && nowMs - lastForceRefreshAt >= FORCE_REFRESH_COOLDOWN_MS;

  if (!canBypassCache && cachedSnapshot && nowMs - cachedSnapshot.fetchedAt < CACHE_TTL_MS) {
    return cachedSnapshot.data;
  }

  if (canBypassCache) {
    lastForceRefreshAt = nowMs;
  }

  const now = new Date();
  const probes = await runAllProbes();

  // Persist snapshot at most once every 5 minutes (safe if table not yet migrated)
  const shouldPersist = nowMs - lastPersistedAt >= PERSIST_INTERVAL_MS;
  if (shouldPersist) {
    lastPersistedAt = nowMs;
    try {
      await prisma.serviceHealthCheck.createMany({
        data: probes.map((p) => ({
          serviceKey: p.key,
          status: p.status,
          latencyMs: p.latencyMs,
          message: p.detail,
          checkedAt: now,
        })),
      });
    } catch {
      // Ignore if migration hasn't run yet in local environment
    }
  }

  // Load 90-day historical samples
  const ninetyDaysAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (DAYS_WINDOW - 1)));
  let historicalSamples: Array<{ serviceKey: string; status: string; message: string | null; checkedAt: Date }> = [];
  try {
    historicalSamples = await prisma.serviceHealthCheck.findMany({
      where: { checkedAt: { gte: ninetyDaysAgo } },
      select: { serviceKey: true, status: true, message: true, checkedAt: true },
      orderBy: { checkedAt: "asc" },
    });
  } catch {
    historicalSamples = [];
  }

  const samplesByKey = new Map<string, Array<{ status: string; checkedAt: Date }>>();
  for (const sample of historicalSamples) {
    const arr = samplesByKey.get(sample.serviceKey) ?? [];
    arr.push({ status: sample.status, checkedAt: sample.checkedAt });
    samplesByKey.set(sample.serviceKey, arr);
  }

  const items: ServiceStatusItem[] = probes.map((probe) => {
    const keySamples = samplesByKey.get(probe.key) ?? [];
    const stabilizedStatus = stabilizeProbeStatus(probe.key, probe.status, keySamples, nowMs);
    const { bars, uptimePercent } = build90DayUptimeBars(
      keySamples,
      stabilizedStatus,
      now
    );
    return {
      ...probe,
      status: stabilizedStatus,
      uptimePercent,
      history: bars,
    };
  });

  if (shouldPersist) {
    dispatchStatusTransitionAlerts(items, now).catch((err) =>
      console.warn("[StatusAlert] Failed to dispatch transition alerts:", err)
    );
  }

  const groupKeys: ServiceGroupKey[] = ["core", "compute", "network"];
  const groups: ServiceStatusGroup[] = groupKeys.map((gKey) => {
    const groupServices = items.filter((item) => item.group === gKey);
    return {
      key: gKey,
      title: GROUP_META[gKey].title,
      subtitle: GROUP_META[gKey].subtitle,
      overallStatus: computeGroupOverallStatus(groupServices.map((s) => s.status)),
      services: groupServices,
    };
  });

  const systemOverall = computeSystemOverallStatus(items);
  const latencies = items.map((s) => s.latencyMs).filter((v): v is number => typeof v === "number");
  const uptimes = items.map((s) => s.uptimePercent).filter((v): v is number => typeof v === "number");

  const serviceNameMap = new Map(items.map((item) => [item.key, item.name]));
  const incidents = synthesizeRecentIncidents(
    historicalSamples,
    serviceNameMap,
    items.map((i) => ({ key: i.key, name: i.name, status: i.status, detail: i.detail })),
    now
  );

  const snapshot: SystemStatusSnapshot = {
    overallStatus: systemOverall.overallStatus,
    headline: systemOverall.headline,
    subtitle: systemOverall.subtitle,
    updatedAt: now.toISOString(),
    refreshIntervalSeconds: 30,
    summary: {
      total: items.length,
      operational: items.filter((s) => s.status === "OPERATIONAL").length,
      degraded: items.filter((s) => s.status === "DEGRADED").length,
      outage: items.filter((s) => s.status === "OUTAGE").length,
      averageLatencyMs:
        latencies.length > 0
          ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
          : null,
      overallUptimePercent:
        uptimes.length > 0
          ? Math.round((uptimes.reduce((a, b) => a + b, 0) / uptimes.length) * 100) / 100
          : null,
    },
    groups,
    incidents,
  };

  cachedSnapshot = { data: snapshot, fetchedAt: nowMs };
  return snapshot;
}

const STATUS_ALERT_STATES_KEY = "status_alert_states";

async function dispatchStatusTransitionAlerts(items: ServiceStatusItem[], now: Date): Promise<void> {
  const prevSetting = await prisma.setting
    .findUnique({ where: { key: STATUS_ALERT_STATES_KEY } })
    .catch(() => null);

  const nextStates: Record<string, HealthState> = {};
  for (const item of items) {
    nextStates[item.key] = item.status;
  }

  // First time initialization: seed baseline states without sending alerts
  if (!prevSetting) {
    await prisma.setting
      .upsert({
        where: { key: STATUS_ALERT_STATES_KEY },
        update: { value: JSON.stringify(nextStates) },
        create: { key: STATUS_ALERT_STATES_KEY, value: JSON.stringify(nextStates) },
      })
      .catch(() => {});
    return;
  }

  let prevStates: Record<string, HealthState> = {};
  try {
    prevStates = JSON.parse(prevSetting.value) || {};
  } catch {
    prevStates = {};
  }

  const transitions = items.filter((item) => {
    const prev = prevStates[item.key];
    return prev && prev !== item.status;
  });

  if (transitions.length === 0) return;

  await prisma.setting
    .upsert({
      where: { key: STATUS_ALERT_STATES_KEY },
      update: { value: JSON.stringify(nextStates) },
      create: { key: STATUS_ALERT_STATES_KEY, value: JSON.stringify(nextStates) },
    })
    .catch(() => {});

  const subscribers = await prisma.statusSubscriber
    .findMany({ where: { isActive: true } })
    .catch(() => []);

  if (subscribers.length === 0) return;

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://www.masdika.id";

  for (const item of transitions) {
    const previousStatus = prevStates[item.key];
    await Promise.allSettled(
      subscribers.map((sub) =>
        sendStatusAlertEmail({
          toEmail: sub.email,
          serviceName: item.name,
          currentStatus: item.status,
          previousStatus,
          detail: item.detail,
          unsubscribeUrl: `${baseUrl}/api/status/unsubscribe?token=${encodeURIComponent(sub.unsubscribeToken)}`,
        })
      )
    );
  }

  await prisma.statusSubscriber
    .updateMany({
      where: { id: { in: subscribers.map((s) => s.id) } },
      data: { lastNotifiedAt: now },
    })
    .catch(() => {});
}
