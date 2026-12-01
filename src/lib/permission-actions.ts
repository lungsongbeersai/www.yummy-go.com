import type { MenuItem } from "@/config/menu";

export const KITCHEN_CANCEL_ACTION_PATH = "/posAll/actions/cancel-kitchen-order";

export function isPermissionActionPath(path: string | undefined) {
  return path?.startsWith("/posAll/actions/") ?? false;
}

interface PermissionActionItem {
  actionPaths?: string[];
  children?: PermissionActionItem[];
}

export function permissionActionPaths(items: PermissionActionItem[]): string[] {
  return Array.from(new Set(items.flatMap((item) => [
    ...(item.actionPaths ?? []).filter(isPermissionActionPath),
    ...permissionActionPaths(item.children ?? []),
  ])));
}

// An action-only grant carries verified capabilities without granting its
// parent page. Keep that metadata out of every navigation presentation.
export function permissionNavigationItems(items: MenuItem[]): MenuItem[] {
  return items.flatMap((item) => {
    const children = item.children ? permissionNavigationItems(item.children) : undefined;
    if (!item.path && !children?.length && (item.actionPaths?.length || item.children?.length)) return [];
    return [children ? { ...item, children } : item];
  });
}
