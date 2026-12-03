"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CirclePlus, Info, RefreshCw, Shapes, SlidersHorizontal } from "lucide-react";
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
import { CashflowCategoryBadges } from "./cashflow-category-badges";
import { CashflowEntryDialog } from "./cashflow-entry-dialog";
import { CashflowEntryRows } from "./cashflow-entry-rows";
import { CashflowFundList } from "./cashflow-fund-list";
import { formatCashflowAmount, validCashflowDateRange } from "./cashflow-ui-utils";
import { CashflowAccessDenied, CashflowSelectField, CashflowWorkspace } from "./cashflow-workspace";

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
  return <EntriesList key={branchUuid} branchUuid={branchUuid} branchLabel={scope.branchLabelFor(branchUuid)}
    branchOptions={scope.branchOptions} branchLoading={scope.branchLoading} branchError={scope.branchError}
    canSelectBranch={scope.canSelectBranch} onBranchChange={setSelection} />;
}

function EntriesList({ branchUuid, branchLabel, branchOptions, branchLoading, branchError, canSelectBranch, onBranchChange }: CashflowBranchControls) {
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
  const funds = useCashflowStore((state) => state.funds);
  const fundsBranchUuid = useCashflowStore((state) => state.fundsBranchUuid);
  const fundsError = useCashflowStore((state) => state.fundsError);
  const loadFunds = useCashflowStore((state) => state.loadFunds);
  const [view, setView] = useState<"entries" | "funds">("entries");
  const [account, setAccount] = useState<CashflowFund | null>(null);
  const setSelectedBranch = useBranchStore((state) => state.setSelectedBranch);
  const [filters, setFilters] = useState<EntryFilters>(initialFilters);
  const [dateDraft, setDateDraft] = useState(() => ({ from: initialFilters().dateFrom, to: initialFilters().dateTo }));
  const [filterOpen, setFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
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
      void loadFunds(branchUuid);
      showToast({ title: t("cashflow.entryDeleted", { defaultValue: "Entry deleted" }), tone: "success" });
      if (visibleEntries.length === 1 && page > 1) setPage(page - 1);
      else await load(request).catch(() => undefined);
    } catch (failure: unknown) {
      if (mounted.current && isSession()) showToast({ title: t("settings.deleteFailed"),
        description: failure instanceof Error ? failure.message : t("toasts.pleaseTryAgain"), tone: "error" });
    }
  }

  function openCreate(direction: CashflowDirection) {
    setEditing(null);
    setNewDirection(direction);
    setDialogOpen(true);
  }

  return <CashflowWorkspace compact active="entries" title={t("cashflow.entriesTitle")} description="" branchLabel={branchLabel} branchUuid={branchUuid}
    actions={<>
      <Button id="cashflow-add-income" type="button" className="min-h-11" variant="outline"
        aria-label={t("cashflow.addIncome")} disabled={!branchUuid || saving} onClick={() => openCreate("income")}>
        <CirclePlus className="size-4" aria-hidden />{t("cashflow.addIncome")}
      </Button>
      <Button id="cashflow-add-expense" type="button" className="min-h-11"
        aria-label={t("cashflow.addExpense")} disabled={!branchUuid || saving} onClick={() => openCreate("expense")}>
        <CirclePlus className="size-4" aria-hidden />{t("cashflow.addExpense")}
      </Button>
    </>}>
    {branchError || error || entriesError || categoriesError || fundsError ? <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center justify-between gap-2">
      <span>{branchError || error || entriesError || categoriesError || fundsError}</span><Button type="button" variant="outline" size="sm" disabled={loading || !branchUuid} onClick={() => void refresh()}>{t("actions.tryAgain")}</Button>
    </AlertDescription></Alert> : null}

    <div className="flex gap-1 self-start rounded-lg bg-muted p-1" role="group" aria-label={t("cashflow.fund.title")}>
      {(["entries", "funds"] as const).map((key) => <Button key={key} type="button" className="min-h-11" variant={view === key ? "default" : "ghost"}
        aria-pressed={view === key} onClick={() => { setView(key); setAccount(null); setPage(1); }}>{t(key === "entries" ? "cashflow.nav.entries" : "cashflow.fund.title")}</Button>)}
    </div>

    <div className="flex items-start gap-2 rounded-lg bg-info/10 px-3 py-2 text-xs text-muted-foreground sm:text-sm"><Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden /><p>{t("cashflow.salesAutomaticHint")}</p></div>

    {view === "funds" && !account ? <CashflowFundList funds={visibleFunds} onSelect={(fund) => { setPage(1); setAccount(fund); }} /> : <>
    {account ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-4">
      <div><p className="font-semibold">{account.name}</p><p className="text-sm text-muted-foreground">{t("cashflow.summaryBalance")}: {formatCashflowAmount(visibleFunds.find((row) => row.category_uuid === account.category_uuid)?.balance ?? 0, "LAK")}</p></div>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => { setPage(1); setAccount(null); }}>{t("actions.close")}</Button>
    </div> : null}
    {!account ?     <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-3 sm:p-4" aria-label={t("report.filters.currentFilters")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" variant="outline" className="min-h-11 min-w-0" aria-label={t("report.filters.openFilters")}
            onClick={() => { setDateDraft({ from: filters.dateFrom, to: filters.dateTo }); setFilterOpen(true); }}>
            <SlidersHorizontal className="size-4 shrink-0" aria-hidden /><span className="truncate">{formatReportDateRange(filters.dateFrom, filters.dateTo)}</span>
          </Button>
          <Button type="button" variant="outline" size="icon" className="min-h-11 min-w-11" disabled={loading || !branchUuid}
            onClick={() => void refresh()} aria-label={t("cashflow.refresh")}><RefreshCw aria-hidden className={loading ? "size-4 animate-spin" : "size-4"} /></Button>
        </div>
        <div className="flex rounded-lg bg-muted p-1" role="group" aria-label={t("cashflow.directionLabel")}>
          {(["all", "income", "expense"] as const).map((direction) => <Button key={direction} type="button" size="sm"
            className="min-h-10 px-3" aria-pressed={filters.direction === direction} disabled={saving}
            variant={filters.direction === direction ? "default" : "ghost"}
            onClick={() => { setPage(1); setFilters((current) => ({ ...current, direction, categoryUuid: "all" })); }}>
            {direction === "all" ? t("common.all") : t(`cashflow.directions.${direction}`)}
          </Button>)}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <span className="text-sm font-medium">{t("cashflow.fields.category")}</span>
        <Button asChild type="button" variant="ghost" size="sm" className="min-h-11 text-muted-foreground"><Link href={internalRoute("/finance/categories")} onClick={() => setSelectedBranch(branchUuid)}><Shapes className="size-4" aria-hidden />{t("cashflow.manageCategories")}</Link></Button>
      </div>
      <CashflowCategoryBadges categories={visibleCategories} direction={filters.direction}
        selectedUuid={filters.categoryUuid} onSelect={selectCategory} disabled={saving || !branchUuid} loading={categoriesLoading} allowAll />
      <dl className="grid grid-cols-3 gap-2 border-t border-border pt-3" aria-label={t("cashflow.summaryBalance")}>
        {([["income", summary?.income, "text-success"], ["expense", summary?.expense, "text-destructive"],
          ["balance", summary?.balance, (summary?.balance ?? 0) < 0 ? "text-destructive" : "text-foreground"]] as const).map(([key, value, tone]) =>
          <div key={key} className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-muted/50 px-3 py-2">
            <dt className="truncate text-xs text-muted-foreground">{t(`cashflow.summary${key[0].toUpperCase()}${key.slice(1)}`)}</dt>
            <dd className={`truncate text-base font-bold tabular-nums sm:text-lg ${tone}`}>{loading || entriesBranchUuid !== branchUuid ? "…" : formatCashflowAmount(value ?? 0, "LAK")}</dd>
          </div>)}
      </dl>
    </section> : null}

    {loading || entriesBranchUuid !== branchUuid ? <div className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3" role="status" aria-label={t("common.loading")}>
      {[0, 1, 2].map((key) => <Skeleton key={key} className="h-80 w-full rounded-lg" />)}
    </div> : visibleEntries.length ? <section className="flex min-w-0 flex-col gap-4" aria-label={t("cashflow.entriesTitle")}>
      <CashflowEntryRows entries={visibleEntries} saving={saving}
        onEdit={(entry) => { setEditing(entry); setDialogOpen(true); }} onDelete={setDeleteTarget} />
      <AppPagination page={page} totalPages={totalPages} onPageChange={setPage}
        disabled={loading || saving} rangeLabel={t("cashflow.recordCount", { count: total })} />
    </section> : <EmptyState title={t("cashflow.noEntries")} description={t("cashflow.noEntriesHint")} />}
    </>}

    <CashflowEntryDialog key={`${editing?.entry_uuid ?? "new"}:${newDirection}:${dialogOpen}`} branchUuid={branchUuid} branchLabel={branchLabel}
      open={dialogOpen} saving={saving} editing={editing} initialDirection={newDirection} categories={visibleCategories} funds={visibleFunds} initialFundUuid={account?.category_uuid}
      categoriesLoading={categoriesLoading} error={error} onOpenChange={(open) => { if (!saving) setDialogOpen(open); }} onSave={async (input) => { await handleSave(input); }} />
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
      </div>
      {!validDates ? <p className="text-sm text-destructive">{t("cashflow.invalidDateRange")}</p> : null}
      <DialogFooter><Button type="button" variant="outline" onClick={() => setFilterOpen(false)}>{t("actions.close")}</Button>
        <Button type="button" disabled={!validDates || !branchUuid} onClick={() => { setPage(1); setFilters((current) => ({ ...current, dateFrom: dateDraft.from, dateTo: dateDraft.to })); setFilterOpen(false); }}>{t("cashflow.applyFilters")}</Button>
      </DialogFooter>
    </DialogContent></Dialog>
  </CashflowWorkspace>;
}
