"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";

interface AnimatedBalanceProps {
  value: number;
  className?: string;
}

/**
 * Smoothly interpolates Rupiah balance using requestAnimationFrame with tabular-nums.
 * On initial mount with positive balance, rolls from ~88% of target so the formatted
 * string keeps identical digit count (zero horizontal width shift or glitch).
 */
export function AnimatedBalance({ value, className }: AnimatedBalanceProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);
  const didInitialRollRef = useRef(false);

  useEffect(() => {
    let startValue = currentRef.current;
    const endValue = value;

    if (!didInitialRollRef.current) {
      didInitialRollRef.current = true;
      if (endValue > 0) {
        // Start at 50% of target so digit count stays identical (zero layout shift) while clearly visible
        startValue = Math.floor(endValue * 0.5);
        currentRef.current = startValue;
        setDisplayValue(startValue);
      } else {
        currentRef.current = endValue;
        setDisplayValue(endValue);
        return;
      }
    }

    if (startValue === endValue) return;

    const duration = 950;
    const startTime = performance.now();
    let frameId: number;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 4);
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
