"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { CashflowEntry } from "@/services/cashflow";
import { cashflowEntryNote } from "./cashflow-entry-input";
import { formatCashflowAmount, formatCashflowDate } from "./cashflow-ui-utils";

interface CashflowEntryRowsProps {
  entries: CashflowEntry[];
  saving: boolean;
  onEdit: (entry: CashflowEntry) => void;
  onDelete: (entry: CashflowEntry) => void;
}

export function CashflowEntryRows({ entries, saving, onEdit, onDelete }: CashflowEntryRowsProps) {
  const { t, i18n } = useTranslation();

  return (
    <ul data-testid="cashflow-entry-rows" className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      {entries.map((entry) => {
        const income = entry.direction === "income";
        const label = cashflowEntryNote(entry) || entry.category_name;
        return (
          <li key={entry.entry_uuid} data-entry-uuid={entry.entry_uuid} data-direction={entry.direction}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
            <div className="min-w-0 flex-1 basis-40">
              <p className="truncate font-medium">{label}</p>
              <p className="truncate text-xs text-muted-foreground">
                {formatCashflowDate(entry.entry_date, i18n.language)} · {entry.category_name}
                {entry.fund_name ? ` · ${t("cashflow.fund.paidFrom", { name: entry.fund_name })}` : ""}
              </p>
            </div>
            <span className={`font-bold tabular-nums ${income ? "text-success-text" : "text-destructive-text"}`}>
              {income ? "+" : "−"}{formatCashflowAmount(entry.amount, entry.currency)}
            </span>
            <div className="flex">
              <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" disabled={saving}
                aria-label={`${t("actions.edit")} ${label}`} onClick={() => onEdit(entry)}><Pencil className="size-4" aria-hidden /></Button>
              <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11 text-destructive" disabled={saving}
                aria-label={`${t("actions.delete")} ${label}`} onClick={() => onDelete(entry)}><Trash2 className="size-4" aria-hidden /></Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
