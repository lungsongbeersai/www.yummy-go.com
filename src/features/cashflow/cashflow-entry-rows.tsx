"use client";

import { ArrowDownLeft, ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CashflowEntry } from "@/services/cashflow";
import { cashflowEntryNote } from "./cashflow-entry-input";
import { formatCashflowAmount, formatCashflowDate } from "./cashflow-ui-utils";

interface CashflowEntryRowsProps {
  entries: CashflowEntry[];
  saving: boolean;
  onEdit: (entry: CashflowEntry) => void;
  onDelete: (entry: CashflowEntry) => void;
}

/** One card per day, newest first, as in the list order from the API. */
export function CashflowEntryRows({ entries, saving, onEdit, onDelete }: CashflowEntryRowsProps) {
  const { t, i18n } = useTranslation();
  const days = [...new Set(entries.map((entry) => entry.entry_date))];

  return (
    <div data-testid="cashflow-entry-rows" className="flex flex-col gap-4">
      {days.map((day) => <section key={day} className="flex flex-col gap-1.5">
        <h2 className="px-1 text-sm font-bold">{formatCashflowDate(day, i18n.language)}</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {entries.filter((entry) => entry.entry_date === day).map((entry) => {
            const income = entry.direction === "income";
            const label = cashflowEntryNote(entry) || entry.category_name;
            const Icon = income ? ArrowDownLeft : ArrowUpRight;
            return (
              <li key={entry.entry_uuid} data-entry-uuid={entry.entry_uuid} data-direction={entry.direction}
                className="flex items-center gap-3 px-3 py-2">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full",
                  income ? "bg-success/10 text-success-text" : "bg-destructive/10 text-destructive-text")}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{label}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {entry.category_name}{entry.fund_name ? ` · ${t("cashflow.fund.paidFrom", { name: entry.fund_name })}` : ""}
                  </p>
                </div>
                <div className="flex flex-col items-end sm:flex-row sm:items-center sm:gap-3">
                  <span className={cn("font-bold tabular-nums", income ? "text-success-text" : "text-destructive-text")}>
                    {income ? "+" : "−"}{formatCashflowAmount(entry.amount, entry.currency)}
                  </span>
                  <div className="flex">
                    <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" disabled={saving}
                      aria-label={`${t("actions.edit")} ${label}`} onClick={() => onEdit(entry)}><Pencil className="size-4" aria-hidden /></Button>
                    <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11 text-destructive" disabled={saving}
                      aria-label={`${t("actions.delete")} ${label}`} onClick={() => onDelete(entry)}><Trash2 className="size-4" aria-hidden /></Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>)}
    </div>
  );
}
