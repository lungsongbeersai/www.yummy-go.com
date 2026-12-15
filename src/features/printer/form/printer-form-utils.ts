import { parseInterfaceValue, AGENT_URL, BROWSER_PRINTER_AGENT_URL, isBrowserPrinterAgentId } from "@/config/printer-agent";
import { SUNMI_PRINTER_INTERFACE, SUNMI_PRINTER_AGENT_ID } from "@/config/sunmi-printer";
import type {
  AgentInfo,
  DefaultCategoryCategoryDetail,
  DefaultCategoryGroupDetail,
  Printer,
  PrinterCategoryPrintPermission,
  PrinterEmployeeRole,
  PrinterKitchenCutMode,
  PrinterMappingType,
  PrinterSharingMode,
  PrinterAccessMode,
  PrinterSelfTestInput,
  PrinterPrintRoleMode,
  SearchPrinterResult,
  SunmiBuiltinPrinterDiagnostic,
} from "@/services/printer";
import type { Category } from "@/services/category";
import type { Zone } from "@/services/zone";
import { cn } from "@/lib/utils";
import { printerOwnerMatches, printerSelfTestOwner } from "@/lib/printer-diagnostic-target";

export { printerOwnerMatches } from "@/lib/printer-diagnostic-target";

export type ConnectType = "usb" | "tcp" | "sunmi";

export function printerAccessModeForConnection(connectType: ConnectType, accessMode: PrinterAccessMode): PrinterAccessMode {
  return connectType !== "tcp" && accessMode === "LAN" ? "DIRECT" : accessMode;
}

export function canShareWindowsUsbPrinter(target: Pick<Printer, "interface_value" | "agent_id" | "device_code" | "print_mode">): boolean {
  return /^win:[^\r\n\0]+$/.test(target.interface_value) && Boolean(target.interface_value.slice(4).trim()) &&
    target.print_mode === "windows_agent" && Boolean(target.agent_id?.trim() && target.device_code?.trim()) &&
    !["mobile", "desktop", "browser", SUNMI_PRINTER_AGENT_ID].includes(target.agent_id?.trim().toLowerCase() ?? "");
}

export function printerOwnerAgentUrl(owner: AgentInfo, currentAgent: AgentInfo | null, savedAgentUrl: string): string {
  if (owner.agent_id === SUNMI_PRINTER_AGENT_ID) return "";
  if (isBrowserPrinterAgentId(owner.agent_id)) return BROWSER_PRINTER_AGENT_URL;
  return (printerOwnerMatches(owner, currentAgent) ? textValue(currentAgent?.agent_url) : "") || textValue(owner.agent_url) ||
    savedAgentUrl.trim() || AGENT_URL;
}

export function sunmiBuiltinDiagnosticMessageKey(
  diagnostic: Pick<SunmiBuiltinPrinterDiagnostic, "status" | "ready">,
) {
  switch (diagnostic.status) {
    case "available": return diagnostic.ready ? "printer.sunmiDetected" : "printer.sunmiDetectedNotReady";
    case "plugin_missing": return "printer.sunmiPluginMissing";
    case "registration_error": return "printer.sunmiRegistrationFailed";
    case "identity_error": return "printer.sunmiIdentityFailed";
    case "forbidden": return "printer.sunmiPermissionRequired";
    case "unsupported":
    case "service_error": return "printer.sunmiServiceUnavailable";
    case "not_native": return "printer.sunmiUnavailable";
    case "idle":
    case "checking": return "printer.sunmiChecking";
  }
}

export function printerSelfTestTarget({
  connectType,
  interfaceValue,
  ip,
  port,
  availableUsbPrinters,
  builtinAgent,
  expectedDeviceCode,
  accessMode,
  owner,
  agent,
}: {
  connectType: ConnectType;
  interfaceValue: string;
  ip: string;
  port: string;
  availableUsbPrinters: SearchPrinterResult[];
  builtinAgent?: AgentInfo | null;
  expectedDeviceCode?: string;
  accessMode?: PrinterAccessMode;
  owner?: Pick<Printer, "agent_id" | "device_code">;
  agent?: AgentInfo | null;
}): PrinterSelfTestInput | null {
  if (connectType === "sunmi") {
    if (!builtinAgent?.supports_sunmi_builtin || !builtinAgent.device_code ||
      (expectedDeviceCode && expectedDeviceCode !== builtinAgent.device_code)) return null;
    return {
      connect_type: "sunmi",
      interface_value: SUNMI_PRINTER_INTERFACE,
      expected_agent_id: builtinAgent.agent_id,
      expected_device_code: builtinAgent.device_code,
    };
  }
  const identity = printerSelfTestOwner({ ...owner, access_mode: accessMode }, agent);
  if (!identity) return null;
  if (connectType === "usb") {
    const selected = interfaceValue.trim();
    // A saved USB queue can belong to another computer. Only target a queue
    // discovered on the current device, even before the form is saved.
    if (
      !/^(cups|win):\S/i.test(selected) ||
      !availableUsbPrinters.some((printer) => printer.interface_value === selected)
    ) return null;
    return { connect_type: "usb", interface_value: selected, ...identity };
  }

  const address = ip.trim();
  const octets = address.split(".");
  const targetPort = port.trim() ? Number(port) : 9100;
  if (
    octets.length !== 4 ||
    !octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255) ||
    !Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535
  ) return null;

  return {
    connect_type: "tcp",
    interface_value: `tcp://${address}:${targetPort}`,
    ...identity,
  };
}
// ค่าเลือกในฟอร์ม เพิ่ม "OFF" เหนือ PrinterMappingType จริง (ZONE/CATEGORY) เพื่อแทนสถานะ
// "ปิด ไม่ผูกกับเมนู" — ค่านี้ไม่มีอยู่บน wire เลย ตอน submit ต้องแปลงเป็น undefined
// เพื่อไม่ส่ง mapping_type (และ zone/cate_uuid_fk) ไปเลย ดู submit() ใน use-printer-form.ts
export type MappingTypeSelection = PrinterMappingType | "OFF";

// role_code จริงจาก backend (ยืนยันจาก GET /api/v1/printer/roles): สถานีครัว/บาร์เป็นเลขรันต่อสาขา
// เช่น "k-001"/"k-002" (ห้องครัว 1/2), "b-001"/"b-002" (บาน้ำ 1/2) — เทียบด้วย prefix ไม่ใช่ค่าตรงตัว
// เพราะแต่ละร้านเพิ่มสถานีใหม่ได้เรื่อยๆ (k-003, b-003, ...) ส่วน invoice/receipt/q-.../report ไม่ผูกโซน
// ใช้เป็นแค่ตัวช่วยแนะนำ mapping_type = ZONE ให้อัตโนมัติครั้งแรก ไม่ใช่บังคับ ผู้ใช้เปลี่ยนเป็น
// หมวดหมู่/ปิดเองได้เสมอ (ดู use-printer-form.ts)
export const ZONE_REQUIRED_ROLE_CODE_PREFIXES = ["k-", "b-"];

export function requiresZoneMapping(roleCodes: string[]) {
  return roleCodes.some((code) =>
    ZONE_REQUIRED_ROLE_CODE_PREFIXES.some((prefix) => code.startsWith(prefix)),
  );
}

// Groups a print role by its code so the form can give each kind its own icon and colour.
// Same prefix rule as requiresZoneMapping: stations are numbered per branch (k-001, b-002, q-001).
export type PrinterRoleKind = "kitchen" | "bar" | "bill" | "qr" | "report" | "other";

export function printerRoleKind(roleCode: string): PrinterRoleKind {
  if (roleCode.startsWith("k-")) return "kitchen";
  if (roleCode.startsWith("b-")) return "bar";
  if (roleCode.startsWith("q-")) return "qr";
  if (roleCode === "invoice" || roleCode === "receipt" || roleCode === "deposit") return "bill";
  if (roleCode === "report") return "report";
  return "other";
}

export interface CheckboxOption {
  label: string;
  value: string;
  assignedTo?: string[];
}

export interface PrinterFormCategories {
  storeUuid: string;
  categories: Category[];
}

export function applyDefaultPrinterCategories(
  selected: string[],
  details: DefaultCategoryGroupDetail[],
  storeUuid: string,
  loadedCategories: PrinterFormCategories | null,
) {
  if (selected.length || !storeUuid || loadedCategories?.storeUuid !== storeUuid) return selected;

  // Legacy branch products can reference a category from another store.
  // Suggestions must stay within the options this form actually loaded.
  const available = new Set(loadedCategories.categories.map((category) => category.cate_uuid));
  return [...new Set(details
    .filter((detail): detail is DefaultCategoryCategoryDetail => "cate_uuid" in detail && detail.is_default)
    .map((detail) => detail.cate_uuid)
    .filter((uuid) => available.has(uuid)))];
}

// สไตล์เดียวกับ choiceCardClass ในฟอร์มสินค้า — ให้แถวที่ติ๊กแล้วเด่นขึ้นมาทันที ไม่ต้องเพ่งดูแค่ checkbox เล็กๆ
export function optionRowClass(active: boolean) {
  return cn(
    "cursor-pointer rounded-md border p-3 transition",
    active
      ? "border-primary bg-primary/10 ring-1 ring-primary/30"
      : "border-border hover:border-primary/40 hover:bg-muted",
  );
}

export function safeId(prefix: string, value: string) {
  return `${prefix}-${value.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

export function toggleValue(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

// เทียบ "ชุด" ไม่สนลำดับ — toggle/selectAll เรียงลำดับผลลัพธ์ต่างจาก array ต้นฉบับได้
// (เช่น role_codes จาก backend) ทั้งที่ผู้ใช้ไม่ได้เปลี่ยนรายการที่เลือกจริงๆ
export function arraysHaveSameValues(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, index) => value === sortedB[index]);
}

export function employeeRoleLabel(role: PrinterEmployeeRole, language: string) {
  const english = language.startsWith("en");
  return (english ? role.roles_name_eng : role.roles_name_la) ||
    role.roles_name || role.roles_name_la || role.roles_name_eng || String(role.roles_id);
}

export function categoryPrintPermission(
  permissions: PrinterCategoryPrintPermission[],
  categoryUuid: string,
): PrinterCategoryPrintPermission {
  return permissions.find((rule) => rule.cate_uuid_fk === categoryUuid) ?? {
    cate_uuid_fk: categoryUuid,
    all_roles: true,
    allowed_role_ids: [],
  };
}

export function categoryPrintPermissionsForCategories(
  categoryUuids: string[],
  permissions: PrinterCategoryPrintPermission[],
) {
  return [...new Set(categoryUuids)].map((uuid) => {
    const rule = categoryPrintPermission(permissions, uuid);
    return { ...rule, allowed_role_ids: [...rule.allowed_role_ids] };
  });
}

export function updateCategoryPrintPermission(
  permissions: PrinterCategoryPrintPermission[],
  rule: PrinterCategoryPrintPermission,
) {
  return [...permissions.filter((item) => item.cate_uuid_fk !== rule.cate_uuid_fk), rule];
}

export function selectCategoryForPrintPermission(selected: string[], categoryUuid: string) {
  return selected.includes(categoryUuid) ? selected : [...selected, categoryUuid];
}

export function toggleCategoryPrintRole(
  permissions: PrinterCategoryPrintPermission[],
  categoryUuid: string,
  roleId: number,
) {
  const rule = categoryPrintPermission(permissions, categoryUuid);
  const selected = rule.all_roles ? [] : rule.allowed_role_ids;
  return updateCategoryPrintPermission(permissions, {
    ...rule,
    all_roles: false,
    allowed_role_ids: selected.includes(roleId)
      ? selected.filter((id) => id !== roleId)
      : [...selected, roleId],
  });
}

export function categoryPrintPermissionsEqual(
  first: PrinterCategoryPrintPermission[],
  second: PrinterCategoryPrintPermission[],
) {
  const key = (rules: PrinterCategoryPrintPermission[]) => JSON.stringify(
    rules.map((rule) => ({
      cate_uuid_fk: rule.cate_uuid_fk,
      all_roles: rule.all_roles,
      allowed_role_ids: [...rule.allowed_role_ids].sort((a, b) => a - b),
    })).sort((a, b) => a.cate_uuid_fk.localeCompare(b.cate_uuid_fk)),
  );
  return key(first) === key(second);
}

export function invalidPrintPermissionCategories(
  mode: PrinterPrintRoleMode,
  mappingType: MappingTypeSelection,
  categoryUuids: string[],
  permissions: PrinterCategoryPrintPermission[],
) {
  if (mode !== 2 || mappingType === "OFF") return [];
  return categoryPrintPermissionsForCategories(categoryUuids, permissions)
    .filter((rule) => !rule.all_roles && rule.allowed_role_ids.length === 0)
    .map((rule) => rule.cate_uuid_fk);
}

export function printRoleSettingsValidation(
  mode: PrinterPrintRoleMode,
  mappingType: MappingTypeSelection,
  categoryUuids: string[],
  permissions: PrinterCategoryPrintPermission[],
  roleOptions: { loaded: boolean; loading: boolean; error: string | null },
) {
  const roleOptionsStatus = mode === 1 ? "ready" as const
    : roleOptions.error ? "error" as const
    : roleOptions.loading || !roleOptions.loaded ? "loading" as const
    : "ready" as const;
  return {
    roleOptionsStatus,
    invalidCategoryUuids: invalidPrintPermissionCategories(mode, mappingType, categoryUuids, permissions),
  };
}

export function mergeUsbPrinterOptions(
  discovered: SearchPrinterResult[],
  currentInterfaceValue: string,
  currentDisplayName: string,
) {
  const currentValue = currentInterfaceValue.trim();
  if (!currentValue || discovered.some((item) => item.interface_value === currentValue)) {
    return discovered;
  }

  return [
    {
      name: currentDisplayName.trim() || currentValue.replace(/^cups:|^win:/, ""),
      interface_value: currentValue,
      platform: "saved",
    },
    ...discovered,
  ];
}

export function shouldResolveCurrentPrinterIdentity({
  isEditing,
  savedIdentityComplete,
  connectType,
  interfaceValue,
  savedInterfaceValue,
}: {
  isEditing: boolean;
  savedIdentityComplete: boolean;
  connectType: ConnectType;
  interfaceValue: string;
  savedInterfaceValue: string;
}) {
  if (!isEditing || !savedIdentityComplete) return true;
  // Switching into or out of the built-in service must never retain a TCP
  // owner's identity or accidentally bind a saved remote SUNMI to this device.
  if (connectType === "sunmi") return savedInterfaceValue.trim() !== SUNMI_PRINTER_INTERFACE;
  if (savedInterfaceValue.trim() === SUNMI_PRINTER_INTERFACE) return true;
  return (
    connectType === "usb" &&
    interfaceValue.trim() !== savedInterfaceValue.trim()
  );
}

export function toggleAllValues(
  values: string[],
  options: CheckboxOption[],
  checked: boolean,
) {
  const optionValues = options.map((option) => option.value);
  if (checked) {
    const selected = new Set(values);
    return [
      ...values,
      ...optionValues.filter((value) => !selected.has(value)),
    ];
  }

  const optionSet = new Set(optionValues);
  return values.filter((value) => !optionSet.has(value));
}

export function textValue(value: unknown) {
  return value === null || value === undefined ? "" : String(value);
}

// จำกัดให้พิมพ์ได้เฉพาะตัวเลขกับจุด และเติม "." อัตโนมัติหลังครบ 3 หลักในแต่ละ octet
// (สูงสุด 4 octet) — เทียบความยาวกับ previousValue เพื่อไม่เติมจุดซ้ำตอนกด backspace
export function formatIpInput(rawValue: string, previousValue: string) {
  const isDeleting = rawValue.length < previousValue.length;
  const cleaned = rawValue.replace(/[^0-9.]/g, "");

  const groups: string[] = [""];
  for (const char of cleaned) {
    const last = groups.length - 1;
    if (char === ".") {
      if (groups.length < 4 && groups[last] !== "") groups.push("");
      continue;
    }
    if (groups[last].length < 3) {
      groups[last] += char;
    } else if (groups.length < 4) {
      groups.push(char);
    }
  }

  const lastGroup = groups[groups.length - 1];
  const shouldAutoDot =
    !isDeleting && groups.length < 4 && lastGroup.length === 3;

  return groups.join(".") + (shouldAutoDot ? "." : "");
}

export function categoryLabel(category: Category, language: string) {
  const english = language.startsWith("en");
  const primary = english ? category.cate_name_eng : category.cate_name_la;
  const fallback = english ? category.cate_name_la : category.cate_name_eng;
  return primary || fallback || category.cate_name || category.cate_uuid;
}

export function zoneLabel(zone: Zone, language: string) {
  const english = language.startsWith("en");
  const primary = english ? zone.zone_name_eng : zone.zone_name_la;
  const fallback = english ? zone.zone_name_la : zone.zone_name_eng;
  return primary || fallback || zone.zone_name || zone.zone_uuid;
}

// เอาไว้เตือนตอนเลือก role/category ว่า "ตอนนี้ผูกอยู่กับเครื่องพิมพ์ไหนแล้วบ้าง" (ไม่รวมเครื่องที่กำลังแก้ไขอยู่)
// เพราะ role/category ผูกได้หลายเครื่องพร้อมกัน ผู้ใช้จึงต้องเห็นก่อนว่าเลือกซ้ำแล้วจะมีผลกับเครื่องอื่นด้วย
export function assignedPrinterNamesByValue(
  printers: Printer[],
  excludePrintConfigUuid: string,
  values: (printer: Printer) => string[],
) {
  const map = new Map<string, string[]>();
  printers.forEach((printer) => {
    if (printer.print_config_uuid === excludePrintConfigUuid) return;
    const name = printer.printer_name;
    if (!name) return;
    values(printer).forEach((value) => {
      if (!value) return;
      const names = map.get(value) ?? [];
      if (!names.includes(name)) names.push(name);
      map.set(value, names);
    });
  });
  return map;
}

// เครื่องพิมพ์เก่าก่อน backend เพิ่ม mapping_type จะไม่มีฟิลด์นี้มา — ถือว่าเป็น CATEGORY
// (พฤติกรรมเดิมก่อนมีโซน) ไม่ใช่ปล่อยว่าง ไม่งั้นแก้ไขเครื่องพิมพ์เก่าจะเห็นหมวดหมู่ที่เคยตั้งไว้หายไป
export function mappingTypeOf(printer: Printer | null): PrinterMappingType {
  return printer?.mapping_type ?? "CATEGORY";
}

// ค่าเริ่มต้นของ select ในฟอร์ม: เครื่องพิมพ์ใหม่ (printer เป็น null) เริ่มที่ "OFF" เพราะ
// ส่วนใหญ่ไม่ได้ผูกกับเมนู (ใบเรียกเก็บเงิน/ใบเสร็จ/รายงาน) — ต่างจาก mappingTypeOf() ที่เครื่องพิมพ์
// เก่าที่มีอยู่แล้วแต่ยังไม่มีฟิลด์นี้ต้องคง fallback เป็น CATEGORY ไว้ (ไม่งั้นหมวดหมู่ที่เคยตั้งไว้จะหาย)
export function initialMappingSelection(printer: Printer | null): MappingTypeSelection {
  if (!printer) return "OFF";
  return mappingTypeOf(printer);
}

// เครื่องพิมพ์เก่าก่อน backend เพิ่ม sharing_mode จะไม่มีฟิลด์นี้มา — ถือว่าเป็น DEDICATED
// (พฤติกรรมเดิมก่อนมีการแชร์เครื่องพิมพ์) ไม่ใช่ปล่อยว่าง
export function sharingModeOf(printer: Printer | null): PrinterSharingMode {
  if (printer === null) return "DEDICATED";
  return printer.sharing_mode ?? "DEDICATED";
}

export function accessModeOf(printer: Printer | null): PrinterAccessMode {
  return printer?.access_mode ?? (sharingModeOf(printer) === "SHARED" ? "LAN" : "DIRECT");
}

// เครื่องพิมพ์เก่าที่ยังไม่มีค่านี้ต้องคงพฤติกรรมเดิม คือ ตัดหลังทุกใบ
// ค่า wire เดิม "none" ถูกเก็บไว้เพื่อไม่เปลี่ยน API/DB contract แต่หมายถึง
// ใบเดียวรวมหลายรายการและตัดครั้งเดียวท้ายชุดที่ physical print boundary
export function kitchenCutModeOf(printer: Printer | null): PrinterKitchenCutMode {
  return printer?.kitchen_cut_mode === "none" ? "none" : "per_ticket";
}

export function cashDrawerEnabledOf(printer: Printer | null) {
  return printer?.cash_drawer_enabled !== false;
}

// เครื่องใหม่: ให้ดังสียงตอนตัดเป็นค่าเริ่มต้น — เครื่องที่เคยบันทึกไว้แล้วยังคงใช้ค่าจริงที่
// บันทึกไว้ (ไม่เปิดสียงย้อนหลังให้เครื่องเก่าที่ไม่เคยตั้งค่านี้)
export function buzzerOnCutOf(printer: Printer | null) {
  if (printer === null) return true;
  return printer.buzzer_on_cut === true;
}

// ไม่มีค่า (เครื่องใหม่ หรือเครื่องเก่าที่ไม่เคยตั้งไว้) ให้ใส่ 8 เป็นค่าจริงในช่องเลย
// แทนที่จะปล่อยว่างไว้แค่ placeholder
export function cutFeedLinesOf(printer: Printer | null) {
  const value = printer?.cut_feed_lines;
  return value === null || value === undefined ? "8" : String(value);
}

// cate_uuid_fk มีความหมายทั้งสอง mapping_type แล้ว — ZONE ก็บังคับเลือกหมวดหมู่คู่กับโซนด้วย
// (backend contract ใหม่) จึงอ่านได้ตรงๆ ไม่ต้องกรองตาม mapping_type อีกต่อไป
export function categoryUuids(printer: Printer | null) {
  if (!printer) return [];
  if (printer.cate_uuid_fk?.length) return printer.cate_uuid_fk;
  return (
    printer.categories?.map((category) => category.cate_uuid).filter(Boolean) ??
    []
  );
}

export function zoneUuids(printer: Printer | null) {
  if (!printer || mappingTypeOf(printer) !== "ZONE") return [];
  if (printer.zone_uuid_fk?.length) return printer.zone_uuid_fk;
  return printer.zones?.map((zone) => zone.zone_uuid).filter(Boolean) ?? [];
}

// ค่าฟอร์มที่คำนวณจากเครื่องพิมพ์ที่กำลังแก้ไข (null = โหมดเพิ่มใหม่)
// แยกออกมาเพื่อใช้ซ้ำได้ทั้งตอน seed useState ครั้งแรกและตอนรีเซ็ตระหว่าง render
export function printerFormValues(printer: Printer | null) {
  const parsed = parseInterfaceValue(printer?.interface_value ?? "");
  const connectType: ConnectType = printer
    ? printer.connect_type?.trim().toLowerCase() === "sunmi"
      ? "sunmi"
      : printer.connect_type?.trim().toLowerCase() === "usb" ||
      (!printer.connect_type?.trim() && /^(cups:|win:)/i.test(printer.interface_value))
      ? "usb"
      : "tcp"
    : "tcp";

  return {
    connectType,
    displayName: printer?.printer_name ?? "",
    interfaceValue:
      connectType === "sunmi" ? SUNMI_PRINTER_INTERFACE : connectType === "usb" ? (printer?.interface_value ?? "") : "",
    ip: connectType === "tcp" ? (parsed.ip ?? "") : "",
    port: String(connectType === "tcp" ? (parsed.port ?? 9100) : 9100),
    // Backend renders only 58 mm (384 dots) or 80 mm (576 dots); anything else prints as 80.
    paperWidth: Number(printer?.paper_width_mm) === 58 ? "58" : "80",
    kitchenCutMode: kitchenCutModeOf(printer),
    cashDrawerEnabled: cashDrawerEnabledOf(printer),
    queueTicketEnabled: printer?.queue_ticket_enabled !== false,
    printShowLogo: printer?.print_show_logo === true,
    buzzerOnCut: buzzerOnCutOf(printer),
    cutFeedLines: cutFeedLinesOf(printer),
    selectedRoles: printer?.role_codes ?? [],
    printRoleMode: printer?.print_role_mode === 2 ? 2 as const : 1 as const,
    categoryPrintPermissions: categoryPrintPermissionsForCategories(
      categoryUuids(printer), printer?.category_print_permissions ?? [],
    ),
    mappingType: initialMappingSelection(printer),
    sharingMode: sharingModeOf(printer),
    accessMode: accessModeOf(printer),
    selectedCategories: categoryUuids(printer),
    selectedZones: zoneUuids(printer),
    selectedDevice:
      connectType === "usb" ? (printer?.interface_value ?? "") : "",
    agentUrl: connectType === "sunmi" ? "" : textValue(printer?.agent_url) || AGENT_URL,
    agentId: printer?.agent_id ?? "",
    agentName: printer?.agent_name ?? "",
    deviceCode: printer?.device_code ?? "",
  };
}

// printer-store เป็น store ระดับโมดูล ข้อมูลจากหน้า list จึงค้างอยู่ตอนเข้าหน้าฟอร์ม
// ทำให้ editing/agent มีค่าตั้งแต่ render แรก — เดิมมี effect สองตัวทำงานต่อกันหลัง mount
// จึงรวมลำดับเดิม (เติมจากเรคคอร์ดก่อน แล้วค่อยเติมช่อง agent ที่ยังว่าง) ไว้ที่นี่
export function initialPrinterFormValues(
  printer: Printer | null,
  agent: AgentInfo | null,
  isEditing: boolean,
) {
  const values = printerFormValues(printer);
  if (!agent || isEditing) return values;

  return {
    ...values,
    agentUrl: textValue(agent.agent_url) || values.agentUrl || AGENT_URL,
    agentId: values.agentId || textValue(agent.agent_id),
    agentName: values.agentName || textValue(agent.agent_name),
    deviceCode: values.deviceCode || textValue(agent.device_code),
  };
}
