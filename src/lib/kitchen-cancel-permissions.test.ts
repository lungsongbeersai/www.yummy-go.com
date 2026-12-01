import { describe, expect, it } from "vitest";
import { canCancelKitchenOrders, KITCHEN_CANCEL_RESTRICTED_STORE_UUID } from "./kitchen-cancel-permissions";

const staff = { uuid: "staff", store_uuid: KITCHEN_CANCEL_RESTRICTED_STORE_UUID, branch_uuid: "789ca90c-ab26-46f5-a190-c42141eec0af", status: 7 };

describe("kitchen cancellation permissions", () => {
  it("requires the kitchen cancellation action grant for Bankan Lao's roles", () => {
    for (const status of [2, 3, 4, 5, 6, 7, 99]) {
      expect(canCancelKitchenOrders({ ...staff, status }, false)).toBe(false);
      expect(canCancelKitchenOrders({ ...staff, status }, true)).toBe(true);
    }
  });

  it("requires the dedicated grant for super administrators too", () => {
    expect(canCancelKitchenOrders({ ...staff, status: 1 }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, status: 1 }, true)).toBe(true);
  });

  it.each([
    "04da9368-68d3-4b1f-84e5-1e19e25c2964",
    "c875d6b4-7db0-4413-9a14-fc0e98989c76",
    "789ca90c-ab26-46f5-a190-c42141eec0af",
  ])("applies the same role permission in every Bankan branch, including %s", (branch_uuid) => {
    expect(canCancelKitchenOrders({ ...staff, branch_uuid }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid }, true)).toBe(true);
  });

  it("preserves cancellation behavior in unrelated stores", () => {
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "another-store" }, false)).toBe(true);
  });

  it("recognizes the store regardless of UUID casing and accepts the API alias", () => {
    expect(canCancelKitchenOrders({ ...staff, store_uuid: staff.store_uuid.toUpperCase() }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "", store_uuid_fk: staff.store_uuid }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "", store_uuid_fk: staff.store_uuid }, true)).toBe(true);
  });

  it("denies an absent or incomplete account", () => {
    expect(canCancelKitchenOrders(null, true)).toBe(false);
    expect(canCancelKitchenOrders(undefined, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, uuid: "" }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: "" }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "" }, true)).toBe(false);
  });
});
