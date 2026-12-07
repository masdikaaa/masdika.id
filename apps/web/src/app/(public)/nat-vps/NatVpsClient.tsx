"use client";

import { useState } from "react";
import {
  Server,
  Terminal,
  Globe,
  Network,
  ShieldCheck,
  ArrowUpCircle,
  Cpu,
  HardDrive,
  ArrowRight,
  Zap,
  Gauge,
  Layers,
  CheckCircle2,
  Bot,
  Gamepad2,
  Webhook,
  Code2,
  Database,
  Lock,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import { FadeIn } from "@/components/animations/FadeIn";
import { AnimatedBeam, OrbitalRings } from "@/components/animations/DeploymentAnimations";
import { ProvisioningSection } from "@/components/ui/ProvisioningSection";
import { FaqSection } from "@/components/ui/FaqSection";
import { GlowCtaCard } from "@/components/ui/GlowCtaCard";
import { EnterpriseInfraSection } from "@/components/infra/EnterpriseInfraSection";
import { AntiDdosWorkflowSection } from "@/components/infra/AntiDdosWorkflowSection";
import { NAT_VPS_PLANS, NAT_VPS_OS_TEMPLATES, type NatVpsPlan } from "@/lib/nat-vps-plans";
import { formatRupiah } from "@/lib/billing";
import { cn } from "@/lib/utils";

const NAT_VPS_TERMINAL_LOGS = [
  { time: "00:01", module: "CONFIG", message: "Parsing container NAT VPS plan & OS template..." },
  { time: "00:02", module: "STORAGE", message: "Provisioning persistent rootfs & HDD PVC volume (Zero Data Loss)..." },
  { time: "00:03", module: "NET", message: "Allocating NodePort SSH (30000-32767) on Shared NAT IPv4..." },
  { time: "00:04", module: "QOS", message: "Applying kernel tc ingress/egress bandwidth shaping..." },
  { time: "00:05", module: "SSH", message: "Configuring OpenSSH server & root authentication..." },
  { time: "00:06", module: "HTTPS", message: "Ready for Let's Encrypt HTTPS routes & 20 TCP/UDP ports..." },
  { time: "00:07", module: "READY", message: "ssh root@nat.masdika.node -p 30932", isCommand: true },
];

const NAT_VPS_TERMINAL_STATS = [
  { value: "20 Ports", label: "TCP / UDP NAT" },
  { value: "Auto SSL", label: "HTTPS ROUTES" },
  { value: "100-300M", label: "KERNEL QOS" },
  { value: "Live PTY", label: "WEB TERMINAL" },
];

const SUPPORTED_OS_CARDS = [
  {
    name: "Ubuntu",
    versions: "24.04.5 / 25.10 / 26.04.1",
    icon: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/ubuntu/ubuntu-original.svg",
  },
  {
    name: "Debian",
    versions: "12.15 / 13.8 / 14",
    icon: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/debian/debian-original.svg",
  },
  {
    name: "AlmaLinux",
    versions: "9.9 / 10.3",
    icon: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/almalinux/almalinux-original.svg",
  },
  {
    name: "Rocky Linux",
    versions: "9.9 / 10.3",
    icon: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/rockylinux/rockylinux-original.svg",
  },
  {
    name: "Alpine Linux",
    versions: "3.20.10 / 3.21.10",
    icon: "https://cdn.simpleicons.org/alpinelinux/0D597F",
  },
  {
    name: "Arch Linux",
    versions: "Rolling / Base-Devel",
    icon: "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/archlinux/archlinux-original.svg",
  },
];

const NAT_VPS_FAQS = [
  {
    q: "What is the difference between NAT VPS and Cloud VPS?",
    a: "NAT VPS runs as a high-density isolated Linux container on Kubernetes sharing our public NAT IPv4 gateway via dedicated NodePorts, starting at just Rp 10.000/month. Cloud VPS uses full KVM hardware virtualization with a dedicated IPv4 address.",
  },
  {
    q: "How many ports can I forward on a NAT VPS?",
    a: "Every NAT VPS instance includes 1 dedicated SSH NodePort plus up to 20 extra TCP/UDP port forwards (range 30000-32767) that you can allocate instantly from your dashboard.",
  },
  {
    q: "Can I host websites on standard HTTPS (port 443) without port numbers?",
    a: "Yes! Point your custom domain A record to your assigned NAT gateway IP and attach it in the Domains & Web Routes tab. Our edge gateway automatically issues a Let's Encrypt SSL certificate and proxies HTTPS (443) to your container port.",
  },
  {
    q: "Will I lose my data if I upgrade specs or reinstall the OS?",
    a: "Upgrading CPU, RAM, HDD storage, or bandwidth (100-300 Mbps) is 100% Zero Data Loss. Persistent directories (/root, /home, /var/www, /opt, /srv) remain intact, and you can also choose whether to keep or wipe data when reinstalling.",
  },
  {
    q: "How is bandwidth speed enforced?",
    a: "Each container pod enforces dedicated ingress and egress rate limits at the Linux kernel tc layer (starting at 100 Mbps, upgradeable up to 300 Mbps) so neighboring workloads remain smooth and predictable.",
  },
];

export default function NatVpsClient() {
  const [billingView, setBillingView] = useState<"MONTHLY" | "PAYG">("MONTHLY");

  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 overflow-x-hidden">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">
        {/* ── 0. HERO (Consistent with /vps) ───────────────────────────── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-8 items-start w-full">
            {/* Left - Text & Actions */}
            <div className="max-w-2xl relative z-30 lg:pt-16">
              <div className="mb-6 sm:mb-8">
                <Badge
                  variant="brand"
                  dot
                  dotColor="bg-cyan-400"
                  size="md"
                  className="font-mono uppercase whitespace-nowrap"
                >
                  CONTAINER-BASED NAT COMPUTE
                </Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[68px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                NAT VPS &amp; <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  Instant Linux Containers.
                </span>
              </h1>

              <p className="text-base sm:text-lg md:text-xl mb-8 sm:mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Deploy affordable Kubernetes-powered NAT VPS instances starting at{" "}
                <strong className="text-[var(--text-primary)]">{formatRupiah(10000)}/mo</strong>. Includes dedicated
                NodePort SSH, up to 20 TCP/UDP port forwards, auto Let&apos;s Encrypt HTTPS routes, and live Web Terminal.
              </p>

              <div className="flex flex-wrap items-center gap-4">
                <Button
                  variant="primary"
                  size="lg"
                  href="#pricing"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  View NAT VPS Plans
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/dashboard/nat-vps/new"
                  leftIcon={<Terminal className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Deploy Instance
                </Button>
              </div>
            </div>

            {/* Right - Hero Mascot (nat-vps.webp) with 4 Floating Badges */}
            <div className="relative flex items-center justify-center mt-4 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/nat-vps.webp"
                imageAlt="Masdika – NAT VPS Container Hosting"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  { icon: Network, label: "Shared NAT IP", value: "Public IPv4 NAT" },
                  { icon: Layers, label: "Port Forwarding", value: "Up to 20 Ports" },
                  { icon: Globe, label: "HTTPS Domains", value: "Auto Let's Encrypt" },
                  { icon: ShieldCheck, label: "Availability", value: "98.99% Uptime SLA" },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── 1. VALUE PILLARS (4 Distinct NAT VPS Advantages) ─────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              BUILT FOR DEVELOPERS &amp; BOTS
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
              Maximum Utility at Micro Pricing
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-secondary)]">
              Everything you need for Discord/Telegram bots, API backends, tunnels, game servers, and lightweight microservices.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6 items-stretch">
            {[
              {
                icon: Network,
                title: "20 Extra Port Forwards",
                desc: "Allocate up to 20 collision-free TCP or UDP NodePorts (30000-32767) directly to your container ports.",
              },
              {
                icon: Globe,
                title: "Auto HTTPS Web Routes",
                desc: "Point any domain A record to your assigned NAT IP for automatic Let's Encrypt TLS on standard port 443.",
              },
              {
                icon: ArrowUpCircle,
                title: "Zero-Data-Loss Upgrades",
                desc: "Scale vCPU, RAM, persistent HDD, and kernel tc bandwidth (100-300 Mbps) anytime without losing data.",
              },
              {
                icon: Terminal,
                title: "SSH & Live Web PTY",
                desc: "Connect via standard SSH NodePort or use the built-in macOS-style interactive Web Terminal in your browser.",
              },
            ].map((pillar, i) => (
              <FadeIn key={i} delay={i * 0.08} direction="up" className="h-full">
                <div className="p-6 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] flex items-start gap-4 h-full shadow-sm hover:border-cyan-500/40 transition-colors">
                  <div className="w-11 h-11 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
                    <pillar.icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold text-[var(--text-primary)] mb-1">
                      {pillar.title}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {pillar.desc}
                    </p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 2. NAT ARCHITECTURE SHOWCASE ─────────────────────────────── */}
        <section id="features" className="scroll-mt-24 py-10 sm:py-14 relative z-10">
          <div className="relative rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-6 sm:p-10 lg:p-12 shadow-xl overflow-hidden">
            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-7 space-y-5">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  KUBERNETES NAT ARCHITECTURE
                </span>
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[var(--text-primary)] leading-tight">
                  Isolated Linux Containers with Persistent Storage &amp; Kernel Bandwidth QoS
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Each NAT VPS runs inside a dedicated Kubernetes deployment backed by persistent volumes for{" "}
                  <code className="font-mono text-cyan-600 dark:text-cyan-400">/root</code>,{" "}
                  <code className="font-mono text-cyan-600 dark:text-cyan-400">/home</code>,{" "}
                  <code className="font-mono text-cyan-600 dark:text-cyan-400">/var/www</code>,{" "}
                  <code className="font-mono text-cyan-600 dark:text-cyan-400">/opt</code>, and{" "}
                  <code className="font-mono text-cyan-600 dark:text-cyan-400">/srv</code>. Ingress and egress speeds are shaped at the Linux kernel{" "}
                  <code className="font-mono text-cyan-600 dark:text-cyan-400">tc</code> layer for fair, consistent throughput.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {[
                    "Dedicated SSH NodePort per instance",
                    "Up to 20 extra TCP/UDP port forwards",
                    "Custom domains with Let's Encrypt HTTPS",
                    "Supports 10+ Linux OS versions",
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-2 text-xs sm:text-sm text-[var(--text-primary)] font-medium">
                      <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                {[
                  { icon: Zap, label: "Starting From", value: "Rp 10.000/mo", sub: "Or Rp 14/hr PAYG" },
                  { icon: Network, label: "Port Quota", value: "20 Ports", sub: "TCP & UDP NodePorts" },
                  { icon: Gauge, label: "Bandwidth Tiers", value: "100-300 Mbps", sub: "Kernel tc Shaping" },
                  { icon: HardDrive, label: "Persistent Disk", value: "10-2000 GB", sub: "Zero Data Loss" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-4 sm:p-5 rounded-xl border border-[var(--border-primary)] bg-[var(--surface-secondary)] space-y-1.5 h-full"
                  >
                    <stat.icon className="w-5 h-5 text-cyan-500" />
                    <div className="text-[11px] uppercase tracking-wider font-bold text-[var(--text-secondary)]">
                      {stat.label}
                    </div>
                    <div className="text-base sm:text-lg font-black text-[var(--text-primary)] whitespace-nowrap">
                      {stat.value}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{stat.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ── 3. SUPPORTED LINUX DISTRIBUTIONS ─────────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-2 block">
              OPERATING SYSTEMS
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-primary)]">
              {NAT_VPS_OS_TEMPLATES.length} Ready-to-Boot Linux Templates
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {SUPPORTED_OS_CARDS.map((os) => (
              <div
                key={os.name}
                className="p-4 sm:p-5 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] flex flex-col items-center text-center gap-2.5 hover:border-cyan-500/40 transition-colors"
              >
                <img referrerPolicy="no-referrer" src={os.icon} alt={os.name} className="w-9 h-9 object-contain" />
                <div>
                  <div className="text-sm font-bold text-[var(--text-primary)]">{os.name}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] font-mono mt-0.5">{os.versions}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── 3B. SUPPORTED WORKLOADS & ISOLATION ──────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-2 block">
              SUPPORTED WORKLOADS
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-[var(--text-primary)]">
              What You Can Run on Nat Vps
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Full Linux environment with Docker Engine, persistent storage, and strict tenant isolation.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-5">
            {[
              {
                icon: Layers,
                title: "Docker & Docker Compose",
                desc: "Run docker ps, docker run, docker build, and docker compose up -d out of the box with persistent /var/lib/docker storage.",
              },
              {
                icon: Code2,
                title: "Web Apps, APIs & HTTPS",
                desc: "Host Node.js, Next.js, Python, Go, PHP/Laravel, Nginx, or Caddy with automatic Let's Encrypt HTTPS custom domains.",
              },
              {
                icon: Database,
                title: "Databases & Caches",
                desc: "Install PostgreSQL, MySQL/MariaDB, Redis, or MongoDB natively or via Docker containers.",
              },
              {
                icon: Bot,
                title: "24/7 Bots & Workers",
                desc: "Keep WhatsApp, Discord, Telegram bots, AI agents, and background queue workers online continuously.",
              },
              {
                icon: Network,
                title: "TCP & UDP Port Forwarding",
                desc: "Allocate up to 20 dedicated external TCP/UDP ports for game servers, gRPC, MQTT, and custom non-HTTP services.",
              },
              {
                icon: Terminal,
                title: "Full OS Persistence & systemctl",
                desc: "Use systemctl, apt/dnf/pacman/apk, and real-time bash history. Packages and configs persist across Stop, Start, and Upgrades.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="p-5 rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] space-y-2"
              >
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center">
                  <item.icon className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">{item.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.04] flex items-start gap-3 text-xs text-[var(--text-secondary)]">
            <Lock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-[var(--text-primary)]">Security &amp; Kernel Isolation:</strong>{" "}
              Containers run unprivileged with strict private-network isolation. Nested hypervisors (Proxmox VE, KVM/QEMU, LXC), host kernel modules, and internal cluster network access are disabled by design.
            </div>
          </div>
        </section>

        {/* ── 4. TRANSPARENT PRICING GRID ──────────────────────────────── */}
        <section id="pricing" className="scroll-mt-24 py-10 sm:py-14 relative z-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8 sm:mb-10">
            <div>
              <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-2 block">
                TRANSPARENT PRICING
              </span>
              <h2 className="text-3xl md:text-4xl font-black text-[var(--text-primary)]">
                Choose Your NAT VPS Plan
              </h2>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Flexible Hourly Pay-As-You-Go or Monthly commitment. All plans include 100 Mbps bandwidth &amp; 20 extra port forwards.
              </p>
            </div>

            <div className="inline-flex p-1 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] w-fit shrink-0">
              {(["MONTHLY", "PAYG"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setBillingView(mode)}
                  className={cn(
                    "px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer",
                    billingView === mode
                      ? "bg-cyan-400 text-slate-950 shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {mode === "MONTHLY" ? "Monthly Estimate" : "Hourly PAYG"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {NAT_VPS_PLANS.map((plan: NatVpsPlan) => (
              <div
                key={plan.code}
                className={cn(
                  "p-5 sm:p-6 rounded-2xl border flex flex-col justify-between space-y-5 transition-all",
                  plan.popular
                    ? "border-cyan-500/60 bg-[var(--surface)] shadow-lg shadow-cyan-500/10"
                    : "border-[var(--border-primary)] bg-[var(--surface)] hover:border-cyan-500/40"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-[var(--text-primary)]">{plan.name}</h3>
                    {plan.popular && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-cyan-400 text-slate-950 uppercase">
                        Popular
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="text-2xl font-black text-cyan-600 dark:text-cyan-400">
                      {billingView === "MONTHLY" ? formatRupiah(plan.monthlyPrice) : formatRupiah(plan.hourlyRate)}
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {billingView === "MONTHLY" ? "/mo" : "/hr"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {billingView === "MONTHLY"
                        ? `~${formatRupiah(plan.hourlyRate)}/hour Pay-As-You-Go`
                        : `${formatRupiah(plan.monthlyPrice)}/month equivalent`}
                    </p>
                  </div>

                  <ul className="space-y-2 pt-2 border-t border-[var(--border-primary)] text-xs text-[var(--text-secondary)]">
                    <li className="flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span><strong className="text-[var(--text-primary)]">{plan.cpuShares} vCPU</strong> Core</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Server className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span><strong className="text-[var(--text-primary)]">{plan.memoryMb >= 1024 ? `${plan.memoryMb / 1024} GB` : `${plan.memoryMb} MB`}</strong> RAM</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <HardDrive className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span><strong className="text-[var(--text-primary)]">{plan.storageGb} GB</strong> {plan.storageType}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Gauge className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span><strong className="text-[var(--text-primary)]">{plan.bandwidthMbps} Mbps</strong> Bandwidth</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Network className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span><strong className="text-[var(--text-primary)]">{plan.maxPortForwards}</strong> Extra Port Forwards</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      <span><strong className="text-[var(--text-primary)]">{plan.maxDomains}</strong> HTTPS Domains</span>
                    </li>
                  </ul>
                </div>

                <Button
                  variant={plan.popular ? "primary" : "secondary"}
                  size="md"
                  href={`/dashboard/nat-vps/new?plan=${plan.code}`}
                  className="w-full justify-center"
                >
                  Deploy {plan.name}
                </Button>
              </div>
            ))}
          </div>
        </section>

        {/* ── 5. IDEAL WORKLOADS & USE CASES ──────────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              IDEAL WORKLOADS
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-[var(--text-primary)] leading-[1.15] mb-3">
              What Can You Run on NAT VPS?
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-secondary)]">
              Designed for always-on developer workloads that need Linux root access, custom TCP/UDP ports, or HTTPS endpoints at minimal cost.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: Bot,
                title: "Discord & Telegram Bots",
                desc: "Keep Node.js, Python, or Go bots online 24/7 with persistent storage and instant Web Terminal debugging.",
              },
              {
                icon: Webhook,
                title: "APIs & Webhook Receivers",
                desc: "Attach custom domains with automatic Let's Encrypt HTTPS (port 443) without exposing NodePort numbers in URLs.",
              },
              {
                icon: Gamepad2,
                title: "Game & Tunnel Nodes",
                desc: "Allocate up to 20 dedicated TCP/UDP ports on your NAT gateway IP for Minecraft proxies, WireGuard, or custom relays.",
              },
              {
                icon: Code2,
                title: "Staging & Microservices",
                desc: "Spin up isolated Ubuntu, Debian, AlmaLinux, Rocky, or Alpine environments in seconds for Rp 14/hour PAYG.",
              },
            ].map((uc, idx) => (
              <FadeIn key={uc.title} delay={idx * 0.08} direction="up" className="h-full">
                <div className="p-6 rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] h-full space-y-3 hover:border-cyan-500/40 transition-colors">
                  <div className="w-10 h-10 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/80 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
                    <uc.icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">{uc.title}</h3>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{uc.desc}</p>
                </div>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 6. ENTERPRISE INFRASTRUCTURE & ANTI-DDOS ─────────────────── */}
        <EnterpriseInfraSection />
        <AntiDdosWorkflowSection />

        {/* ── 7. 3-STEP DEPLOYMENT WORKFLOW (Identical to /vps) ────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-3 block">
              DEPLOYMENT WORKFLOW
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-4">
              Online in Under 60 Seconds
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 relative items-stretch">
            <div className="hidden md:block absolute top-12 left-[15%] right-[15%] h-[2px] bg-slate-200 dark:bg-white/10 overflow-hidden rounded-full">
              <AnimatedBeam />
            </div>

            {[
              {
                step: "01",
                title: "Choose OS & Specs",
                desc: "Select Ubuntu, Debian, AlmaLinux, Rocky, or Alpine along with CPU, RAM, HDD, and bandwidth limits.",
              },
              {
                step: "02",
                title: "Instant Provisioning",
                desc: "Kubernetes mounts your persistent PVC storage, enforces kernel tc QoS, and assigns your SSH NodePort.",
              },
              {
                step: "03",
                title: "Connect & Forward",
                desc: "SSH directly via your assigned NodePort, open the Web Terminal, or map up to 20 ports and HTTPS domains.",
              },
            ].map((st, i) => (
              <FadeIn key={i} delay={i * 0.12} direction="up" className="h-full">
                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] p-6 sm:p-8 text-center shadow-sm hover:border-cyan-500/40 transition-all duration-300 h-full flex flex-col justify-between relative z-10 group">
                  <div>
                    <div className="w-20 h-20 mx-auto rounded-full bg-[var(--surface-secondary)] border border-[var(--border-primary)] flex items-center justify-center mb-6 relative group-hover:scale-110 transition-transform duration-300">
                      <OrbitalRings />
                      <span className="relative z-10 text-3xl font-black bg-gradient-to-br from-cyan-600 to-cyan-400 bg-clip-text text-transparent">
                        {st.step}
                      </span>
                    </div>
                    <h3 className="text-xl font-bold text-[var(--text-primary)] mb-3">{st.title}</h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{st.desc}</p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 6. AUTOMATED PROVISIONING TERMINAL ───────────────────────── */}
        <ProvisioningSection
          subtitle="AUTOMATED PROVISIONING"
          title="One-click, instant NAT container deployment."
          description="Our control panel provisions persistent storage, configures OpenSSH, enforces kernel bandwidth shaping, and exposes NodePorts automatically."
          buttonText="Launch NAT VPS"
          buttonHref="/dashboard/nat-vps/new"
          logs={NAT_VPS_TERMINAL_LOGS}
          stats={NAT_VPS_TERMINAL_STATS}
          terminalTitle="PROVISIONING NAT VPS"
          iconType="vps"
        />

        {/* ── 7. FAQ SECTION ───────────────────────────────────────────── */}
        <FaqSection faqs={NAT_VPS_FAQS} />

        {/* ── 8. FINAL CTA SECTION (pt-10 sm:pt-14 pb-0 per AGENTS.md) ── */}
        <section className="pt-10 sm:pt-14 pb-0 relative z-10 w-full">
          <GlowCtaCard>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 sm:gap-8">
              <div className="max-w-2xl space-y-2.5">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  START DEPLOYING TODAY
                </span>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-[var(--text-primary)] tracking-tight leading-tight">
                  Need Affordable Linux Containers with Full Root Access?
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Launch your NAT VPS in seconds starting at Rp 10.000/month with 20 extra port forwards and automatic HTTPS routing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Button
                  variant="primary"
                  size="lg"
                  href="/dashboard/nat-vps/new"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Deploy NAT VPS
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/vps"
                >
                  Compare Cloud VPS
                </Button>
              </div>
            </div>
          </GlowCtaCard>
        </section>
      </div>
    </div>
  );
}
