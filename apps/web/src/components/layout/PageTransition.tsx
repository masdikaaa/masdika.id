"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { PageOrnaments } from "@/components/ui/PremiumBackground";
import { GsapScrollOrchestrator } from "@/components/animations/GsapScrollOrchestrator";

/**
 * Lightweight page transition with scroll-to-top only on client-side route navigation.
 * Does not hide initial SSR paint with opacity: 0 so FCP/LCP remain instant.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isHomePage = pathname === "/";
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [pathname]);

  return (
    <div
      className="flex flex-col min-h-[calc(100vh-64px)] w-full max-w-full relative z-20"
    >
      {!isHomePage && <PageOrnaments />}
      <div className="relative z-10 flex flex-col flex-1 w-full max-w-full min-w-0">
        <GsapScrollOrchestrator>{children}</GsapScrollOrchestrator>
      </div>
    </div>
  );
}
