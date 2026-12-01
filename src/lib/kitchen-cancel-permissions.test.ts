import { describe, expect, it } from "vitest";
import { canCancelKitchenOrders, KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID } from "./kitchen-cancel-permissions";

const staff = { uuid: "staff", branch_uuid: KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID, status: 7 };

describe("kitchen cancellation permissions", () => {
  it("requires the kitchen cancellation action grant for staff at Bankan Lao branch 3", () => {
    for (const status of [2, 3, 4, 5, 6, 7, 99]) {
      expect(canCancelKitchenOrders({ ...staff, status }, false)).toBe(false);
      expect(canCancelKitchenOrders({ ...staff, status }, true)).toBe(true);
    }
  });

  it("requires the dedicated grant for super administrators too", () => {
    expect(canCancelKitchenOrders({ ...staff, status: 1 }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, status: 1 }, true)).toBe(true);
  });

  it("preserves other branches, including other branches of the same store", () => {
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: "c875d6b4-7db0-4413-9a14-fc0e98989c76" }, false)).toBe(true);
  });

  it("recognizes the branch regardless of UUID casing", () => {
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: staff.branch_uuid.toUpperCase() }, false)).toBe(false);
  });

  it("denies an absent or incomplete account", () => {
    expect(canCancelKitchenOrders(null, true)).toBe(false);
    expect(canCancelKitchenOrders(undefined, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, uuid: "" }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: "" }, true)).toBe(false);
  });
});
