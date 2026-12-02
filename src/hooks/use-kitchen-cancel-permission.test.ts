import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/stores/auth-store";
import type { SidebarPermissionMenuItem } from "@/services/permissions/sidebar";
import { currentKitchenCancelPermission } from "./use-kitchen-cancel-permission";
import { KITCHEN_CANCEL_PERMISSION_PATH, KITCHEN_CANCEL_RESTRICTED_STORE_UUID } from "@/lib/kitchen-cancel-permissions";

const state = vi.hoisted(() => ({
  auth: { user: null as AuthUser | null },
  sidebar: { items: [] as SidebarPermissionMenuItem[], loading: false, requestKey: "" },
}));

vi.mock("@/stores/auth-store", () => ({
  authStoreUuid: (user: AuthUser | null) => user?.store_uuid || user?.store_uuid_fk || "",
  useAuthStore: { getState: () => state.auth },
}));
vi.mock("@/stores/permissions-sidebar-store", () => ({
  usePermissionsSidebarStore: { getState: () => state.sidebar },
}));
vi.mock("@/hooks/use-sidebar-permission-access", () => ({ useSidebarPermissionAccess: vi.fn() }));

const grant: SidebarPermissionMenuItem[] = [{
  title: "orders", label: "Orders", source: "permission-api",
  actionPaths: [KITCHEN_CANCEL_PERMISSION_PATH],
}];

describe("current kitchen cancellation permission", () => {
  beforeEach(() => {
    state.auth.user = {
      uuid: "login-1", email: "staff@example.invalid", status: 3, profile: "",
      branch_uuid: "04da9368-68d3-4b1f-84e5-1e19e25c2964", branch_name: "Bankan Lao",
      branch_tel: "", branch_address: "", store_uuid: KITCHEN_CANCEL_RESTRICTED_STORE_UUID, store_name: "Bankan", store_logo: "",
      store_table_status: 1,
    };
    state.sidebar = { items: grant, loading: false, requestKey: `${KITCHEN_CANCEL_RESTRICTED_STORE_UUID}:3:la` };
  });

  it("uses the verified grant for the current store and role", () => {
    expect(currentKitchenCancelPermission()).toBe(true);
  });

  it("does not authorize kitchen cancellation from the paid-bill cancellation menu", () => {
    state.sidebar.items = [{
      title: "sales", label: "Sales", source: "permission-api",
      children: [{ title: "cancel-sale", label: "Cancel sale", path: "/sales/cancel-sale", source: "permission-api" }],
    }];
    expect(currentKitchenCancelPermission()).toBe(false);
    state.sidebar.items.push(...grant);
    expect(currentKitchenCancelPermission()).toBe(true);
  });

  it.each(["store-2:3:la", `${KITCHEN_CANCEL_RESTRICTED_STORE_UUID}:7:la`, `${KITCHEN_CANCEL_RESTRICTED_STORE_UUID}:30:la`, ""])("denies a menu with a different scope: %s", (requestKey) => {
    state.sidebar.requestKey = requestKey;
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it("rechecks revocation and restored permissions on each call", () => {
    expect(currentKitchenCancelPermission()).toBe(true);
    state.sidebar.items = [];
    expect(currentKitchenCancelPermission()).toBe(false);
    state.sidebar.items = grant;
    expect(currentKitchenCancelPermission()).toBe(true);
  });

  it("hides a previously granted action while a fresh policy is loading", () => {
    expect(currentKitchenCancelPermission()).toBe(true);
    state.sidebar.loading = true;
    expect(currentKitchenCancelPermission()).toBe(false);
    state.sidebar.items = [];
    state.sidebar.loading = false;
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it("does not bypass an administrator's absent grant in the main branch", () => {
    state.sidebar.items = [];
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it("preserves unrelated stores even while their sidebar policy is loading", () => {
    state.auth.user = { ...state.auth.user!, store_uuid: "other-store" };
    state.sidebar.items = [];
    state.sidebar.loading = true;
    expect(currentKitchenCancelPermission()).toBe(true);
  });

  it("honors the super administrator's dedicated checkbox and its revocation", () => {
    state.auth.user = { ...state.auth.user!, status: 1 };
    state.sidebar.requestKey = `${KITCHEN_CANCEL_RESTRICTED_STORE_UUID}:1:la`;
    state.sidebar.items = [];
    expect(currentKitchenCancelPermission()).toBe(false);
    state.sidebar.items = grant;
    expect(currentKitchenCancelPermission()).toBe(true);
    state.sidebar.items = [];
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it("denies a reset or logged-out session even when old items remain", () => {
    state.sidebar.requestKey = "";
    expect(currentKitchenCancelPermission()).toBe(false);
    state.sidebar.requestKey = `${KITCHEN_CANCEL_RESTRICTED_STORE_UUID}:3:la`;
    state.auth.user = null;
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it("does not reuse the previous role's grant after an account change", () => {
    state.auth.user = { ...state.auth.user!, uuid: "login-2", status: 2 };
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it.each([4, 7])("applies the current branch policy for employee role %s", (status) => {
    state.sidebar.requestKey = `${KITCHEN_CANCEL_RESTRICTED_STORE_UUID}:${status}:la`;
    for (const branch_uuid of ["04da9368-68d3-4b1f-84e5-1e19e25c2964", "789ca90c-ab26-46f5-a190-c42141eec0af"]) {
      state.auth.user = { ...state.auth.user!, status, branch_uuid };
      expect(currentKitchenCancelPermission()).toBe(false);
    }
    state.auth.user = { ...state.auth.user!, status, branch_uuid: "c875d6b4-7db0-4413-9a14-fc0e98989c76" };
    state.sidebar.items = [];
    expect(currentKitchenCancelPermission()).toBe(true);
    state.sidebar.loading = true;
    expect(currentKitchenCancelPermission()).toBe(true);
    state.auth.user = { ...state.auth.user!, branch_uuid: "04da9368-68d3-4b1f-84e5-1e19e25c2964" };
    state.sidebar.items = grant;
    expect(currentKitchenCancelPermission()).toBe(false);
  });
});
