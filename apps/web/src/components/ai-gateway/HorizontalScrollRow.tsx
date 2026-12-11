'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface HorizontalScrollRowProps {
  children: React.ReactNode;
  className?: string;
  innerClassName?: string;
}

/**
 * Horizontal scrollable row with hidden scrollbar, mouse-wheel horizontal scrolling,
 * and automatic left/right chevron buttons when content overflows.
 */
export function HorizontalScrollRow({
  children,
  className,
  innerClassName,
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

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    ro?.observe(el);

    return () => {
      el.removeEventListener('scroll', handleScroll);
      el.removeEventListener('wheel', handleWheel);
      ro?.disconnect();
    };
  }, [updateScrollState, children]);

  const scrollBy = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className={cn('relative flex items-center min-w-0', className)}>
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollBy(-220)}
          aria-label="Scroll left"
          className="absolute left-0 z-10 h-7 w-7 rounded-lg flex items-center justify-center bg-white/90 dark:bg-[#131620]/95 border border-slate-200 dark:border-white/15 text-slate-700 dark:text-zinc-200 hover:text-cyan-500 dark:hover:text-cyan-400 shadow-md backdrop-blur-sm cursor-pointer transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      )}

      <div
        ref={scrollRef}
        className={cn(
          'flex items-center overflow-x-auto scrollbar-none w-full min-w-0',
          canScrollLeft && 'pl-8',
          canScrollRight && 'pr-8',
          innerClassName,
        )}
      >
        {children}
      </div>

      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollBy(220)}
          aria-label="Scroll right"
          className="absolute right-0 z-10 h-7 w-7 rounded-lg flex items-center justify-center bg-white/90 dark:bg-[#131620]/95 border border-slate-200 dark:border-white/15 text-slate-700 dark:text-zinc-200 hover:text-cyan-500 dark:hover:text-cyan-400 shadow-md backdrop-blur-sm cursor-pointer transition-colors"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
