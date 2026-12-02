import { KITCHEN_CANCEL_ACTION_PATH } from "@/lib/permission-actions";
import { ROLE_STATUS } from "@/lib/permissions";

export const KITCHEN_CANCEL_RESTRICTED_STORE_UUID = "455dc9ca-a130-4b94-9d24-b5ea9e79002f";
export const KITCHEN_CANCEL_PERMISSION_PATH = KITCHEN_CANCEL_ACTION_PATH;

const staffCancellationByBranch: Readonly<Record<string, boolean | undefined>> = {
  "04da9368-68d3-4b1f-84e5-1e19e25c2964": false,
  "c875d6b4-7db0-4413-9a14-fc0e98989c76": true,
  "789ca90c-ab26-46f5-a190-c42141eec0af": false,
};

interface KitchenCancelActor {
  uuid: string;
  branch_uuid: string;
  status: number;
  store_uuid?: string;
  store_uuid_fk?: string;
}

// Cashiers and waiters use the owner's branch policy before the shared role
// grant. Backend verifies the current account and enforces the same boundary.
export function canCancelKitchenOrders(
  actor: KitchenCancelActor | null | undefined,
  hasKitchenCancelPermission: boolean,
) {
  if (typeof actor?.uuid !== "string" || !actor.uuid.trim() ||
      typeof actor.branch_uuid !== "string" || !actor.branch_uuid.trim()) return false;
  const rawStoreUuid = actor.store_uuid || actor.store_uuid_fk;
  if (typeof rawStoreUuid !== "string") return false;
  const storeUuid = rawStoreUuid.trim().toLowerCase();
  if (!storeUuid) return false;
  if (storeUuid !== KITCHEN_CANCEL_RESTRICTED_STORE_UUID) return true;
  if (Number(actor.status) === ROLE_STATUS.SALES_STAFF || Number(actor.status) === ROLE_STATUS.WAITER) {
    const branchPermission = staffCancellationByBranch[actor.branch_uuid.trim().toLowerCase()];
    if (branchPermission !== undefined) return branchPermission;
  }
  return hasKitchenCancelPermission;
}
