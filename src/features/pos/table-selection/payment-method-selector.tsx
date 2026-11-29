"use client";

import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { prefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { revealHorizontalItem } from "@/lib/reveal-horizontal-item";
import { cn } from "@/lib/utils";
import { paymentTabs, type PaymentTab } from "./payment-dialog-utils";

interface PaymentMethodSelectorProps {
  value: PaymentTab;
  zeroTotal: boolean;
}

export function PaymentMethodSelector({ value, zeroTotal }: PaymentMethodSelectorProps) {
  const { t } = useTranslation();
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const revealSelected = (animate: boolean) => {
      const selected = viewport.querySelector<HTMLElement>(`[data-pos-payment-method-slide="${value}"]`);
      if (selected) revealHorizontalItem(viewport, selected, animate && !prefersReducedMotion() ? "smooth" : "auto");
    };

    const frame = window.requestAnimationFrame(() => revealSelected(true));
    let viewportWidth = viewport.clientWidth;
    const observer = new ResizeObserver(() => {
      if (viewportWidth === viewport.clientWidth) return;
      viewportWidth = viewport.clientWidth;
      revealSelected(false);
    });
    observer.observe(viewport);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [value, zeroTotal]);

  return (
    <div data-pos-payment-method-selector="true" className="min-w-0">
      <TabsList
        ref={viewportRef}
        aria-label={t("pos.paymentMethod")}
        data-pos-payment-methods="true"
        data-pos-payment-method-viewport="true"
        className={cn(
          "relative grid h-auto w-full min-w-0 auto-cols-[calc((100%_-_0.5rem)/2)] grid-flow-col grid-rows-1 items-stretch touch-pan-x snap-x snap-proximity scroll-px-1 justify-start gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-lg bg-muted p-1 [scrollbar-width:none] [-webkit-overflow-scrolling:touch] group-data-horizontal/tabs:h-auto [&::-webkit-scrollbar]:hidden",
          zeroTotal && "overflow-x-hidden",
        )}
        onFocusCapture={(event) => {
          const tab = event.target.closest<HTMLElement>("[data-pos-payment-method-slide]");
          if (tab && viewportRef.current) revealHorizontalItem(viewportRef.current, tab);
        }}
      >
        {paymentTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              data-pos-payment-method-slide={tab.value}
              disabled={zeroTotal && tab.value !== "cash"}
              aria-label={t(tab.labelKey)}
              className="h-auto min-h-11 min-w-0 snap-start gap-2 rounded-md px-2 py-2 text-sm font-semibold lg:min-h-12 lg:justify-start lg:px-3"
            >
              <Icon aria-hidden="true" />
              <span className="min-w-0 whitespace-normal text-center leading-snug lg:text-left">{t(tab.labelKey)}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
    </div>
  );
}
