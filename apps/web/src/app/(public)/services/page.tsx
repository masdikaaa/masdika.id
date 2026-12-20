"use client";

import Link from "next/link";
import { GlowCtaCard } from "@/components/ui/GlowCtaCard";
import Image from "next/image";
import { 
  Server, 
  Cloud, 
  Shield, 
  Database, 
  Network, 
  Activity, 
  Terminal, 
  ArrowRight, 
  Code, 
  MessageSquare,
  Layout,
  CheckCircle,
  FileText,
  HardDrive
} from "lucide-react";
import { SiKubernetes } from "react-icons/si";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import { FadeIn } from "@/components/animations/FadeIn";


export default function ServicesPage() {
  const PRODUCTS = [
    {
      icon: HardDrive,
      title: "Object Storage",
      type: "Storage",
      percentage: 99,
      description: "S3-compatible object storage with isolated buckets, IAM access keys, presigned URLs, and zero-downtime upgrades.",
      href: "/object-storage"
    },
    {
      icon: Terminal,
      title: "High-Performance VPS",
      type: "IaaS",
      percentage: 99,
      description: "Blazing fast Virtual Private Servers with dedicated resources, SSD & HDD storage options, and root access.",
      href: "/vps"
    },
    {
      icon: Database,
      title: "Managed Database",
      type: "DBaaS",
      percentage: 99,
      description: "Production-ready PostgreSQL, MySQL, MariaDB, Redis, and MongoDB clusters with isolated K3s containers and web GUIs.",
      href: "/managed-db"
    },
    {
      icon: Cloud,
      title: "File CDN",
      type: "PaaS",
      percentage: 99,
      description: "Global edge network to securely host, manage, and deliver your files and media globally with low latency.",
      href: "/file-cdn"
    }
  ];

  const EXPERTISE = [
    {
      icon: Cloud,
      title: "Cloud Architecture",
      percentage: 95,
      description: "Designing and deploying scalable, highly available cloud infrastructures across AWS, GCP, and Azure aligned with strict enterprise SLAs.",
    },
    {
      icon: Server,
      title: "Kubernetes Orchestration",
      percentage: 92,
      description: "Production-ready Kubernetes clusters setup, maintenance, and orchestration using GitOps workflows with ArgoCD and Helm.",
    },
    {
      icon: Activity,
      title: "DevOps & CI/CD",
      percentage: 88,
      description: "Streamlining development lifecycles with modern automation tools, drastically reducing deployment times and human error.",
    },
    {
      icon: Shield,
      title: "Security & Networking",
      percentage: 85,
      description: "Implementing Zero-Trust architectures, multi-cloud VPN meshes (WireGuard), and comprehensive WAF policies for web applications.",
    },
    {
      icon: Database,
      title: "Database Optimization",
      percentage: 90,
      description: "Optimizing relational and NoSQL databases for high-throughput applications, ensuring sub-millisecond query latency and seamless data export & import.",
    },
    {
      icon: Network,
      title: "Serverless Microservices",
      percentage: 92,
      description: "Designing event-driven architectures and API gateways to break down monoliths into scalable, maintainable serverless microservices.",
    }
  ];

  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 overflow-x-hidden">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">

        {/* ── 0. HERO (Identik Patokan Home Page) ────────────────────── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-8 items-start w-full">
            
            {/* Left – Text & Actions */}
            <div className="max-w-2xl relative z-30 lg:pt-20">
              {/* Status pill using shared Badge */}
              <div className="mb-8">
                <Badge variant="brand" dot dotColor="bg-cyan-400" size="md" className="font-mono uppercase">
                  ENTERPRISE CLOUD SERVICES &amp; SOLUTIONS
                </Badge>
              </div>

              {/* Headline H1 (Ukuran sama persis Home Page) */}
              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[70px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                Elevated Architectures <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  &amp; Cloud Solutions.
                </span>
              </h1>

              {/* Subtitle / Lead (Ukuran sama persis Home Page) */}
              <p className="text-lg md:text-xl mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Professional cloud consulting, Kubernetes orchestration, and enterprise digital products engineered to maximize performance, scalability, and seamless operations.
              </p>

              {/* Action Buttons (size="lg" sama persis Home Page) */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-4 w-full sm:w-auto">
                <Button
                  variant="primary"
                  size="lg"
                  href="/contact"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Start a Project
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="#products-section"
                  leftIcon={<Server className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Explore Offerings
                </Button>
              </div>
            </div>

            {/* Right – Hero Avatar (services.webp) with 4 Floating Badges (All 4 Visible on Mobile) */}
            <div className="relative flex items-center justify-center mt-6 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/services.webp"
                imageAlt="Masdika – Services & Solutions"
                imageWidth={1024}
                imageHeight={1024}
                badges={[
                  { icon: Cloud, label: "Enterprise Cloud", value: "Multi-Cloud" },
                  { icon: Shield, label: "SLA Guarantee", value: "98.99% Uptime" },
                  { icon: Activity, label: "DevOps & CI/CD", value: "Zero Downtime" },
                  { icon: SiKubernetes, label: "Kubernetes", value: "Managed K8s" },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── 1. PRODUCTS SECTION (Sama persis patokan Home) ────────────────── */}
        <section id="products-section" className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest mb-4 block text-cyan-600 dark:text-cyan-400">
              Our Products
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] mb-5 leading-[1.15]">
              Enterprise-Grade Digital Infrastructure
            </h2>
            <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed">
              High-performance, fully managed digital products engineered to help your applications scale seamlessly with uncompromising reliability.
            </p>
          </div>

          {/* Products Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {PRODUCTS.map((prod, i) => (
              <div key={i} className="h-full">
                <Link
                  href={prod.href}
                  className="block group h-full rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] hover:border-cyan-500/40 dark:hover:border-cyan-500/30 hover:shadow-xl dark:hover:shadow-[0_0_25px_rgba(6,182,212,0.1)] transition-all duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                >
                  <div className="relative h-full p-6 flex flex-col">
                    <div className="flex items-start justify-between mb-5">
                      <div className="w-11 h-11 rounded-xl flex items-center justify-center border bg-cyan-50 dark:bg-cyan-950/30 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400 group-hover:scale-105 group-hover:border-cyan-500/60 group-hover:bg-cyan-500/10 transition-all duration-300">
                        <prod.icon className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div className="flex items-center gap-2">
                        {prod.type && (
                          <Badge variant="neutral" size="sm">
                            {prod.type}
                          </Badge>
                        )}
                        <Badge variant="success" size="sm" dot>
                          98.99% SLA
                        </Badge>
                      </div>
                    </div>

                    <h3 className="text-base font-bold mb-2 text-[var(--text-primary)] group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                      {prod.title}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed flex-grow mb-5">
                      {prod.description}
                    </p>

                    <div className="flex items-center gap-2 mt-auto text-sm font-semibold text-zinc-500 dark:text-zinc-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-all">
                      <span>View Details</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform text-cyan-500 dark:text-cyan-400" />
                    </div>
                  </div>
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* ── 2. TECHNICAL EXPERTISE SECTION (Sama persis patokan Home) ────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest mb-4 block text-cyan-600 dark:text-cyan-400">
              What I Do
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] mb-5 leading-[1.15]">
              Architectural Expertise &amp; Consulting
            </h2>
            <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed">
              Deep engineering expertise across multi-cloud infrastructure, container automation, and database tuning to ensure high availability.
            </p>
          </div>

          {/* Expertise Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {EXPERTISE.map((exp, i) => (
              <div key={i} className="h-full">
                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] hover:border-cyan-500/40 dark:hover:border-cyan-500/30 hover:shadow-xl dark:hover:shadow-[0_0_25px_rgba(6,182,212,0.1)] transition-all duration-300 hover:-translate-y-1 p-6 flex flex-col justify-between h-full group">
                  <div>
                    <div className="flex items-center justify-between mb-5">
                      <div className="w-11 h-11 rounded-xl flex items-center justify-center border bg-cyan-50 dark:bg-cyan-950/30 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400 group-hover:scale-105 group-hover:border-cyan-500/60 group-hover:bg-cyan-500/10 transition-all duration-300">
                        <exp.icon className="w-5 h-5" strokeWidth={1.5} />
                      </div>

                      {/* Percentage Ring */}
                      <div className="relative w-11 h-11 flex items-center justify-center">
                        <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 36 36">
                          <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" className="text-slate-100 dark:text-white/5" strokeWidth="3" />
                          <circle
                            cx="18"
                            cy="18"
                            r="15"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeDasharray="94.2"
                            strokeDashoffset={94.2 - (94.2 * exp.percentage) / 100}
                            className="text-cyan-500 dark:text-cyan-400"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span className="absolute text-[10px] font-bold text-[var(--text-primary)]">
                          {exp.percentage}%
                        </span>
                      </div>
                    </div>

                    <h3 className="text-base font-bold mb-2 text-[var(--text-primary)] group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                      {exp.title}
                    </h3>

                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {exp.description}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── 3. WORKING PROCESS SECTION (Sama persis patokan Home) ─────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest mb-4 block text-cyan-600 dark:text-cyan-400">
              Workflow
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] leading-[1.15] mb-4">
              How I Deliver Success
            </h2>
            <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed">
              A disciplined, three-stage engineering methodology designed to de-risk projects, automate operations, and scale with confidence.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
            <div className="hidden md:block absolute top-12 left-[15%] right-[15%] h-px bg-[var(--border-primary)] z-0" />

            {[
              {
                title: "Discovery & Architecture",
                desc: "We analyze current infrastructure bottlenecks, define workload requirements, and design resilient cloud architectures.",
                icon: Layout,
              },
              {
                title: "Implementation & Automation",
                desc: "Provisioning infrastructure as code (IaC) with Terraform, configuring Kubernetes clusters, and setting up CI/CD pipelines.",
                icon: Code,
              },
              {
                title: "Optimization & Scaling",
                desc: "Continuous observability, automated security patching, performance benchmarks, and proactive cost optimization.",
                icon: CheckCircle,
              }
            ].map((step, idx) => (
              <FadeIn key={idx} delay={idx * 0.1} direction="up" className="relative z-10 flex flex-col items-center text-center">
                <div className="w-24 h-24 rounded-2xl border border-[var(--border-primary)] bg-[var(--surface)] flex items-center justify-center mb-6 relative">
                  <div className="absolute -top-3 -right-3 w-7 h-7 rounded-lg border border-[var(--border-primary)] bg-[var(--surface-secondary)] flex items-center justify-center text-[11px] font-bold text-[var(--text-muted)]">
                    {String(idx + 1).padStart(2, "0")}
                  </div>
                  <step.icon className="w-8 h-8 text-cyan-600 dark:text-cyan-400" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">{step.title}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-[240px]">{step.desc}</p>
              </FadeIn>
            ))}
          </div>
        </section>

        {/* ── 4. CALL TO ACTION ──────────────────────────────────────────────── */}
        <section className="pt-10 sm:pt-14 pb-0">
          <GlowCtaCard>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
              <div className="max-w-2xl space-y-2.5">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  LET&apos;S COLLABORATE
                </span>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-[var(--text-primary)] tracking-tight leading-tight">
                  Ready to Upgrade Your Cloud Infrastructure?
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Whether you need high-performance compute, managed Kubernetes clusters, or architectural consulting, let&apos;s architect your success today.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-3 w-full sm:w-auto sm:shrink-0">
                <Button
                  variant="primary"
                  size="lg"
                  href="/contact"
                  rightIcon={<ArrowRight className="w-5 h-5" />}
                >
                  Start a Project
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/portfolio"
                >
                  Explore Case Studies
                </Button>
              </div>
            </div>
          </GlowCtaCard>
        </section>

      </div>
    </div>
  );
}
