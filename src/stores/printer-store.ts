"use client";

import { create } from "zustand";
import {
  getInternetPrintSettings,
  type InternetPrintSettings,
  ackPrintJob,
  buildTestJob,
  deletePrinter,
  dispatchPrintJob,
  dispatchCashDrawer,
  executeInvoicePrintJobs,
  executeKitchenPrintJobs,
  executeReportPrintJobs,
  getAgentFiles,
  fetchPrinterCategoryRole,
  getCategoryRoles,
  getDefaultCategoryByRole,
  getPrinterErrorMessage,
  getLocalAgentInfo,
  printPrinterSelfTest,
  completePrinterSelfTest,
  getPrinterSelfTestStatus,
  getPrinterReadiness,
  getPrinterDeliveryState,
  isBrowserPrinterAgentId,
  isDesktopOwnedInternetTcpPrinter,
  rememberNativePrinterDeviceCode,
  migrateMobilePrinterDevice,
  registerPrinterAgent,
  getPendingPrintJobs,
  getPrinterOptions,
  getPrinterRoles,
  getPrinterEmployeeRoles,
  getPrinters,
  resolvePrinterDeviceContext,
  resolvePrinterDeviceIdentity,
  resolvePrintersByCategory,
  saveCategoryPrinter,
  saveCategoryRole,
  savePrinter,
  searchPrinters,
  togglePrinterActive,
  type AckPayload,
  type AgentFile,
  type AgentInfo,
  type BuildTestJobRequest,
  type CategoryRole,
  type CheckPrinterAgentConnectionResult,
  type DefaultCategoryByRoleInput,
  type ExecuteInvoicePrintInput,
  type ExecuteKitchenPrintInput,
  type ExecuteReportPrintInput,
  type FetchPrintersForLocalAgentParams,
  type FetchPrintersParams,
  type PendingPrintJobData,
  type PrintJob,
  type Printer,
  type PrinterCategoryRole,
  type PrinterDeviceContext,
  type PrinterDeviceContextParams,
  type PrinterRole,
  type PrinterEmployeeRole,
  type PrinterSelfTestInput,
  type ResolvedPrinter,
  type SaveCategoryPrinterInput,
  type SaveCategoryRoleInput,
  type SavePrinterInput,
  type SearchPrinterResult,
  renderMobileEscpos,
  discoverSunmiBuiltinPrinter,
  type SunmiBuiltinPrinterDiagnostic,
  type SunmiBuiltinPrinterDiagnosticStatus,
  registerSunmiNativePrinterOwner,
  isSunmiBuiltinPrinterTarget,
  sunmiDiagnosticJobId,
} from "@/services/printer";
import { createSessionGuard, registerSessionStoreReset } from "@/stores/session-store-registry";
import { errorMessage } from "@/stores/store-utils";
import { printMobileEscposOverTcp } from "@/services/printer/mobile-tcp";
import { Capacitor } from "@capacitor/core";
import { isCapacitorAndroidApp, isCapacitorMobileApp } from "@/lib/capacitor-platform";
import { printReport, type ReportPrintInput, type ReportPrintResponse } from "@/services/report";
import { localPrinterDiagnosticTargets, type SavedPrinterDiagnostic } from "@/stores/printer-diagnostics";
import { useAuthStore } from "@/stores/auth-store";
import { canHostSunmiBuiltinPrinter } from "@/config/sunmi-printer";

import { createPrinterSupportSlice, type PrinterSupportState } from "@/stores/printer-support";
import { createPrinterMaintenanceSlice, type PrinterMaintenanceState } from "@/stores/printer-maintenance";

type AgentStatus = "unchecked" | "connected" | "offline" | "unauthorized";
export type PrinterSelfTestPhase = "idle" | "dispatching" | "restored" | "checking" | "manual" | "error" | "completing";

let agentConnectionGeneration = 0;
let builtinIdentityGeneration = 0;
let diagnosticsGeneration = 0;
let pendingDiagnostics: { key: string; controller: AbortController; request: Promise<void> } | null = null;

function initialBuiltinDiagnostic(status: SunmiBuiltinPrinterDiagnosticStatus = "idle"): SunmiBuiltinPrinterDiagnostic {
  return {
    status, nativeAndroid: (Capacitor.isNativePlatform() && Capacitor.getPlatform?.() === "android") || isCapacitorAndroidApp(),
    installedVersion: null, installedBuild: null, model: null, reason: null, error: null,
    ready: false, stateCode: null, deviceCode: null,
  };
}

function agentConnectionState(result: CheckPrinterAgentConnectionResult, agentUrl?: string) {
  const resolvedAgent = result.ok ? result.agent : null;
  const browserIdentity = isBrowserPrinterAgentId(resolvedAgent?.agent_id);
  const available = Boolean(
    resolvedAgent && textValue(resolvedAgent.agent_id) && textValue(resolvedAgent.device_code) &&
    (!browserIdentity || isCapacitorMobileApp()),
  );
  const connected = available && result.ok && result.connected !== false;
  const agentStatus: AgentStatus = result.authorizationFailed ? "unauthorized" : connected ? "connected" : "offline";
  return {
    agent: available ? resolvedAgent : null,
    agentStatus,
    agentError: result.error ?? null,
    agentConnectionUrl: agentUrl?.trim() || null,
    printerDiagnostics: [] as SavedPrinterDiagnostic[],
  };
}

const PENDING_SELF_TEST_KEY = "yummy_pending_printer_self_test";

function rememberPendingSelfTest(target: PrinterSelfTestInput | null, expected?: PrinterSelfTestInput) {
  try {
    if (typeof window === "undefined") return;
    if (target) window.localStorage.setItem(PENDING_SELF_TEST_KEY, JSON.stringify(target));
    else {
      const current = readPendingSelfTest();
      if (expected && (
        current?.connect_type !== expected.connect_type || current?.interface_value !== expected.interface_value ||
        current?.expected_agent_id !== expected.expected_agent_id || current?.expected_device_code !== expected.expected_device_code ||
        current?.command_profile !== expected.command_profile || current?.self_test_id !== expected.self_test_id
      )) return;
      window.localStorage.removeItem(PENDING_SELF_TEST_KEY);
    }
  } catch {
    // The active store still holds the maintenance state if storage is blocked.
  }
}

function readPendingSelfTest(): PrinterSelfTestInput | null {
  try {
    if (typeof window === "undefined") return null;
    const raw: unknown = JSON.parse(window.localStorage.getItem(PENDING_SELF_TEST_KEY) || "null");
    if (!raw || typeof raw !== "object") return null;
    if (!("connect_type" in raw) || !("interface_value" in raw)) return null;
    if (
      (raw.connect_type !== "tcp" && raw.connect_type !== "usb") ||
      typeof raw.interface_value !== "string" || !raw.interface_value.trim()
    ) return null;
    return {
      connect_type: raw.connect_type,
      interface_value: raw.interface_value,
      ...("expected_agent_id" in raw && typeof raw.expected_agent_id === "string"
        ? { expected_agent_id: raw.expected_agent_id } : {}),
      ...("expected_device_code" in raw && typeof raw.expected_device_code === "string"
        ? { expected_device_code: raw.expected_device_code } : {}),
      ...("command_profile" in raw && (raw.command_profile === "epson" || raw.command_profile === "xprinter" || raw.command_profile === "rongta")
        ? { command_profile: raw.command_profile } : {}),
      ...("self_test_id" in raw && typeof raw.self_test_id === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(raw.self_test_id)
        ? { self_test_id: raw.self_test_id } : {}),
    };
  } catch {
    return null;
  }
}

function sameSelfTestTarget(left: PrinterSelfTestInput | null, right: PrinterSelfTestInput) {
  return left?.connect_type === right.connect_type && left.interface_value === right.interface_value &&
    left.command_profile === right.command_profile && left.self_test_id === right.self_test_id &&
    left.expected_agent_id === right.expected_agent_id && left.expected_device_code === right.expected_device_code;
}

function textValue(value: unknown) {
  return String(value ?? "").trim();
}

function assertTestPrinterDestination(job: PrintJob, printer: Printer | undefined) {
  if (!printer) return;
  const destinationChanged = (["interface_value", "device_code", "agent_id"] as const).some((key) => {
    const expected = textValue(printer[key]);
    return expected && expected !== textValue(job[key]);
  });
  if (destinationChanged) {
    throw new Error("Printer destination changed. Refresh the printer list before testing.");
  }
}

function localSharedTcpTestJob(
  job: PrintJob,
  printer: Printer | undefined,
  agent: AgentInfo | null,
) {
  const agentId = textValue(agent?.agent_id);
  const deviceCode = textValue(agent?.device_code);
  // Private printer IPs can repeat across sites. INTERNET tests must keep the
  // saved owner so a requesting desktop cannot print to its own unrelated LAN.
  if (
    printer?.is_shared !== true ||
    printer.access_mode === "INTERNET" ||
    textValue(printer.connect_type).toLowerCase() !== "tcp" ||
    !/^tcp:\/\//i.test(textValue(job.interface_value)) ||
    !agentId ||
    !deviceCode ||
    isBrowserPrinterAgentId(agentId)
  ) {
    return null;
  }

  return {
    ...job,
    agent_id: agentId,
    agent_name: textValue(agent?.agent_name) || agentId,
    agent_url: textValue(agent?.agent_url) || undefined,
    device_code: deviceCode,
  };
}

interface PrinterState extends PrinterSupportState, PrinterMaintenanceState {
  internetPrintSettings: InternetPrintSettings | null;
  loadingInternetPrintSettings: boolean;
  internetPrintSettingsError: string | null;
  loadInternetPrintSettings: () => Promise<InternetPrintSettings>;
  printers: Printer[];
  options: Printer[];
  agentFiles: AgentFile[];
  found: SearchPrinterResult[];
  roles: PrinterRole[];
  employeeRoles: PrinterEmployeeRole[];
  loadingEmployeeRoles: boolean;
  employeeRolesLoaded: boolean;
  employeeRolesError: string | null;
  categoryRoles: CategoryRole[];
  printerCategoryRole: PrinterCategoryRole | null;
  resolvedPrinters: ResolvedPrinter[];
  pendingJobs: PendingPrintJobData[];
  agent: AgentInfo | null;
  builtinAgent: AgentInfo | null;
  builtinDiagnostic: SunmiBuiltinPrinterDiagnostic;
  loadingBuiltinAgent: boolean;
  resolveBuiltinDeviceIdentity: () => Promise<AgentInfo | null>;
  agentStatus: AgentStatus;
  agentError: string | null;
  agentConnectionUrl: string | null;
  printerDiagnostics: SavedPrinterDiagnostic[];
  loadingPrinterDiagnostics: boolean;
  refreshPrinterDiagnostics: () => Promise<void>;
  loading: boolean;
  loadingAgentFiles: boolean;
  searching: boolean;
  saving: boolean;
  printing: boolean;
  pendingSelfTest: PrinterSelfTestInput | null;
  selfTestPhase: PrinterSelfTestPhase;
  checkSelfTest: () => Promise<void>;
  restoreSelfTest: () => void;
  completeSelfTest: () => Promise<void>;
  error: string | null;
  loadPrinters: (params: FetchPrintersParams) => Promise<Printer[]>;
  loadPrintersForLocalAgent: (params: FetchPrintersForLocalAgentParams) => Promise<Printer[]>;
  loadOptions: (loginUuid: string, lang?: string) => Promise<Printer[]>;
  loadAgentFiles: () => Promise<AgentFile[]>;
  discover: (mode?: "usb" | "network", forceRefresh?: boolean) => Promise<SearchPrinterResult[]>;
  checkAgent: (agentUrl?: string) => Promise<boolean>;
  resolveDeviceIdentity: (agentUrl?: string) => Promise<AgentInfo>;
  loadRoles: (lang?: string) => Promise<PrinterRole[]>;
  loadEmployeeRoles: (lang?: string) => Promise<PrinterEmployeeRole[]>;
  save: (input: SavePrinterInput) => Promise<Printer>;
  remove: (printConfigUuid: string) => Promise<void>;
  toggleActive: (printConfigUuid: string) => Promise<void>;
  buildTest: (data: BuildTestJobRequest) => ReturnType<typeof buildTestJob>;
  test: (data: BuildTestJobRequest) => Promise<string | null>;
  selfTest: (input: PrinterSelfTestInput) => Promise<void>;
  testDrawer: (
    data: BuildTestJobRequest,
  ) => Promise<{ routingWarning: string | null; cashDrawerEnabled: boolean }>;
  loadCategoryRoles: (loginUuid: string) => Promise<CategoryRole[]>;
  saveCategoryRole: (input: SaveCategoryRoleInput) => Promise<void>;
  loadPrinterCategoryRole: (loginUuid: string, printerUuid: string, lang?: string) => Promise<PrinterCategoryRole | null>;
  saveCategoryPrinter: (input: SaveCategoryPrinterInput) => Promise<void>;
  resolveByCategory: (loginUuid: string, categoryUuids: string[]) => Promise<ResolvedPrinter[]>;
  resolveDeviceContext: (params: PrinterDeviceContextParams) => Promise<PrinterDeviceContext>;
  getDefaultCategoryByRole: (input: DefaultCategoryByRoleInput) => ReturnType<typeof getDefaultCategoryByRole>;
  loadPendingJobs: (printJobUuid: string, loginUuid: string) => Promise<PendingPrintJobData[]>;
  ack: (payload: AckPayload) => ReturnType<typeof ackPrintJob>;
  executeKitchen: (input: ExecuteKitchenPrintInput) => ReturnType<typeof executeKitchenPrintJobs>;
  executeInvoice: (input: ExecuteInvoicePrintInput) => ReturnType<typeof executeInvoicePrintJobs>;
  executeReport: (input: ExecuteReportPrintInput) => ReturnType<typeof executeReportPrintJobs>;
  submitReportPrint: (input: ReportPrintInput) => Promise<ReportPrintResponse>;
  reset: () => void;
}

export const usePrinterStore = create<PrinterState>((set, get) => ({
  ...createPrinterSupportSlice((patch) => set(patch), get),
  ...createPrinterMaintenanceSlice((patch) => set(patch), get),
  internetPrintSettings: null,
  loadingInternetPrintSettings: false,
  internetPrintSettingsError: null,
  loadInternetPrintSettings: async () => {
    const isCurrentSession = createSessionGuard();
    set({ loadingInternetPrintSettings: true, internetPrintSettingsError: null });
    try {
      const settings = await getInternetPrintSettings();
      if (isCurrentSession()) set({ internetPrintSettings: settings, loadingInternetPrintSettings: false });
      return settings;
    } catch (error) {
      if (isCurrentSession()) set({ loadingInternetPrintSettings: false, internetPrintSettingsError: errorMessage(error) });
      throw error;
    }
  },
  printers: [],
  options: [],
  agentFiles: [],
  found: [],
  roles: [],
  employeeRoles: [],
  loadingEmployeeRoles: false,
  employeeRolesLoaded: false,
  employeeRolesError: null,
  categoryRoles: [],
  printerCategoryRole: null,
  resolvedPrinters: [],
  pendingJobs: [],
  agent: null,
  builtinAgent: null,
  builtinDiagnostic: initialBuiltinDiagnostic(),
  loadingBuiltinAgent: false,
  resolveBuiltinDeviceIdentity: async () => {
    const isCurrentSession = createSessionGuard();
    const generation = ++builtinIdentityGeneration;
    const user = useAuthStore.getState().user;
    const loginUuid = user?.uuid;
    const isCurrentHost = () => {
      const current = useAuthStore.getState().user;
      return isCurrentSession() && generation === builtinIdentityGeneration && current?.uuid === loginUuid && current?.branch_uuid === user?.branch_uuid &&
        canHostSunmiBuiltinPrinter(current?.status);
    };
    const clearStaleDiscovery = () => {
      if (isCurrentSession() && generation === builtinIdentityGeneration) {
        set({ builtinAgent: null, loadingBuiltinAgent: false, builtinDiagnostic: initialBuiltinDiagnostic() });
      }
    };
    if (!loginUuid || !canHostSunmiBuiltinPrinter(user?.status)) {
      set({ builtinAgent: null, loadingBuiltinAgent: false, builtinDiagnostic: initialBuiltinDiagnostic("forbidden") });
      return null;
    }
    let diagnostic = initialBuiltinDiagnostic("checking");
    let registering = false;
    set({ builtinAgent: null, loadingBuiltinAgent: true, builtinDiagnostic: diagnostic });
    try {
      const discovery = await discoverSunmiBuiltinPrinter();
      if (!isCurrentHost()) {
        clearStaleDiscovery();
        return null;
      }
      diagnostic = discovery.diagnostic;
      const builtinAgent = discovery.agent;
      if (!builtinAgent) {
        set({ builtinAgent: null, loadingBuiltinAgent: false, builtinDiagnostic: diagnostic });
        return null;
      }
      registering = true;
      set({ builtinDiagnostic: { ...diagnostic, status: "checking" } });
      await registerSunmiNativePrinterOwner(loginUuid, builtinAgent);
      if (!isCurrentHost()) {
        clearStaleDiscovery();
        return null;
      }
      set({ builtinAgent, loadingBuiltinAgent: false, builtinDiagnostic: { ...diagnostic, status: "available", error: null } });
      return builtinAgent;
    } catch (error) {
      if (!isCurrentHost()) {
        clearStaleDiscovery();
        return null;
      }
      set({ builtinAgent: null, loadingBuiltinAgent: false, builtinDiagnostic: {
        ...diagnostic, status: registering ? "registration_error" : "service_error", error: errorMessage(error),
      } });
      return null;
    }
  },
  agentStatus: "unchecked",
  agentError: null,
  agentConnectionUrl: null,
  printerDiagnostics: [],
  loadingPrinterDiagnostics: false,
  refreshPrinterDiagnostics: () => {
    const state = get();
    const agent = state.agent;
    if (state.agentStatus !== "connected" || !agent?.agent_id || !agent.device_code ||
        agent.supports_printer_readiness !== true || isBrowserPrinterAgentId(agent.agent_id) || isCapacitorMobileApp()) {
      diagnosticsGeneration += 1;
      pendingDiagnostics?.controller.abort();
      pendingDiagnostics = null;
      set({ printerDiagnostics: [], loadingPrinterDiagnostics: false });
      return Promise.resolve();
    }
    const deviceCode = agent.device_code;
    const targets = localPrinterDiagnosticTargets(state.printers, agent);
    const queueTargets = [...new Map(targets.map((printer) => [printer.interface_value, printer])).values()];
    const connectionGeneration = agentConnectionGeneration;
    const agentUrl = state.agentConnectionUrl ?? undefined;
    const key = JSON.stringify([connectionGeneration, agent.agent_id, agent.device_code, agentUrl, targets.map((target) => [target.print_config_uuid, target.interface_value])]);
    if (pendingDiagnostics?.key === key) return pendingDiagnostics.request;
    pendingDiagnostics?.controller.abort();
    const controller = new AbortController();
    const generation = ++diagnosticsGeneration;
    const isCurrentSession = createSessionGuard();
    const isCurrent = () => isCurrentSession() && generation === diagnosticsGeneration &&
      connectionGeneration === agentConnectionGeneration && get().agentStatus === "connected" &&
      get().agent?.agent_id === agent.agent_id && get().agent?.device_code === agent.device_code;
    set({ loadingPrinterDiagnostics: true });
    const request = Promise.resolve().then(async () => {
      const statuses = new Map<string, SavedPrinterDiagnostic["status"]>();
      // Limit native status processes even in branches with many saved rows.
      // Queue state is advisory; a failed read never becomes a successful print.
      for (let offset = 0; offset < queueTargets.length && isCurrent(); offset += 4) {
        const batch = await Promise.all(queueTargets.slice(offset, offset + 4).map(async (printer) => {
          const status = await getPrinterReadiness({
            interface_value: printer.interface_value,
            expected_agent_id: agent.agent_id,
            expected_device_code: deviceCode,
          }, { agentUrl, signal: controller.signal }).catch(() => ({ state: "unknown" as const, reason: "printer_status_unavailable" }));
          return { interface_value: printer.interface_value, status };
        }));
        for (const result of batch) statuses.set(result.interface_value, result.status);
      }
      if (isCurrent()) {
        const results = targets.map((printer) => ({ print_config_uuid: printer.print_config_uuid, printer_name: printer.printer_name, interface_value: printer.interface_value, status: statuses.get(printer.interface_value) ?? { state: "unknown" as const } }));
        const currentTargets = new Map(localPrinterDiagnosticTargets(get().printers, get().agent).map((printer) => [printer.print_config_uuid, printer.interface_value]));
        set({ printerDiagnostics: results.filter((result) => currentTargets.get(result.print_config_uuid) === result.interface_value) });
      }
    }).finally(() => {
      if (isCurrentSession() && generation === diagnosticsGeneration) set({ loadingPrinterDiagnostics: false });
      if (pendingDiagnostics?.request === request) pendingDiagnostics = null;
    });
    pendingDiagnostics = { key, controller, request };
    return request;
  },
  loading: false,
  loadingAgentFiles: false,
  searching: false,
  saving: false,
  printing: false,
  pendingSelfTest: null,
  selfTestPhase: "idle",
  restoreSelfTest: () => {
    if (!get().pendingSelfTest) {
      const target = readPendingSelfTest();
      set({ pendingSelfTest: target, selfTestPhase: target ? (target.self_test_id ? "restored" : "manual") : "idle" });
    }
  },
  checkSelfTest: async () => {
    const target = get().pendingSelfTest;
    if (!target || get().printing) return;
    if (!target.self_test_id) { set({ selfTestPhase: "manual" }); return; }
    const isCurrentSession = createSessionGuard();
    const isCurrent = () => isCurrentSession() && sameSelfTestTarget(get().pendingSelfTest, target);
    const deadline = Date.now() + 45000;
    set({ printing: true, selfTestPhase: "checking", error: null });
    try {
      while (isCurrent()) {
        if (Date.now() >= deadline) throw new Error("Printer readiness could not be confirmed. Check the printer or retry the status check.");
        const result = await getPrinterSelfTestStatus(target);
        if (!isCurrent()) return;
        if (result.readiness === "ready") {
          if (result.self_test_id !== target.self_test_id) throw new Error("Printer self-test operation changed. Check the printer before continuing.");
          rememberPendingSelfTest(null, target);
          set({ pendingSelfTest: null, printing: false, selfTestPhase: "idle", error: null });
          return;
        }
        if (result.readiness === "manual_required") {
          set({ printing: false, selfTestPhase: "manual" });
          return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 500));
      }
    } catch (error) {
      if (isCurrent()) set({ printing: false, selfTestPhase: "error", error: getPrinterErrorMessage(error) });
      throw error;
    }
  },
  completeSelfTest: async () => {
    const target = get().pendingSelfTest;
    if (!target) return;
    if (get().printing) throw new Error("A printer command is already running");
    const isCurrentSession = createSessionGuard();
    set({ printing: true, selfTestPhase: "completing", error: null });
    try {
      await completePrinterSelfTest(target);
      if (isCurrentSession() && sameSelfTestTarget(get().pendingSelfTest, target)) {
        rememberPendingSelfTest(null, target);
        set({ pendingSelfTest: null, printing: false, selfTestPhase: "idle" });
      }
    } catch (error) {
      if (isCurrentSession() && sameSelfTestTarget(get().pendingSelfTest, target)) set({ printing: false, selfTestPhase: "error", error: getPrinterErrorMessage(error) });
      throw error;
    }
  },
  error: null,
  loadPrinters: async (params) => {
    const isCurrentSession = createSessionGuard();
    set({ loading: true, error: null });
    try {
      const printers = await getPrinters(params);
      if (isCurrentSession()) set({ printers, loading: false });
      return printers;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), loading: false });
      throw error;
    }
  },
  loadPrintersForLocalAgent: async (params) => {
    const isCurrentSession = createSessionGuard();
    const connectionGeneration = ++agentConnectionGeneration;
    set({ loading: true, error: null });

    const result = await resolvePrinterDeviceIdentity();
    if (!isCurrentSession()) return [];

    const connection = agentConnectionState(result);
    const agentConnected = connection.agentStatus === "connected";
    const agent = connection.agent;
    const browserIdentity = isBrowserPrinterAgentId(agent?.agent_id);
    const agentId = textValue(agent?.agent_id);
    const deviceCode = textValue(agent?.device_code);
    const requesterNetworkHints = agent
      ? [
          ...(agent.network_addresses ?? []),
          textValue(agent.agent_url),
        ].filter(Boolean)
      : [];

    if (isCurrentSession() && connectionGeneration === agentConnectionGeneration) set(connection);

    try {
      if (
        agentConnected &&
        agent &&
        !browserIdentity &&
        agentId &&
        deviceCode &&
        textValue(agent.agent_url)
      ) {
        await registerPrinterAgent({
          login_uuid_fk: params.login_uuid_fk,
          agent_id: agentId,
          agent_name: textValue(agent.agent_name),
          agent_url: textValue(agent.agent_url),
          agent_secret_hash: textValue(agent.agent_secret_hash),
          device_code: deviceCode,
          platform: textValue(agent.platform),
        }).catch(() => undefined);
      }

      const previousDeviceCode = textValue(agent?.previous_device_code);
      if (isCapacitorMobileApp() && previousDeviceCode && previousDeviceCode !== deviceCode) {
        await migrateMobilePrinterDevice({
          login_uuid_fk: params.login_uuid_fk,
          from_device_code: previousDeviceCode,
          to_device_code: deviceCode,
        });
        rememberNativePrinterDeviceCode(deviceCode);
      }

      const printers = await getPrinters({
        ...params,
        ...(agentId ? { agent_id: agentId } : {}),
        ...(deviceCode ? { device_code: deviceCode } : {}),
        ...(requesterNetworkHints.length
          ? { requester_network_hints: requesterNetworkHints }
          : {}),
        include_offline_shared: true,
        management_view: true,
      });
      if (isCurrentSession()) set({ printers, loading: false });
      return printers;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), loading: false });
      throw error;
    }
  },
  loadOptions: async (loginUuid, lang) => {
    const isCurrentSession = createSessionGuard();
    const options = await getPrinterOptions(loginUuid, lang);
    if (isCurrentSession()) set({ options });
    return options;
  },
  loadAgentFiles: async () => {
    const isCurrentSession = createSessionGuard();
    set({ loadingAgentFiles: true, error: null });
    try {
      const agentFiles = await getAgentFiles();
      if (isCurrentSession()) set({ agentFiles, loadingAgentFiles: false });
      return agentFiles;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), loadingAgentFiles: false });
      throw error;
    }
  },
  discover: async (mode = "usb", forceRefresh = false) => {
    const isCurrentSession = createSessionGuard();
    const connectionGeneration = ++agentConnectionGeneration;
    set({ searching: true, error: null });
    try {
      const result = await searchPrinters(mode, forceRefresh);
      if (isCurrentSession()) {
        set({
          found: result.printers,
          ...(connectionGeneration === agentConnectionGeneration ? {
            agent: result.agent,
            agentStatus: result.agent ? "connected" : "unchecked",
            agentError: null,
            agentConnectionUrl: null,
            printerDiagnostics: [],
          } : {}),
          searching: false
        });
      }
      return result.printers;
    } catch (error) {
      if (isCurrentSession()) {
        set({ error: errorMessage(error), searching: false });
        // Enumeration can fail while the Agent's HTTP endpoint is healthy.
        if (connectionGeneration === agentConnectionGeneration) await get().checkAgent();
      }
      throw error;
    }
  },
  checkAgent: async (agentUrl) => {
    const isCurrentSession = createSessionGuard();
    const connectionGeneration = ++agentConnectionGeneration;
    const result = await resolvePrinterDeviceIdentity(agentUrl);
    const connection = agentConnectionState(result, agentUrl);
    if (isCurrentSession() && connectionGeneration === agentConnectionGeneration) set(connection);
    return connection.agentStatus === "connected";
  },
  resolveDeviceIdentity: async (agentUrl) => {
    const isCurrentSession = createSessionGuard();
    const connectionGeneration = ++agentConnectionGeneration;
    const result = await resolvePrinterDeviceIdentity(agentUrl);
    if (isCurrentSession() && connectionGeneration === agentConnectionGeneration) set(agentConnectionState(result, agentUrl));
    if (!result.ok) throw new Error(result.error);
    return result.agent;
  },
  loadRoles: async (lang) => {
    const isCurrentSession = createSessionGuard();
    const roles = await getPrinterRoles(lang);
    if (isCurrentSession()) set({ roles });
    return roles;
  },
  loadEmployeeRoles: async (lang) => {
    const isCurrentSession = createSessionGuard();
    set({ loadingEmployeeRoles: true, employeeRolesLoaded: false, employeeRolesError: null });
    try {
      const employeeRoles = await getPrinterEmployeeRoles(lang);
      if (isCurrentSession()) set({ employeeRoles, loadingEmployeeRoles: false, employeeRolesLoaded: true });
      return employeeRoles;
    } catch (error) {
      if (isCurrentSession()) {
        set({ loadingEmployeeRoles: false, employeeRolesError: errorMessage(error) });
      }
      throw error;
    }
  },
  save: async (input) => {
    const isCurrentSession = createSessionGuard();
    set({ saving: true, error: null });
    try {
      if (input.connect_type === "tcp" && input.print_mode === "mobile_wifi" && input.access_mode === "INTERNET") {
        const host = await get().resolveBuiltinDeviceIdentity();
        if (!isCurrentSession()) throw new Error("Printer session changed before save");
        if (!host?.supports_tcp_relay) throw new Error("NATIVE_TCP_RELAY_UNAVAILABLE");
        if (textValue(host.device_code) !== textValue(input.device_code)) {
          throw new Error("NATIVE_TCP_RELAY_DEVICE_MISMATCH");
        }
      }
      const printer = await savePrinter(input);
      if (isCurrentSession()) {
        set((state) => {
          const exists = state.printers.some((item) => item.print_config_uuid === printer.print_config_uuid);
          return {
            printers: exists
              ? state.printers.map((item) =>
                item.print_config_uuid === printer.print_config_uuid
                  ? {
                    ...item,
                    ...printer,
                    is_owner: printer.is_owner ?? item.is_owner,
                    is_shared: printer.is_shared ?? item.is_shared,
                    agent_online: printer.agent_online ?? item.agent_online,
                    printer_source: printer.printer_source ?? item.printer_source,
                    owner_device_code: printer.owner_device_code ?? item.owner_device_code,
                    can_edit: printer.can_edit ?? item.can_edit,
                    can_delete: printer.can_delete ?? item.can_delete,
                    is_local_device: printer.is_local_device ?? item.is_local_device,
                  }
                  : item
              )
              : printer.print_config_uuid
                ? [printer, ...state.printers]
                : state.printers,
            saving: false
          };
        });
      }
      return printer;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), saving: false });
      throw error;
    }
  },
  remove: async (printConfigUuid) => {
    const isCurrentSession = createSessionGuard();
    set({ saving: true, error: null });
    try {
      await deletePrinter(printConfigUuid, textValue(get().agent?.device_code));
      if (isCurrentSession()) {
        set((state) => ({
          printers: state.printers.filter((printer) => printer.print_config_uuid !== printConfigUuid),
          saving: false
        }));
      }
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), saving: false });
      throw error;
    }
  },
  toggleActive: async (printConfigUuid) => {
    const isCurrentSession = createSessionGuard();
    set({ saving: true, error: null });
    try {
      const target = get().printers.find((printer) => printer.print_config_uuid === printConfigUuid);
      const nextActive = !target?.is_active;
      await togglePrinterActive(printConfigUuid, textValue(get().agent?.device_code), nextActive);
      if (isCurrentSession()) {
        set((state) => ({
          printers: state.printers.map((printer) =>
            printer.print_config_uuid === printConfigUuid ? { ...printer, is_active: nextActive } : printer
          ),
          saving: false
        }));
      }
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), saving: false });
      throw error;
    }
  },
  buildTest: (data) => buildTestJob(data),
  selfTest: async (input) => {
    if (get().printing) throw new Error("A printer command is already running");
    if (input.connect_type === "sunmi") {
      const isCurrentSession = createSessionGuard();
      set({ printing: true, error: null });
      try {
        await printPrinterSelfTest(input);
        if (isCurrentSession()) set({ printing: false });
      } catch (error) {
        if (isCurrentSession()) set({ printing: false, error: getPrinterErrorMessage(error) });
        throw error;
      }
      return;
    }
    const pendingSelfTest = get().pendingSelfTest ?? readPendingSelfTest();
    if (pendingSelfTest) {
      set({ pendingSelfTest, selfTestPhase: pendingSelfTest.self_test_id ? "restored" : "manual" });
      throw new Error("Confirm the printer is ready before starting another self-test");
    }
    const isCurrentSession = createSessionGuard();
    rememberPendingSelfTest(input);
    set({ printing: true, selfTestPhase: "dispatching", error: null, pendingSelfTest: input });
    let commandSent = false;
    let activeTarget = input;
    try {
      const result = await printPrinterSelfTest(input);
      commandSent = true;
      if (!isCurrentSession() || !sameSelfTestTarget(get().pendingSelfTest, input)) return;
      if (result.readiness === "ready") {
        rememberPendingSelfTest(null, input);
        set({ pendingSelfTest: null, printing: false, selfTestPhase: "idle" });
      } else if (result.readiness === "pending" && result.self_test_id) {
        const tracked = { ...input, self_test_id: result.self_test_id };
        activeTarget = tracked;
        rememberPendingSelfTest(tracked);
        set({ pendingSelfTest: tracked, printing: false, selfTestPhase: "restored" });
        await get().checkSelfTest();
      } else {
        if (result.self_test_id) {
          const tracked = { ...input, self_test_id: result.self_test_id };
          rememberPendingSelfTest(tracked);
          set({ pendingSelfTest: tracked, printing: false, selfTestPhase: "manual" });
        } else set({ printing: false, selfTestPhase: "manual" });
      }
    } catch (error) {
      // A different tab may have started maintenance before this tab recovered
      // its local state. Keep the readiness dialog so the printer can resume.
      const alreadyInProgress = error !== null && typeof error === "object" &&
        "code" in error && error.code === "PRINTER_SELF_TEST_IN_PROGRESS";
      const recoveryId = !commandSent && error !== null && typeof error === "object" && "self_test_id" in error &&
        typeof error.self_test_id === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(error.self_test_id)
        ? error.self_test_id : undefined;
      const notSent = !commandSent && !alreadyInProgress && !recoveryId && getPrinterDeliveryState(error) === "not_sent";
      if (isCurrentSession() && sameSelfTestTarget(get().pendingSelfTest, activeTarget)) {
        if (notSent) rememberPendingSelfTest(null, input);
        const recovered = recoveryId ? { ...activeTarget, self_test_id: recoveryId } : null;
        if (recovered) rememberPendingSelfTest(recovered);
        set({
          printing: false,
          selfTestPhase: notSent ? "idle" : "error",
          error: getPrinterErrorMessage(error),
          ...(notSent ? { pendingSelfTest: null } : {}),
          ...(recovered ? { pendingSelfTest: recovered } : {}),
        });
      }
      throw error;
    }
  },
  test: async (input) => {
    if (get().printing) throw new Error("A printer command is already running");
    const pendingSelfTest = get().pendingSelfTest ?? readPendingSelfTest();
    if (pendingSelfTest) {
      set({ pendingSelfTest });
      throw new Error("Confirm the printer is ready before testing the printer");
    }
    const isCurrentSession = createSessionGuard();
    set({ printing: true, error: null });

    let phase = "start";

    try {
      const selectedPrinter = get().printers.find(
        (item) =>
          input.print_config_uuid &&
          item.print_config_uuid === input.print_config_uuid,
      );

      const selectedConnectType = textValue(selectedPrinter?.connect_type).toLowerCase();
      const isNativeApp = Capacitor.isNativePlatform();
      if (isNativeApp && isDesktopOwnedInternetTcpPrinter(selectedPrinter)) {
        throw new Error("Use the printer's owning desktop to run INTERNET printer diagnostics.");
      }
      const nativeTcpPrinter =
        isNativeApp && selectedConnectType === "tcp";
      const builtinPrinter = isSunmiBuiltinPrinterTarget(selectedPrinter) || input.connect_type === "sunmi";
      const selectedIdentityKnown = Boolean(
        textValue(selectedPrinter?.device_code) && textValue(selectedPrinter?.agent_id),
      );

      phase = "resolvePrinterDeviceContext";

      const printer = selectedIdentityKnown || nativeTcpPrinter || builtinPrinter
        ? {
          device_code: selectedPrinter?.device_code,
          agent_id: selectedPrinter?.agent_id,
          agent_name: selectedPrinter?.agent_name,
          print_mode: selectedPrinter?.print_mode,
          connect_type: selectedPrinter?.connect_type,
        }
        : await resolvePrinterDeviceContext(input);
      if (!isCurrentSession()) return null;

      phase = "buildTestJob";

      // Backend authorizes the selected config. Avoid rediscovering the full
      // catalogue, and overlap job preparation with one fresh transport check.
      const [result, localAgent] = await Promise.all([
        buildTestJob({
          ...input,
          device_code: selectedPrinter?.device_code || printer.device_code,
          agent_id: selectedPrinter?.agent_id || printer.agent_id,
          agent_name: selectedPrinter?.agent_name || printer.agent_name,
          print_mode: selectedPrinter?.print_mode || printer.print_mode,
        }),
        !isNativeApp && !builtinPrinter ? getLocalAgentInfo() : Promise.resolve(null),
      ]);
      if (!isCurrentSession()) return null;

      phase = "validateTestJob";
      const job = builtinPrinter
        ? { ...result.data.job, job_id: sunmiDiagnosticJobId("test") }
        : result.data.job;
      if (input.print_config_uuid && job.print_config_uuid !== input.print_config_uuid) {
        throw new Error("Test print job does not match the selected printer");
      }
      assertTestPrinterDestination(job, selectedPrinter);
      // The API prints the selected row even when routing sends real orders to
      // another config at the same address, and says so here.
      const routingWarning = result.data.routing_warning?.trim() || null;

      const printerConnectType = textValue(
        (printer as { connect_type?: string | null }).connect_type,
      ).toLowerCase();

      const jobConnectType = textValue(
        (job as { connect_type?: string | null }).connect_type,
      ).toLowerCase();

      const isMobileWifi =
        isNativeApp &&
        (
          textValue(printer.print_mode).toLowerCase() === "mobile_wifi" ||
          textValue(job.print_mode).toLowerCase() === "mobile_wifi" ||
          textValue(job.print_client).toLowerCase() === "mobile_wifi" ||
          nativeTcpPrinter ||
          printerConnectType === "tcp" ||
          jobConnectType === "tcp"
        );

      if (builtinPrinter) {
        phase = "dispatchSunmiPrintJob";
        await dispatchPrintJob(job);
      } else if (isMobileWifi) {
        phase = "renderMobileEscpos";
        const escposBase64 = await renderMobileEscpos(job);
        if (!isCurrentSession()) return null;

        phase = "printMobileEscposOverTcp";
        await printMobileEscposOverTcp({
          interface_value: job.interface_value,
          escpos_base64: escposBase64,
        });
      } else {
        phase = "dispatchPrintJob";
        const localTestJob = localSharedTcpTestJob(
          job,
          selectedPrinter,
          localAgent,
        );
        await dispatchPrintJob(localTestJob ?? job, localAgent ?? undefined);
      }

      phase = "done";
      if (isCurrentSession()) set({ printing: false });
      return routingWarning;
    } catch (error) {
      const message = getPrinterErrorMessage(error);
      const finalMessage = `[${phase}] ${message}`;

      console.error("[printer-test] failed", {
        phase,
        error,
      });

      if (isCurrentSession()) set({ error: finalMessage, printing: false });
      throw new Error(finalMessage);
    }

  },
  testDrawer: async (input) => {
    if (get().printing) throw new Error("A printer command is already running");
    const pendingSelfTest = get().pendingSelfTest ?? readPendingSelfTest();
    if (pendingSelfTest) {
      set({ pendingSelfTest });
      throw new Error("Confirm the printer is ready before testing the cash drawer");
    }
    const isCurrentSession = createSessionGuard();
    set({ printing: true, error: null });

    let phase = "start";

    try {
      const selectedPrinter = get().printers.find(
        (item) =>
          input.print_config_uuid &&
          item.print_config_uuid === input.print_config_uuid,
      );

      if (selectedPrinter?.cash_drawer_enabled === false) {
        set({ printing: false });
        return { routingWarning: null, cashDrawerEnabled: false };
      }

      const selectedConnectType = textValue(selectedPrinter?.connect_type).toLowerCase();
      const nativeTcpPrinter =
        Capacitor.isNativePlatform() && selectedConnectType === "tcp";
      if (Capacitor.isNativePlatform() && isDesktopOwnedInternetTcpPrinter(selectedPrinter)) {
        throw new Error("Use the printer's owning desktop to run INTERNET printer diagnostics.");
      }

      phase = "resolvePrinterDeviceContext";

      const printer = nativeTcpPrinter
        ? {
          device_code: selectedPrinter?.device_code,
          agent_id: selectedPrinter?.agent_id,
          agent_name: selectedPrinter?.agent_name,
          print_mode: selectedPrinter?.print_mode,
          connect_type: selectedPrinter?.connect_type,
        }
        : await resolvePrinterDeviceContext(input);
      if (!isCurrentSession()) return { routingWarning: null, cashDrawerEnabled: true };

      phase = "buildTestJob";

      const result = await buildTestJob({
        ...input,
        open_cash_drawer: true,
        cash_drawer_only: true,
        device_code: selectedPrinter?.device_code || printer.device_code,
        agent_id: selectedPrinter?.agent_id || printer.agent_id,
        agent_name: selectedPrinter?.agent_name || printer.agent_name,
        print_mode: selectedPrinter?.print_mode || printer.print_mode,
      });
      if (!isCurrentSession()) return { routingWarning: null, cashDrawerEnabled: true };

      const job = result.data.job;
      const routingWarning = result.data.routing_warning?.trim() || null;
      const cashDrawerEnabled = result.data.cash_drawer_enabled !== false;

      if (!cashDrawerEnabled) {
        set({ printing: false });
        return { routingWarning, cashDrawerEnabled };
      }

      phase = "dispatchCashDrawer";
      if (input.print_config_uuid && job.print_config_uuid !== input.print_config_uuid) {
        throw new Error("Cash drawer command does not match the selected printer");
      }
      assertTestPrinterDestination(job, selectedPrinter);
      const localAgent = get().agent;
      const localTestJob = localSharedTcpTestJob(job, selectedPrinter, localAgent);
      if (localTestJob && localAgent) {
        await dispatchCashDrawer(localTestJob, localAgent);
      } else {
        await dispatchCashDrawer(job);
      }

      phase = "done";
      if (isCurrentSession()) set({ printing: false });
      return { routingWarning, cashDrawerEnabled };
    } catch (error) {
      const message = getPrinterErrorMessage(error);
      const finalMessage = `[${phase}] ${message}`;

      if (isCurrentSession()) set({ error: finalMessage, printing: false });
      throw new Error(finalMessage);
    }
  },
  loadCategoryRoles: async (loginUuid) => {
    const isCurrentSession = createSessionGuard();
    const categoryRoles = await getCategoryRoles(loginUuid);
    if (isCurrentSession()) set({ categoryRoles });
    return categoryRoles;
  },
  saveCategoryRole: (input) => saveCategoryRole(input),
  loadPrinterCategoryRole: async (loginUuid, printerUuid, lang) => {
    const isCurrentSession = createSessionGuard();
    const printerCategoryRole = await fetchPrinterCategoryRole(loginUuid, printerUuid, lang);
    if (isCurrentSession()) set({ printerCategoryRole });
    return printerCategoryRole;
  },
  saveCategoryPrinter: (input) => saveCategoryPrinter(input),
  resolveByCategory: async (loginUuid, categoryUuids) => {
    const isCurrentSession = createSessionGuard();
    const resolvedPrinters = await resolvePrintersByCategory(loginUuid, categoryUuids);
    if (isCurrentSession()) set({ resolvedPrinters });
    return resolvedPrinters;
  },
  resolveDeviceContext: (params) => resolvePrinterDeviceContext(params),
  getDefaultCategoryByRole: (input) => getDefaultCategoryByRole(input),
  loadPendingJobs: async (printJobUuid, loginUuid) => {
    const isCurrentSession = createSessionGuard();
    const printer = await resolvePrinterDeviceContext({ login_uuid_fk: loginUuid });
    if (!isCurrentSession()) return [];

    const result = await getPendingPrintJobs({
      print_job_uuid: printJobUuid,
      login_uuid_fk: loginUuid,
      device_code: printer.device_code,
      agent_id: printer.agent_id,
      print_mode: printer.print_mode
    });
    const pendingJobs = result.jobs;
    if (isCurrentSession()) set({ pendingJobs });
    return pendingJobs;
  },
  ack: (payload) => ackPrintJob(payload),
  executeKitchen: (input) => executeKitchenPrintJobs(input),
  executeInvoice: (input) => executeInvoicePrintJobs(input),
  executeReport: (input) => executeReportPrintJobs(input),
  submitReportPrint: (input) => printReport(input),
  reset: () => {
    get().clearPrinterSupport();
    get().resetMaintenance();
    agentConnectionGeneration += 1;
    builtinIdentityGeneration += 1;
    diagnosticsGeneration += 1;
    pendingDiagnostics?.controller.abort();
    pendingDiagnostics = null;
    set({
      internetPrintSettings: null,
      loadingInternetPrintSettings: false,
          internetPrintSettingsError: null,
      printers: [],
      options: [],
      agentFiles: [],
      found: [],
      roles: [],
      employeeRoles: [],
      loadingEmployeeRoles: false,
      employeeRolesLoaded: false,
      employeeRolesError: null,
      categoryRoles: [],
      printerCategoryRole: null,
      resolvedPrinters: [],
      pendingJobs: [],
      agent: null,
      builtinAgent: null,
      builtinDiagnostic: initialBuiltinDiagnostic(),
      loadingBuiltinAgent: false,
      agentStatus: "unchecked",
      agentError: null,
      agentConnectionUrl: null,
      printerDiagnostics: [],
      loadingPrinterDiagnostics: false,
      loading: false,
      loadingAgentFiles: false,
      searching: false,
      saving: false,
      printing: false,
      pendingSelfTest: null,
      selfTestPhase: "idle",
      error: null
    });
  }
}));

registerSessionStoreReset("printer", () => usePrinterStore.getState().reset());
