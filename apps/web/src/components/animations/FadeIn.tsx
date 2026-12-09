"use client";

import { type ReactNode } from "react";

interface FadeInProps {
  children: ReactNode;
  direction?: "up" | "down" | "left" | "right" | "none";
  delay?: number;
  duration?: number;
  className?: string;
}

/**
 * Lightweight zero-dependency FadeIn container.
 * Renders immediately without importing framer-motion or hiding SSR content with opacity: 0.
 */
export function FadeIn({
  children,
  className = "",
}: FadeInProps) {
  return <div className={className}>{children}</div>;
}
