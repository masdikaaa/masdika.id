"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Mail, ShieldCheck, Sparkles, Sun, Moon, Server } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { SectionOrnaments } from "@/components/ui/PremiumBackground";
import { getBrandLogoSrc } from "@/lib/brand";

function GoogleWelcomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  const rawNameParam = searchParams.get("name")?.trim() || "";
  const rawEmailParam = searchParams.get("email")?.trim() || "";
  const rawName = rawNameParam.startsWith("enc:") ? "" : rawNameParam;
  const rawEmail = rawEmailParam.startsWith("enc:") ? "" : rawEmailParam;
  const mode = searchParams.get("mode")?.toLowerCase() === "login" ? "login" : "register";
  const methodParam = searchParams.get("method")?.toLowerCase();
  const method = methodParam === "email" ? "email" : methodParam === "passkey" ? "passkey" : "google";
  const rawNext = searchParams.get("next")?.trim() || "";
  const safeNext = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";
  const targetHref = safeNext || (mode === "register" && method === "email" ? "/login" : "/dashboard");
  const displayName = rawName.slice(0, 60) || "Builder";
  const initialSeconds = mode === "login" ? 3 : 5;

  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    if (secondsLeft <= 0) {
      router.replace(targetHref);
      return;
    }
    const timer = setTimeout(() => {
      setSecondsLeft((s) => s - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft, router, targetHref]);

  const methodLabel =
    method === "passkey" ? "Biometric Passkey" : method === "email" ? "Email & Password" : "Google Sign-In";

  const checklist =
    mode === "login"
      ? [
          {
            icon: ShieldCheck,
            title: "Authentication Verified",
            desc: rawEmail ? `${rawEmail} • ${methodLabel}` : `Signed in via ${methodLabel}`,
          },
          {
            icon: Server,
            title: "Cloud & AI Infrastructure Synced",
            desc: "Cloud VPS, NAT VPS, Managed DB, Apps & AI Gateway ready",
          },
          {
            icon: Sparkles,
            title: "Encrypted Session Active",
            desc: "Your dashboard workspace is unlocked and ready",
          },
        ]
      : [
          {
            icon: ShieldCheck,
            title: method === "email" ? "Email Address Verified" : "Google Account Verified",
            desc: rawEmail || (method === "email" ? "Verified via 6-digit OTP" : "Authenticated via Google OAuth 2.0"),
          },
          {
            icon: Sparkles,
            title: "Cloud & AI Workspace Ready",
            desc: "Cloud VPS, NAT VPS, Managed DB, Apps & AI Gateway unlocked",
          },
          {
            icon: Mail,
            title: "Welcome Email Dispatched",
            desc: "Account confirmation has been sent to your inbox",
          },
        ];

  return (
    <div
      className={cn(
        "min-h-screen w-full flex items-center justify-center p-4 sm:p-6 relative overflow-hidden font-sans selection:bg-cyan-500/30",
        isDark ? "text-white" : "text-slate-900"
      )}
    >
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none z-0 transition-colors duration-500"
        style={{ backgroundColor: isDark ? "#000000" : "#f8fafb" }}
      >
        <SectionOrnaments variant="cta" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className={cn(
          "relative z-10 w-full max-w-lg rounded-2xl sm:rounded-3xl border backdrop-blur-xl p-6 sm:p-9 shadow-2xl",
          isDark
            ? "bg-[#0c0c0e]/95 border-white/10 shadow-[0_25px_60px_rgba(0,0,0,0.85)]"
            : "bg-white/95 border-slate-200/80 shadow-[0_20px_60px_rgba(15,23,42,0.08)]"
        )}
      >
        {/* Header: Brand & Theme Toggle */}
        <div className="flex items-center justify-between mb-7">
          <Link href="/" className="flex items-center transition-transform hover:scale-105">
            <img src={getBrandLogoSrc(isDark)} alt="Masdika Logo" className="h-7 sm:h-8 w-auto" />
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            className={cn(
              "w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer",
              isDark
                ? "bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 hover:bg-cyan-500/20"
                : "bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200"
            )}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Animated Success Checkmark */}
        <div className="flex flex-col items-center text-center">
          <div className="relative mb-5">
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.4, ease: "easeOut" }}
              className={cn(
                "w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center border-2",
                isDark
                  ? "bg-cyan-400/10 border-cyan-400/40 text-cyan-400"
                  : "bg-cyan-50 border-cyan-400 text-cyan-600"
              )}
            >
              <svg className="w-8 h-8 sm:w-10 sm:h-10" viewBox="0 0 24 24" fill="none">
                <motion.path
                  d="M5 13l4 4L19 7"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.5, delay: 0.15, ease: "easeOut" }}
                />
              </svg>
            </motion.div>
            <motion.span
              initial={{ scale: 0.9, opacity: 0.5 }}
              animate={{ scale: 1.35, opacity: 0 }}
              transition={{ duration: 1.2, repeat: Infinity, ease: "easeOut" }}
              className="absolute inset-0 rounded-full border border-cyan-400/40 pointer-events-none"
            />
          </div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.2 }}
          >
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border mb-3",
                isDark
                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
              )}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {mode === "login" ? "Sign-In Verified" : "Registration Successful"}
            </span>
            <h1 className={cn("text-2xl sm:text-3xl font-extrabold tracking-tight", isDark ? "text-white" : "text-slate-900")}>
              {mode === "login" ? `Welcome back, ${displayName}!` : `Welcome, ${displayName}!`}
            </h1>
            <p className={cn("text-xs sm:text-sm mt-2 max-w-md mx-auto leading-relaxed", isDark ? "text-zinc-400" : "text-slate-600")}>
              {mode === "login"
                ? `Signed in securely via ${methodLabel}. Preparing your Masdika Cloud control panel.`
                : method === "email"
                  ? "Your email has been verified and your Masdika Cloud account is ready. Log in to start deploying."
                  : "Your Masdika Cloud account has been created via Google Sign-In and your workspace is ready."}
            </p>
          </motion.div>
        </div>

        {/* Staggered Setup Checklist */}
        <div className="mt-6 space-y-2.5">
          {checklist.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, delay: 0.25 + idx * 0.08 }}
                className={cn(
                  "flex items-center gap-3 p-3 rounded-xl border",
                  isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-slate-50 border-slate-200/90"
                )}
              >
                <div
                  className={cn(
                    "w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border",
                    isDark
                      ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                      : "bg-cyan-50 border-cyan-200 text-cyan-600"
                  )}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                    {item.title}
                  </div>
                  <div className={cn("text-[11px] truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                    {item.desc}
                  </div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              </motion.div>
            );
          })}
        </div>

        {/* CTA & Auto-redirect Progress */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.5 }}
          className="mt-7 space-y-3"
        >
          <button
            type="button"
            onClick={() => router.replace(targetHref)}
            className="w-full py-3 px-4 rounded-xl text-sm font-bold bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            <span>{mode === "register" && method === "email" ? "Log In to Dashboard" : "Go to Dashboard"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="space-y-1.5">
            <div className={cn("h-1 w-full rounded-full overflow-hidden", isDark ? "bg-white/10" : "bg-slate-200")}>
              <motion.div
                initial={{ width: "0%" }}
                animate={{ width: "100%" }}
                transition={{ duration: initialSeconds, ease: "linear" }}
                className="h-full bg-cyan-400 rounded-full"
              />
            </div>
            <p className={cn("text-[11px] text-center", isDark ? "text-zinc-500" : "text-slate-500")}>
              Redirecting automatically in {secondsLeft}s...
            </p>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}

export default function GoogleWelcomePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black" />}>
      <GoogleWelcomeContent />
    </Suspense>
  );
}
