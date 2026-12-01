"use client";

import { ArrowDownLeft, ArrowUpRight, CalendarDays, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { CashflowEntry } from "@/services/cashflow";
import { cashflowEntryNote } from "./cashflow-entry-input";
import { formatCashflowAmount, formatCashflowDate } from "./cashflow-ui-utils";

interface CashflowEntryTicketsProps {
  entries: CashflowEntry[];
  saving: boolean;
  onEdit: (entry: CashflowEntry) => void;
  onDelete: (entry: CashflowEntry) => void;
  onSelectCategory: (categoryUuid: string) => void;
}

export function CashflowEntryTickets({ entries, saving, onEdit, onDelete, onSelectCategory }: CashflowEntryTicketsProps) {
  const { t, i18n } = useTranslation();

  return (
    <div data-testid="cashflow-entry-tickets" className="grid min-w-0 items-start gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
      {entries.map((entry) => {
        const income = entry.direction === "income";
        const note = cashflowEntryNote(entry);
        const actionLabel = entry.note || entry.description || entry.category_name;
        const titleId = `cashflow-ticket-${entry.entry_uuid}`;
        const tone = income ? "text-success-text" : "text-destructive-text";

        return (
          <Card key={entry.entry_uuid} role="article" aria-labelledby={titleId}
            data-entry-uuid={entry.entry_uuid} data-direction={entry.direction}
            className="min-w-0 gap-0 p-0 text-sm">
            <div aria-hidden="true" className={cn("h-1 shrink-0", income ? "bg-success" : "bg-destructive")} />
            <CardHeader className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 id={titleId} className="min-w-0">
                <Badge variant="outline" className={cn("h-auto min-h-8 gap-1.5 whitespace-normal border-transparent px-2 py-1 text-sm", tone,
                  income ? "bg-success/10" : "bg-destructive/10")}>
                  {income ? <ArrowDownLeft aria-hidden /> : <ArrowUpRight aria-hidden />}
                  {t(`cashflow.directions.${entry.direction}`)}
                </Badge>
              </h2>
              <time dateTime={entry.entry_date.slice(0, 10)} className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                <CalendarDays className="size-4 shrink-0" aria-hidden />
                {formatCashflowDate(entry.entry_date, i18n.language)}
              </time>
            </CardHeader>
            <CardContent className="flex min-w-0 flex-col gap-4 px-4 py-4">
              <dl className="min-w-0">
                <dt className="text-sm text-muted-foreground">{t("cashflow.fields.amount")}</dt>
                <dd data-entry-amount={entry.entry_uuid} className={cn("mt-1 text-2xl font-bold tabular-nums wrap-anywhere", tone)}>
                  {income ? "+" : "−"}{formatCashflowAmount(entry.amount, entry.currency)}
                </dd>
              </dl>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-sm text-muted-foreground">{t("cashflow.fields.note")}</p>
                <p data-entry-note={entry.entry_uuid} className="whitespace-pre-wrap text-base leading-relaxed wrap-anywhere">{note || "—"}</p>
              </div>
            </CardContent>
            <CardFooter className="flex min-w-0 flex-col items-stretch gap-3 px-4 pb-3">
              <div className="flex min-w-0 flex-col items-start gap-1">
                <span className="text-sm text-muted-foreground">{t("cashflow.fields.category")}</span>
                <Badge asChild variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal px-3 py-2 text-left text-sm">
                  <button type="button" disabled={saving} className="wrap-anywhere disabled:pointer-events-none disabled:opacity-50"
                    onClick={() => onSelectCategory(entry.category_uuid_fk)}>
                    <span className="sr-only">{t(`cashflow.directions.${entry.direction}`)}: </span>{entry.category_name}
                  </button>
                </Badge>
              </div>
              <div aria-hidden="true" className="h-2 bg-perforation" />
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" className="min-h-11 min-w-0" disabled={saving}
                  aria-label={`${t("actions.edit")} ${actionLabel}`} onClick={() => onEdit(entry)}>
                  <Pencil className="size-4 shrink-0" aria-hidden />{t("actions.edit")}
                </Button>
                <Button type="button" variant="ghost" className="min-h-11 min-w-0 text-destructive-text hover:bg-destructive/10 hover:text-destructive-text" disabled={saving}
                  aria-label={`${t("actions.delete")} ${actionLabel}`} onClick={() => onDelete(entry)}>
                  <Trash2 className="size-4 shrink-0" aria-hidden />{t("actions.delete")}
                </Button>
              </div>
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}
