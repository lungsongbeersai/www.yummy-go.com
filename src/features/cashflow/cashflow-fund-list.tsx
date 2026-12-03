"use client";

import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import type { CashflowFund } from "@/services/cashflow";
import { formatCashflowAmount } from "./cashflow-ui-utils";

export function CashflowFundList({ funds, onSelect }: { funds: CashflowFund[]; onSelect: (fund: CashflowFund) => void }) {
  const { t } = useTranslation();
  if (!funds.length) return <EmptyState title={t("cashflow.fund.empty")} description={t("cashflow.fund.emptyHint")} />;
  const total = funds.reduce((sum, fund) => sum + fund.balance, 0);

  return (
    <section className="flex flex-col gap-3" aria-label={t("cashflow.fund.title")}>
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">{t("cashflow.fund.total")}</p>
        <p className={`text-2xl font-bold tabular-nums ${total < 0 ? "text-destructive-text" : ""}`}>{formatCashflowAmount(total, "LAK")}</p>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {funds.map((fund) => <li key={fund.category_uuid}>
          <Button type="button" variant="ghost" className="h-auto w-full flex-wrap justify-between gap-2 rounded-none px-4 py-3 text-left" onClick={() => onSelect(fund)}>
            <span className="min-w-0">
              <span className="block truncate font-medium">{fund.name}</span>
              <span className="block text-xs text-muted-foreground">
                {t("cashflow.directions.income")} {formatCashflowAmount(fund.income, "LAK")} · {t("cashflow.directions.expense")} {formatCashflowAmount(fund.spent, "LAK")}
              </span>
            </span>
            <span className={`font-bold tabular-nums ${fund.balance < 0 ? "text-destructive-text" : ""}`}>{formatCashflowAmount(fund.balance, "LAK")}</span>
          </Button>
        </li>)}
      </ul>
    </section>
  );
}
