'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface HorizontalScrollRowProps {
  children: React.ReactNode;
  className?: string;
  innerClassName?: string;
  isDark?: boolean;
  scrollStep?: number;
}

/**
 * Horizontal scrollable row with hidden scrollbar, mouse-wheel horizontal scrolling,
 * and automatic left/right chevron buttons when content overflows.
 */
export function HorizontalScrollRow({
  children,
  className,
  innerClassName,
  isDark,
  scrollStep = 220,
}: HorizontalScrollRowProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    updateScrollState();

    const handleScroll = () => updateScrollState();
    const handleWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('resize', updateScrollState);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    ro?.observe(el);

    return () => {
      el.removeEventListener('scroll', handleScroll);
      el.removeEventListener('wheel', handleWheel);
      window.removeEventListener('resize', updateScrollState);
      ro?.disconnect();
    };
  }, [updateScrollState, children]);

  const scrollBy = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const btnClass =
    isDark === undefined
      ? 'bg-white/95 dark:bg-zinc-900/95 border-slate-300 dark:border-white/15 text-slate-700 dark:text-zinc-200 hover:text-cyan-500 dark:hover:text-cyan-400'
      : isDark
        ? 'bg-zinc-900/95 border-white/15 text-zinc-200 hover:bg-zinc-800 hover:text-white'
        : 'bg-white/95 border-slate-300 text-slate-700 hover:bg-slate-50';

  const leftFadeClass =
    isDark === undefined
      ? 'bg-gradient-to-r from-slate-100/95 via-slate-100/80 dark:from-[#09090b]/95 dark:via-[#09090b]/80 to-transparent'
      : isDark
        ? 'bg-gradient-to-r from-[#09090b]/95 via-[#09090b]/80 to-transparent'
        : 'bg-gradient-to-r from-slate-100/95 via-slate-100/80 to-transparent';

  const rightFadeClass =
    isDark === undefined
      ? 'bg-gradient-to-l from-slate-100/95 via-slate-100/80 dark:from-[#09090b]/95 dark:via-[#09090b]/80 to-transparent'
      : isDark
        ? 'bg-gradient-to-l from-[#09090b]/95 via-[#09090b]/80 to-transparent'
        : 'bg-gradient-to-l from-slate-100/95 via-slate-100/80 to-transparent';

  return (
    <div className={cn('relative flex items-center min-w-0 max-w-full', className)}>
      {canScrollLeft && (
        <div
          className={cn(
            'absolute left-0 top-0 bottom-0 z-10 flex items-center pl-1 pr-3 rounded-l-[inherit] pointer-events-none',
            leftFadeClass,
          )}
        >
          <button
            type="button"
            onClick={() => scrollBy(-scrollStep)}
            aria-label="Scroll left"
            className={cn(
              'pointer-events-auto h-7 w-7 rounded-lg border flex items-center justify-center shadow-sm backdrop-blur-sm cursor-pointer transition-colors',
              btnClass,
            )}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        className={cn(
          'flex items-center overflow-x-auto no-scrollbar w-full min-w-0',
          canScrollLeft && 'pl-8',
          canScrollRight && 'pr-8',
          innerClassName,
        )}
      >
        {children}
      </div>

      {canScrollRight && (
        <div
          className={cn(
            'absolute right-0 top-0 bottom-0 z-10 flex items-center pr-1 pl-3 rounded-r-[inherit] pointer-events-none',
            rightFadeClass,
          )}
        >
          <button
            type="button"
            onClick={() => scrollBy(scrollStep)}
            aria-label="Scroll right"
            className={cn(
              'pointer-events-auto h-7 w-7 rounded-lg border flex items-center justify-center shadow-sm backdrop-blur-sm cursor-pointer transition-colors',
              btnClass,
            )}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
