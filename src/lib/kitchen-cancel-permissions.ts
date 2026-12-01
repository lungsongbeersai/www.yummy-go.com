import { KITCHEN_CANCEL_ACTION_PATH } from "@/lib/permission-actions";

export const KITCHEN_CANCEL_RESTRICTED_STORE_UUID = "455dc9ca-a130-4b94-9d24-b5ea9e79002f";
export const KITCHEN_CANCEL_PERMISSION_PATH = KITCHEN_CANCEL_ACTION_PATH;

interface KitchenCancelActor {
  uuid: string;
  branch_uuid: string;
  status: number;
  store_uuid?: string;
  store_uuid_fk?: string;
}

// Bankan Lao's role policy applies to every branch in the store. Kitchen
// commitments on open orders remain independent of paid-bill voiding.
export function canCancelKitchenOrders(
  actor: KitchenCancelActor | null | undefined,
  hasKitchenCancelPermission: boolean,
) {
  if (!actor?.uuid || !actor.branch_uuid) return false;
  const storeUuid = (actor.store_uuid || actor.store_uuid_fk || "").trim().toLowerCase();
  if (!storeUuid) return false;
  if (storeUuid !== KITCHEN_CANCEL_RESTRICTED_STORE_UUID) return true;
  return hasKitchenCancelPermission;
}
