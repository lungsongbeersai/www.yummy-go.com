import { beforeEach, describe, expect, it, vi } from "vitest";
import * as posService from "@/services/pos";
import { executeInvoicePrintJobs } from "@/services/printer";
import { resolvePosPrinterContext } from "@/stores/pos-store/printer-context";
import { resetSessionStores } from "@/stores/session-store-registry";
import {
  aggregateKitchenPrintResults,
  kitchenPrintRequests,
  usePosOrderQueueStore,
} from "@/stores/pos-order-queue-store";

vi.mock("@/services/pos", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/services/pos")>(),
  cancelOrderItem: vi.fn(),
  fetchOrderQueue: vi.fn(),
}));
vi.mock("@/services/printer", () => ({
  executeInvoicePrintJobs: vi.fn(),
  executeKitchenPrintJobs: vi.fn(),
}));
vi.mock("@/stores/pos-store/printer-context", () => ({ resolvePosPrinterContext: vi.fn() }));

describe("POS order queue kitchen printing", () => {
  it("collects every print job returned by a multi-order batch", () => {
    const requests = kitchenPrintRequests({
      status: "success",
      message: "queued",
      print_jobs: [
        { print_job_uuid: "job-1", login_uuid_fk: "login-1" },
        { print_job_uuid: "job-2", login_uuid_fk: "login-1" }
      ],
      pending_queries: [
        { print_job_uuid: "job-1", login_uuid_fk: "login-1" },
        { print_job_uuid: "job-2", login_uuid_fk: "login-1" }
      ]
    });

    expect(requests).toHaveLength(2);
    expect(requests.map((request) => request.pending_query?.print_job_uuid))
      .toEqual(["job-1", "job-2"]);
    expect(requests.map((request) => request.print_job?.print_job_uuid))
      .toEqual(["job-1", "job-2"]);
  });

  it("preserves the legacy single-job response without duplicating it", () => {
    const requests = kitchenPrintRequests({
      status: "success",
      message: "queued",
      print_job: { print_job_uuid: "job-1" },
      pending_query: { print_job_uuid: "job-1", login_uuid_fk: "login-1" }
    });

    expect(requests).toEqual([{
      print_job: { print_job_uuid: "job-1" },
      pending_query: { print_job_uuid: "job-1", login_uuid_fk: "login-1" }
    }]);
  });

  it("aggregates printed, failed, and pending jobs without losing any count", () => {
    expect(aggregateKitchenPrintResults([
      { successCount: 2, failedCount: 0, total: 2 },
      {
        successCount: 0,
        failedCount: 1,
        total: 1,
        pending: true,
        errorMessage: "printer offline"
      }
    ])).toEqual({
      successCount: 2,
      failedCount: 1,
      total: 3,
      pending: true,
      errorMessage: "printer offline"
    });
  });
});

describe("POS order queue cancellation session ownership", () => {
  const printer: Awaited<ReturnType<typeof resolvePosPrinterContext>> = {
    device_code: "device", agent_id: "agent", agent_name: undefined, print_mode: "AUTO",
  };
  const params = {
    order_item_uuids: ["item-1", "item-2"],
    branch_uuid_fk: "branch-1",
    login_uuid_fk: "login-1",
    cancel_reason: "Wrong order",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    usePosOrderQueueStore.getState().reset();
    vi.mocked(resolvePosPrinterContext).mockResolvedValue(printer);
    vi.mocked(posService.cancelOrderItem).mockResolvedValue({ status: "success", message: "Cancelled" });
    vi.mocked(posService.fetchOrderQueue).mockResolvedValue({ status: "success", message: "Loaded", selected: "0", sections: [] });
  });

  it("stops before cancellation if the account changes while resolving the printer", async () => {
    let resolvePrinter!: (value: typeof printer) => void;
    vi.mocked(resolvePosPrinterContext).mockReturnValueOnce(new Promise((resolve) => { resolvePrinter = resolve; }));
    const request = usePosOrderQueueStore.getState().cancelOrderItems(params);
    const result = expect(request).rejects.toThrow("Session changed");
    resetSessionStores();
    resolvePrinter(printer);
    await result;

    expect(posService.cancelOrderItem).not.toHaveBeenCalled();
    expect(posService.fetchOrderQueue).not.toHaveBeenCalled();
    expect(usePosOrderQueueStore.getState()).toMatchObject({ saving: false, error: null });
  });

  it("stops the remaining batch when the account changes between items", async () => {
    const onProgress = vi.fn(() => resetSessionStores());
    await expect(usePosOrderQueueStore.getState().cancelOrderItems({ ...params, onProgress }))
      .rejects.toThrow("Session changed");

    expect(posService.cancelOrderItem).toHaveBeenCalledTimes(1);
    expect(posService.cancelOrderItem).toHaveBeenCalledWith(expect.objectContaining({ order_it_uuid: "item-1" }));
    expect(onProgress).toHaveBeenCalledOnce();
    expect(posService.fetchOrderQueue).not.toHaveBeenCalled();
  });

  it("does not print a completed cancellation under a replacement account", async () => {
    let resolveCancellation!: (value: posService.CancelOrderItemResponse) => void;
    vi.mocked(posService.cancelOrderItem).mockReturnValueOnce(new Promise((resolve) => { resolveCancellation = resolve; }));
    const request = usePosOrderQueueStore.getState().cancelOrderItems(params);
    const result = expect(request).rejects.toThrow("Session changed");
    await vi.waitFor(() => expect(posService.cancelOrderItem).toHaveBeenCalledOnce());
    resetSessionStores();
    resolveCancellation({ status: "success", message: "Cancelled", print_job: { print_job_uuid: "job-1" } });
    await result;

    expect(executeInvoicePrintJobs).not.toHaveBeenCalled();
    expect(posService.cancelOrderItem).toHaveBeenCalledOnce();
    expect(posService.fetchOrderQueue).not.toHaveBeenCalled();
  });

  it("continues committed cancellations when receipt printing fails in the same session", async () => {
    vi.mocked(posService.cancelOrderItem).mockResolvedValue({
      status: "success", message: "Cancelled", print_job: { print_job_uuid: "job-1" },
    });
    vi.mocked(executeInvoicePrintJobs).mockRejectedValue(new Error("Printer offline"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onProgress = vi.fn();
    try {
      await usePosOrderQueueStore.getState().cancelOrderItems({ ...params, onProgress });
    } finally {
      errorLog.mockRestore();
    }

    expect(posService.cancelOrderItem).toHaveBeenCalledTimes(2);
    expect(executeInvoicePrintJobs).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls).toEqual([[1, 2], [2, 2]]);
    expect(posService.fetchOrderQueue).toHaveBeenCalledOnce();
  });
});
