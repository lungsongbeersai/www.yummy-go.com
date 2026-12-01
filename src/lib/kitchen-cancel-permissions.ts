import { ROLE_STATUS } from "@/lib/permissions";

export const KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID = "789ca90c-ab26-46f5-a190-c42141eec0af";
export const KITCHEN_CANCEL_PERMISSION_PATH = "/sales/cancel-sale";

interface KitchenCancelActor {
  uuid: string;
  branch_uuid: string;
  status: number;
}

// This rollout applies only to Bankan Lao branch 3. Its existing cancel-sale
// grant identifies the staff entrusted with cancelling kitchen commitments.
export function canCancelKitchenOrders(
  actor: KitchenCancelActor | null | undefined,
  hasCancelSalePermission: boolean,
) {
  if (!actor?.uuid || !actor.branch_uuid) return false;
  if (actor.branch_uuid.toLowerCase() !== KITCHEN_CANCEL_RESTRICTED_BRANCH_UUID) return true;
  return actor.status === ROLE_STATUS.SUPER_ADMIN || hasCancelSalePermission;
}
