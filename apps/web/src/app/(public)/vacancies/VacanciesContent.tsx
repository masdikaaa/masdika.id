"use client";

import Image from "next/image";
import { GlowCtaCard } from "@/components/ui/GlowCtaCard";
import { motion } from "framer-motion";
import { 
  Briefcase, 
  ArrowRight, 
  ShieldCheck, 
  Globe, 
  Server, 
  Zap, 
  Layers, 
  Terminal, 
  Building2,
  CheckCircle2
} from "lucide-react";
import { OpportunityGrid } from "@/components/ui/OpportunityGrid";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";
import type { Opportunity } from "@prisma/client";

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" as const } }
};

export function VacanciesContent({ opportunities }: { opportunities: Opportunity[] }) {
  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 overflow-x-hidden">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">

        {/* ── 0. HERO (Identik Patokan Home Page & design.md) ────────── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-8 items-start w-full">
            
            {/* Left – Text & Actions */}
            <div className="max-w-2xl relative z-30 lg:pt-20">
              {/* Status pill using shared Badge */}
              <div className="mb-8">
                <Badge variant="brand" dot dotColor="bg-cyan-400" size="md" className="font-mono uppercase">
                  ACTIVE CAREER OPENINGS
                </Badge>
              </div>

              {/* Headline H1 (Ukuran sama persis Home Page) */}
              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[70px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                Top Career &amp; <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  Tech Vacancies.
                </span>
              </h1>

              {/* Subtitle / Lead (Ukuran sama persis Home Page) */}
              <p className="text-lg md:text-xl mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Discover curated IT career opportunities, cloud engineering roles, and DevOps positions designed to accelerate your engineering journey.
              </p>

              {/* Action Buttons (size="lg" sama persis Home Page) */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-4 w-full sm:w-auto">
                <Button
                  variant="primary"
                  size="lg"
                  href="#vacancies-grid"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Explore Vacancies
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/contact"
                  leftIcon={<Briefcase className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Post a Vacancy
                </Button>
              </div>
            </div>

            {/* Right – Hero Avatar (job-vacancies.webp) with 4 Floating Badges */}
            <div className="relative flex items-center justify-center mt-6 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/job-vacancies.webp"
                imageAlt="Masdika – Job Vacancies"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  { icon: ShieldCheck, label: "Verified Roles", value: "Direct Tech Leads" },
                  { icon: Globe, label: "Work Flexibility", value: "Remote & Hybrid" },
                  { icon: Server, label: "Target Tracks", value: "DevOps & Cloud" },
                  { icon: Zap, label: "Direct Apply", value: "1-Click LinkedIn" },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── 1. VACANCIES GRID SECTION ──────────────────────────────── */}
        <section id="vacancies-grid" className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest mb-4 block text-cyan-600 dark:text-cyan-400">
              Active Listings
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] mb-5 leading-[1.15]">
              Verified Career Openings
            </h2>
            <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed">
              Browse and apply for high-impact engineering opportunities across cloud infrastructure, site reliability, and DevOps automation.
            </p>
          </div>

          <OpportunityGrid opportunities={opportunities} emptyType="JOBS" />
        </section>

        {/* ── 2. FOCUS ENGINEERING DOMAINS ────────────────────────────── */}
        <section className="py-10 sm:py-14 relative z-10">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest mb-4 block text-cyan-600 dark:text-cyan-400">
              Target Specialties
            </span>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black text-[var(--text-primary)] mb-5 leading-[1.15]">
              Core Disciplines We Track
            </h2>
            <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed">
              We focus on roles that demand real-world infrastructure mastery, container orchestration, and automated deployment pipelines.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: Server,
                title: "Cloud Infrastructure",
                desc: "AWS, GCP, Azure multi-region architectures, VPC networking, and Terraform IaC deployments."
              },
              {
                icon: Terminal,
                title: "DevOps & CI/CD",
                desc: "GitLab CI, GitHub Actions, ArgoCD GitOps pipelines, and automated artifact delivery."
              },
              {
                icon: Layers,
                title: "Kubernetes & K3s",
                desc: "Container orchestration, ingress controllers, service meshes, and bare-metal cluster management."
              },
              {
                icon: Building2,
                title: "SysAdmin & Linux",
                desc: "Hardened Debian, Ubuntu, and RedHat servers, WireGuard VPNs, and production database clustering."
              }
            ].map((domain, idx) => (
              <div
                key={idx}
                className="h-full"
              >
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--surface)] hover:border-cyan-500/40 transition-colors duration-200 p-6 sm:p-8 flex flex-col items-center text-center h-full group">
                  <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-6 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400 group-hover:scale-110 transition-transform duration-300">
                    <domain.icon className="w-7 h-7" strokeWidth={1.75} />
                  </div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                    {domain.title}
                  </h3>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    {domain.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── 3. RECRUITER / HIRING PARTNER CTA ───────────────────────── */}
        <section className="pt-10 sm:pt-14 pb-0">
          <GlowCtaCard>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
              <div className="max-w-2xl space-y-2.5">
                <span className="text-xs font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400 block">
                  RECRUITERS &amp; EMPLOYERS
                </span>
                <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-[var(--text-primary)] tracking-tight leading-tight">
                  Hiring Cloud &amp; DevOps Engineers?
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
                  Reach top tech talent in our developer network. Share your open roles with skilled cloud practitioners and systems engineers.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-3 w-full sm:w-auto sm:shrink-0">
                <Button
                  variant="primary"
                  size="lg"
                  href="/contact"
                  rightIcon={<ArrowRight className="w-5 h-5" />}
                >
                  Submit a Vacancy
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/resume"
                >
                  View Engineer Profile
                </Button>
              </div>
            </div>
          </GlowCtaCard>
        </section>

      </div>
    </div>
  );
}
