import Link from "next/link";
import { Server, Terminal, Globe, Network, ShieldCheck, ArrowUpCircle, Cpu, HardDrive, ArrowRight } from "lucide-react";
import { NAT_VPS_PLANS, NAT_VPS_OS_TEMPLATES } from "@/lib/nat-vps-plans";
import { formatRupiah } from "@/lib/billing";

export const metadata = {
  title: "NAT VPS (Container-Based) | Masdika Cloud",
  description: "Affordable Kubernetes container NAT VPS starting at Rp 10.000/month with NodePort SSH, Traefik HTTPS custom domains, and zero-data-loss upgrades.",
};

export default function PublicNatVpsPage() {
  return (
    <main className="pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14">
      <section className="py-10 sm:py-14 max-w-6xl mx-auto px-4 sm:px-6 text-center space-y-6">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-cyan-400 text-xs font-bold">
          <Server className="w-3.5 h-3.5" /> Container-Based NAT VPS on Kubernetes
        </div>
        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
          Affordable NAT VPS Starting at <span className="text-cyan-400">{formatRupiah(10000)}/mo</span>
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto">
          High-density Linux containers with dedicated NodePort SSH access, built-in Web Terminal, automatic Traefik HTTPS custom domains (port 443), and collision-free TCP/UDP port forwarding.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/dashboard/nat-vps"
            className="px-6 py-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-sm inline-flex items-center gap-2 transition-all"
          >
            <span>Deploy NAT VPS Now</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      <section className="py-10 sm:py-14 max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-2xl border border-white/10 bg-white/[0.03] space-y-2.5">
            <Terminal className="w-6 h-6 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">Dedicated SSH &amp; Web Terminal</h2>
            <p className="text-xs text-zinc-400">
              Every instance receives a dedicated external SSH port mapped securely to port 22, plus an instant browser terminal.
            </p>
          </div>
          <div className="p-6 rounded-2xl border border-white/10 bg-white/[0.03] space-y-2.5">
            <Globe className="w-6 h-6 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">Traefik HTTPS Custom Domains</h2>
            <p className="text-xs text-zinc-400">
              Attach any custom domain or free subdomain with automated Let&apos;s Encrypt SSL on standard port 443 without ugly port numbers.
            </p>
          </div>
          <div className="p-6 rounded-2xl border border-white/10 bg-white/[0.03] space-y-2.5">
            <ArrowUpCircle className="w-6 h-6 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">Zero-Data-Loss Upgrades</h2>
            <p className="text-xs text-zinc-400">
              Scale CPU, RAM, and persistent HDD storage anytime, or reinstall Ubuntu 24/25/26, Debian 12/13/14, AlmaLinux 9/10, and Alpine.
            </p>
          </div>
        </div>
      </section>

      <section className="pt-10 sm:pt-14 pb-0 max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">Transparent NAT VPS Pricing</h2>
          <p className="text-xs sm:text-sm text-zinc-400">
            Supports {NAT_VPS_OS_TEMPLATES.length} Linux distributions including Debian 13/14, Ubuntu 25/26, and AlmaLinux 10.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {NAT_VPS_PLANS.map((plan) => (
            <div key={plan.code} className="p-5 rounded-2xl border border-white/10 bg-[#101014]/80 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white">{plan.name}</h3>
                  {plan.popular && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-400 text-slate-950">Popular</span>
                  )}
                </div>
                <div className="text-2xl font-extrabold text-cyan-400">
                  {formatRupiah(plan.monthlyPrice)}
                  <span className="text-xs font-normal text-zinc-400">/mo</span>
                </div>
                <p className="text-[11px] text-zinc-500">{formatRupiah(plan.hourlyRate)}/hour Pay-As-You-Go</p>
                <ul className="space-y-1.5 pt-2 text-xs text-zinc-300">
                  <li className="flex items-center gap-2"><Cpu className="w-3.5 h-3.5 text-cyan-400" /> {plan.cpuShares} vCPU Core</li>
                  <li className="flex items-center gap-2"><Server className="w-3.5 h-3.5 text-cyan-400" /> {plan.memoryMb} MB RAM</li>
                  <li className="flex items-center gap-2"><HardDrive className="w-3.5 h-3.5 text-cyan-400" /> {plan.storageGb} GB {plan.storageType}</li>
                  <li className="flex items-center gap-2"><Network className="w-3.5 h-3.5 text-cyan-400" /> {plan.maxPortForwards} Extra Port Forwards</li>
                  <li className="flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5 text-cyan-400" /> {plan.maxDomains} HTTPS Domains</li>
                </ul>
              </div>
              <Link
                href="/dashboard/nat-vps"
                className="w-full py-2.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-400 text-cyan-400 hover:text-slate-950 border border-cyan-500/20 font-bold text-xs text-center transition-all"
              >
                Order {plan.name}
              </Link>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
