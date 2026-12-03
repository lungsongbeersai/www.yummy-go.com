"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Plus, Shapes, SlidersHorizontal, Wallet, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppPagination } from "@/components/common/app-pagination";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportDateRangeFields } from "@/features/report/shared/report-filter-fields";
import { formatReportDateRange } from "@/features/report/shared/report-date-format";
import { useReportBranchSelection } from "@/features/report/shared/use-report-branch-selection";
import { businessDateInputValue } from "@/lib/format";
import { canManageCashflow } from "@/lib/permissions";
import { internalRoute } from "@/lib/routes";
import type { CashflowDirection, CashflowEntry, CashflowFund, FetchCashflowEntriesParams, SaveCashflowEntryInput } from "@/services/cashflow";
import { authStoreUuid, useAuthStore } from "@/stores/auth-store";
import { useBranchStore } from "@/stores/branch-store";
import { useCashflowStore } from "@/stores/cashflow-store";
import { createSessionGuard } from "@/stores/session-store-registry";
import { useToastStore } from "@/stores/toast-store";
import type { CashflowBranchControls } from "./cashflow-categories-page";
import { CashflowEntryDialog, type CashflowEntryDraft } from "./cashflow-entry-dialog";
import { CashflowEntryRows } from "./cashflow-entry-rows";
import { CashflowFundList } from "./cashflow-fund-list";
import { formatCashflowAmount, validCashflowDateRange } from "./cashflow-ui-utils";
import { CashflowAccessDenied, CashflowSelectField } from "./cashflow-workspace";

interface EntryFilters {
  dateFrom: string;
  dateTo: string;
  direction: "all" | CashflowDirection;
  categoryUuid: string;
}

function initialFilters(): EntryFilters {
  const today = businessDateInputValue();
  return { dateFrom: `${today.slice(0, 7)}-01`, dateTo: today, direction: "all", categoryUuid: "all" };
}

export function CashflowEntriesPage() {
  const user = useAuthStore((state) => state.user);
  if (!canManageCashflow(user?.status)) return <CashflowAccessDenied />;
  return <CashflowEntriesBranchPage key={`${authStoreUuid(user)}:${user?.branch_uuid}:${user?.status}`} />;
}

function CashflowEntriesBranchPage() {
  const scope = useReportBranchSelection();
  const [selection, setSelection] = useState(scope.defaultBranchUuid);
  const branchUuid = scope.normalizeBranchFilters({ branchUuid: selection }).branchUuid;
  // Carries a half-filled form across the remount a branch switch causes.
  const [draft, setDraft] = useState<CashflowEntryDraft | null>(null);
  return <EntriesList key={branchUuid} draft={draft} onDraftChange={setDraft} branchUuid={branchUuid} branchLabel={scope.branchLabelFor(branchUuid)}
    branchOptions={scope.branchOptions} branchLoading={scope.branchLoading} branchError={scope.branchError}
    canSelectBranch={scope.canSelectBranch} onBranchChange={setSelection} />;
}

function EntriesList({ branchUuid, branchLabel, branchOptions, branchLoading, branchError, canSelectBranch, onBranchChange, draft, onDraftChange }: CashflowBranchControls & {
  draft: CashflowEntryDraft | null;
  onDraftChange: (draft: CashflowEntryDraft | null) => void;
}) {
  const { t } = useTranslation();
  const entries = useCashflowStore((state) => state.entries);
  const categories = useCashflowStore((state) => state.categories);
  const entriesBranchUuid = useCashflowStore((state) => state.entriesBranchUuid);
  const categoriesBranchUuid = useCashflowStore((state) => state.categoriesBranchUuid);
  const loading = useCashflowStore((state) => state.entriesLoading);
  const categoriesLoading = useCashflowStore((state) => state.categoriesLoading);
  const saving = useCashflowStore((state) => state.saving);
  const error = useCashflowStore((state) => state.error);
  const categoriesError = useCashflowStore((state) => state.categoriesError);
  const entriesError = useCashflowStore((state) => state.entriesError);
  const total = useCashflowStore((state) => state.total);
  const totalPages = useCashflowStore((state) => state.totalPages);
  const summary = useCashflowStore((state) => state.summary);
  const load = useCashflowStore((state) => state.loadEntries);
  const loadCategories = useCashflowStore((state) => state.loadCategories);
  const save = useCashflowStore((state) => state.saveEntry);
  const remove = useCashflowStore((state) => state.removeEntry);
  const showToast = useToastStore((state) => state.show);
  const daily = useCashflowStore((state) => state.daily);
  const funds = useCashflowStore((state) => state.funds);
  const fundsBranchUuid = useCashflowStore((state) => state.fundsBranchUuid);
  const fundsError = useCashflowStore((state) => state.fundsError);
  const loadFunds = useCashflowStore((state) => state.loadFunds);
  const [view, setView] = useState<"entries" | "funds">("entries");
  const [account, setAccount] = useState<CashflowFund | null>(null);
  const saveCategory = useCashflowStore((state) => state.saveCategory);
  const setSelectedBranch = useBranchStore((state) => state.setSelectedBranch);
  const [filters, setFilters] = useState<EntryFilters>(initialFilters);
  const [dateDraft, setDateDraft] = useState(() => ({ from: initialFilters().dateFrom, to: initialFilters().dateTo }));
  const [filterOpen, setFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(Boolean(draft));
  const [editing, setEditing] = useState<CashflowEntry | null>(null);
  const [newDirection, setNewDirection] = useState<CashflowDirection>("expense");
  const [deleteTarget, setDeleteTarget] = useState<CashflowEntry | null>(null);
  const mounted = useRef(true);
  const visibleEntries = entriesBranchUuid === branchUuid ? entries : [];
  const visibleCategories = categoriesBranchUuid === branchUuid ? categories : [];
  const visibleFunds = fundsBranchUuid === branchUuid ? funds : [];
  const validDates = validCashflowDateRange(dateDraft.from, dateDraft.to);
  const request = useMemo<FetchCashflowEntriesParams>(() => ({
    branch_uuid_fk: branchUuid, page, limit: 20,
    ...(account ? { fund_uuid: account.category_uuid } : { date_from: filters.dateFrom, date_to: filters.dateTo,
      direction: filters.direction, category_uuid_fk: filters.categoryUuid === "all" ? undefined : filters.categoryUuid }),
  }), [account, branchUuid, filters, page]);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (branchUuid) void load(request).catch(() => undefined); }, [branchUuid, request, load]);
  useEffect(() => {
    if (branchUuid) void loadCategories({ branch_uuid_fk: branchUuid, include_inactive: true }).catch(() => undefined);
  }, [branchUuid, loadCategories]);

  useEffect(() => { if (branchUuid) void loadFunds(branchUuid); }, [branchUuid, loadFunds]);

  async function refresh() {
    await Promise.allSettled([loadFunds(branchUuid), load(request), loadCategories({ branch_uuid_fk: branchUuid, include_inactive: true })]);
  }

  function selectCategory(categoryUuid: string) {
    setPage(1);
    setFilters((current) => ({ ...current, categoryUuid }));
  }

  async function handleSave(input: SaveCashflowEntryInput): Promise<CashflowEntry | null> {
    const isSession = createSessionGuard();
    try {
      const saved = await save(input);
      if (!mounted.current || !isSession()) return null;
      setDialogOpen(false);
      onDraftChange(null);
      setPage(1);
      // Keep the saved row visible even when its date or category changed.
      setFilters((current) => ({
        ...current,
        ...(saved.entry_date < current.dateFrom || saved.entry_date > current.dateTo
          ? { dateFrom: saved.entry_date, dateTo: saved.entry_date } : {}),
        direction: current.direction === "all" ? "all" : saved.direction,
        categoryUuid: current.categoryUuid === "all" ? "all" : saved.category_uuid_fk,
      }));
      showToast({ title: t("cashflow.entrySaved", { defaultValue: "Entry saved" }), tone: "success" });
      // A filter change reloads by itself; otherwise reload so the new row and totals show.
      await Promise.allSettled([loadFunds(branchUuid), load({ ...request, page: 1 }), loadCategories({ branch_uuid_fk: branchUuid, include_inactive: true })]);
      return saved;
    } catch (failure: unknown) {
      if (mounted.current && isSession()) showToast({ title: t("settings.saveFailed"),
        description: failure instanceof Error ? failure.message : t("toasts.pleaseTryAgain"), tone: "error" });
      return null;
    }
  }

  async function handleDelete() {
    if (!deleteTarget || saving) return;
    const isSession = createSessionGuard();
    try {
      await remove(deleteTarget.entry_uuid, deleteTarget.version, branchUuid);
      if (!mounted.current || !isSession()) return;
      setDeleteTarget(null);
      setDialogOpen(false);
      void loadFunds(branchUuid);
      showToast({ title: t("cashflow.entryDeleted", { defaultValue: "Entry deleted" }), tone: "success" });
      if (visibleEntries.length === 1 && page > 1) setPage(page - 1);
      else await load(request).catch(() => undefined);
    } catch (failure: unknown) {
      if (mounted.current && isSession()) showToast({ title: t("settings.deleteFailed"),
        description: failure instanceof Error ? failure.message : t("toasts.pleaseTryAgain"), tone: "error" });
    }
  }

  async function addCategory(name: string) {
    const isSession = createSessionGuard();
    try {
      const saved = await saveCategory({ branch_uuid_fk: branchUuid, name, direction: "both", is_active: true });
      await loadCategories({ branch_uuid_fk: branchUuid, include_inactive: true }).catch(() => undefined);
      return mounted.current && isSession() ? saved.category_uuid : null;
    } catch (failure: unknown) {
      if (mounted.current && isSession()) showToast({ title: t("settings.saveFailed"),
        description: failure instanceof Error ? failure.message : t("toasts.pleaseTryAgain"), tone: "error" });
      return null;
    }
  }

  function openCreate(direction: CashflowDirection) {
    onDraftChange(null);
    setEditing(null);
    setNewDirection(direction);
    setDialogOpen(true);
  }

  const loadingList = loading || entriesBranchUuid !== branchUuid;
  const money = (value: number | undefined) => loadingList ? "…" : formatCashflowAmount(value ?? 0, "LAK");
  const failureText = branchError || error || entriesError || categoriesError || fundsError;
  const selectedCategory = visibleCategories.find((row) => row.category_uuid === filters.categoryUuid);

  return <div data-testid="cashflow-workspace" className="font-lao flex h-full min-h-0 w-full min-w-0 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-3 sm:p-4">
        <header className="-mx-3 -mt-3 flex items-center gap-2 bg-primary px-3 py-2 text-primary-foreground sm:-mx-4 sm:-mt-4 sm:rounded-b-2xl [&_a]:text-foreground [&_button]:text-foreground">
          <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{account ? account.name : t("nav.cashflow_entries")}</h1>
          <Button type="button" variant={view === "funds" ? "default" : "outline"} size="icon" className="min-h-11 min-w-11"
            aria-label={t("cashflow.fund.title")} title={t("cashflow.fund.title")} aria-pressed={view === "funds"}
            onClick={() => { setView(view === "funds" ? "entries" : "funds"); setAccount(null); setPage(1); }}><Wallet className="size-4" aria-hidden /></Button>
          <Button asChild variant="outline" size="icon" className="min-h-11 min-w-11">
            <Link href={internalRoute("/finance/categories")} aria-label={t("cashflow.manageCategories")} title={t("cashflow.manageCategories")}
              onClick={() => setSelectedBranch(branchUuid)}><Shapes className="size-4" aria-hidden /></Link>
          </Button>
          <Button type="button" variant="outline" size="icon" className="min-h-11 min-w-11" aria-label={t("report.filters.openFilters")}
            onClick={() => { setDateDraft({ from: filters.dateFrom, to: filters.dateTo }); setFilterOpen(true); }}><SlidersHorizontal className="size-4" aria-hidden /></Button>
        </header>

        {failureText ? <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          <span>{failureText}</span><Button type="button" variant="outline" size="sm" disabled={loading || !branchUuid} onClick={() => void refresh()}>{t("actions.tryAgain")}</Button>
        </AlertDescription></Alert> : null}

        {view === "funds" && !account ? <CashflowFundList funds={visibleFunds} onSelect={(fund) => { setPage(1); setAccount(fund); }} /> : <>
          {account ? <Button type="button" variant="outline" className="min-h-11 self-start" onClick={() => { setPage(1); setAccount(null); }}>
            <ChevronLeft className="size-4" aria-hidden />{t("cashflow.fund.title")}</Button>
          : <Button type="button" variant="outline" className="min-h-12 justify-between rounded-xl bg-card"
            onClick={() => { setDateDraft({ from: filters.dateFrom, to: filters.dateTo }); setFilterOpen(true); }}>
            <span className="flex min-w-0 items-center gap-2 font-bold"><CalendarDays className="size-5 shrink-0 text-primary" aria-hidden /><span className="truncate">{formatReportDateRange(filters.dateFrom, filters.dateTo)}</span></span>
            <span className="flex items-center gap-1 font-bold text-primary">{t("cashflow.change")}<ChevronRight className="size-4" aria-hidden /></span>
          </Button>}

          <section className="rounded-3xl bg-linear-to-br from-primary to-primary/80 p-5 text-primary-foreground" aria-label={t("cashflow.summaryBalance")}>
            <p className="text-sm">{t("cashflow.summaryBalance")}</p>
            <p className="truncate text-3xl font-extrabold tabular-nums">{account
              ? formatCashflowAmount(visibleFunds.find((row) => row.category_uuid === account.category_uuid)?.balance ?? 0, "LAK")
              : money(summary?.balance)}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-primary-foreground/25 pt-4">
              {([["income", summary?.income, summary?.income_count, ArrowDownLeft], ["expense", summary?.expense, summary?.expense_count, ArrowUpRight]] as const).map(([key, value, count, Icon]) =>
                <div key={key} className="flex min-w-0 items-center gap-2">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15"><Icon className="size-5" aria-hidden /></span>
                  <div className="min-w-0"><dt className="truncate text-xs">{t(`cashflow.directions.${key}`)}{!loadingList && count !== undefined ? ` · ${count}` : ""}</dt>
                    <dd className="truncate text-base font-bold tabular-nums">{money(value)}</dd></div>
                </div>)}
            </dl>
          </section>

          {!account ? <>
            <div className="grid grid-cols-3 gap-1 rounded-2xl border border-border bg-card p-1" role="group" aria-label={t("cashflow.directionLabel")}>
              {(["all", "income", "expense"] as const).map((direction) => <Button key={direction} type="button" className="min-h-11"
                aria-pressed={filters.direction === direction} disabled={saving} variant={filters.direction === direction ? "default" : "ghost"}
                onClick={() => { setPage(1); setFilters((current) => ({ ...current, direction, categoryUuid: "all" })); }}>
                {direction === "income" ? <ArrowDownLeft className="size-4" aria-hidden /> : direction === "expense" ? <ArrowUpRight className="size-4" aria-hidden /> : null}
                {direction === "all" ? t("common.all") : t(`cashflow.directions.${direction}`)}
              </Button>)}
            </div>
            {selectedCategory ? <Button type="button" variant="secondary" size="sm" className="min-h-11 self-start" onClick={() => selectCategory("all")}>
              {selectedCategory.name}<X className="size-4" aria-hidden /></Button> : null}
          </> : null}

          {loadingList ? <div className="flex flex-col gap-2" role="status" aria-label={t("common.loading")}>
            {[0, 1, 2].map((key) => <Skeleton key={key} className="h-16 w-full rounded-xl" />)}
          </div> : visibleEntries.length ? <section className="flex min-w-0 flex-col gap-4" aria-label={t("cashflow.entriesTitle")}>
            <CashflowEntryRows entries={visibleEntries} daily={daily} branchLabel={branchLabel} saving={saving}
              onOpen={(entry) => { setEditing(entry); setDialogOpen(true); }} />
            <AppPagination page={page} totalPages={totalPages} onPageChange={setPage}
              disabled={loading || saving} rangeLabel={t("cashflow.recordCount", { count: total })} />
          </section> : <EmptyState title={t("cashflow.noEntries")} description={t("cashflow.noEntriesHint")} />}
          <p className="text-xs text-muted-foreground">{t("cashflow.salesAutomaticHint")}</p>
        </>}
      </div>
    </div>

    <div className="shrink-0 bg-background p-3">
      <Button id="cashflow-add" type="button" className="mx-auto flex min-h-13 w-full max-w-3xl rounded-2xl text-base font-bold"
        disabled={!branchUuid || saving} onClick={() => openCreate("expense")}><Plus className="size-5" aria-hidden />{t("cashflow.form.title")}</Button>
    </div>

    <CashflowEntryDialog key={`${editing?.entry_uuid ?? "new"}:${newDirection}:${dialogOpen}`}
      branchOptions={branchOptions} canSelectBranch={canSelectBranch && !branchLoading} draft={draft} onAddCategory={addCategory} onDelete={setDeleteTarget}
      onBranchChange={(uuid, next) => { onDraftChange(next); onBranchChange(uuid); }} branchUuid={branchUuid} branchLabel={branchLabel}
      open={dialogOpen} saving={saving} editing={editing} initialDirection={newDirection} categories={visibleCategories} funds={visibleFunds} initialFundUuid={account?.category_uuid}
      categoriesLoading={categoriesLoading} error={error} onOpenChange={(open) => { if (!saving) { setDialogOpen(open); if (!open) onDraftChange(null); } }} onSave={async (input) => { await handleSave(input); }} />
    <ConfirmDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !saving) setDeleteTarget(null); }}
      title={t("cashflow.deleteEntry")} description={t("cashflow.deleteEntryHint")} cancelLabel={t("actions.cancel")}
      confirmLabel={t("actions.delete")} confirmPending={saving} onConfirm={() => void handleDelete()} />
    <Dialog open={filterOpen} onOpenChange={setFilterOpen}><DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{t("report.filters.currentFilters")}</DialogTitle><DialogDescription className="sr-only">{formatReportDateRange(filters.dateFrom, filters.dateTo)}</DialogDescription></DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        {canSelectBranch && branchOptions.length > 1 ? <div className="sm:col-span-2"><CashflowSelectField id="cashflow-entry-branch" label={t("nav.branch")} value={branchUuid} options={branchOptions}
          disabled={branchLoading || saving} onValueChange={onBranchChange} /></div> : null}
        <ReportDateRangeFields idPrefix="cashflow-entry-filter" dateFrom={dateDraft.from} dateTo={dateDraft.to}
          onDateFromChange={(from) => setDateDraft((current) => ({ ...current, from }))} onDateToChange={(to) => setDateDraft((current) => ({ ...current, to }))} />
        <div className="sm:col-span-2"><CashflowSelectField id="cashflow-entry-category" label={t("cashflow.fields.category")} value={filters.categoryUuid}
          options={[{ value: "all", label: t("common.all") }, ...visibleCategories.map((row) => ({ value: row.category_uuid, label: row.name }))]}
          onValueChange={selectCategory} /></div>
      </div>
      {!validDates ? <p className="text-sm text-destructive">{t("cashflow.invalidDateRange")}</p> : null}
      <DialogFooter><Button type="button" variant="outline" onClick={() => setFilterOpen(false)}>{t("actions.close")}</Button>
        <Button type="button" disabled={!validDates || !branchUuid} onClick={() => { setPage(1); setFilters((current) => ({ ...current, dateFrom: dateDraft.from, dateTo: dateDraft.to })); setFilterOpen(false); }}>{t("cashflow.applyFilters")}</Button>
      </DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
