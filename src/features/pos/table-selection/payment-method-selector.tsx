"use client";

import { useTranslation } from "react-i18next";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { paymentTabs } from "./payment-dialog-utils";

interface PaymentMethodSelectorProps {
  zeroTotal: boolean;
}

export function PaymentMethodSelector({ zeroTotal }: PaymentMethodSelectorProps) {
  const { t } = useTranslation();
  return (
    <div data-pos-payment-method-selector="true" className="min-w-0">
      <TabsList
        aria-label={t("pos.paymentMethod")}
        data-pos-payment-methods="true"
        className="grid h-auto w-full min-w-0 grid-cols-2 items-stretch gap-2 rounded-lg bg-muted p-1 group-data-horizontal/tabs:h-auto"
      >
        {paymentTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              disabled={zeroTotal && tab.value !== "cash"}
              aria-label={t(tab.labelKey)}
              className="h-auto min-h-11 min-w-0 gap-2 rounded-md px-2 py-2 text-sm font-semibold lg:min-h-12 lg:justify-start lg:px-3"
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
