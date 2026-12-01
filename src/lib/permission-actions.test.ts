import { describe, expect, it } from "vitest";
import { firstNavigablePath } from "@/components/layout/shell-menu-helpers";
import type { MenuItem } from "@/config/menu";
import { isPermissionActionPath, KITCHEN_CANCEL_ACTION_PATH, permissionActionPaths, permissionNavigationItems } from "./permission-actions";

describe("permission actions", () => {
  it("identifies action paths without treating pages as actions", () => {
    expect(isPermissionActionPath(KITCHEN_CANCEL_ACTION_PATH)).toBe(true);
    expect(isPermissionActionPath("/sales/cancel-sale")).toBe(false);
    expect(isPermissionActionPath("/order_manage")).toBe(false);
    expect(isPermissionActionPath(undefined)).toBe(false);
  });

  it("collects distinct nested action grants without accepting page paths", () => {
    expect(permissionActionPaths([
      { actionPaths: [KITCHEN_CANCEL_ACTION_PATH, "/sales/cancel-sale"], children: [{ actionPaths: [KITCHEN_CANCEL_ACTION_PATH] }] },
    ])).toEqual([KITCHEN_CANCEL_ACTION_PATH]);
  });

  it("keeps action-only metadata out of navigation and landing destinations", () => {
    const items: MenuItem[] = [{ title: "Orders", actionPaths: [KITCHEN_CANCEL_ACTION_PATH] }];
    expect(permissionNavigationItems(items)).toEqual([]);
    expect(firstNavigablePath(items)).toBeUndefined();
    expect(permissionActionPaths(items)).toEqual([KITCHEN_CANCEL_ACTION_PATH]);
    expect(permissionNavigationItems([{ title: "Sales", children: items }])).toEqual([]);
  });

  it("preserves actual navigation and its capability metadata without changing the source", () => {
    const carrier = { title: "Action", actionPaths: [KITCHEN_CANCEL_ACTION_PATH] };
    const page = { title: "Orders", path: "/order_manage", actionPaths: [KITCHEN_CANCEL_ACTION_PATH] };
    const items = [{ title: "Sales", children: [carrier, page] }];
    const visible = permissionNavigationItems(items);
    expect(visible[0].children).toEqual([page]);
    expect(items[0].children).toHaveLength(2);
    expect(firstNavigablePath(visible)).toBe("/order_manage");
  });
});
