"use client";

import { menuGrantsPath } from "@/components/layout/shell-menu-helpers";
import { useSidebarPermissionAccess } from "@/hooks/use-sidebar-permission-access";
import { canCancelKitchenOrders, KITCHEN_CANCEL_PERMISSION_PATH } from "@/lib/kitchen-cancel-permissions";
import { authStoreUuid, useAuthStore } from "@/stores/auth-store";
import { usePermissionsSidebarStore } from "@/stores/permissions-sidebar-store";

export function useKitchenCancelPermission() {
  const user = useAuthStore((state) => state.user);
  const { menuItems } = useSidebarPermissionAccess();
  return canCancelKitchenOrders(user, menuGrantsPath(menuItems, KITCHEN_CANCEL_PERMISSION_PATH));
}

// Async confirmations must re-read the current account and verified policy
// after refreshing an order, rather than retaining the dialog's old grant.
export function currentKitchenCancelPermission() {
  const user = useAuthStore.getState().user;
  const { items, requestKey } = usePermissionsSidebarStore.getState();
  const scope = user ? `${authStoreUuid(user)}:${Number(user.status)}:` : "";
  const verifiedItems = scope && requestKey.startsWith(scope) ? items : [];
  return canCancelKitchenOrders(user, menuGrantsPath(verifiedItems, KITCHEN_CANCEL_PERMISSION_PATH));
}
