import axios, { type AxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient, ServiceError } from "@/lib/api";
import {
  executeInvoicePrintJobs,
  executeKitchenPrintJobs,
  executeReportPrintJobs,
  type ExecuteKitchenPrintInput,
} from "@/services/printer";

const transportMocks = vi.hoisted(() => ({
  dispatchPrintJob: vi.fn(),
  getLocalAgentInfo: vi.fn(),
  isBrowserDevicePrintJob: vi.fn(),
  printBatchWithLocalAgent: vi.fn(),
  printJobAgentBase: vi.fn(),
  resolvePrinterDeviceContext: vi.fn(),
  resolvePrinterDeviceIdentity: vi.fn(),
}));
const nativeMocks = vi.hoisted(() => ({ native: false, printTcp: vi.fn(), printSunmi: vi.fn() }));
vi.mock("@capacitor/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@capacitor/core")>();
  return { ...actual, Capacitor: { ...actual.Capacitor,
    isNativePlatform: () => nativeMocks.native,
    getPlatform: () => nativeMocks.native ? "android" : "web",
  } };
});
vi.mock("@/services/printer/mobile-tcp", () => ({ printMobileEscposOverTcp: nativeMocks.printTcp }));
vi.mock("@/services/printer/sunmi-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/printer/sunmi-native")>();
  return { ...actual, printSunmiEscpos: nativeMocks.printSunmi };
});

vi.mock("@/services/printer/agent-transport", () => transportMocks);

function sharedInput(jobUuid: string): ExecuteKitchenPrintInput {
  return {
    pending_query: {
      print_job_uuid: jobUuid,
      login_uuid_fk: "cashier-1",
      device_code: "owner-device",
      agent_id: "owner-agent",
      remote_shared_print: true,
    },
  };
}

function pendingResponse(overrides: Record<string, unknown> = {}) {
  return {
    status: 200,
    data: {
      status: "success",
      data: [],
      print_summary: {
        requested_job_found: true,
        requested_job_status: "printing",
        requested_job_total: 3,
        requested_job_success_total: 1,
        requested_job_failed_total: 0,
        ...overrides,
      },
    },
  };
}

function abortableStalledStatus(config?: AxiosRequestConfig) {
  return new Promise<never>((_resolve, reject) => {
    const abort = () => reject(new axios.CanceledError("Status observation ended"));
    if (config?.signal?.aborted) abort();
    else config?.signal?.addEventListener?.("abort", abort, { once: true });
  });
}

describe("remote Shared print-result observation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    nativeMocks.native = false;
    transportMocks.getLocalAgentInfo.mockResolvedValue({ agent_id: "owner-agent", device_code: "owner-device" });
    transportMocks.resolvePrinterDeviceIdentity.mockResolvedValue({
      ok: true,
      agent: { device_code: "requester-device", agent_id: "requester-agent" },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([
    ["kitchen", executeKitchenPrintJobs],
    ["invoice", executeInvoicePrintJobs],
    ["report", executeReportPrintJobs],
  ] as const)("reports %s success only after the owner's terminal status", async (kind, execute) => {
    const get = vi.spyOn(apiClient, "get").mockResolvedValue(pendingResponse({
      requested_job_status: "success",
      requested_job_success_total: 3,
    }));
    const post = vi.spyOn(apiClient, "post");
    const onProgress = vi.fn();

    await expect(execute({ ...sharedInput(`shared-success-${kind}`), onProgress })).resolves.toEqual({
      successCount: 3,
      failedCount: 0,
      total: 3,
    });
    expect(get).toHaveBeenCalledWith("/api/v1/printer/jobs/pending", expect.objectContaining({
      params: expect.objectContaining({
        device_code: "requester-device",
        agent_id: "requester-agent",
        status_only: true,
      }),
      timeout: 10000,
      signal: expect.any(AbortSignal),
    }));
    expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "done" }));
    expect(post).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a phone away from the shared Windows USB queue until its owner confirms completion", async () => {
    nativeMocks.native = true;
    transportMocks.resolvePrinterDeviceIdentity.mockResolvedValue({ ok: true, agent: { agent_id: "mobile", device_code: "PHONE" } });
    const response = pendingResponse({ requested_job_status: "success", requested_job_success_total: 3 });
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({
      ...response,
      data: { ...response.data, print_batch_payloads: [{
        interface_value: "win:POS80 Printer", connect_type: "usb", print_mode: "windows_agent",
        agent_id: "allinone-agent", device_code: "ALLINONE-PC", jobs: [], job_total: 3,
      }] },
    });
    const post = vi.spyOn(apiClient, "post");
    await expect(executeInvoicePrintJobs({ pending_query: {
      print_job_uuid: "shared-pos80-phone", login_uuid_fk: "staff",
      agent_id: "allinone-agent", device_code: "ALLINONE-PC", print_mode: "windows_agent", remote_shared_print: true,
    } })).resolves.toEqual({ successCount: 3, failedCount: 0, total: 3 });
    expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/printer/jobs/pending", expect.objectContaining({
      params: expect.objectContaining({ device_code: "PHONE", agent_id: "mobile", status_only: true }),
    }));
    expect(transportMocks.getLocalAgentInfo).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(nativeMocks.printTcp).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ["native kitchen", true, executeKitchenPrintJobs],
    ["native invoice", true, executeInvoicePrintJobs],
    ["native report", true, executeReportPrintJobs],
    ["browser kitchen", false, executeKitchenPrintJobs],
    ["browser invoice", false, executeInvoicePrintJobs],
    ["browser report", false, executeReportPrintJobs],
  ] as const)("keeps an outside %s requester away from the shop IP transport", async (kind, native, execute) => {
    nativeMocks.native = native;
    transportMocks.resolvePrinterDeviceIdentity.mockResolvedValue({
      ok: true,
      agent: { device_code: "outside-requester", agent_id: "mobile" },
    });
    const response = pendingResponse({ requested_job_status: "success", requested_job_success_total: 3 });
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({
      ...response,
      data: { ...response.data, print_batch_payloads: [{
        agent_id: "mobile", device_code: "android-native-shop-sunmi", print_mode: "mobile_wifi",
        print_client: "mobile_wifi", interface_value: "tcp://192.168.1.75:9100",
        mobile_escpos: { interface_value: "tcp://192.168.1.75:9100", escpos_base64: "G0A=" },
        jobs: [], job_total: 3,
      }] },
    });
    const post = vi.spyOn(apiClient, "post");
    await expect(execute({
      pending_query: {
        print_job_uuid: `outside-native-tcp-${kind}`, login_uuid_fk: "cashier-1",
        device_code: "android-native-shop-sunmi", agent_id: "mobile", print_mode: "mobile_wifi",
        remote_shared_print: true,
      },
    })).resolves.toEqual({ successCount: 3, failedCount: 0, total: 3 });
    expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/printer/jobs/pending", expect.objectContaining({
      params: expect.objectContaining({ device_code: "outside-requester", agent_id: "mobile", status_only: true }),
    }));
    expect(nativeMocks.printTcp).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ["kitchen", executeKitchenPrintJobs],
    ["invoice/receipt", executeInvoicePrintJobs],
    ["report", executeReportPrintJobs],
  ] as const)("stops a cleared %s job before stale payload dispatch or ACK", async (kind, execute) => {
    const response = pendingResponse({
      requested_job_status: "skipped",
      requested_job_skipped_total: 2,
      print_queue_cleared: true,
      manual_reprint_required: true,
    });
    vi.spyOn(apiClient, "get").mockResolvedValue({
      ...response,
      data: {
        ...response.data,
        print_batch_payloads: [{
          cut_mode: "per_ticket", agent_id: "owner-agent", device_code: "owner-device",
          jobs: [{ job_id: "stale-physical-job" }], job_total: 3,
        }],
      },
    });
    const post = vi.spyOn(apiClient, "post");
    const onProgress = vi.fn();
    const original = sharedInput(`cleared-${kind}`);
    const input = {
      ...original,
      pending_query: { ...original.pending_query!, remote_shared_print: false },
      onProgress,
    };
    await expect(execute(input)).resolves.toEqual({
      successCount: 1, failedCount: 2, total: 3,
      errorMessage: "Print job was cleared. Use a new manual print request.",
    });
    expect(post).not.toHaveBeenCalled();
    // The concurrent identity GET is read-only; the cleared response still
    // prevents every physical transport and ACK.
    expect(transportMocks.getLocalAgentInfo).toHaveBeenCalledTimes(kind === "kitchen" ? 0 : 1);
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "done" }));
  });

  it("reports a remote cleared job as manual-reprint failure while preserving real printed rows", async () => {
    vi.spyOn(apiClient, "get").mockResolvedValue(pendingResponse({
      requested_job_status: "skipped",
      requested_job_skipped_total: 2,
      print_queue_cleared: true,
    }));
    await expect(executeInvoicePrintJobs(sharedInput("remote-cleared-job"))).resolves.toMatchObject({
      successCount: 1, failedCount: 2, total: 3,
      errorMessage: expect.stringContaining("new manual print"),
    });
  });

  it("stops rapid pending polls without reporting completion or sending another job", async () => {
    const get = vi.spyOn(apiClient, "get").mockResolvedValue(pendingResponse());
    const post = vi.spyOn(apiClient, "post");
    const onProgress = vi.fn();
    const execution = executeKitchenPrintJobs({ ...sharedInput("shared-fast-pending"), onProgress });

    await vi.advanceTimersByTimeAsync(9500);
    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 3, pending: true });
    expect(get).toHaveBeenCalledTimes(20);
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "done" }));
    expect(post).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts a stalled status GET at the wall-clock deadline", async () => {
    const get = vi.spyOn(apiClient, "get").mockImplementation((_url, config) => abortableStalledStatus(config));
    const post = vi.spyOn(apiClient, "post");
    const execution = executeKitchenPrintJobs(sharedInput("shared-stalled-first"));

    await vi.advanceTimersByTimeAsync(9999);
    const signal = get.mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(execution).resolves.toEqual({ successCount: 0, failedCount: 0, total: 0, pending: true });
    expect(signal?.aborted).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends observation when a stalled status adapter ignores both abort and HTTP timeout", async () => {
    const get = vi.spyOn(apiClient, "get").mockImplementation(() => new Promise<never>(() => {}));
    const post = vi.spyOn(apiClient, "post");
    const onProgress = vi.fn();
    let settled = false;
    const execution = executeKitchenPrintJobs({ ...sharedInput("shared-ignores-abort"), onProgress });
    void execution.then(() => { settled = true; });

    await vi.advanceTimersByTimeAsync(10_000);

    expect(settled).toBe(true);
    await expect(execution).resolves.toEqual({ successCount: 0, failedCount: 0, total: 0, pending: true });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "done" }));
    expect(post).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores a terminal status arriving after observation ended and preserves its last confirmed progress", async () => {
    let finishStatus!: (response: ReturnType<typeof pendingResponse>) => void;
    const get = vi.spyOn(apiClient, "get")
      .mockResolvedValueOnce(pendingResponse())
      .mockImplementationOnce(() => new Promise((resolve) => { finishStatus = resolve; }));
    const post = vi.spyOn(apiClient, "post");
    const onProgress = vi.fn();
    let settled = false;
    const execution = executeInvoicePrintJobs({ ...sharedInput("shared-terminal-after-observation"), onProgress });
    void execution.then(() => { settled = true; });

    await vi.advanceTimersByTimeAsync(10_000);

    expect(settled).toBe(true);
    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 3, pending: true });
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(true);
    const progressBeforeLateStatus = onProgress.mock.calls.length;
    finishStatus(pendingResponse({ requested_job_status: "success", requested_job_success_total: 3 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(onProgress).toHaveBeenCalledTimes(progressBeforeLateStatus);
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "done" }));
    expect(post).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects a buffered terminal status after sleep even before the delayed deadline timer runs", async () => {
    let finishStatus!: (response: ReturnType<typeof pendingResponse>) => void;
    const get = vi.spyOn(apiClient, "get")
      .mockResolvedValueOnce(pendingResponse())
      .mockImplementationOnce(() => new Promise((resolve) => { finishStatus = resolve; }));
    const post = vi.spyOn(apiClient, "post");
    const onProgress = vi.fn();
    const execution = executeReportPrintJobs({ ...sharedInput("shared-buffered-after-sleep"), onProgress });
    await vi.advanceTimersByTimeAsync(500);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(false);

    vi.setSystemTime(Date.now() + 20_000);
    finishStatus(pendingResponse({ requested_job_status: "success", requested_job_success_total: 3 }));
    await vi.advanceTimersByTimeAsync(0);

    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 3, pending: true });
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "done" }));
    expect(post).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("counts delayed status requests against the same budget and preserves observed progress", async () => {
    const get = vi.spyOn(apiClient, "get")
      .mockImplementationOnce(() => new Promise((resolve) => {
        globalThis.setTimeout(() => resolve(pendingResponse()), 3000);
      }))
      .mockImplementation((_url, config) => abortableStalledStatus(config));
    const execution = executeKitchenPrintJobs(sharedInput("shared-delayed-pending"));

    await vi.advanceTimersByTimeAsync(3500);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1]?.timeout).toBe(6500);
    await vi.advanceTimersByTimeAsync(6500);

    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 3, pending: true });
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("caps the last poll delay at the remaining deadline", async () => {
    const get = vi.spyOn(apiClient, "get").mockImplementationOnce(() => new Promise((resolve) => {
      globalThis.setTimeout(() => resolve(pendingResponse()), 9800);
    }));
    const execution = executeKitchenPrintJobs(sharedInput("shared-late-pending"));

    await vi.advanceTimersByTimeAsync(10000);

    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 3, pending: true });
    expect(get).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["business", () => Promise.resolve({ status: 200, data: { status: "error", code: 409, message: "Job unavailable" } }), 409],
    ["authorization", () => Promise.resolve({ status: 200, data: { status: "error", code: 403, message: "Job access denied" } }), 403],
    ["transport", () => Promise.reject(new axios.AxiosError("Network Error", "ERR_NETWORK")), 0],
    ["early timeout", () => Promise.reject(new axios.AxiosError("Timed out", "ECONNABORTED")), 408],
    ["missing job", () => Promise.resolve(pendingResponse({ requested_job_found: false })), 404],
  ] as const)("preserves an explicit %s error before the deadline", async (kind, response, statusCode) => {
    vi.spyOn(apiClient, "get").mockImplementation(response);

    await expect(executeKitchenPrintJobs(sharedInput(`shared-error-${kind}`)))
      .rejects.toMatchObject({ name: "ServiceError", statusCode });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports an owner's terminal failure instead of pending", async () => {
    vi.spyOn(apiClient, "get").mockResolvedValue(pendingResponse({
      requested_job_status: "partial",
      requested_job_success_total: 1,
      requested_job_failed_total: 2,
    }));

    await expect(executeKitchenPrintJobs(sharedInput("shared-terminal-failure"))).resolves.toEqual({
      successCount: 1, failedCount: 2, total: 3,
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("an active print round owned by another browser execution", () => {
  const request = vi.fn();
  let records: Map<string, string>;

  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    nativeMocks.native = false;
    vi.useFakeTimers();
    records = new Map();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => { records.set(key, value); },
      removeItem: (key: string) => { records.delete(key); },
    } });
    vi.doMock("@/lib/api", () => ({ apiRequest: request, ServiceError }));
    transportMocks.getLocalAgentInfo.mockResolvedValue({ agent_id: "owner-agent", device_code: "owner-device" });
    transportMocks.isBrowserDevicePrintJob.mockReturnValue(false);
    transportMocks.resolvePrinterDeviceIdentity.mockResolvedValue({ ok: true, agent: { agent_id: "owner-agent", device_code: "owner-device" } });
  });

  afterEach(() => {
    vi.doUnmock("@/lib/api");
    vi.resetModules();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function conflict(error = "PRINT_JOB_PRINTING", inProgress?: boolean, status = 409) {
    return Object.assign(new axios.AxiosError("Conflict"), {
      response: { status, data: { error, delivery_state: "unknown", ...(inProgress === undefined ? {} : { in_progress: inProgress }) } },
    });
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
  }

  function activeFixture(jobUuid: string, kind = "batch", total = 1) {
    const itemUuids = Array.from({ length: total }, (_, index) => `item-${index + 1}`);
    const jobs = itemUuids.map((itemUuid, index) => ({
      job_id: `${jobUuid}-physical-${index}`, print_job_item_uuid: itemUuid,
      print_config_uuid: `printer-${index}`, interface_value: `win:Receipt-${index}`,
      agent_id: "owner-agent", device_code: "owner-device", ops: [],
    }));
    const ackSuccess = { print_job_uuid: jobUuid, results: itemUuids.map((print_job_item_uuid) => ({ print_job_item_uuid, status: "success" })) };
    const ackFailed = { ...ackSuccess, results: ackSuccess.results.map((result) => ({ ...result, status: "failed" })) };
    const payload = kind === "batch" ? {
      print_batch_payloads: jobs.map((job) => ({
        jobs: [job], print_config_uuid: job.print_config_uuid,
        interface_value: job.interface_value, print_job_item_uuids: [job.print_job_item_uuid],
      })),
      ack_success_payload: ackSuccess, ack_failed_payload: ackFailed,
    } : { data: [{ print_items: jobs.map((job, index) => ({
      can_print: true, print_job_item_uuid: job.print_job_item_uuid, job,
      ack_success_payload: { ...ackSuccess, results: [ackSuccess.results[index]] },
      ack_failed_payload: { ...ackFailed, results: [ackFailed.results[index]] },
    })) }] };
    let status = "printing";
    let successCount = 0;
    let found = true;
    request.mockImplementation(async (method: string, _url: string, options?: { params?: { status_only?: boolean }; data?: { results: { status: string }[] } }) => {
      if (method === "post") {
        successCount += options?.data?.results.filter((item) => item.status === "success").length ?? 0;
        if (successCount >= total) status = "success";
        return {};
      }
      if (!options?.params?.status_only) return payload;
      return { print_summary: {
        requested_job_found: found, requested_job_status: status,
        requested_job_total: total, requested_job_success_total: successCount,
        requested_job_failed_total: 0,
      } };
    });
    const original = sharedInput(jobUuid);
    return {
      payload,
      input: { ...original, pending_query: { ...original.pending_query!, remote_shared_print: false } },
      setStatus(nextStatus: string, count = successCount) { status = nextStatus; successCount = count; },
      setFound(value: boolean) { found = value; },
      acknowledgements: () => request.mock.calls.filter(([method]) => method === "post"),
    };
  }

  it.each([
    ["receipt", "executeInvoicePrintJobs", false],
    ["kitchen", "executeKitchenPrintJobs", false],
    ["report", "executeReportPrintJobs", false],
    ["SUNMI receipt", "executeInvoicePrintJobs", true],
  ] as const)("keeps an observer from occupying the same client's %s owner execution", async (kind, method, sunmi) => {
    const jobUuid = `self-owner-observer-${kind}`;
    const fixture = activeFixture(jobUuid);
    const observerInput = sharedInput(jobUuid);
    if (sunmi) {
      nativeMocks.native = true;
      const target = { agent_id: "sunmi-native", device_code: "android-native-self-owner",
        print_mode: "sunmi_builtin", interface_value: "sunmi://builtin" };
      const batches = fixture.payload.print_batch_payloads;
      if (!batches?.[0]) throw new Error("Expected an isolated print batch");
      Object.assign(batches[0], target, { mobile_escpos: { escpos_base64: "G0A=", interface_value: target.interface_value } });
      for (const job of batches[0].jobs) Object.assign(job, target);
      Object.assign(fixture.input.pending_query, target);
      Object.assign(observerInput.pending_query!, target);
      transportMocks.resolvePrinterDeviceIdentity.mockResolvedValue({ ok: true, agent: target });
    }
    const physicalPrint = sunmi ? nativeMocks.printSunmi : transportMocks.printBatchWithLocalAgent;
    const heldStatus = deferred<{ print_summary: {
      requested_job_found: boolean; requested_job_status: string; requested_job_total: number;
      requested_job_success_total: number; requested_job_failed_total: number;
    } }>();
    const heldPrint = deferred<void>();
    const normalRequest = request.getMockImplementation()!;
    request.mockImplementation((verb: string, url: string, options?: { params?: { status_only?: boolean }; data?: { results: { status: string }[] } }) =>
      options?.params?.status_only ? heldStatus.promise : normalRequest(verb, url, options));
    physicalPrint.mockReturnValue(heldPrint.promise);
    const service = await import("./print-jobs");
    const execute = service[method];
    let observerCompleted = false;
    const observer = execute(observerInput);
    void observer.then(() => { observerCompleted = true; });
    await vi.advanceTimersByTimeAsync(0);
    const owners: ReturnType<typeof execute>[] = [];
    try {
      // A queue event and repeated discovery polls arrive while the cashier's
      // status request is still in flight in this same WebView.
      for (let arrival = 0; arrival < 3; arrival += 1) {
        owners.push(execute(fixture.input));
        await vi.advanceTimersByTimeAsync(100);
      }
      expect(request.mock.calls.filter(([verb, , options]) => verb === "get" && !options?.params?.status_only)).toHaveLength(1);
      expect(physicalPrint).toHaveBeenCalledOnce();
      expect(fixture.acknowledgements()).toEqual([]);
      expect(observerCompleted).toBe(false);

      heldPrint.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await expect(Promise.all(owners)).resolves.toEqual(Array.from({ length: 3 }, () => ({ successCount: 1, failedCount: 0, total: 1 })));
      expect(fixture.acknowledgements()).toHaveLength(1);
      expect(fixture.acknowledgements()[0][1]).toBe("/api/v1/printer/jobs/ack");
      // Physical completion cannot manufacture a terminal Backend status for
      // the requester, even when both actors live in the same application.
      expect(observerCompleted).toBe(false);
    } finally {
      heldPrint.resolve();
      heldStatus.resolve({ print_summary: {
        requested_job_found: true, requested_job_status: "success", requested_job_total: 1,
        requested_job_success_total: 1, requested_job_failed_total: 0,
      } });
      await vi.advanceTimersByTimeAsync(0);
      await Promise.all([observer, ...owners]);
    }
    await expect(observer).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(physicalPrint).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["receipt", "executeInvoicePrintJobs"],
    ["kitchen", "executeKitchenPrintJobs"],
    ["report", "executeReportPrintJobs"],
  ] as const)("keeps same-client %s observers waiting for the Backend result after an owner starts first", async (kind, method) => {
    const jobUuid = `owner-first-observer-${kind}`;
    const fixture = activeFixture(jobUuid);
    const heldPrint = deferred<void>();
    const heldAck = deferred<void>();
    const normalRequest = request.getMockImplementation()!;
    request.mockImplementation(async (verb: string, url: string, options?: { params?: { status_only?: boolean }; data?: { results: { status: string }[] } }) => {
      if (verb === "post") await heldAck.promise;
      return normalRequest(verb, url, options);
    });
    transportMocks.printBatchWithLocalAgent.mockReturnValue(heldPrint.promise);
    const service = await import("./print-jobs");
    const execute = service[method];
    const owner = execute(fixture.input);
    await vi.advanceTimersByTimeAsync(0);
    let observerCompleted = false;
    const observers = Array.from({ length: 3 }, () => execute(sharedInput(jobUuid)));
    void observers[0].then(() => { observerCompleted = true; });
    await vi.advanceTimersByTimeAsync(0);
    try {
      expect(request.mock.calls.filter(([verb, , options]) => verb === "get" && options?.params?.status_only)).toHaveLength(1);
      expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
      heldPrint.resolve();
      await vi.advanceTimersByTimeAsync(1000);
      expect(observerCompleted).toBe(false);
      // A later owner discovery still joins the same delivery while its ACK
      // is pending, rather than producing another copy of the paid receipt.
      const duplicateOwner = execute(fixture.input);
      await vi.advanceTimersByTimeAsync(0);
      expect(request.mock.calls.filter(([verb, , options]) => verb === "get" && !options?.params?.status_only)).toHaveLength(1);
      expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
      heldAck.resolve();
      await vi.advanceTimersByTimeAsync(500);
      await expect(owner).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
      await expect(duplicateOwner).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
      await expect(Promise.all(observers)).resolves.toEqual(Array.from({ length: 3 }, () => ({ successCount: 1, failedCount: 0, total: 1 })));
      expect(fixture.acknowledgements()).toHaveLength(1);
    } finally {
      heldPrint.resolve();
      heldAck.resolve();
      await vi.advanceTimersByTimeAsync(10000);
      await Promise.all([owner, ...observers]);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the physical execution and its progress after the same-client observer times out", async () => {
    const jobUuid = "self-owner-observer-timeout";
    const fixture = activeFixture(jobUuid);
    const heldPrint = deferred<void>();
    transportMocks.printBatchWithLocalAgent.mockReturnValue(heldPrint.promise);
    const service = await import("./print-jobs");
    const observer = service.executeInvoicePrintJobs(sharedInput(jobUuid));
    await vi.advanceTimersByTimeAsync(0);
    const ownerProgress = vi.fn();
    const owner = service.executeInvoicePrintJobs({ ...fixture.input, onProgress: ownerProgress });
    await vi.advanceTimersByTimeAsync(10000);
    await expect(observer).resolves.toMatchObject({ pending: true, failedCount: 0 });
    const repeatedOwner = service.executeInvoicePrintJobs(fixture.input);
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    heldPrint.resolve();
    await expect(owner).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    await expect(repeatedOwner).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(ownerProgress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "done", successCount: 1 }));
    expect(fixture.acknowledgements()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a new session's physical reservation and progress when an old observer finishes", async () => {
    const jobUuid = "old-observer-new-session-owner";
    const fixture = activeFixture(jobUuid);
    const heldStatus = deferred<{ print_summary: {
      requested_job_found: boolean; requested_job_status: string; requested_job_total: number;
      requested_job_success_total: number; requested_job_failed_total: number;
    } }>();
    const heldPrint = deferred<void>();
    const normalRequest = request.getMockImplementation()!;
    request.mockImplementation((verb: string, url: string, options?: { params?: { status_only?: boolean }; data?: { results: { status: string }[] } }) =>
      options?.params?.status_only ? heldStatus.promise : normalRequest(verb, url, options));
    transportMocks.printBatchWithLocalAgent.mockReturnValue(heldPrint.promise);
    const service = await import("./print-jobs");
    const { resetSessionStores } = await import("@/stores/session-store-registry");
    const oldObserver = service.executeInvoicePrintJobs(sharedInput(jobUuid));
    await vi.advanceTimersByTimeAsync(0);
    resetSessionStores();
    const ownerProgress = vi.fn();
    const owner = service.executeInvoicePrintJobs({ ...fixture.input, onProgress: ownerProgress });
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    heldStatus.resolve({ print_summary: {
      requested_job_found: true, requested_job_status: "success", requested_job_total: 1,
      requested_job_success_total: 1, requested_job_failed_total: 0,
    } });
    await oldObserver;
    // The old terminal status also emits progress; require fresh physical
    // progress after cleanup rather than accepting that earlier notification.
    ownerProgress.mockClear();
    const repeatedOwner = service.executeInvoicePrintJobs(fixture.input);
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    heldPrint.resolve();
    await expect(owner).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    await expect(repeatedOwner).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(ownerProgress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "done", successCount: 1 }));
    expect(fixture.acknowledgements()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not send or ACK a Windows USB batch after logout while pending preparation is held", async () => {
    const fixture = activeFixture("session-held-pending");
    const held = deferred<typeof fixture.payload>();
    request.mockReturnValueOnce(held.promise);
    const { executeInvoicePrintJobs: execute } = await import("./print-jobs");
    const { resetSessionStores } = await import("@/stores/session-store-registry");
    const execution = execute(fixture.input);
    await vi.advanceTimersByTimeAsync(0);
    resetSessionStores();
    held.resolve(fixture.payload);
    await expect(execution).resolves.toMatchObject({ successCount: 0, failedCount: 0, pending: true });
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(transportMocks.dispatchPrintJob).not.toHaveBeenCalled();
    expect(fixture.acknowledgements()).toEqual([]);
  });

  it.each(["resolved", "failed"])("does not send or ACK after the session changes during a %s Windows Agent read", async (result) => {
    const fixture = activeFixture("session-held-identity");
    const held = deferred<{ agent_id: string; device_code: string }>();
    transportMocks.getLocalAgentInfo.mockReturnValueOnce(held.promise);
    const { executeInvoicePrintJobs: execute } = await import("./print-jobs");
    const { resetSessionStores } = await import("@/stores/session-store-registry");
    const execution = execute(fixture.input);
    await vi.advanceTimersByTimeAsync(0);
    resetSessionStores();
    if (result === "failed") held.reject(new Error("Old Agent read failed"));
    else held.resolve({ agent_id: "owner-agent", device_code: "owner-device" });
    await expect(execution).resolves.toMatchObject({ successCount: 0, failedCount: 0, pending: true });
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(fixture.acknowledgements()).toEqual([]);
  });

  it("stops a stale queued USB send while preserving the started write's success and ACK", async () => {
    const started = activeFixture("session-started-write");
    const held = deferred<void>();
    transportMocks.printBatchWithLocalAgent.mockReturnValueOnce(held.promise);
    const { executeInvoicePrintJobs: execute } = await import("./print-jobs");
    const { resetSessionStores } = await import("@/stores/session-store-registry");
    const first = execute(started.input);
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    const queued = activeFixture("session-queued-write");
    const second = execute(queued.input);
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    resetSessionStores(); held.resolve();
    await expect(first).resolves.toMatchObject({ successCount: 1, failedCount: 0, total: 1 });
    await expect(second).resolves.toMatchObject({ successCount: 0, failedCount: 0, pending: true });
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    expect(queued.acknowledgements()).toHaveLength(1);
    expect(queued.acknowledgements()[0][2].data.print_job_uuid).toBe("session-started-write");
  });

  it("lets two independent browser realms observe one physical send without a premature failure ACK", async () => {
    const fixture = activeFixture("two-realms");
    let finishPhysical: () => void = () => {};
    transportMocks.printBatchWithLocalAgent
      .mockImplementationOnce(() => new Promise<void>((resolve) => { finishPhysical = resolve; }))
      .mockRejectedValueOnce(conflict());
    const firstRealm = await import("./print-jobs");
    const first = firstRealm.executeInvoicePrintJobs(fixture.input);
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();

    vi.resetModules();
    const secondRealm = await import("./print-jobs");
    const onProgress = vi.fn();
    const second = secondRealm.executeInvoicePrintJobs({ ...fixture.input, onProgress });
    await vi.advanceTimersByTimeAsync(0);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledTimes(2);
    expect(fixture.acknowledgements()).toEqual([]);
    expect([...records.keys()].filter((key) => key.startsWith("yummy_kitchen_printer_delivery:"))).toEqual([]);
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "done" }));

    finishPhysical();
    await first;
    await vi.advanceTimersByTimeAsync(500);
    await expect(second).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(fixture.acknowledgements()).toHaveLength(1);
    expect(records.size).toBe(0);
  });

  it.each([
    ["batch", 409], ["legacy-batch", 409], ["legacy-single", 409],
    ["batch", 503], ["legacy-batch", 503], ["legacy-single", 503],
  ] as const)("keeps %s HTTP%s pending and only observes on every later execution or reload", async (kind, status) => {
    const fixture = activeFixture(`pending-${kind}`, kind);
    transportMocks.isBrowserDevicePrintJob.mockReturnValue(kind === "legacy-single");
    transportMocks.printBatchWithLocalAgent.mockRejectedValue(conflict("PRINT_JOB_PENDING", undefined, status));
    transportMocks.dispatchPrintJob.mockRejectedValue(conflict("PRINT_JOB_PENDING", undefined, status));
    let service = await import("./print-jobs");
    const onProgress = vi.fn();
    const first = service.executeInvoicePrintJobs({ ...fixture.input, onProgress });
    await vi.advanceTimersByTimeAsync(9500);
    await expect(first).resolves.toEqual({ successCount: 0, failedCount: 0, total: 1, pending: true });
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "done" }));
    expect(fixture.acknowledgements()).toEqual([]);
    expect([...records.keys()].filter((key) => key.startsWith("yummy_kitchen_printer_delivery:"))).toEqual([]);

    const next = service.executeInvoicePrintJobs(fixture.input);
    await vi.advanceTimersByTimeAsync(9500);
    await expect(next).resolves.toMatchObject({ pending: true, failedCount: 0 });
    vi.resetModules();
    service = await import("./print-jobs");
    fixture.setFound(false);
    await expect(service.executeInvoicePrintJobs(fixture.input)).resolves.toMatchObject({ pending: true, failedCount: 0 });
    fixture.setFound(true);
    fixture.setStatus("success", 1);
    await expect(service.executeInvoicePrintJobs(fixture.input)).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(transportMocks.printBatchWithLocalAgent.mock.calls.length + transportMocks.dispatchPrintJob.mock.calls.length).toBe(1);
    expect(request.mock.calls.filter(([method, , options]) => method === "get" && !options?.params?.status_only)).toHaveLength(1);
    expect(records.size).toBe(0);
  });

  it("ACKs a different completed printer while leaving the active printer pending", async () => {
    const fixture = activeFixture("mixed-busy", "batch", 2);
    transportMocks.printBatchWithLocalAgent.mockRejectedValueOnce(conflict()).mockResolvedValueOnce(undefined);
    const service = await import("./print-jobs");
    const execution = service.executeKitchenPrintJobs(fixture.input);
    await vi.advanceTimersByTimeAsync(9500);
    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 2, pending: true });
    expect(fixture.acknowledgements()).toHaveLength(1);
    expect(fixture.acknowledgements()[0][2]?.data.results).toEqual([
      expect.objectContaining({ print_job_item_uuid: "item-2", status: "success", delivery_state: "printed" }),
    ]);
  });

  it("withholds a legacy global ACK when an unmapped batch is still active elsewhere", async () => {
    const fixture = activeFixture("mixed-mapless", "batch", 2);
    const implementation = request.getMockImplementation()!;
    request.mockImplementation(async (method: string, url: string, options?: { params?: { status_only?: boolean } }) => {
      const response = await implementation(method, url, options);
      if (options?.params?.status_only) return response;
      return {
        ...response,
        print_batch_payloads: response.print_batch_payloads?.map((batch: { jobs: Record<string, unknown>[] }) => ({
          ...batch, print_job_item_uuids: [],
          jobs: batch.jobs.map((job) => ({ ...job, print_job_item_uuid: undefined })),
        })),
      };
    });
    transportMocks.printBatchWithLocalAgent.mockRejectedValueOnce(conflict()).mockResolvedValueOnce(undefined);
    const service = await import("./print-jobs");
    const execution = service.executeInvoicePrintJobs(fixture.input);
    await vi.advanceTimersByTimeAsync(9500);
    await expect(execution).resolves.toEqual({ successCount: 1, failedCount: 0, total: 2, pending: true });
    expect(fixture.acknowledgements()).toEqual([]);
  });

  it.each(["blocked storage", "failed status read", "missing status fields"])("retains observation after %s without another print POST", async (failure) => {
    const fixture = activeFixture(`observation-${failure}`);
    if (failure === "blocked storage") {
      vi.stubGlobal("window", { get localStorage() { throw new Error("Storage blocked"); } });
    }
    transportMocks.printBatchWithLocalAgent.mockRejectedValueOnce(conflict());
    const implementation = request.getMockImplementation()!;
    let unavailable = true;
    request.mockImplementation((method: string, url: string, options?: { params?: { status_only?: boolean } }) => {
      if (options?.params?.status_only && unavailable) {
        if (failure === "missing status fields") return {};
        throw new ServiceError("Status unavailable", 403);
      }
      return implementation(method, url, options);
    });
    const service = await import("./print-jobs");
    const first = service.executeInvoicePrintJobs(fixture.input);
    if (failure === "missing status fields") await vi.advanceTimersByTimeAsync(9500);
    await expect(first).resolves.toMatchObject({ pending: true, failedCount: 0 });
    unavailable = false;
    fixture.setStatus("success", 1);
    await expect(service.executeInvoicePrintJobs(fixture.input)).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    expect(fixture.acknowledgements()).toEqual([]);
  });

  it("keeps more than 256 observations scoped to their own print rounds", async () => {
    transportMocks.printBatchWithLocalAgent.mockRejectedValue(conflict());
    const service = await import("./print-jobs");
    for (let index = 0; index < 257; index += 1) {
      const fixture = activeFixture(`many-active-${index}`);
      const implementation = request.getMockImplementation()!;
      request.mockImplementation((method: string, url: string, options?: { params?: { status_only?: boolean } }) => {
        if (options?.params?.status_only) throw new ServiceError("Status unavailable", 503);
        return implementation(method, url, options);
      });
      await expect(service.executeInvoicePrintJobs(fixture.input)).resolves.toMatchObject({ pending: true });
    }
    const next = activeFixture("unrelated-new-round");
    transportMocks.printBatchWithLocalAgent.mockResolvedValue(undefined);
    await expect(service.executeInvoicePrintJobs(next.input)).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledTimes(258);
  });

  it.each([
    ["batch", "PRINT_JOB_PRINTING", false, 409],
    ["legacy-batch", "PRINT_JOB_PRINTING", false, 409],
    ["batch", "PRINT_JOB_UNCERTAIN", undefined, 409],
    ["legacy-single", "PRINT_JOB_UNCERTAIN", undefined, 409],
    ["batch", "PRINT_JOB_PRINTING", false, 503],
    ["legacy-batch", "Agent unavailable", undefined, 503],
  ] as const)("retains terminal handling for %s %s in_progress=%s HTTP%s", async (kind, code, active, status) => {
    const fixture = activeFixture(`terminal-${kind}-${code}`, kind);
    transportMocks.isBrowserDevicePrintJob.mockReturnValue(kind === "legacy-single");
    transportMocks.printBatchWithLocalAgent.mockRejectedValue(conflict(code, active, status));
    transportMocks.dispatchPrintJob.mockRejectedValue(conflict(code, active, status));
    const service = await import("./print-jobs");
    await expect(service.executeInvoicePrintJobs(fixture.input)).resolves.toMatchObject({ failedCount: 1 });
    expect(fixture.acknowledgements()[0][2]?.data.results).toEqual([
      expect.objectContaining({ status: "failed", delivery_state: "unknown" }),
    ]);
    expect([...records.keys()].some((key) => key.startsWith("yummy_printer_observation:"))).toBe(false);
  });
});

describe("batch completion with unavailable or uncertain companion sheets", () => {
  const request = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    nativeMocks.native = false;
    vi.doMock("@/lib/api", () => ({ apiRequest: request, ServiceError }));
    transportMocks.getLocalAgentInfo.mockResolvedValue({ agent_id: "owner-agent", device_code: "owner-device" });
    transportMocks.printBatchWithLocalAgent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.doUnmock("@/lib/api");
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  function fixture(jobUuid: string, summary: Record<string, unknown>, withPreparationFailure = false) {
    const job = {
      job_id: `${jobUuid}-food`, print_config_uuid: "kitchen", interface_value: "win:Kitchen",
      agent_id: "owner-agent", device_code: "owner-device", ops: [],
      meta: { print_job_item_uuids: ["rice", "pork"] },
    };
    const response = {
      print_batch_payloads: [{
        agent_id: job.agent_id, device_code: job.device_code, interface_value: job.interface_value,
        print_config_uuid: job.print_config_uuid, jobs: [job],
        // Two queue items share one physical sheet; a failed receipt is another
        // sheet, so final totals must not count the item mappings as tickets.
        print_job_item_uuids: ["rice", "pork"], job_total: 2,
      }],
      print_summary: summary,
      ack_success_payload: { print_job_uuid: jobUuid, results: [
        { print_job_item_uuid: "rice", status: "success" },
        { print_job_item_uuid: "pork", status: "success" },
      ] },
      ack_failed_payload: { print_job_uuid: jobUuid, results: [
        { print_job_item_uuid: "rice", status: "failed", reason: "Physical delivery failed" },
        { print_job_item_uuid: "pork", status: "failed", reason: "Physical delivery failed" },
        ...(withPreparationFailure ? [{ print_job_item_uuid: "receipt", status: "failed", reason: "Receipt printer unavailable" }] : []),
      ] },
    };
    request.mockImplementation(async (method: string) => method === "get" ? response : {});
    return {
      response,
      input: { pending_query: {
        print_job_uuid: jobUuid, login_uuid_fk: "cashier", device_code: job.device_code, agent_id: job.agent_id,
      } },
      acknowledgements: () => request.mock.calls.filter(([method]) => method === "post"),
    };
  }

  it.each(["identity", "payload"] as const)("overlaps the Agent identity and document preparation, waiting for the slower %s before sending", async (slower) => {
    const { input, response } = fixture(`parallel-document-${slower}`, {});
    let finishIdentity!: (value: { agent_id: string; device_code: string }) => void;
    let finishPayload!: (value: typeof response) => void;
    const identity = new Promise<{ agent_id: string; device_code: string }>((resolve) => { finishIdentity = resolve; });
    const payload = new Promise<typeof response>((resolve) => { finishPayload = resolve; });
    transportMocks.getLocalAgentInfo.mockReturnValueOnce(identity);
    request.mockImplementation((method: string) => method === "get" ? payload : Promise.resolve({}));
    const service = await import("./print-jobs");
    const printing = service.executeInvoicePrintJobs(input);
    expect(transportMocks.getLocalAgentInfo).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith("get", "/api/v1/printer/jobs/pending", expect.anything());
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    const agent = { agent_id: "owner-agent", device_code: "owner-device" };
    if (slower === "identity") finishPayload(response);
    else finishIdentity(agent);
    await Promise.resolve();
    await Promise.resolve();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    if (slower === "identity") finishIdentity(agent);
    else finishPayload(response);
    await expect(printing).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(transportMocks.getLocalAgentInfo).toHaveBeenCalledOnce();
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledExactlyOnceWith(
      response.print_batch_payloads[0].jobs, agent, expect.any(String), undefined,
    );
  });

  it("keeps a failed parallel identity preflight not-sent and never dispatches its document", async () => {
    const { input, acknowledgements } = fixture("parallel-document-unavailable", {});
    transportMocks.getLocalAgentInfo.mockRejectedValueOnce(new Error("Agent unavailable"));
    const service = await import("./print-jobs");
    await expect(service.executeInvoicePrintJobs(input)).resolves.toEqual({
      successCount: 0, failedCount: 1, total: 1, errorMessage: "Agent unavailable",
    });
    expect(transportMocks.getLocalAgentInfo).toHaveBeenCalledOnce();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(acknowledgements()).toEqual([expect.arrayContaining([
      "post", "/api/v1/printer/jobs/ack", expect.objectContaining({ data: expect.objectContaining({
        results: expect.arrayContaining([expect.objectContaining({ delivery_state: "not_sent" })]),
      }) }),
    ])]);
  });

  it.each(["mobile", "desktop", "sunmi-native"])("does not probe a desktop Agent for a %s native/browser identity", async (agentId) => {
    const { input } = fixture(`parallel-no-agent-${agentId}`, {});
    input.pending_query.agent_id = agentId;
    request.mockResolvedValue({ print_batch_payloads: [], print_summary: {
      requested_job_found: true, requested_job_status: "success", requested_job_total: 1,
      requested_job_success_total: 1, requested_job_failed_total: 0,
    } });
    const service = await import("./print-jobs");
    await expect(service.executeInvoicePrintJobs(input)).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
    expect(transportMocks.getLocalAgentInfo).not.toHaveBeenCalled();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
  });

  it.each(["invoice", "report"] as const)(
    "does not report a complete %s when a grouped kitchen sheet prints but its receipt was not prepared",
    async (kind) => {
      const { input, acknowledgements } = fixture(`prepared-companion-${kind}`, { failed_before_print_total: 1 }, true);
      const service = await import("./print-jobs");
      const execute = kind === "invoice" ? service.executeInvoicePrintJobs : service.executeReportPrintJobs;
      const onProgress = vi.fn();
      await expect(execute({ ...input, onProgress })).resolves.toEqual({
        successCount: 1, failedCount: 1, total: 2, errorMessage: "Receipt printer unavailable",
      });
      expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
      expect(onProgress).toHaveBeenLastCalledWith({ total: 2, completed: 2, successCount: 1, failedCount: 1, phase: "done" });
      expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ deliveryComplete: true }));
      expect(acknowledgements()[0][2]?.data.results).toEqual([
        expect.objectContaining({ print_job_item_uuid: "rice", status: "success", delivery_state: "printed" }),
        expect.objectContaining({ print_job_item_uuid: "pork", status: "success", delivery_state: "printed" }),
        expect.objectContaining({ print_job_item_uuid: "receipt", status: "failed", reason: "Receipt printer unavailable" }),
      ]);
    },
  );

  it.each(["invoice", "kitchen"] as const)("counts uncertain physical %s tickets without resending them", async (kind) => {
    const { input, acknowledgements } = fixture(`uncertain-companion-${kind}`, {
      uncertain_item_total: 1, has_uncertain_delivery: true,
      reconciliation: { print_jobs_uncertain: 3 },
    });
    const service = await import("./print-jobs");
    const execute = kind === "invoice" ? service.executeInvoicePrintJobs : service.executeKitchenPrintJobs;
    const onProgress = vi.fn();
    await expect(execute({ ...input, onProgress })).resolves.toEqual({
      successCount: 1, failedCount: 3, total: 4,
      errorMessage: "Printer delivery is uncertain. Automatic retry was stopped; use a new manual print request.",
    });
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    expect(acknowledgements()[0][2]?.data.results).toHaveLength(2);
    expect(onProgress).toHaveBeenLastCalledWith({ total: 4, completed: 4, successCount: 1, failedCount: 3, phase: "done" });
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ deliveryComplete: true }));
  });

  it("keeps the existing kitchen confirmation result for an unmapped companion", async () => {
    const { input } = fixture("unmapped-kitchen-companion", { failed_before_print_total: 1 }, true);
    const service = await import("./print-jobs");
    await expect(service.executeKitchenPrintJobs(input)).resolves.toEqual({ successCount: 1, failedCount: 0, total: 1 });
  });

  it("preserves a confirmed group prefix while adding earlier uncertainty and a new transport failure", async () => {
    const { input, response, acknowledgements } = fixture("partial-and-uncertain", {
      uncertain_item_total: 1, has_uncertain_delivery: true,
      reconciliation: { print_jobs_uncertain: 2 },
    });
    const batch = response.print_batch_payloads[0];
    batch.jobs.push({ ...batch.jobs[0], job_id: "drinks", meta: { print_job_item_uuids: ["beer"] } });
    batch.print_job_item_uuids.push("beer");
    response.ack_success_payload.results.push({ print_job_item_uuid: "beer", status: "success" });
    response.ack_failed_payload.results.push({ print_job_item_uuid: "beer", status: "failed", reason: "Physical delivery failed" });
    transportMocks.printBatchWithLocalAgent.mockRejectedValueOnce(Object.assign(new Error("Drinks delivery is uncertain"), {
      completed_jobs: 1, delivery_state: "unknown",
    }));
    const service = await import("./print-jobs");
    await expect(service.executeInvoicePrintJobs(input)).resolves.toEqual({
      successCount: 1, failedCount: 3, total: 4, errorMessage: "Drinks delivery is uncertain",
    });
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
    expect(acknowledgements()[0][2]?.data.results).toEqual([
      expect.objectContaining({ print_job_item_uuid: "rice", delivery_state: "printed" }),
      expect.objectContaining({ print_job_item_uuid: "pork", delivery_state: "printed" }),
      expect.objectContaining({ print_job_item_uuid: "beer", delivery_state: "unknown" }),
    ]);
  });

  it.each(["invoice", "report"] as const)("preserves the final %s failure even when progress reported every sheet", async (kind) => {
    const { input } = fixture(`full-prefix-final-failure-${kind}`, {});
    transportMocks.printBatchWithLocalAgent.mockRejectedValueOnce(Object.assign(new Error("Final printer confirmation failed"), {
      completed_jobs: 1, delivery_state: "unknown",
    }));
    const service = await import("./print-jobs");
    const execute = kind === "invoice" ? service.executeInvoicePrintJobs : service.executeReportPrintJobs;
    await expect(execute(input)).resolves.toEqual({
      successCount: 1, failedCount: 0, total: 1, errorMessage: "Final printer confirmation failed",
    });
    await Promise.resolve();
    await Promise.resolve();
    await expect(execute(input)).resolves.toEqual({
      successCount: 1, failedCount: 0, total: 1, errorMessage: "Final printer confirmation failed",
    });
    expect(request.mock.calls.filter(([method]) => method === "get")).toHaveLength(2);
    expect(transportMocks.printBatchWithLocalAgent).toHaveBeenCalledOnce();
  });

  it("does not turn an older full-prefix unknown ledger without a message into document success", async () => {
    const jobUuid = "older-full-unknown-prefix";
    const { input } = fixture(jobUuid, {});
    const key = `yummy_kitchen_printer_delivery:${jobUuid}:owner-agent|owner-device|win:kitchen:${jobUuid}-food`;
    vi.stubGlobal("window", { localStorage: {
      getItem: (storedKey: string) => storedKey === key ? JSON.stringify({
        deliveryState: "unknown", deliveredJobs: 1, deliveredItemUuids: ["rice", "pork"],
      }) : null,
      setItem: vi.fn(), removeItem: vi.fn(),
    } });
    const service = await import("./print-jobs");
    await expect(service.executeInvoicePrintJobs(input)).resolves.toEqual({
      successCount: 1, failedCount: 0, total: 1, errorMessage: "Printer batch failed",
    });
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
  });

  it("uses item uncertainty as a compatibility fallback when physical counts are absent", async () => {
    const { input } = fixture("legacy-uncertain-companion", { uncertain_item_total: 2 });
    const service = await import("./print-jobs");
    await expect(service.executeInvoicePrintJobs(input)).resolves.toMatchObject({ successCount: 1, failedCount: 2, total: 3 });
  });

  it("does not signal native completion when only physical reconciliation reports unknown tickets", async () => {
    const { input, response } = fixture("physical-only-uncertainty", {
      uncertain_item_total: 0, reconciliation: { print_jobs_uncertain: 2 },
    });
    const interfaceValue = "tcp://192.168.1.20:9100";
    const batch = response.print_batch_payloads[0];
    Object.assign(batch, {
      interface_value: interfaceValue, print_mode: "mobile_wifi",
      mobile_escpos: { interface_value: interfaceValue, escpos_base64: "G0A=" },
    });
    batch.jobs[0].interface_value = interfaceValue;
    const records = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => { records.set(key, value); },
      removeItem: (key: string) => { records.delete(key); },
    } });
    nativeMocks.native = true;
    nativeMocks.printTcp.mockImplementationOnce(async ({ on_ticket_delivered }: {
      on_ticket_delivered?: (completed: number, total: number) => void;
    }) => { on_ticket_delivered?.(1, 1); });
    const service = await import("./print-jobs");
    const onProgress = vi.fn();
    await expect(service.executeInvoicePrintJobs({ ...input, onProgress })).resolves.toMatchObject({
      successCount: 1, failedCount: 2, total: 3,
    });
    expect(nativeMocks.printTcp).toHaveBeenCalledOnce();
    expect(transportMocks.printBatchWithLocalAgent).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ deliveryComplete: true }));
  });
});
