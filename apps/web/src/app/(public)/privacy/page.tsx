"use client";

import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import Link from 'next/link';
import Image from 'next/image';
import { Shield, Lock, Eye, Server, FileText, ArrowRight, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { HeroAvatarFrame } from "@/components/ui/HeroAvatarFrame";

export default function PrivacyPolicyPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return (
    <div className="flex flex-col min-h-screen pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14 overflow-x-hidden">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 flex-1">

        {/* ── 0. HERO (Identik Patokan Events, Vacancies & design.md) ────────── */}
        <section className="relative pt-0 pb-8 sm:pb-12 flex items-center">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-8 items-start w-full">

            {/* Left – Text & Actions */}
            <div className="max-w-2xl relative z-30 lg:pt-20">
              {/* Status pill using shared Badge */}
              <div className="mb-8">
                <Badge variant="brand" dot dotColor="bg-cyan-400" size="md" className="font-mono uppercase">
                  DATA INTEGRITY &amp; PRIVACY
                </Badge>
              </div>

              {/* Headline H1 (Ukuran sama persis Home Page) */}
              <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-5xl xl:text-6xl 2xl:text-[70px] font-black tracking-tight leading-[1.08] text-balance mb-4 text-[var(--text-primary)]">
                Enterprise Privacy <br />
                <span className="bg-gradient-to-r from-cyan-400 via-cyan-300 to-cyan-100 bg-clip-text text-transparent">
                  Policy &amp; Security.
                </span>
              </h1>

              {/* Subtitle / Lead (Ukuran sama persis Home Page) */}
              <p className="text-lg md:text-xl mb-10 max-w-xl leading-relaxed text-[var(--text-secondary)] font-normal">
                Transparent data handling, strict GDPR alignment, and zero-knowledge infrastructure protection across all Masdika cloud services.
              </p>

              {/* Action Buttons (size="lg" sama persis Home Page) */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 sm:gap-4 w-full sm:w-auto">
                <Button
                  variant="primary"
                  size="lg"
                  href="#privacy-content"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Read Policy Terms
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  href="/contact"
                  leftIcon={<Shield className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
                >
                  Privacy Inquiries
                </Button>
              </div>
            </div>

            {/* Right – Hero Avatar (privacy-policy.webp) with Floating Badges */}
            <div className="relative flex items-center justify-center mt-6 lg:mt-0 lg:self-center">
              <HeroAvatarFrame
                imageSrc="/images/mascots/privacy-policy.webp"
                imageAlt="Masdika – Privacy Policy"
                imageWidth={1536}
                imageHeight={1024}
                badges={[
                  { icon: Lock, label: "Encryption Standard", value: "AES-256 / TLS 1.3" },
                  { icon: Shield, label: "Compliance", value: "GDPR & ISO Aligned" },
                  { icon: Server, label: "Data Sovereignty", value: "Zero Log Policy" },
                  { icon: Eye, label: "Transparency", value: "User Controlled" },
                ]}
              />
            </div>
          </div>
        </section>

        {/* ── 1. CONTENT (Document details) ────────── */}
        <div id="privacy-content" className="max-w-4xl mx-auto pt-4 sm:pt-6 scroll-mt-28">
          
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 mb-8 sm:mb-10 pb-4 border-b border-[var(--border-primary)]">
            <div className="inline-flex items-center gap-2 sm:gap-2.5 text-xs sm:text-sm font-mono font-semibold text-[var(--text-secondary)] whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse shrink-0" />
              <span>Last Updated: June 28, 2026</span>
            </div>
            <span className="text-xs font-mono font-bold px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20 whitespace-nowrap shrink-0">
              V3.1 GDPR
            </span>
          </div>

          <div className="space-y-6 sm:space-y-8 relative z-10">
            
            {/* Section 1 */}
            <div className="bg-[var(--surface)] border border-[var(--border-primary)] rounded-2xl p-6 sm:p-8 shadow-sm hover:border-cyan-500/30 transition-all">
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400">
                  <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  1. Information We Collect
                </h2>
              </div>
              <div className="space-y-3 text-sm sm:text-base leading-relaxed text-[var(--text-secondary)] font-normal">
                <p>
                  When you use Masdika Cloud services (including Cloud VPS, Object Storage, and File CDN), we collect specific types of information to provide and improve our services:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-[var(--text-secondary)]">
                  <li><strong className="text-[var(--text-primary)] font-bold">Account Information:</strong> Name, email address, and billing details provided during registration.</li>
                  <li><strong className="text-[var(--text-primary)] font-bold">Usage Data:</strong> API request logs, bandwidth consumption, and storage metrics to ensure fair usage and generate accurate invoices.</li>
                  <li><strong className="text-[var(--text-primary)] font-bold">Technical Data:</strong> IP addresses, browser types, and access times for security monitoring and fraud prevention.</li>
                </ul>
              </div>
            </div>

            {/* Section 2 */}
            <div className="bg-[var(--surface)] border border-[var(--border-primary)] rounded-2xl p-6 sm:p-8 shadow-sm hover:border-cyan-500/30 transition-all">
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400">
                  <Server className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  2. How We Use Your Data
                </h2>
              </div>
              <div className="space-y-3 text-sm sm:text-base leading-relaxed text-[var(--text-secondary)] font-normal">
                <p>
                  We strictly use your collected information for the following operational purposes:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-[var(--text-secondary)]">
                  <li>To provision, maintain, and monitor the performance of your subscribed cloud infrastructure.</li>
                  <li>To process transactions, manage account balances, and deliver automated billing invoices.</li>
                  <li>To send critical service announcements, security alerts, and support responses.</li>
                  <li>To detect, investigate, and prevent fraudulent transactions or abuse of our network infrastructure.</li>
                </ul>
              </div>
            </div>

            {/* Section 3 */}
            <div className="bg-[var(--surface)] border border-[var(--border-primary)] rounded-2xl p-6 sm:p-8 shadow-sm hover:border-cyan-500/30 transition-all">
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400">
                  <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  3. Data Security &amp; Storage
                </h2>
              </div>
              <div className="space-y-3 text-sm sm:text-base leading-relaxed text-[var(--text-secondary)] font-normal">
                <p>
                  Security is deeply ingrained in our architecture. We implement industry-standard security measures to protect your personal information and stored data:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-[var(--text-secondary)]">
                  <li><strong className="text-[var(--text-primary)] font-bold">Encryption:</strong> All passwords and sensitive API keys are hashed and encrypted (AES-256) at rest. All network transmissions are secured via TLS/SSL.</li>
                  <li><strong className="text-[var(--text-primary)] font-bold">Isolation:</strong> Customer servers and storage buckets are strictly isolated. We do not inspect the contents of your Cloud VPS or File CDN unless legally compelled or explicitly requested by you for technical support.</li>
                  <li><strong className="text-[var(--text-primary)] font-bold">Data Sovereignty:</strong> Unless otherwise specified, your primary data is hosted securely within our designated data centers and is subject to local compliance laws.</li>
                </ul>
              </div>
            </div>

            {/* Section 4 */}
            <div className="bg-[var(--surface)] border border-[var(--border-primary)] rounded-2xl p-6 sm:p-8 shadow-sm hover:border-cyan-500/30 transition-all">
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400">
                  <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  4. Third-Party Sharing
                </h2>
              </div>
              <div className="space-y-3 text-sm sm:text-base leading-relaxed text-[var(--text-secondary)] font-normal">
                <p>
                  We <strong className="text-[var(--text-primary)] font-bold">do not sell</strong> your personal information. We may share necessary data exclusively with trusted third-party service providers (such as payment gateways like Duitku) strictly for processing your payments and delivering our core services. All third parties are bound by strict confidentiality agreements.
                </p>
              </div>
            </div>

            {/* Section 5 */}
            <div className="bg-[var(--surface)] border border-[var(--border-primary)] rounded-2xl p-6 sm:p-8 shadow-sm hover:border-cyan-500/30 transition-all">
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400">
                  <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  5. Your Rights &amp; Contact
                </h2>
              </div>
              <div className="space-y-3 text-sm sm:text-base leading-relaxed text-[var(--text-secondary)] font-normal">
                <p>
                  You have the right to access, update, or request the deletion of your personal data at any time. If you wish to terminate your account or have privacy-related inquiries, please contact our Data Protection Officer at:
                </p>
                <div className="pt-1">
                  <div className="px-4 py-2.5 rounded-xl border border-cyan-500/20 bg-cyan-500/5 inline-block">
                    <a href="mailto:me@masdika.id" className="font-bold text-sm text-cyan-600 dark:text-cyan-400 hover:underline">
                      me@masdika.id
                    </a>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 6 */}
            <div className="bg-[var(--surface)] border border-[var(--border-primary)] rounded-2xl p-6 sm:p-8 shadow-sm hover:border-cyan-500/30 transition-all">
              <div className="flex items-center gap-3.5 mb-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-500/30 text-cyan-600 dark:text-cyan-400">
                  <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  6. Billing &amp; Refunds
                </h2>
              </div>
              <div className="space-y-3 text-sm sm:text-base leading-relaxed text-[var(--text-secondary)] font-normal">
                <p>
                  For your security, we do not store full credit card numbers or sensitive payment details on our servers. All transactions are handled by secure third-party gateways. <strong className="text-[var(--text-primary)] font-bold">Please note that all payments for our services (VPS, Managed Database, Managed Applications, File CDN, Object Storage, etc.) are final and non-refundable.</strong>
                </p>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
