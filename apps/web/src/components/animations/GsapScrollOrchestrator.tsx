"use client";

import React from "react";

/**
 * Lightweight scroll container wrapper for public pages.
 * Intentionally avoids GSAP ScrollTrigger & synchronous getBoundingClientRect()
 * loops during hydration so mobile LCP/TBT and Style & Layout stay fast.
 */
export function GsapScrollOrchestrator({ children }: { children: React.ReactNode }) {
  return <div className="relative">{children}</div>;
}
