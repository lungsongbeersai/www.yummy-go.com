"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { prefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { cn } from "@/lib/utils";
import { paymentTabs, type PaymentTab } from "./payment-dialog-utils";

interface PaymentMethodSelectorProps {
  value: PaymentTab;
  zeroTotal: boolean;
  onValueChange: (value: string) => void;
}

const METHODS_PER_PAGE = 2;

export function PaymentMethodSelector({ value, zeroTotal, onValueChange }: PaymentMethodSelectorProps) {
  const { t } = useTranslation();
  const viewportRef = useRef<HTMLDivElement>(null);
  const settleTimerRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const selectedIndex = Math.max(0, paymentTabs.findIndex((tab) => tab.value === value));
  const selectedPage = Math.floor(selectedIndex / METHODS_PER_PAGE);
  const pageCount = Math.ceil(paymentTabs.length / METHODS_PER_PAGE);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const alignSelected = (animate: boolean) => {
      if (window.matchMedia("(min-width: 64rem)").matches) {
        viewport.scrollLeft = 0;
        return;
      }
      const selected = viewport.querySelector<HTMLElement>(`[data-pos-payment-method-slide="${value}"]`);
      if (!selected) return;
      const target = viewport.scrollLeft + selected.getBoundingClientRect().left - viewport.getBoundingClientRect().left
        - (viewport.clientWidth - selected.offsetWidth) / 2;
      programmaticScrollRef.current = true;
      viewport.scrollTo({ left: target, behavior: animate && !prefersReducedMotion() ? "smooth" : "auto" });
    };

    alignSelected(true);
    let viewportWidth = viewport.clientWidth;
    const observer = new ResizeObserver(() => {
      if (viewportWidth === viewport.clientWidth) return;
      viewportWidth = viewport.clientWidth;
      alignSelected(false);
    });
    observer.observe(viewport);
    return () => {
      observer.disconnect();
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, [value]);

  const handleScroll = () => {
    if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      const viewport = viewportRef.current;
      if (!viewport || window.matchMedia("(min-width: 64rem)").matches) return;
      // Arrow, tap and keyboard selections scroll through other slides on their
      // way to the target. Only a user scroll should select an intermediate one.
      if (programmaticScrollRef.current) {
        programmaticScrollRef.current = false;
        return;
      }
      const center = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
      const slides = Array.from(viewport.querySelectorAll<HTMLButtonElement>("[data-pos-payment-method-slide]"));
      const enabledSlides = slides.filter((slide) => !slide.disabled);
      // Both rows share a horizontal center. Preserve the selected row when
      // swiping pages instead of always choosing the first option in a column.
      const sameRow = enabledSlides.filter((slide) =>
        Number(slide.dataset.posPaymentMethodRow) === selectedIndex % METHODS_PER_PAGE,
      );
      const nearest = (sameRow.length ? sameRow : enabledSlides).reduce<HTMLButtonElement | null>((current, slide) => {
        const distance = (element: HTMLButtonElement) => {
          const bounds = element.getBoundingClientRect();
          return Math.abs(bounds.left + bounds.width / 2 - center);
        };
        return !current || distance(slide) < distance(current) ? slide : current;
      }, null);
      const nextValue = nearest?.dataset.posPaymentMethodSlide;
      if (nextValue && nextValue !== value) onValueChange(nextValue);
    }, 160);
  };

  return (
    <div data-pos-payment-method-selector="true" className="min-w-0">
      <div className="grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-1 lg:block">
        <Button
          type="button"
          variant="outline"
          size="icon"
          data-pos-payment-method-prev="true"
          aria-label={t("pos.previousPaymentMethod")}
          className="size-11 rounded-full lg:hidden"
          disabled={zeroTotal || selectedPage === 0}
          onClick={() => onValueChange(paymentTabs[Math.max(0, selectedIndex - METHODS_PER_PAGE)].value)}
        >
          <ChevronLeft />
        </Button>
        <TabsList
          ref={viewportRef}
          aria-label={t("pos.paymentMethod")}
          data-pos-payment-methods="true"
          data-pos-payment-method-viewport="true"
          className={cn(
            "relative grid h-auto w-full min-w-0 auto-cols-[100%] grid-flow-col grid-rows-2 touch-pan-x snap-x snap-mandatory scroll-px-1 justify-start gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-lg bg-muted p-1 [scrollbar-width:none] [-webkit-overflow-scrolling:touch] group-data-horizontal/tabs:h-auto [&::-webkit-scrollbar]:hidden lg:auto-cols-auto lg:grid-flow-row lg:grid-cols-1 lg:grid-rows-none lg:gap-1 lg:overflow-visible",
            zeroTotal && "overflow-x-hidden",
          )}
          onPointerDown={() => { programmaticScrollRef.current = false; }}
          onWheel={() => { programmaticScrollRef.current = false; }}
          onScroll={handleScroll}
        >
          {paymentTabs.map((tab, index) => {
            const Icon = tab.icon;
            return (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                data-pos-payment-method-slide={tab.value}
                data-pos-payment-method-page={Math.floor(index / METHODS_PER_PAGE)}
                data-pos-payment-method-row={index % METHODS_PER_PAGE}
                disabled={zeroTotal && tab.value !== "cash"}
                aria-label={t(tab.labelKey)}
                className="h-11 min-w-0 snap-center gap-2 rounded-md px-2 text-sm font-semibold lg:h-12 lg:justify-start lg:px-3"
              >
                <Icon aria-hidden="true" />
                <span className="whitespace-normal text-center leading-snug lg:text-left">{t(tab.labelKey)}</span>
              </TabsTrigger>
            );
          })}
        </TabsList>
        <Button
          type="button"
          variant="outline"
          size="icon"
          data-pos-payment-method-next="true"
          aria-label={t("pos.nextPaymentMethod")}
          className="size-11 rounded-full lg:hidden"
          disabled={zeroTotal || selectedPage === pageCount - 1}
          onClick={() => onValueChange(paymentTabs[Math.min(paymentTabs.length - 1, selectedIndex + METHODS_PER_PAGE)].value)}
        >
          <ChevronRight />
        </Button>
      </div>
      <div aria-hidden="true" className="mt-1.5 flex justify-center gap-1.5 lg:hidden">
        {Array.from({ length: pageCount }, (_, page) => (
          <span key={page} className={cn("h-1.5 rounded-full", page === selectedPage ? "w-5 bg-primary" : "w-1.5 bg-border")} />
        ))}
      </div>
    </div>
  );
}
