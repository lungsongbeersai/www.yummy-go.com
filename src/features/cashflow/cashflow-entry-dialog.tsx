"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Check, Plus, Tag, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FormattedNumberInput } from "@/components/common/formatted-number-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { businessDateInputValue } from "@/lib/format";
import { createUuid } from "@/lib/uuid";
import type { CashflowCategory, CashflowDirection, CashflowEntry, CashflowFund, SaveCashflowEntryInput } from "@/services/cashflow";
import { cashflowEntryNote, compactCashflowEntryInput } from "./cashflow-entry-input";
import { CashflowSelectField } from "./cashflow-workspace";
import { cashflowAmountValue, formatCashflowAmount, isCashflowDate } from "./cashflow-ui-utils";

/** What survives a branch switch; category and fund belong to one branch. */
export interface CashflowEntryDraft {
  direction: CashflowDirection;
  date: string;
  amount: string;
  note: string;
}

interface CashflowEntryDialogProps {
  branchOptions: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
  canSelectBranch: boolean;
  draft?: CashflowEntryDraft | null;
  onBranchChange: (branchUuid: string, draft: CashflowEntryDraft) => void;
  /** Resolves to the new category's uuid, or null when it could not be saved. */
  onAddCategory: (name: string) => Promise<string | null>;
  onDelete: (entry: CashflowEntry) => void;
  branchUuid: string;
  branchLabel: string;
  editing: CashflowEntry | null;
  initialDirection: CashflowDirection;
  categories: CashflowCategory[];
  funds: CashflowFund[];
  initialFundUuid?: string;
  categoriesLoading: boolean;
  open: boolean;
  saving: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onSave: (input: SaveCashflowEntryInput) => Promise<void>;
}

export function CashflowEntryDialog({ branchOptions, canSelectBranch, draft, onBranchChange, onAddCategory, onDelete, branchUuid, branchLabel, editing, initialDirection, categories, funds, initialFundUuid = "", categoriesLoading, open, saving, error, onOpenChange, onSave }: CashflowEntryDialogProps) {
  const { t } = useTranslation();
  const [entryUuid] = useState(() => editing?.entry_uuid || createUuid());
  const [direction, setDirection] = useState<CashflowDirection>(editing?.direction ?? draft?.direction ?? initialDirection);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [categoryUuid, setCategoryUuid] = useState(editing?.category_uuid_fk ?? "");
  const [date, setDate] = useState(editing?.entry_date.slice(0, 10) ?? draft?.date ?? businessDateInputValue());
  const [amount, setAmount] = useState(editing ? String(editing.amount) : draft?.amount ?? "");
  const [note, setNote] = useState(editing ? cashflowEntryNote(editing) : draft?.note ?? "");
  const [fundUuid, setFundUuid] = useState(editing ? editing.fund_uuid_fk ?? "" : initialFundUuid);
  const [confirmShort, setConfirmShort] = useState(false);
  const category = categories.find((row) => row.category_uuid === categoryUuid &&
    (row.is_active || row.category_uuid === editing?.category_uuid_fk) && (row.direction === "both" || row.direction === direction));
  const amountValue = cashflowAmountValue(amount);
  // Category is optional: without one the backend files the entry under "General".
  const valid = Boolean(branchUuid && (!categoryUuid || category) && isCashflowDate(date) && amountValue !== null);
  const currency = editing?.currency ?? "LAK";

  // Fund balances are in LAK; an edit gets its own saved amount back first.
  const balanceOf = (uuid: string) => (funds.find((row) => row.category_uuid === uuid)?.balance ?? 0)
    + (editing?.fund_uuid_fk === uuid ? editing.base_amount : 0);
  const short = Boolean(fundUuid && currency === "LAK" && amountValue !== null && amountValue > balanceOf(fundUuid));

  function submit(allowShort = false) {
    if (!valid || saving || amountValue === null) return;
    if (short && !allowShort) { setConfirmShort(true); return; }
    void onSave(compactCashflowEntryInput({ branchUuid, entryUuid, editing, category: category ?? null,
      generalLabel: t("cashflow.generalCategory"), direction, date, amount: amountValue, note, fundUuid }));
  }

  const income = direction === "income";
  const choices = categories.filter((row) => (row.is_active || row.category_uuid === editing?.category_uuid_fk) &&
    (row.direction === "both" || row.direction === direction));
  const box = "min-h-14 rounded-xl bg-muted/40 text-base";
  const tone = income ? "bg-success text-success-foreground hover:bg-success/90" : "bg-destructive text-destructive-foreground hover:bg-destructive/90";

  async function addCategory() {
    const name = newCategory?.trim();
    if (!name || saving) return;
    const uuid = await onAddCategory(name);
    if (!uuid) return;
    setCategoryUuid(uuid);
    setNewCategory(null);
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent showCloseButton={false} className="font-lao !left-0 !top-0 flex h-dvh max-h-dvh w-full max-w-full !translate-x-0 !translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-muted p-0 sm:max-w-full">
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <header className="flex shrink-0 items-center gap-2 bg-primary px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-primary-foreground">
          <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" disabled={saving}
            aria-label={t("actions.close")} onClick={() => onOpenChange(false)}><ArrowLeft className="size-5" aria-hidden /></Button>
          <DialogTitle className="text-lg font-bold">{t(editing ? "cashflow.editEntry" : "cashflow.form.title")}</DialogTitle>
          <DialogDescription className="sr-only">{branchLabel}</DialogDescription>
          {editing ? <Button type="button" variant="ghost" size="icon" className="ml-auto min-h-11 min-w-11" disabled={saving}
            aria-label={t("actions.delete")} onClick={() => onDelete(editing)}><Trash2 className="size-5" aria-hidden /></Button> : null}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-xl flex-col gap-3 p-3 sm:p-4">
            {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
            <div className="grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card p-1" role="group" aria-label={t("cashflow.directionLabel")}>
              {(["income", "expense"] as const).map((value) => {
                const Icon = value === "income" ? ArrowDownLeft : ArrowUpRight;
                return <Button key={value} type="button" variant="ghost" aria-pressed={direction === value} disabled={saving || Boolean(editing)}
                  className={`min-h-12 rounded-xl text-base font-bold disabled:opacity-100 ${direction === value ? tone : ""}`}
                  onClick={() => { setDirection(value); setCategoryUuid(""); }}><Icon className="size-4" aria-hidden />{t(`cashflow.directions.${value}`)}</Button>;
              })}
            </div>

            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4">
              <Field className="gap-2"><FieldLabel htmlFor="cashflow-form-amount">{t("cashflow.fields.amount")} ({currency})</FieldLabel>
                <FormattedNumberInput id="cashflow-form-amount" className={`${box} min-h-16 text-2xl font-bold tabular-nums`} decimal required disabled={saving}
                  value={amount} onValueChange={setAmount} placeholder={t("cashflow.form.amountPlaceholder")} aria-invalid={Boolean(amount && amountValue === null)} /></Field>

              <Field className="gap-2">
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="cashflow-form-category">{t(income ? "cashflow.form.incomeFor" : "cashflow.form.expenseFor")}</FieldLabel>
                  <Button type="button" variant="outline" className="min-h-11" disabled={saving} onClick={() => setNewCategory((current) => current === null ? "" : null)}>
                    <Plus className="size-4" aria-hidden />{t("cashflow.addCategory")}</Button>
                </div>
                {newCategory !== null ? <div className="flex gap-2">
                  <Input aria-label={t("cashflow.categoryName")} placeholder={t("cashflow.categoryName")} className="min-h-11" autoFocus maxLength={120} disabled={saving}
                    value={newCategory} onChange={(event) => setNewCategory(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void addCategory(); } }} />
                  <Button type="button" className="min-h-11" disabled={saving || !newCategory.trim()} onClick={() => void addCategory()}>{t("actions.save")}</Button>
                </div> : null}
                <Select value={categoryUuid} onValueChange={setCategoryUuid} disabled={saving || categoriesLoading}>
                  <SelectTrigger id="cashflow-form-category" className={`${box} w-full data-[size=default]:h-14`}>
                    <Tag className="size-5" aria-hidden /><span className="flex-1 text-left"><SelectValue placeholder={t("cashflow.form.selectCategory")} /></span>
                  </SelectTrigger>
                  <SelectContent position="popper">{choices.map((row) => <SelectItem key={row.category_uuid} value={row.category_uuid}>{row.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>

              {!income ? <CashflowSelectField id="cashflow-form-fund" label={t("cashflow.fund.payFrom")} value={fundUuid || "general"} disabled={saving}
                options={[{ value: "general", label: t("cashflow.fund.general") },
                  ...funds.map((row) => ({ value: row.category_uuid, label: `${row.name} · ${formatCashflowAmount(balanceOf(row.category_uuid), "LAK")}` })),
                  ...(fundUuid && !funds.some((row) => row.category_uuid === fundUuid) ? [{ value: fundUuid, label: editing?.fund_name ?? fundUuid }] : [])]}
                onValueChange={(value) => setFundUuid(value === "general" ? "" : value)}
                description={short ? t("cashflow.fund.insufficient") : undefined} /> : null}

              <Field className="gap-2"><FieldLabel htmlFor="cashflow-form-note">{t("cashflow.form.detail")}</FieldLabel>
                <Textarea id="cashflow-form-note" maxLength={500} disabled={saving} value={note} onChange={(event) => setNote(event.target.value)}
                  rows={2} className={`${box} resize-y`} placeholder={t("cashflow.form.detailPlaceholder")} />
                <p className="text-right text-xs text-muted-foreground">{note.length}/500</p></Field>

              <CashflowSelectField id="cashflow-form-branch" label={t("nav.branch")} value={branchUuid} disabled={saving || Boolean(editing) || !canSelectBranch}
                options={branchOptions.length ? branchOptions : [{ value: branchUuid, label: branchLabel }]}
                onValueChange={(value) => onBranchChange(value, { direction, date, amount, note })} />

              <Field className="gap-2"><FieldLabel htmlFor="cashflow-form-date">{t("cashflow.fields.date")}</FieldLabel>
                <Input id="cashflow-form-date" className={box} type="date" required disabled={saving} value={date} onChange={(event) => setDate(event.target.value)} /></Field>
            </div>
          </div>
        </div>

        <footer className="shrink-0 border-t border-border bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button type="submit" className={`mx-auto flex min-h-13 w-full max-w-xl rounded-xl text-base font-bold ${tone}`} disabled={!valid || saving || categoriesLoading}>
            {saving ? <Spinner aria-hidden /> : <Check className="size-5" aria-hidden />}{t(income ? "cashflow.form.saveIncome" : "cashflow.form.saveExpense")}</Button>
        </footer>
      </form>
    </DialogContent>
    <ConfirmDialog open={confirmShort} onOpenChange={setConfirmShort} title={t("cashflow.fund.insufficient")}
      description={t("cashflow.fund.insufficientHint")} cancelLabel={t("actions.cancel")} confirmLabel={t("actions.save")}
      onConfirm={() => { setConfirmShort(false); submit(true); }} />
  </Dialog>;
}
