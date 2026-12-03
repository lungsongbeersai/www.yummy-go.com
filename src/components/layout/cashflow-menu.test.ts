import { describe, expect, it } from "vitest";
import { arrangeCashflowMenu } from "./cashflow-menu";

const leaf = (path: string) => ({ path, title: path, label: path });

describe("arrangeCashflowMenu", () => {
  it("shows record and report under finance and hides categories", () => {
    const result = arrangeCashflowMenu([
      { title: "finance", children: [leaf("/finance/entries"), leaf("/finance/categories")] },
      { title: "reports", children: [leaf("/report/income-expenses"), leaf("/report/daily-sales")] },
    ]);
    expect(result[0].children?.map((item) => item.title)).toEqual(["cashflow_entries", "cashflow_report"]);
    expect(result[1].children?.map((item) => item.path)).toEqual(["/report/daily-sales"]);
  });

  it("leaves the report where it is without access to entries", () => {
    const menu = [{ title: "reports", children: [leaf("/report/income-expenses")] }];
    expect(arrangeCashflowMenu(menu)).toBe(menu);
  });
});
