// Printer config CRUD + backend API calls (P3.4 split of printer.ts).
// Kept dependency-free of agent-transport.ts / print-jobs.ts so it sits low in
// the import graph — agent-transport.ts depends on this module (getPrinters,
// sendMobileBackendPrintJob), not the other way around.
import axios from "axios";
import { Capacitor } from "@capacitor/core";
import { apiRequest, ServiceError, type RequestOptions } from "@/lib/api";
import { toApiLanguage } from "@/lib/language";
import { AGENT_URL } from "@/config/printer-agent";
import { SUNMI_PRINT_MODE, SUNMI_PRINTER_AGENT_ID } from "@/config/sunmi-printer";
import {
  AGENT_SECRET,
  agentBase as printerAgentBase,
  assertAgentOk,
  mapPrinter,
  tcpInterfaceValue,
  textValue
} from "@/services/printer/helpers";
import type {
  AgentFilesResponse,
  AgentInfo,
  InternetPrintSettings,
  BuildTestJobRequest,
  BuildTestJobResponse,
  CategoryRole,
  DefaultCategoryByRoleInput,
  DefaultCategoryByRoleResponse,
  FetchPrinterResponse,
  FetchPrintersParams,
  MobileEscposRenderResponse,
  MigrateMobilePrinterDeviceInput,
  MigrateMobilePrinterDeviceResponse,
  PrintJob,
  Printer,
  PrinterCategoryRole,
  PrinterRolesResponse,
  PrinterEmployeeRole,
  RegisterPrinterAgentInput,
  RegisterPrinterAgentResult,
  ResolvedPrinter,
  SaveCategoryPrinterInput,
  SaveCategoryRoleInput,
  SavePrinterInput,
  SavePrinterResponse,
  SearchPrintersResponse
} from "@/services/printer/types";
import type { ApiDataResponse } from "@/services/shared/types";

export async function getInternetPrintSettings() {
  const result = await apiRequest<ApiDataResponse<InternetPrintSettings>>(
    "get", "/api/v1/printer/internet-print/settings",
  );
  return result.data;
}

export async function searchPrinters(
  mode: "usb" | "network" = "usb",
  forceRefresh = false,
) {
  const { data } = await axios.get<SearchPrintersResponse>(
    `${printerAgentBase(AGENT_URL)}/printer/search-printer`,
    {
      params: { mode, ...(forceRefresh ? { refresh: "1" } : {}) },
      headers: { "x-agent-secret": AGENT_SECRET },
      // Native enumeration can need four bounded commands on older Agents.
      timeout: 40000,
    }
  );
  assertAgentOk(data, "Printer search failed");
  return { agent: data.agent ?? null, printers: data.data ?? [] };
}

function isPrinterVisibleToDevice(printer: Printer, deviceCode: string) {
  const isShared =
    printer.is_shared === true ||
    textValue(printer.sharing_mode).toUpperCase() === "SHARED";

  // SHARED is the only cross-device visibility mode. A DEDICATED printer from
  // another terminal must stay hidden even if an older Backend accidentally
  // returns it to a user who signs in with the same account.
  if (isShared) return true;
  if (printer.is_owner === false || printer.is_local_device === false) return false;

  const ownerDeviceCode = textValue(
    printer.owner_device_code ?? printer.device_code,
  );
  if (!ownerDeviceCode) return true;
  return Boolean(deviceCode) && ownerDeviceCode === deviceCode;
}

export function getPrinters(params: FetchPrintersParams) {
  return fetchPrinterConfigs(params);
}

/** A management catalog only; operational readers keep their established filters. */
export function getPrinterManagementCatalog(params: FetchPrintersParams) {
  return fetchPrinterConfigs({ ...params, management_view: true, include_offline_shared: true }, true);
}

async function fetchPrinterConfigs(params: FetchPrintersParams, catalogView = false) {
  const deviceCode = textValue(params.device_code);
  const requesterNetworkHints = [
    ...new Set(
      (params.requester_network_hints ?? [])
        .map((value) => textValue(value))
        .filter(Boolean),
    ),
  ];
  const result = await apiRequest<FetchPrinterResponse>("get", "/api/v1/printer/fetch", {
    params: {
      login_uuid_fk: params.login_uuid_fk,
      ...(deviceCode ? { device_code: deviceCode } : {}),
      ...(textValue(params.print_config_uuid)
        ? { print_config_uuid: textValue(params.print_config_uuid) }
        : {}),
      ...(params.include_offline_shared
        ? { include_offline_shared: "1" }
        : {}),
      ...(params.management_view ? { management_view: "1" } : {}),
      ...(catalogView ? { catalog_view: "1" } : {}),
      ...(requesterNetworkHints.length
        ? { requester_network_hints: requesterNetworkHints.join(",") }
        : {}),
      lang: toApiLanguage(params.lang)
    }
  });
  if (catalogView && (Array.isArray(result.data) || result.data?.catalog_view !== true)) {
    throw new ServiceError("The printer management catalog is unavailable. Please refresh and try again.", 503);
  }
  return printerRowsFromFetchResponse(result)
    .map((item) => mapPrinter(item))
    .filter((printer) => isPrinterVisibleToDevice(printer, deviceCode))
    .filter((printer) => {
      if (
        params.include_offline_shared ||
        !printer.is_shared ||
        printer.agent_online !== false
      ) return true;
      if (printer.is_owner === true) return true;

      // Compatibility fallback for API rows produced before is_owner existed.
      return Boolean(
        deviceCode &&
        textValue(printer.owner_device_code ?? printer.device_code) === deviceCode
      );
    });
}

export async function registerPrinterAgent(
  input: RegisterPrinterAgentInput,
  options?: Pick<RequestOptions, "timeout">,
) {
  const result = await apiRequest<{ data?: RegisterPrinterAgentResult }>(
    "post",
    "/api/v1/printer/agent/register",
    { ...options, data: input },
  );
  return result.data;
}

export async function registerSunmiNativePrinterOwner(loginUuid: string, agent: AgentInfo, options?: Pick<RequestOptions, "signal">) {
  if (agent.agent_id !== SUNMI_PRINTER_AGENT_ID || agent.print_mode !== SUNMI_PRINT_MODE ||
    agent.supports_sunmi_builtin !== true || !textValue(agent.device_code).includes("-native-")) {
    throw Object.assign(new ServiceError("Invalid SUNMI printer capability identity", 409), { delivery_state: "not_sent" });
  }
  const tcpReady = agent.supports_tcp_relay === true && Capacitor.isNativePlatform() &&
    Capacitor.getPlatform?.() === "android" && Capacitor.isPluginAvailable?.("TcpSocket") === true;
  const result = await apiRequest<ApiDataResponse<{ supported: boolean; ready: boolean; tcp_ready?: boolean }>>(
    "post", "/api/v1/printer/native/register", {
      ...options,
      timeout: 5000,
      data: {
        login_uuid_fk: loginUuid,
        device_code: agent.device_code,
        agent_id: SUNMI_PRINTER_AGENT_ID,
        agent_name: agent.agent_name,
        platform: "android",
        ready: agent.sunmi_ready === true,
        ...(tcpReady ? { tcp_ready: true } : {}),
        capabilities: { sunmi_builtin: true, protocol_version: 1, ...(tcpReady ? { tcp_relay: true } : {}) },
      },
    },
  );
  if (result.data?.supported !== true) throw new ServiceError("The server does not support this SUNMI printer receiver.", 501);
  return result.data;
}

export async function getPrinterOptions(login_uuid_fk: string, lang = "la") {
  const result = await apiRequest<ApiDataResponse<Printer[]>>("get", "/api/v1/printer/fetch_all", {
    params: { login_uuid_fk, lang: toApiLanguage(lang) }
  });
  return (result.data ?? []).map((item) => mapPrinter(item));
}

export async function getPrinterRoles(lang = "la") {
  const result = await apiRequest<PrinterRolesResponse>("get", "/api/v1/printer/roles", {
    params: { lang: toApiLanguage(lang) }
  });
  return result.data ?? [];
}

export async function getPrinterEmployeeRoles(lang = "la") {
  const result = await apiRequest<ApiDataResponse<PrinterEmployeeRole[]>>(
    "get", "/api/v1/printer/employee-roles", {
      params: { lang: toApiLanguage(lang) },
    },
  );
  return result.data ?? [];
}

export async function getAgentFiles() {
  const result = await apiRequest<AgentFilesResponse>("get", "/api/v1/agent/fetch");
  return result.data ?? [];
}

export async function savePrinter(input: SavePrinterInput) {
  const port = Number(input.port ?? 9100);
  const tcpPort = Number.isFinite(port) && port > 0 ? port : 9100;
  const interfaceValue =
    input.connect_type === "tcp"
      ? textValue(input.interface_value) || tcpInterfaceValue(input.ip, tcpPort)
      : textValue(input.interface_value);
  const isNativePrinter = ["mobile_wifi", "sunmi_builtin"].includes(textValue(input.print_mode));

  const base = {
    print_config_uuid: input.print_config_uuid ?? "",
    login_uuid_fk: input.login_uuid_fk,
    display_name: input.display_name,
    connect_type: input.connect_type,
    paper_width_mm: input.paper_width_mm,
    kitchen_cut_mode: input.kitchen_cut_mode,
    cash_drawer_enabled: input.cash_drawer_enabled !== false,
    ...(input.queue_ticket_enabled === undefined ? {} : { queue_ticket_enabled: input.queue_ticket_enabled }),
    ...(input.print_show_logo === undefined ? {} : { print_show_logo: input.print_show_logo }),
    buzzer_on_cut: input.buzzer_on_cut === true,
    // ส่ง null เสมอเมื่อไม่ได้ตั้งค่า (ไม่ใช่ omit key) เพื่อให้ backend แยกออกว่า "ผู้ใช้ตั้งใจล้างค่า
    // กลับไปใช้ค่ากลาง" กับ "ผู้ใช้ไม่ได้แตะฟิลด์นี้เลย" ได้ถูกต้องตอนแก้ไขเครื่องพิมพ์
    cut_feed_lines: input.cut_feed_lines ?? null,
    role_codes: input.role_codes,
    ...(input.print_role_mode === undefined ? {} : { print_role_mode: input.print_role_mode }),
    ...(input.category_print_permissions === undefined
      ? {}
      : { category_print_permissions: input.category_print_permissions }),

    agent_url: isNativePrinter ? "" : input.agent_url || AGENT_URL,
    agent_id: input.agent_id,
    agent_name: input.agent_name,
    device_code: input.device_code || input.agent_id,
    print_mode: input.print_mode || undefined,

    // backend บังคับ: ZONE ต้องส่งทั้ง zone_uuid_fk และ cate_uuid_fk (เลือกหมวดหมู่คู่กับโซนเสมอ),
    // CATEGORY ส่งแค่ cate_uuid_fk — คนละฟิลด์กันจริงบน wire ไม่ใช่ฟิลด์เดียวกันใช้ซ้ำ
    // ไม่มี mapping_type (ผู้ใช้ไม่ได้เปิดผูกกับเมนู) ไม่ส่งทั้ง mapping_type และฟิลด์ทั้งสองนี้เลย —
    // input.mapping_type เป็น undefined ที่นี่แล้ว axios/JSON.stringify จะตัด key ที่ undefined ทิ้งเอง
    mapping_type: input.mapping_type,
    sharing_mode: input.sharing_mode,
    access_mode: input.access_mode,
    ...(input.mapping_type === "ZONE"
      ? { zone_uuid_fk: input.zone_uuid_fk ?? [], cate_uuid_fk: input.cate_uuid_fk ?? [] }
      : input.mapping_type === "CATEGORY"
        ? { cate_uuid_fk: input.cate_uuid_fk ?? [] }
        : {})
  };
  const data =
    input.connect_type === "tcp"
      ? { ...base, ip: input.ip, port: tcpPort, interface_value: interfaceValue }
      : { ...base, interface_value: interfaceValue };
  const result = await apiRequest<SavePrinterResponse>("post", "/api/v1/printer/create", { data });
  return mapPrinter(result.data);
}

export async function migrateMobilePrinterDevice(
  input: MigrateMobilePrinterDeviceInput,
) {
  const result = await apiRequest<MigrateMobilePrinterDeviceResponse>(
    "post",
    "/api/v1/printer/device/migrate-mobile",
    { data: input },
  );
  return result.data;
}

export const togglePrinterActive = (print_config_uuid: string, device_code?: string, is_active?: boolean) =>
  apiRequest("post", "/api/v1/printer/set-active", {
    data: {
      print_config_uuid,
      ...(typeof is_active === "boolean" ? { is_active } : {}),
      ...(textValue(device_code) ? { device_code: textValue(device_code) } : {})
    }
  });
export const deletePrinter = (print_config_uuid: string, device_code?: string) =>
  apiRequest("delete", "/api/v1/printer/delete", {
    data: {
      print_config_uuid,
      ...(textValue(device_code) ? { device_code: textValue(device_code) } : {})
    }
  });
export const buildTestJob = (data: BuildTestJobRequest) =>
  apiRequest<BuildTestJobResponse>("post", "/api/v1/printer/build-test-job", { data });

export async function renderMobileEscpos(job: PrintJob) {
  try {
    const result = await apiRequest<MobileEscposRenderResponse>(
      "post",
      "/api/v1/printer/mobile/render-escpos",
      { data: job }
    );
    const escposBase64 = textValue(result.data?.escpos_base64);
    if (!escposBase64) throw new ServiceError("Mobile render response missing escpos_base64", 500);
    return escposBase64;
  } catch (error) {
    // This endpoint only renders bytes. Even a lost response cannot have
    // delivered anything to the printer, so a later retry remains safe.
    const wrapped = error instanceof Error
      ? error
      : new ServiceError(String(error || "Mobile render failed"), 500);
    try {
      Object.assign(wrapped, { delivery_state: "not_sent" });
    } catch {
      throw Object.assign(new ServiceError(wrapped.message, 500), {
        cause: error,
        delivery_state: "not_sent",
      });
    }
    throw wrapped;
  }
}

export async function sendMobileBackendPrintJob(job: PrintJob) {
  await apiRequest<MobileEscposRenderResponse>(
    "post",
    "/api/v1/printer/mobile/render-escpos",
    { data: job }
  );
}

function printerRowsFromFetchResponse(result: FetchPrinterResponse) {
  if (Array.isArray(result.data)) return result.data;
  const payload = result.data;
  if (!Array.isArray(payload?.data)) return [];
  const wrapperDeviceCode = textValue(payload.device_code) || undefined;
  const wrapperAgentId = textValue(payload.agent_id) || undefined;
  const wrapperPrintMode = textValue(payload.print_mode) || undefined;

  return payload.data.map((item) => ({
    ...item,
    device_code: item.device_code ?? wrapperDeviceCode,
    agent_id: item.agent_id ?? wrapperAgentId,
    print_mode: item.print_mode ?? wrapperPrintMode
  }));
}

export async function getCategoryRoles(login_uuid_fk: string) {
  const result = await apiRequest<ApiDataResponse<CategoryRole[]>>("get", "/api/v1/printer/category-role/fetch", {
    params: { login_uuid_fk }
  });
  return result.data ?? [];
}

export const saveCategoryRole = (input: SaveCategoryRoleInput) =>
  apiRequest("post", "/api/v1/printer/category-role/save", { data: input }).then(() => undefined);
export async function fetchPrinterCategoryRole(login_uuid_fk: string, print_config_uuid_fk: string, lang = "la") {
  const result = await apiRequest<ApiDataResponse<PrinterCategoryRole | null>>(
    "get",
    "/api/v1/printer/category-printer/fetch_category_role",
    { params: { login_uuid_fk, print_config_uuid_fk, lang: toApiLanguage(lang) } }
  );
  return result.data ?? null;
}
export const saveCategoryPrinter = (input: SaveCategoryPrinterInput) =>
  apiRequest("post", "/api/v1/printer/category-printer/create", { data: input }).then(() => undefined);
export async function resolvePrintersByCategory(login_uuid_fk: string, cate_uuid_fk: string[]) {
  const result = await apiRequest<ApiDataResponse<ResolvedPrinter[]>>("post", "/api/v1/printer/resolve-by-category", {
    data: { login_uuid_fk, cate_uuid_fk }
  });
  return result.data ?? [];
}
export const getDefaultCategoryByRole = (input: DefaultCategoryByRoleInput) =>
  apiRequest<DefaultCategoryByRoleResponse>("post", "/api/v1/printer/category-printer/default-by-role", { data: input });
