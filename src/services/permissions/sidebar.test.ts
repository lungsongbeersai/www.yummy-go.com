import { describe, expect, it } from "vitest";
import { firstNavigablePath } from "@/components/layout/shell-menu-helpers";
import { KITCHEN_CANCEL_ACTION_PATH, permissionActionPaths, permissionNavigationItems } from "@/lib/permission-actions";
import {
  buildSidebarPermissionMenuParams,
  normalizeSidebarPermissionMenuResponse
} from "@/services/permissions/sidebar";

describe("sidebar menu service helpers", () => {
  const kitchenAction = {
    checked: true, sub_id: "cancel-kitchen", sub_path: KITCHEN_CANCEL_ACTION_PATH,
    sub_title: "Cancel kitchen orders before checkout", sub_status: 1,
  };

  it("preserves an action-only direct menu as capability metadata without page access", () => {
    const menus = normalizeSidebarPermissionMenuResponse({ roles: [{ role_id: 3, menus: [{
      menu_id: "orders", menu_title: "Orders", menu_path: "/order_manage", menu_type: "link",
      menu_is_dropdown: false, menu_has_navigation: false, sub_detail: [kitchenAction],
    }] }] }, 3);

    expect(permissionActionPaths(menus)).toEqual([KITCHEN_CANCEL_ACTION_PATH]);
    expect(menus[0].path).toBeUndefined();
    expect(menus[0].children).toBeUndefined();
    expect(permissionNavigationItems(menus)).toEqual([]);
    expect(firstNavigablePath(menus)).toBeUndefined();
  });

  it("preserves the direct order page while hiding its separately granted action", () => {
    const menus = normalizeSidebarPermissionMenuResponse({ roles: [{ role_id: 3, menus: [{
      menu_id: "orders", menu_title: "Orders", menu_path: "/order_manage", menu_type: "link",
      menu_is_dropdown: false, menu_has_navigation: true, sub_detail: [kitchenAction],
    }] }] }, 3);

    expect(menus[0].path).toBe("/order_manage");
    expect(menus[0].children).toBeUndefined();
    expect(permissionActionPaths(menus)).toEqual([KITCHEN_CANCEL_ACTION_PATH]);
    expect(firstNavigablePath(permissionNavigationItems(menus))).toBe("/order_manage");
  });

  it("separates checked action grants from actual dropdown pages", () => {
    const menus = normalizeSidebarPermissionMenuResponse({ roles: [{ role_id: 3, menus: [{
      menu_id: "sales", menu_title: "Sales", menu_path: "/sale", menu_type: "dropdown",
      menu_has_navigation: true, sub_detail: [kitchenAction, {
        checked: true, sub_id: "sales-list", sub_path: "/sales/sales-list", sub_title: "Sales list", sub_status: 1,
      }],
    }] }] }, 3);

    expect(menus[0].children?.map((child) => child.path)).toEqual(["/sales/sales-list"]);
    expect(permissionActionPaths(menus)).toEqual([KITCHEN_CANCEL_ACTION_PATH]);
  });

  it.each([{ checked: false, sub_status: 1 }, { checked: true, sub_status: 0 }, { checked: true, sub_status: 2 }])(
    "ignores ungranted or hidden staff actions: %s", (visibility) => {
      const menus = normalizeSidebarPermissionMenuResponse({ roles: [{ role_id: 3, menus: [{
        menu_id: "orders", menu_title: "Orders", menu_path: "/order_manage", menu_type: "link",
        menu_has_navigation: false, sub_detail: [{ ...kitchenAction, ...visibility }],
      }] }] }, 3);
      expect(permissionActionPaths(menus)).toEqual([]);
      expect(permissionNavigationItems(menus)).toEqual([]);
    },
  );

  it("builds permission menu request params", () => {
    expect(
      buildSidebarPermissionMenuParams({
        companyUuid: " store-1 ",
        lang: "en",
        roleId: 1
      })
    ).toEqual({
      company_uuid_fk: "store-1",
      lang: "eng",
      role_id: 1
    });
  });

  it("normalizes selected role menus while preserving stored icon values", () => {
    const menus = normalizeSidebarPermissionMenuResponse(
      {
        roles: [
          {
            role_id: 2,
            menus: [
              {
                menu_id: "other",
                menu_path: "/other",
                menu_title: "Other",
                menu_sort: 1
              }
            ]
          },
          {
            role_id: 1,
            menus: [
              {
                menu_badge_show: true,
                menu_badge_text: " News ",
                menu_icon: "unknown-icon",
                menu_id: "settings",
                menu_is_dropdown: true,
                menu_path: "/setting",
                menu_sort: 2,
                menu_title: "Settings",
                sub_detail: [
                  {
                    checked: false,
                    sub_id: "hidden",
                    sub_path: "/setting/hidden",
                    sub_sort: 1,
                    sub_title: "Hidden"
                  },
                  {
                    checked: true,
                    sub_id: "user",
                    sub_path: "/setting/user",
                    sub_sort: 2,
                    sub_title: "User"
                  }
                ]
              },
              {
                menu_icon: "shopping-cart",
                menu_id: "sales",
                menu_path: "/sale",
                menu_sort: 1,
                menu_title: "Sales",
                menu_type: "link",
                sub_detail: []
              }
            ]
          }
        ]
      },
      1
    );

    expect(menus.map((menu) => menu.title)).toEqual(["sales", "settings"]);
    expect(menus[0]).toMatchObject({
      iconName: "shopping-cart",
      label: "Sales",
      path: "/sale"
    });
    expect(menus[1]).toMatchObject({
      badgeText: "News",
      iconName: "unknown-icon",
      label: "Settings",
      path: "/settings"
    });
    expect(menus[1].children?.map((child) => child.path)).toEqual(["/settings/user"]);
  });

  it("returns no menu when the requested role is missing", () => {
    const menus = normalizeSidebarPermissionMenuResponse(
      {
        roles: [
          {
            role_id: 9,
            menus: [
              {
                menu_id: "first",
                menu_path: "/first",
                menu_title: "First"
              }
            ]
          }
        ]
      },
      1
    );

    expect(menus).toEqual([]);
  });

  it.each([1, 2, 3])("allows only checked active/default submenus or role1-only submenus for role %s", roleId => {
    const statuses = [null, undefined, 1, "1", 2, "2", 0, 3, "garbage", ""];
    const menus = normalizeSidebarPermissionMenuResponse({ roles: [{ role_id: roleId, menus: [{ menu_id: "settings", menu_title: "Settings", menu_is_dropdown: true,
      sub_detail: statuses.map((sub_status, index) => ({ checked: true, sub_status, sub_id: `sub-${index}`, sub_title: `Sub ${index}`, sub_path: `/settings/${index}`, sub_sort: index })) }] }] }, roleId);
    expect(menus[0]?.children?.map(item => item.path)).toEqual(["/settings/0", "/settings/1", "/settings/2", "/settings/3", ...(roleId === 1 ? ["/settings/4", "/settings/5"] : [])]);
  });

  it("filters submenu visibility with sub_status and role status", () => {
    const response = {
      roles: [1, 2].map((roleId) => ({
        role_id: roleId,
        menus: [
          {
            menu_id: "setting",
            menu_is_dropdown: true,
            menu_path: "/setting",
            menu_title: "Settings",
            sub_detail: [
              {
                checked: true,
                sub_id: "manage-menu",
                sub_path: "/setting/manage-menu",
                sub_sort: 1,
                sub_status: 2,
                sub_title: "Manage Menu"
              },
              {
                checked: true,
                sub_id: "manage-access-permissions",
                sub_path: "/setting/manage-access-permissions",
                sub_sort: 2,
                sub_status: 1,
                sub_title: "Manage Access Permissions"
              },
              {
                checked: "1",
                sub_id: "users",
                sub_path: "/setting/user",
                sub_sort: 3,
                sub_status: "1",
                sub_title: "Users"
              },
              {
                checked: false,
                sub_id: "hidden",
                sub_path: "/setting/hidden",
                sub_sort: 4,
                sub_status: 1,
                sub_title: "Hidden"
              }
            ]
          }
        ]
      }))
    };

    const plcMenus = normalizeSidebarPermissionMenuResponse(response, 1);
    const staffMenus = normalizeSidebarPermissionMenuResponse(response, 2);

    expect(plcMenus[0]?.path).toBe("/settings");
    expect(plcMenus[0]?.children?.map((child) => child.path)).toEqual([
      "/settings/manage-menu",
      "/settings/manage-access-permissions",
      "/settings/user"
    ]);
    expect(staffMenus[0]?.path).toBe("/settings");
    expect(staffMenus[0]?.children?.map((child) => child.path)).toEqual([
      "/settings/manage-access-permissions",
      "/settings/user"
    ]);
  });

  // เมนูจาก API ยังส่ง path ชุดก่อน P2.1 มา ถ้าไม่แปลงตรงนี้ pathname จะไม่ตรงกับ item.path
  // หลังโดน redirect จนไฮไลต์เมนูดับทั้ง desktop และ mobile
  it("resolves legacy permission-api paths to the routes the app serves today", () => {
    const menus = normalizeSidebarPermissionMenuResponse(
      {
        roles: [
          {
            role_id: 1,
            menus: [
              { menu_id: "product", menu_path: "/product", menu_sort: 1, menu_title: "Products" },
              { menu_id: "printer", menu_path: "/printer", menu_sort: 2, menu_title: "Printers" },
              { menu_id: "stock", menu_path: "/stock", menu_sort: 3, menu_title: "Stock" },
              {
                menu_id: "sale",
                menu_is_dropdown: true,
                menu_path: "/sale",
                menu_sort: 4,
                menu_title: "Sales",
                sub_detail: [
                  {
                    checked: true,
                    sub_id: "open-table",
                    sub_path: "/sales/open-table-sale",
                    sub_sort: 1,
                    sub_title: "Open Table"
                  },
                  {
                    checked: true,
                    sub_id: "sales-list",
                    sub_path: "/sales/sales-list",
                    sub_sort: 2,
                    sub_title: "Sales List"
                  }
                ]
              }
            ]
          }
        ]
      },
      1
    );

    expect(menus.map((menu) => menu.path)).toEqual(["/products", "/printers", "/stock", "/sale"]);
    expect(menus[3]?.children?.map((child) => child.path)).toEqual([
      "/posAll/tables",
      "/sales/sales-list"
    ]);
  });
});
