"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";

interface AnimatedBalanceProps {
  value: number;
  className?: string;
}

/**
 * Smoothly interpolates Rupiah balance changes using requestAnimationFrame
 * with tabular-nums so digits never jitter horizontally.
 * Skips initial mount hydration changes so first paint has zero flicker.
 */
export function AnimatedBalance({ value, className }: AnimatedBalanceProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);
  const hasHydratedBalanceRef = useRef(value > 0);

  useEffect(() => {
    const startValue = currentRef.current;
    const endValue = value;

    // On initial mount/hydration from 0 -> fetched balance, snap cleanly without jitter
    if (!hasHydratedBalanceRef.current) {
      hasHydratedBalanceRef.current = true;
      currentRef.current = endValue;
      setDisplayValue(endValue);
      return;
    }

    if (startValue === endValue) return;

    const duration = 420;
    const startTime = performance.now();
    let frameId: number;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startValue + (endValue - startValue) * eased);
      currentRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        currentRef.current = endValue;
        setDisplayValue(endValue);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value]);

  return <span className={cn("tabular-nums", className)}>{formatRupiah(displayValue)}</span>;
}
