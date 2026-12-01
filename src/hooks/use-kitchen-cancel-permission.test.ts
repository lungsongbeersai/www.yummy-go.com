import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/stores/auth-store";
import type { SidebarPermissionMenuItem } from "@/services/permissions/sidebar";
import { currentKitchenCancelPermission } from "./use-kitchen-cancel-permission";
import { KITCHEN_CANCEL_PERMISSION_PATH, KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID } from "@/lib/kitchen-cancel-permissions";

const state = vi.hoisted(() => ({
  auth: { user: null as AuthUser | null },
  sidebar: { items: [] as SidebarPermissionMenuItem[], requestKey: "" },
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
      uuid: "login-1", email: "staff@example.invalid", status: 7, profile: "",
      branch_uuid: KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID, branch_name: "Branch 3",
      branch_tel: "", branch_address: "", store_uuid: "store-1", store_name: "Bankan", store_logo: "",
      store_table_status: 1,
    };
    state.sidebar = { items: grant, requestKey: "store-1:7:la" };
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

  it.each(["store-2:7:la", "store-1:3:la", "store-1:70:la", ""])("denies a menu with a different scope: %s", (requestKey) => {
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

  it("honors the super administrator's dedicated checkbox and its revocation", () => {
    state.auth.user = { ...state.auth.user!, status: 1 };
    state.sidebar.requestKey = "store-1:1:la";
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
    state.sidebar.requestKey = "store-1:7:la";
    state.auth.user = null;
    expect(currentKitchenCancelPermission()).toBe(false);
  });

  it("does not reuse the previous role's grant after an account change", () => {
    state.auth.user = { ...state.auth.user!, uuid: "login-2", status: 4 };
    expect(currentKitchenCancelPermission()).toBe(false);
  });
});
