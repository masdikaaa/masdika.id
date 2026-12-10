"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatRupiah } from "@/lib/billing";

interface AnimatedBalanceProps {
  value: number;
  className?: string;
}

function getSameDigitFloor(target: number): number {
  const intTarget = Math.floor(target);
  if (intTarget < 10) return 0;
  const digits = String(intTarget).length;
  const minSameDigits = Math.pow(10, digits - 1);
  return Math.max(minSameDigits, Math.floor(intTarget * 0.6));
}

/**
 * Smoothly interpolates Rupiah balance using requestAnimationFrame.
 * Reserves the exact final formatted width in normal flow while rendering
 * the animated digits inside an out-of-flow `position: absolute` layer,
 * guaranteeing 0.00px container/card movement across all fonts & devices.
 */
export function AnimatedBalance({ value, className }: AnimatedBalanceProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);
  const hasAnimatedPositiveRef = useRef(false);

  useEffect(() => {
    const endValue = Math.max(0, Math.floor(value));
    if (endValue === 0) {
      currentRef.current = 0;
      setDisplayValue(0);
      return;
    }

    let startValue = currentRef.current;

    if (!hasAnimatedPositiveRef.current || startValue === 0) {
      hasAnimatedPositiveRef.current = true;
      startValue = getSameDigitFloor(endValue);
      currentRef.current = startValue;
      setDisplayValue(startValue);
    } else if (String(startValue).length !== String(endValue).length) {
      startValue =
        endValue > startValue
          ? getSameDigitFloor(endValue)
          : Math.min(Math.pow(10, String(endValue).length) - 1, startValue);
      currentRef.current = startValue;
      setDisplayValue(startValue);
    }

    if (startValue === endValue) return;

    const duration = 900;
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
    <span
      className={cn("relative inline-block align-middle tabular-nums whitespace-nowrap", className)}
      style={{ fontVariantNumeric: "tabular-nums", fontFeatureSettings: '"tnum" 1' }}
    >
      {/* Static invisible spacer locks exact final pixel width in document flow */}
      <span aria-hidden="true" className="invisible select-none pointer-events-none whitespace-nowrap">
        {finalFormatted}
      </span>
      {/* Out-of-flow animated digits can never affect container or sibling width */}
      <span className="absolute inset-0 flex items-center whitespace-nowrap">
        {activeFormatted}
      </span>
    </span>
  );
}
