"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { revealHorizontalItem } from "@/lib/reveal-horizontal-item";

const INITIAL_POSITION = { overflow: false, left: false, right: false };

interface TableFilterRailProps {
  children: ReactNode;
  selectedValue: string;
}

export function TableFilterRail({ children, selectedValue }: TableFilterRailProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(INITIAL_POSITION);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const maximum = Math.max(0, rail.scrollWidth - rail.clientWidth);
      const left = Math.min(maximum, Math.max(0, rail.scrollLeft));
      const next = {
        overflow: maximum > 2,
        left: left > 2,
        right: left < maximum - 2,
      };
      setPosition(current => current.overflow === next.overflow && current.left === next.left && current.right === next.right ? current : next);
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(measure); };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(rail);
    if (rail.firstElementChild) observer?.observe(rail.firstElementChild);
    rail.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      rail.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const rail = railRef.current;
      const selected = rail?.querySelector<HTMLElement>('[data-slot="toggle-group-item"][data-state="on"]');
      if (rail && selected) revealHorizontalItem(rail, selected, prefersReducedMotion() ? "auto" : "smooth");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedValue]);

  return (
    <div data-slot="table-filter-rail" data-scrollable={position.overflow} className="relative min-w-0" dir="ltr">
      <div
        ref={railRef}
        data-slot="table-filter-viewport"
        className="touch-pan-x overflow-x-auto overflow-y-hidden overscroll-x-contain px-3 py-1 scroll-px-3 [scrollbar-width:none] [-webkit-overflow-scrolling:touch] sm:px-1 sm:scroll-px-1 [&::-webkit-scrollbar]:hidden"
        onFocusCapture={event => {
          const chip = event.target.closest<HTMLElement>('[data-slot="toggle-group-item"]');
          if (chip && railRef.current) revealHorizontalItem(railRef.current, chip);
        }}
      >
        {children}
      </div>
      {/* Edge fades hint at more chips without adding a scrollbar below the row. */}
      {position.left ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-linear-to-r from-card to-transparent dark:from-background" /> : null}
      {position.right ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-3 bg-linear-to-l from-card to-transparent dark:from-background" /> : null}
    </div>
  );
}
