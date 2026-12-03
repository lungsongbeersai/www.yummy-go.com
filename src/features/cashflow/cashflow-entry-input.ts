import type { CashflowCategory, CashflowDirection, CashflowEntry, SaveCashflowEntryInput } from "@/services/cashflow";

export function cashflowEntryNote(entry: CashflowEntry) {
  return entry.note || (entry.description !== entry.category_name ? entry.description : "");
}

interface CompactCashflowEntryInput {
  branchUuid: string;
  entryUuid: string;
  editing: CashflowEntry | null;
  /** null files the entry under the branch's automatic general category. */
  category: CashflowCategory | null;
  /** Label used as the description when there is neither a note nor a category. */
  generalLabel?: string;
  direction: CashflowDirection;
  date: string;
  amount: number;
  note: string;
  /** Expense only; "" means general money. */
  fundUuid?: string;
}

export function compactCashflowEntryInput({ branchUuid, entryUuid, editing, category, generalLabel = "General", direction, date, amount, note, fundUuid }: CompactCashflowEntryInput): SaveCashflowEntryInput {
  const trimmedNote = note.trim();
  const unchangedLegacyNote = editing && trimmedNote && trimmedNote === cashflowEntryNote(editing).trim();
  return {
    branch_uuid_fk: branchUuid,
    entry_uuid: entryUuid,
    ...(editing ? { version: editing.version } : {}),
    entry_date: date,
    direction,
    ...(category ? { category_uuid_fk: category.category_uuid } : {}),
    amount,
    ...(fundUuid !== undefined ? { fund_uuid_fk: direction === "expense" && fundUuid ? fundUuid : null } : {}),
    note: trimmedNote,
    description: unchangedLegacyNote ? editing.description : trimmedNote.slice(0, 500) || category?.name || generalLabel,
    currency: editing?.currency ?? "LAK",
    expense_group: direction === "expense" ? editing?.expense_group ?? "shop" : null,
    payment_method: editing?.payment_method ?? "other",
    reference: editing?.reference ?? "",
  };
}
