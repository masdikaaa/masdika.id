"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";

interface AnimatedBalanceProps {
  value: number;
  className?: string;
}

/**
 * Smoothly interpolates Rupiah balance using requestAnimationFrame.
 * Reserves the exact final formatted width via an invisible inline-grid layer
 * so the surrounding pill/card never shifts horizontally during counting.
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

  const finalFormatted = formatRupiah(value);
  const activeFormatted = formatRupiah(displayValue);

  return (
    <span className={cn("inline-grid items-center tabular-nums", className)}>
      <span
        aria-hidden="true"
        className="invisible col-start-1 row-start-1 select-none pointer-events-none whitespace-nowrap"
      >
        {finalFormatted}
      </span>
      <span className="col-start-1 row-start-1 whitespace-nowrap">
        {activeFormatted}
      </span>
    </span>
  );
}
