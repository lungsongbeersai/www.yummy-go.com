import { describe, expect, it } from "vitest";
import { canCancelKitchenOrders, KITCHEN_CANCEL_RESTRICTED_STORE_UUID } from "./kitchen-cancel-permissions";

const staff = { uuid: "staff", store_uuid: KITCHEN_CANCEL_RESTRICTED_STORE_UUID, branch_uuid: "789ca90c-ab26-46f5-a190-c42141eec0af", status: 7 };

describe("kitchen cancellation permissions", () => {
  it("retains the kitchen action grant for other Bankan roles", () => {
    for (const status of [2, 3, 5, 6, 99]) {
      expect(canCancelKitchenOrders({ ...staff, status }, false)).toBe(false);
      expect(canCancelKitchenOrders({ ...staff, status }, true)).toBe(true);
    }
  });

  it("requires the dedicated grant for super administrators too", () => {
    expect(canCancelKitchenOrders({ ...staff, status: 1 }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, status: 1 }, true)).toBe(true);
  });

  it.each([
    ["04da9368-68d3-4b1f-84e5-1e19e25c2964", false],
    ["c875d6b4-7db0-4413-9a14-fc0e98989c76", true],
    ["789ca90c-ab26-46f5-a190-c42141eec0af", false],
  ] as const)("applies the staff override in branch %s regardless of its shared grant", (branch_uuid, expected) => {
    for (const status of [4, 7]) {
      expect(canCancelKitchenOrders({ ...staff, branch_uuid, status }, false)).toBe(expected);
      expect(canCancelKitchenOrders({ ...staff, branch_uuid, status }, true)).toBe(expected);
    }
  });

  it("keeps administrators dependent on their grant in all three branches", () => {
    for (const branch_uuid of ["04da9368-68d3-4b1f-84e5-1e19e25c2964", "c875d6b4-7db0-4413-9a14-fc0e98989c76", staff.branch_uuid]) {
      for (const status of [1, 2, 3]) {
        expect(canCancelKitchenOrders({ ...staff, branch_uuid, status }, false)).toBe(false);
        expect(canCancelKitchenOrders({ ...staff, branch_uuid, status }, true)).toBe(true);
      }
    }
  });

  it("keeps additional Bankan branches dependent on the shared grant", () => {
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: "another-branch" }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: "another-branch" }, true)).toBe(true);
  });

  it("normalizes branch identity and applies the API store alias to the staff override", () => {
    const branch_uuid = " C875D6B4-7DB0-4413-9A14-FC0E98989C76 ";
    expect(canCancelKitchenOrders({ ...staff, branch_uuid }, false)).toBe(true);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid, store_uuid: "", store_uuid_fk: staff.store_uuid }, false)).toBe(true);
  });

  it("preserves cancellation behavior in unrelated stores", () => {
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "another-store" }, false)).toBe(true);
  });

  it("recognizes the store regardless of UUID casing and accepts the API alias", () => {
    expect(canCancelKitchenOrders({ ...staff, store_uuid: staff.store_uuid.toUpperCase() }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "", store_uuid_fk: staff.store_uuid }, false)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, status: 3, store_uuid: "", store_uuid_fk: staff.store_uuid }, true)).toBe(true);
  });

  it("denies an absent or incomplete account", () => {
    expect(canCancelKitchenOrders(null, true)).toBe(false);
    expect(canCancelKitchenOrders(undefined, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, uuid: "" }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: "" }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, branch_uuid: " " }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, uuid: " " }, true)).toBe(false);
    expect(canCancelKitchenOrders({ ...staff, store_uuid: "" }, true)).toBe(false);
  });

  it("denies malformed persisted accounts without throwing", () => {
    const actors: unknown[] = [
      { ...staff, uuid: undefined }, { ...staff, uuid: null }, { ...staff, uuid: 1 },
      { ...staff, branch_uuid: undefined }, { ...staff, branch_uuid: null }, { ...staff, branch_uuid: 1 },
      { ...staff, store_uuid: 1 }, { ...staff, store_uuid: "", store_uuid_fk: 1 },
    ];
    for (const actor of actors) {
      expect(canCancelKitchenOrders(actor as Parameters<typeof canCancelKitchenOrders>[0], true)).toBe(false);
    }
  });
});
