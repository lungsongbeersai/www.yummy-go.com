"use client";

import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CashflowEntry } from "@/services/cashflow";
import { cashflowEntryNote } from "./cashflow-entry-input";
import { formatCashflowAmount, formatCashflowDate } from "./cashflow-ui-utils";

interface CashflowEntryRowsProps {
  entries: CashflowEntry[];
  daily: ReadonlyArray<{ date: string; net: number }>;
  branchLabel: string;
  saving: boolean;
  onOpen: (entry: CashflowEntry) => void;
}

const signed = (value: number, currency: CashflowEntry["currency"]) =>
  `${value < 0 ? "−" : "+"}${formatCashflowAmount(Math.abs(value), currency)}`;

/** One card per day under the day and its net; a row opens the entry. */
export function CashflowEntryRows({ entries, daily, branchLabel, saving, onOpen }: CashflowEntryRowsProps) {
  const { t, i18n } = useTranslation();
  const days = [...new Set(entries.map((entry) => entry.entry_date))];

  return (
    <div data-testid="cashflow-entry-rows" className="flex flex-col gap-4">
      {days.map((day) => {
        const net = daily.find((row) => row.date === day)?.net;
        return <section key={day} className="flex flex-col gap-1.5">
          <h2 className="flex items-center gap-1.5 px-1 text-sm">
            <span className="font-semibold text-muted-foreground">{t(`cashflow.weekdays.${new Date(`${day.slice(0, 10)}T00:00:00Z`).getUTCDay()}`)}</span>
            <span className="min-w-0 flex-1 truncate font-extrabold">{formatCashflowDate(day, i18n.language)}</span>
            {net === undefined ? null : <span className={cn("font-bold tabular-nums", net < 0 ? "text-destructive-text" : "text-success-text")}>{signed(net, "LAK")}</span>}
          </h2>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {entries.filter((entry) => entry.entry_date === day).map((entry) => {
              const income = entry.direction === "income";
              const Icon = income ? ArrowDownLeft : ArrowUpRight;
              const fund = entry.fund_name ? t("cashflow.fund.paidFrom", { name: entry.fund_name }) : "";
              return (
                <li key={entry.entry_uuid} data-entry-uuid={entry.entry_uuid} data-direction={entry.direction}>
                  <Button type="button" variant="ghost" disabled={saving} onClick={() => onOpen(entry)}
                    className="h-auto w-full justify-start gap-3 rounded-none px-3 py-3 text-left">
                    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl",
                      income ? "bg-success/10 text-success-text" : "bg-destructive/10 text-destructive-text")}>
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-bold">{cashflowEntryNote(entry) || entry.category_name}</span>
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {[entry.category_name, fund, branchLabel].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className={cn("shrink-0 text-base font-extrabold tabular-nums", income ? "text-success-text" : "text-destructive-text")}>
                      {signed(income ? entry.amount : -entry.amount, entry.currency)}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>;
      })}
    </div>
  );
}
