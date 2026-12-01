import { KITCHEN_CANCEL_ACTION_PATH } from "@/lib/permission-actions";

export const KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID = "789ca90c-ab26-46f5-a190-c42141eec0af";
export const KITCHEN_CANCEL_PERMISSION_PATH = KITCHEN_CANCEL_ACTION_PATH;

interface KitchenCancelActor {
  uuid: string;
  branch_uuid: string;
  status: number;
}

// This rollout applies only to Bankan Lao branch 3. Kitchen commitments on
// open orders have their own action grant, independent of paid-bill voiding.
export function canCancelKitchenOrders(
  actor: KitchenCancelActor | null | undefined,
  hasKitchenCancelPermission: boolean,
) {
  if (!actor?.uuid || !actor.branch_uuid) return false;
  if (actor.branch_uuid.toLowerCase() !== KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID) return true;
  return hasKitchenCancelPermission;
}
