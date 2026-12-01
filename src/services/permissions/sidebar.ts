import { apiRequest, ServiceError } from "@/lib/api";
import { normalizeMenuIconName } from "@/lib/menu-icons";
import { toApiLanguage } from "@/lib/language";
import { canonicalRoute } from "@/lib/routes";
import { isPermissionActionPath } from "@/lib/permission-actions";
import { booleanFlag, numberValue, text } from "@/services/shared/normalizers";
import { requiredText } from "@/services/shared/validators";

const SIDEBAR_MENU_ENDPOINT = "/api/v1/permission/menu";
const PLC_ROLE_STATUS = 1;

export interface SidebarPermissionMenuItem {
  actionPaths?: string[];
  badgeText?: string;
  children?: SidebarPermissionMenuItem[];
  disabled?: boolean;
  iconName?: string;
  label: string;
  path?: string;
  source: "permission-api";
  title: string;
}

export interface SidebarPermissionMenuParams {
  companyUuid: string;
  lang?: string;
  roleId: number;
}

interface SidebarPermissionMenuResponse {
  data?: RawSidebarPermissionRole[] | RawSidebarPermissionRole;
  lang?: string;
  roles?: RawSidebarPermissionRole[];
  status?: string;
}

interface RawSidebarPermissionRole {
  menus?: RawSidebarPermissionMenu[] | null;
  role_id?: number | string;
  role_name?: string;
  roles_name?: string;
  roles_name_eng?: string;
}

interface RawSidebarPermissionMenu {
  menu_badge_show?: boolean | number | string;
  menu_badge_text?: string | null;
  menu_icon?: string | null;
  menu_id?: string | null;
  menu_is_dropdown?: boolean | number | string;
  menu_has_navigation?: boolean | number | string;
  menu_path?: string | null;
  menu_sort?: number | string | null;
  menu_title?: string | null;
  menu_type?: string | null;
  sub_detail?: RawSidebarPermissionSubMenu[] | null;
}

interface RawSidebarPermissionSubMenu {
  checked?: boolean | number | string;
  menu_id?: string | null;
  sub_id?: string | null;
  sub_path?: string | null;
  sub_sort?: number | string | null;
  sub_status?: number | string | null;
  sub_title?: string | null;
}

function requiredNumber(value: unknown, field: string) {
  const next = Number(value);
  if (!Number.isFinite(next)) throw new ServiceError(`${field} is required`, 400);
  return next;
}

function subStatusValue(value: unknown) {
  if (value === null || value === undefined) return 1;
  const normalized = String(value).trim();
  if (!normalized) return 0;
  const next = Number(normalized);
  return Number.isFinite(next) ? next : 0;
}

function responseRoles(response: SidebarPermissionMenuResponse) {
  if (Array.isArray(response.roles)) return response.roles;
  if (Array.isArray(response.data)) return response.data;
  return response.data ? [response.data] : [];
}

function sortByOrder<T>(
  items: T[],
  getSort: (item: T) => number,
  getLabel: (item: T) => string
) {
  return [...items].sort((a, b) => getSort(a) - getSort(b) || getLabel(a).localeCompare(getLabel(b)));
}

function canShowSubMenu(submenu: RawSidebarPermissionSubMenu, roleId: number) {
  if (!booleanFlag(submenu.checked)) return false;
  const status = subStatusValue(submenu.sub_status);
  return status === 1 || (status === 2 && roleId === PLC_ROLE_STATUS);
}

function normalizeSubMenu(
  submenu: RawSidebarPermissionSubMenu,
  roleId: number
): SidebarPermissionMenuItem | null {
  if (!canShowSubMenu(submenu, roleId)) return null;

  const path = canonicalRoute(text(submenu.sub_path));
  if (isPermissionActionPath(path)) return null;
  const label = text(submenu.sub_title, path);
  const title = text(submenu.sub_id, path || label);
  if (!path && !label) return null;

  return {
    label,
    path,
    source: "permission-api",
    title
  };
}

function normalizeMenu(menu: RawSidebarPermissionMenu, roleId: number): SidebarPermissionMenuItem | null {
  const path = canonicalRoute(text(menu.menu_path));
  const label = text(menu.menu_title, path);
  const title = text(menu.menu_id, path || label);
  if (!path && !label) return null;

  const actionPaths = Array.from(new Set((Array.isArray(menu.sub_detail) ? menu.sub_detail : [])
    .filter((submenu) => canShowSubMenu(submenu, roleId))
    .map((submenu) => text(submenu.sub_path))
    .filter(isPermissionActionPath)));
  const hasNavigation = menu.menu_has_navigation === undefined || booleanFlag(menu.menu_has_navigation);

  const children = sortByOrder(
    Array.isArray(menu.sub_detail)
      ? menu.sub_detail
        .map((submenu) => normalizeSubMenu(submenu, roleId))
        .filter((item): item is SidebarPermissionMenuItem => Boolean(item))
      : [],
    (item) => {
      const raw = Array.isArray(menu.sub_detail)
        ? menu.sub_detail.find((submenu) => text(submenu.sub_id, text(submenu.sub_path)) === item.title)
        : null;
      return numberValue(raw?.sub_sort);
    },
    (item) => item.label
  );
  const dropdown = booleanFlag(menu.menu_is_dropdown)
    || text(menu.menu_type).toLowerCase() === "dropdown"
    || children.length > 0;
  const badgeText = booleanFlag(menu.menu_badge_show) ? text(menu.menu_badge_text) : "";
  if (!hasNavigation && !children.length && !actionPaths.length) return null;

  return {
    ...(actionPaths.length ? { actionPaths } : {}),
    ...(badgeText ? { badgeText } : {}),
    ...(dropdown && children.length ? { children } : {}),
    iconName: normalizeMenuIconName(menu.menu_icon),
    label,
    ...(hasNavigation ? { path } : {}),
    source: "permission-api",
    title
  };
}

export function buildSidebarPermissionMenuParams(params: SidebarPermissionMenuParams) {
  return {
    company_uuid_fk: requiredText(params.companyUuid, "company_uuid_fk"),
    lang: toApiLanguage(params.lang),
    role_id: requiredNumber(params.roleId, "role_id")
  };
}

export function normalizeSidebarPermissionMenuResponse(
  response: SidebarPermissionMenuResponse,
  roleId: number
) {
  const roles = responseRoles(response);
  const selectedRole = roles.find(
    (role) => numberValue(role.role_id) === Number(roleId),
  );
  const menus = Array.isArray(selectedRole?.menus) ? selectedRole.menus : [];

  return sortByOrder(
    menus.map((menu) => normalizeMenu(menu, roleId)).filter((item): item is SidebarPermissionMenuItem => Boolean(item)),
    (item) => {
      const raw = menus.find((menu) => text(menu.menu_id, text(menu.menu_path)) === item.title);
      return numberValue(raw?.menu_sort);
    },
    (item) => item.label
  );
}

export async function fetchSidebarPermissionMenu(params: SidebarPermissionMenuParams) {
  const requestParams = buildSidebarPermissionMenuParams(params);
  const result = await apiRequest<SidebarPermissionMenuResponse>(
    "get",
    SIDEBAR_MENU_ENDPOINT,
    { params: requestParams },
    "Failed to fetch sidebar menu"
  );
  return normalizeSidebarPermissionMenuResponse(result, requestParams.role_id);
}
