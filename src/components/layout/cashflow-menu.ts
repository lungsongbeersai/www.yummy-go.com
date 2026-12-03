import type { MenuItem } from "@/config/menu";

const ENTRIES = "/finance/entries";
const CATEGORIES = "/finance/categories";
const REPORT = "/report/income-expenses";

/**
 * Shows the finance group as "record" + "report". Display only: permission
 * checks keep reading the unmodified tree, and categories stay reachable from
 * the record page.
 */
export function arrangeCashflowMenu(items: MenuItem[]): MenuItem[] {
  const report = items.flatMap((item) => item.children ?? []).find((child) => child.path === REPORT);
  if (!items.some((item) => item.children?.some((child) => child.path === ENTRIES))) return items;

  return items.flatMap((item) => {
    if (!item.children) return [item];
    const entries = item.children.find((child) => child.path === ENTRIES);
    if (entries) {
      const children: MenuItem[] = [{ ...entries, label: undefined, title: "cashflow_entries" }];
      if (report) children.push({ ...report, label: undefined, title: "cashflow_report" });
      children.push(...item.children.filter((child) => ![ENTRIES, CATEGORIES, REPORT].includes(child.path ?? "")));
      return [{ ...item, children }];
    }
    const children = item.children.filter((child) => child.path !== REPORT);
    return children.length ? [{ ...item, children }] : [];
  });
}
