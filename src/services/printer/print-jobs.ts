// Pending print-job fetch/ack + kitchen/invoice print execution (P3.4 split
// of printer.ts). Depends on agent-transport.ts (dispatch to local agent) and
// config-api.ts (renderMobileEscpos) — the top of the printer/ import graph.
import { isAxiosError, isCancel } from "axios";
import { apiRequest, ServiceError, type RequestOptions } from "@/lib/api";
import { Capacitor } from "@capacitor/core";
import { createSessionGuard, registerSessionStoreReset } from "@/stores/session-store-registry";
import {
  deliveredPayload,
  failPayload,
  getPrinterDeliveryState,
  getPrinterErrorMessage,
  isPrinterJobInProgress,
  textValue
} from "@/services/printer/helpers";
import {
  dispatchPrintJob,
  getLocalAgentInfo,
  isBrowserDevicePrintJob,
  printBatchWithLocalAgent,
  printJobAgentBase,
  resolvePrinterDeviceContext,
  resolvePrinterDeviceIdentity
} from "@/services/printer/agent-transport";
import { renderMobileEscpos } from "@/services/printer/config-api";
import { isBrowserPrinterAgentId } from "@/services/printer/browser-device";
import { printMobileEscposOverTcp } from "@/services/printer/mobile-tcp";
import { isSunmiBuiltinPrinterTarget, printSunmiEscpos } from "@/services/printer/sunmi-native";
import { shouldDeferSharedPrintToOwner } from "@/services/printer/route-selection";
import type {
  AckPayload,
  AckResponse,
  AgentInfo,
  ExecuteInvoicePrintInput,
  ExecuteKitchenPrintInput,
  ExecuteReportPrintInput,
  KitchenPrintResult,
  PendingPrintItem,
  PendingPrintJobData,
  PendingPrintJobsFullResponse,
  PendingPrintJobsParams,
  PendingPrintJobsResult,
  PrintJob,
  PrintOpsBatchPayload,
  PrintProgress,
  PrinterDeliveryState,
} from "@/services/printer/types";

const printerQueues = new Map<string, Promise<void>>();
const printExecutions = new Map<string, Promise<KitchenPrintResult>>();
// A requester can observe a job in the same WebView that hosts its printer.
// Its status Promise must never reserve the physical executor waiting on it.
const printObservations = new Map<string, Promise<KitchenPrintResult>>();
const printAcknowledgements = new Map<string, Promise<void>>();
const printExecutionProgress = new Map<string, {
  latest?: PrintProgress;
  observers: Set<(progress: PrintProgress) => void>;
  settled: boolean;
}>();
const deliveryLedgerMemory = new Map<string, StoredDelivery>();
const DELIVERY_LEDGER_PREFIX = "yummy_kitchen_printer_delivery:";
const PRINT_OBSERVATION_PREFIX = "yummy_printer_observation:";
const observedPrintJobs = new Set<string>();
const REMOTE_SHARED_STATUS_POLL_INTERVAL_MS = 500;
const REMOTE_SHARED_STATUS_MAX_POLLS = 20;
const REMOTE_SHARED_STATUS_OBSERVATION_MS =
  REMOTE_SHARED_STATUS_POLL_INTERVAL_MS * REMOTE_SHARED_STATUS_MAX_POLLS;
const UNCERTAIN_DELIVERY_MESSAGE =
  "Printer delivery is uncertain. Automatic retry was stopped; use a new manual print request.";

function observePrintExecution(jobUuid: string, onProgress?: (progress: PrintProgress) => void) {
  let progress = printExecutionProgress.get(jobUuid);
  if (!progress) {
    progress = { observers: new Set(), settled: false };
    printExecutionProgress.set(jobUuid, progress);
  }
  if (onProgress) {
    if (!progress.settled) progress.observers.add(onProgress);
    if (progress.latest) onProgress(progress.latest);
  }
  const observed = progress;
  return (latest: PrintProgress) => {
    observed.latest = latest;
    for (const observer of observed.observers) observer(latest);
  };
}

interface StoredDelivery {
  deliveryState: PrinterDeliveryState;
  deliveredItemUuids?: string[];
  deliveredJobs?: number;
  errorMessage?: string;
}

function runOnPrinterQueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = printerQueues.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(task);
  const tail = current.then(() => undefined, () => undefined);
  printerQueues.set(key, tail);
  void tail.finally(() => {
    if (printerQueues.get(key) === tail) printerQueues.delete(key);
  });
  return current;
}

function printerBatchQueueKey(batch: PrintOpsBatchPayload) {
  const physicalInterface = textValue(
    batch.interface_value || batch.jobs?.[0]?.interface_value
  ).toLowerCase();
  if (physicalInterface) {
    return [
      textValue(batch.agent_id),
      textValue(batch.device_code),
      physicalInterface,
    ].join("|");
  }
  return textValue(batch.print_config_uuid) || "unknown-printer";
}

function deliveryLedgerKey(jobUuid: string, batch: PrintOpsBatchPayload) {
  const physicalJobs = (Array.isArray(batch.jobs) ? batch.jobs : [])
    .map((job) => textValue(job.job_id) || textValue(job.print_job_item_uuid) || textValue(job.meta?.print_job_item_uuid))
    .filter(Boolean)
    .join("|");
  return `${DELIVERY_LEDGER_PREFIX}${jobUuid}:${printerBatchQueueKey(batch)}:${physicalJobs}`;
}

function deliveryStorage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function printObservationKey(loginUuid: string, jobUuid: string) {
  return `${PRINT_OBSERVATION_PREFIX}${loginUuid}:${jobUuid}`;
}

function mustObservePrintJob(loginUuid: string, jobUuid: string) {
  const key = printObservationKey(loginUuid, jobUuid);
  if (observedPrintJobs.has(key)) return true;
  try {
    return deliveryStorage()?.getItem(key) === "1";
  } catch {
    return false;
  }
}

function markPrintJobForObservation(loginUuid: string, jobUuid: string) {
  const key = printObservationKey(loginUuid, jobUuid);
  observedPrintJobs.add(key);
  try {
    deliveryStorage()?.setItem(key, "1");
  } catch {
    // Keep this exact round in memory when persistent storage is blocked.
  }
}

function clearPrintJobObservation(loginUuid: string, jobUuid: string) {
  observedPrintJobs.delete(printObservationKey(loginUuid, jobUuid));
  try {
    deliveryStorage()?.removeItem(printObservationKey(loginUuid, jobUuid));
  } catch {
    // A retained marker only causes another status read, never another send.
  }
}

registerSessionStoreReset("printer-job-observation", () => {
  observedPrintJobs.clear();
});

function readStoredDelivery(key: string, batch: PrintOpsBatchPayload): StoredDelivery | null {
  try {
    const memoryValue = deliveryLedgerMemory.get(key);
    const raw = memoryValue ? null : deliveryStorage()?.getItem(key);
    const parsed: unknown = memoryValue ?? (raw ? JSON.parse(raw) : null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.deliveryState !== "printed" && record.deliveryState !== "unknown" && record.deliveryState !== "not_sent") {
      return null;
    }
    const delivery: StoredDelivery = {
      deliveryState: record.deliveryState,
      ...(typeof record.errorMessage === "string" ? { errorMessage: record.errorMessage } : {}),
    };
    const deliveredJobs = record.deliveredJobs;
    const deliveredItemUuids = record.deliveredItemUuids;
    if (
      record.deliveryState !== "printed" &&
      typeof deliveredJobs === "number" &&
      Number.isSafeInteger(deliveredJobs) &&
      deliveredJobs >= 0 &&
      deliveredJobs <= printBatchJobTotal(batch) &&
      Array.isArray(deliveredItemUuids) &&
      deliveredItemUuids.every((itemUuid): itemUuid is string =>
        typeof itemUuid === "string" && itemUuid.trim().length > 0
      )
    ) {
      const storedItemUuids = new Set(deliveredItemUuids);
      const expectedItemUuids = deliveredBatchItemUuids(batch, deliveredJobs);
      // Only replay a complete physical-job prefix. Corrupt or older entries
      // still block duplicate printing, without guessing successful items.
      if (
        (deliveredJobs === 0 || expectedItemUuids.length > 0) &&
        storedItemUuids.size === expectedItemUuids.length &&
        expectedItemUuids.every((itemUuid) => storedItemUuids.has(itemUuid))
      ) {
        delivery.deliveredJobs = deliveredJobs;
        delivery.deliveredItemUuids = expectedItemUuids;
      }
    }
    deliveryLedgerMemory.set(key, delivery);
    return delivery;
  } catch {
    return null;
  }
}

function storeDelivery(key: string, delivery: StoredDelivery, requireDurable = false) {
  const serialized = JSON.stringify(delivery);
  try {
    const storage = deliveryStorage();
    if (requireDurable && !storage) throw new Error("Printer delivery storage is unavailable");
    storage?.setItem(key, serialized);
    if (requireDurable && storage?.getItem(key) !== serialized) {
      throw new Error("Printer delivery storage could not be verified");
    }
  } catch {
    if (requireDurable) {
      throw Object.assign(new ServiceError(
        "Cannot safely save printer delivery state. No print data was sent.",
        503,
      ), { delivery_state: "not_sent" as const });
    }
    // Memory still protects duplicate requests in the current app session.
  }
  deliveryLedgerMemory.set(key, delivery);
}

function reserveNativeDelivery(key: string) {
  // Native TCP has no Agent journal. Save uncertainty before sending so a
  // killed/reloaded WebView cannot replay bytes that may already be on paper.
  storeDelivery(key, {
    deliveryState: "unknown",
    deliveredJobs: 0,
    deliveredItemUuids: [],
    errorMessage: "Printer delivery was interrupted. Use a new manual print request.",
  }, true);
}

function clearStoredDelivery(key: string) {
  deliveryLedgerMemory.delete(key);
  try {
    deliveryStorage()?.removeItem(key);
  } catch {
    // The committed backend ACK is authoritative even if local cleanup fails.
  }
}

export async function getPendingPrintJobs(
  params: PendingPrintJobsParams,
  options?: Pick<RequestOptions, "timeout" | "signal">,
): Promise<PendingPrintJobsResult> {
  const result = await apiRequest<PendingPrintJobsFullResponse>("get", "/api/v1/printer/jobs/pending", {
    ...options,
    params: {
      print_job_uuid: params.print_job_uuid,
      login_uuid_fk: params.login_uuid_fk,
      device_code: params.device_code,
      agent_id: params.agent_id,
      print_mode: params.print_mode,
      ...(params.relay_device_code
        ? { relay_device_code: params.relay_device_code }
        : {}),
      ...(params.agent_ready === true ? { agent_ready: true } : {}),
      ...(params.refs_only === true ? { refs_only: true } : {}),
      ...(params.status_only === true ? { status_only: true } : {}),
    }
  });
  const hasBatchPayloads = Array.isArray(result.print_batch_payloads);
  return {
    jobs: result.data ?? [],
    batchPayloads: hasBatchPayloads ? result.print_batch_payloads ?? [] : [],
    hasBatchPayloads,
    ackSuccess: result.ack_success_payload ?? null,
    ackFailed: result.ack_failed_payload ?? null,
    printSummary: result.print_summary ?? {},
    pendingJobRefs: result.pending_job_refs ?? [],
  };
}
export const ackPrintJob = (payload: AckPayload) =>
  apiRequest<AckResponse>("post", "/api/v1/printer/jobs/ack", {
    data: payload
  });

function ackPayloadWithLogin(payload: AckPayload, loginUuid: string): AckPayload {
  return { ...payload, login_uuid_fk: payload.login_uuid_fk ?? loginUuid };
}

function reportKitchenProgress(
  input: ExecuteKitchenPrintInput,
  total: number,
  successCount: number,
  failedCount: number,
  skippedCount: number
) {
  input.onProgress?.({
    total,
    completed: successCount + failedCount + skippedCount,
    successCount,
    failedCount,
    phase: "printing"
  });
}

function kitchenCutMode(input: ExecuteKitchenPrintInput, pending: PendingPrintJobData[]) {
  return textValue(input.print_job?.cut_mode) || textValue(pending.find((job) => textValue(job.cut_mode))?.cut_mode) || "per_ticket";
}

function normalizedKitchenJobCutMode(job: PrintJob, fallback: string) {
  const mode = textValue(job.cut_mode).trim().toLowerCase();
  return mode === "none" || mode === "end" || mode === "per_ticket" ? mode : fallback;
}

function groupKitchenBatchItems(items: PendingPrintItem[], fallbackCutMode: string) {
  const groups = new Map<string, { cutMode: string; items: PendingPrintItem[] }>();

  for (const item of items) {
    if (!item.job) continue;
    const cutMode = normalizedKitchenJobCutMode(item.job, fallbackCutMode);
    const printerKey =
      textValue(item.job.print_config_uuid) ||
      [
        textValue(item.job.interface_value),
        textValue(item.job.printer_name),
      ].join("|");
    const key = [printJobAgentBase(item.job), printerKey, cutMode].join("|");
    const group = groups.get(key) ?? { cutMode, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }

  return Array.from(groups.values());
}

async function printKitchenMobileBatch(
  batch: PrintOpsBatchPayload,
  onTicketDelivered?: (completed: number, total: number) => void,
  printJobUuid?: string,
  isCurrentSession: () => boolean = () => true,
) {
  const mobileEscpos = batch.mobile_escpos ?? null;

  const batchEscposBase64 = textValue(mobileEscpos?.escpos_base64);

  const batchInterfaceValue =
    textValue(mobileEscpos?.interface_value) ||
    textValue(batch.interface_value) ||
    textValue(batch.jobs?.[0]?.interface_value);

  if (isSunmiBuiltinPrinterTarget(batch) || isSunmiBuiltinPrinterTarget(batch.jobs?.[0])) {
    if (!isCurrentSession()) throw Object.assign(new ServiceError("Printer session changed before SUNMI dispatch", 409), { delivery_state: "not_sent" });
    if (!printJobUuid) throw Object.assign(new ServiceError("SUNMI batch is missing its durable print-job identity", 400), { delivery_state: "not_sent" });
    const first = batch.jobs?.[0];
    const target = {
      agent_id: batch.agent_id ?? first?.agent_id,
      device_code: batch.device_code ?? first?.device_code,
      print_mode: batch.print_mode ?? first?.print_mode,
      interface_value: batchInterfaceValue,
    };
    const config = textValue(batch.print_config_uuid ?? first?.print_config_uuid);
    if (!config) throw Object.assign(new ServiceError("SUNMI batch printer identity missing", 400), { delivery_state: "not_sent" });
    if (!batchEscposBase64) throw Object.assign(new ServiceError("SUNMI requires a server-prepared SDK batch; no alternative print was sent", 400), { delivery_state: "not_sent" });
    if (batch.jobs.some((job) =>
      (job.agent_id && job.agent_id !== target.agent_id) ||
      (job.device_code && job.device_code !== target.device_code) ||
      (job.print_mode && job.print_mode !== target.print_mode) ||
      (job.interface_value && job.interface_value !== target.interface_value) ||
      (job.print_config_uuid && job.print_config_uuid !== config)
    )) throw Object.assign(new ServiceError("SUNMI batch contains different physical destinations", 409), { delivery_state: "not_sent" });
    // One canonical server batch owns one native journal entry. Missing raw
    // bytes must not turn the same receipt into differently keyed item jobs.
    await printSunmiEscpos({
      target,
      escposBase64: batchEscposBase64,
      jobId: `batch:${printJobUuid}:${config}`,
    });
    onTicketDelivered?.(printBatchJobTotal(batch), printBatchJobTotal(batch));
    return;
  }

  if (batchEscposBase64) {
    if (!batchInterfaceValue) {
      throw new ServiceError("Mobile printer interface_value missing", 400);
    }

    await printMobileEscposOverTcp({
      interface_value: batchInterfaceValue,
      escpos_base64: batchEscposBase64,
      on_ticket_delivered: onTicketDelivered,
    });

    return;

  }

  if (!batch.jobs?.length) {
    throw new ServiceError(
      batch.mobile_error || "Mobile ESC/POS payload missing",
      500
    );
  }

  for (const [jobIndex, job] of batch.jobs.entries()) {
    const jobInterfaceValue =
      textValue(job.interface_value) ||
      batchInterfaceValue;

    if (!jobInterfaceValue) {
      throw new ServiceError("Mobile printer interface_value missing", 400);
    }

    const escposBase64 = await renderMobileEscpos(job);

    await printMobileEscposOverTcp({
      interface_value: jobInterfaceValue,
      escpos_base64: escposBase64,
      on_ticket_delivered: () =>
        onTicketDelivered?.(jobIndex + 1, batch.jobs.length),
    });

  }
}

async function runLegacyPrintAttempt(
  jobUuid: string,
  items: PendingPrintItem[],
  cutMode: string,
  send: () => Promise<void>,
) {
  const firstJob = items[0]?.job;
  const batch: PrintOpsBatchPayload = {
    cut_mode: cutMode,
    agent_id: firstJob?.agent_id,
    device_code: firstJob?.device_code,
    interface_value: firstJob?.interface_value,
    jobs: items.flatMap((item) => item.job ? [{
      ...item.job,
      print_job_item_uuid: item.print_job_item_uuid,
    }] : []),
    print_job_item_uuids: items.map((item) => item.print_job_item_uuid),
  };
  const key = deliveryLedgerKey(jobUuid, batch);
  const stored = readStoredDelivery(key, batch);
  if (stored?.deliveryState === "printed") return key;
  if (stored) {
    throw Object.assign(new Error(stored.errorMessage || "Use a new manual print request."), {
      delivery_state: stored.deliveryState,
      completed_jobs: stored.deliveredJobs ?? 0,
    });
  }
  try {
    if (Capacitor.isNativePlatform() && firstJob && isBrowserDevicePrintJob(firstJob)) {
      reserveNativeDelivery(key);
    }
    await send();
    storeDelivery(key, { deliveryState: "printed" });
    return key;
  } catch (error) {
    if (isPrinterJobInProgress(error)) throw error;
    storeDelivery(key, {
      deliveryState: getPrinterDeliveryState(error),
      errorMessage: getPrinterErrorMessage(error),
    });
    throw error;
  }
}

function isMobilePrintBatch(batch: PrintOpsBatchPayload) {
  // Even on an unsupported client, a built-in destination must fail closed in
  // its own transport rather than being relayed to an unrelated desktop queue.
  if (isSunmiBuiltinPrinterTarget(batch) || isSunmiBuiltinPrinterTarget(batch.jobs?.[0])) return true;
  if (!Capacitor.isNativePlatform()) {
    return false;
  }

  const printClient = textValue(batch.print_client).toLowerCase();
  const printMode = textValue(batch.print_mode).toLowerCase();
  const interfaceValue = textValue(
    batch.mobile_escpos?.interface_value ||
    batch.interface_value ||
    batch.jobs?.[0]?.interface_value
  ).toLowerCase();

  return (
    printClient === "mobile_wifi" ||
    printMode === "mobile_wifi" ||
    interfaceValue.startsWith("tcp://") ||
    Boolean(textValue(batch.mobile_escpos?.escpos_base64))
  );
}

function printBatchJobTotal(batch: PrintOpsBatchPayload) {
  const jobsTotal = Array.isArray(batch.jobs) ? batch.jobs.length : 0;
  const declaredTotal = Number(batch.job_total || 0);

  return jobsTotal || declaredTotal || 0;
}

interface BatchPrintOutcome {
  acknowledge: boolean;
  deliveryState: PrinterDeliveryState;
  deliveredItemUuids?: string[];
  deliveredJobs?: number;
  errorMessage?: string;
  itemUuids: string[];
  ledgerKey: string;
  printConfigUuid: string;
  success: boolean;
}

function batchPrintJobItemUuids(batch: PrintOpsBatchPayload) {
  const itemUuids = [
    ...(Array.isArray(batch.print_job_item_uuids)
      ? batch.print_job_item_uuids
      : []),
    ...(Array.isArray(batch.jobs)
      ? batch.jobs.flatMap((job) => {
        const groupedItemUuids = Array.isArray(job.meta?.print_job_item_uuids)
          ? job.meta.print_job_item_uuids.map(textValue)
          : [];

        return [
          ...groupedItemUuids,
          textValue(job.print_job_item_uuid),
          textValue(job.meta?.print_job_item_uuid),
        ];
      })
      : []),
  ].filter(Boolean);

  return [...new Set(itemUuids)];
}

function printJobItemUuidsForPhysicalJob(
  batch: PrintOpsBatchPayload,
  job: PrintJob,
  index: number,
) {
  const groupedItemUuids = Array.isArray(job.meta?.print_job_item_uuids)
    ? job.meta.print_job_item_uuids.map(textValue)
    : [];
  const jobItemUuids = [
    ...groupedItemUuids,
    textValue(job.print_job_item_uuid),
    textValue(job.meta?.print_job_item_uuid),
  ].filter(Boolean);

  if (jobItemUuids.length) return [...new Set(jobItemUuids)];

  const indexedItemUuid = textValue(batch.print_job_item_uuids?.[index]);
  return indexedItemUuid ? [indexedItemUuid] : [];
}

function deliveredBatchItemUuids(
  batch: PrintOpsBatchPayload,
  completedJobs: number,
) {
  const safeCompleted = Math.max(0, Math.floor(completedJobs));
  const jobs = Array.isArray(batch.jobs) ? batch.jobs : [];

  if (jobs.length) {
    return [
      ...new Set(
        jobs
          .slice(0, safeCompleted)
          .flatMap((job, index) =>
            printJobItemUuidsForPhysicalJob(batch, job, index)
          ),
      ),
    ];
  }

  return [
    ...new Set(
      (batch.print_job_item_uuids ?? [])
        .slice(0, safeCompleted)
        .map(textValue)
        .filter(Boolean),
    ),
  ];
}

function completedBatchJobs(error: unknown, fallback = 0) {
  if (!error || typeof error !== "object") return Math.max(0, fallback);
  const record = error as {
    completed_jobs?: unknown;
    response?: { data?: { completed?: unknown } };
  };
  const explicit = Number(
    record.completed_jobs ?? record.response?.data?.completed ?? 0,
  );
  return Math.max(
    0,
    Math.floor(Number.isFinite(explicit) ? explicit : fallback),
    Math.floor(Math.max(0, fallback)),
  );
}

function batchAckPayload({
  failedPayload,
  outcomes,
  successPayload,
}: {
  failedPayload: AckPayload | null;
  outcomes: BatchPrintOutcome[];
  successPayload: AckPayload | null;
}) {
  const basePayload = successPayload ?? failedPayload;
  if (!basePayload) return null;

  // ถ้า Agent หลุดหลังเริ่มส่ง เราจะยังไม่ ACK เพื่อให้รอบ poll ถัดไปถาม Agent
  // ด้วย job_id เดิม ซึ่ง Agent ตอบ replay ได้โดยไม่พิมพ์ซ้ำ
  const acknowledgedOutcomes = outcomes.filter((outcome) => outcome.acknowledge);
  if (!acknowledgedOutcomes.length) return null;

  const unmappedOutcome = acknowledgedOutcomes.find((outcome) => !outcome.itemUuids.length);
  if (unmappedOutcome) {
    // A legacy global ACK includes every required printer. It cannot describe
    // only the batches that finished while another executor is still active.
    if (outcomes.some((outcome) => !outcome.acknowledge)) return null;
    // Older backends did not expose queue-item IDs on each physical-printer
    // batch. Preserve the former all-or-nothing ACK for that response because
    // guessing an item/printer relationship could confirm the wrong order.
    const failedOutcome = acknowledgedOutcomes.find((outcome) => !outcome.success);
    if (failedOutcome) {
      return failedPayload
        ? failPayload(
          failedPayload,
          failedOutcome.errorMessage || "Printer batch failed",
        )
        : null;
    }
    // Every physical batch succeeded, so the legacy item-only ACK can safely
    // state that delivery was printed. Backend expands it across the required
    // printer snapshot only in this all-success compatibility path.
    return successPayload ? deliveredPayload(successPayload) : null;
  }

  const successByItem = new Map(
    (successPayload?.results ?? []).map((result) => [
      result.print_job_item_uuid,
      result,
    ]),
  );
  const failedByItem = new Map(
    (failedPayload?.results ?? []).map((result) => [
      result.print_job_item_uuid,
      result,
    ]),
  );
  const outcomesByItem = new Map<string, BatchPrintOutcome[]>();
  for (const outcome of acknowledgedOutcomes) {
    for (const itemUuid of outcome.itemUuids) {
      const delivered = outcome.deliveredItemUuids?.includes(itemUuid) === true;
      const itemOutcome = delivered
        ? {
            ...outcome,
            deliveryState: "printed" as const,
            success: true,
          }
        : outcome;
      outcomesByItem.set(itemUuid, [
        ...(outcomesByItem.get(itemUuid) ?? []),
        itemOutcome,
      ]);
    }
  }

  const itemUuids = [
    ...new Set([
      ...successByItem.keys(),
      ...failedByItem.keys(),
      ...outcomesByItem.keys(),
    ]),
  ];
  const results: AckPayload["results"] = [];

  for (const itemUuid of itemUuids) {
    const itemOutcomes = outcomesByItem.get(itemUuid) ?? [];
    const successTemplate = successByItem.get(itemUuid);
    const failedTemplate = failedByItem.get(itemUuid);

    if (itemOutcomes.length) {
      // One order item may be mapped to several physical printers. Report each
      // printer independently so backend can gate the item on the full set.
      for (const outcome of itemOutcomes) {
        if (!outcome.success) {
          results.push({
            ...failedTemplate,
            print_job_item_uuid: itemUuid,
            status: "failed",
            reason:
              outcome.errorMessage ||
              failedTemplate?.reason ||
              "Printer batch failed",
            ...(outcome.printConfigUuid
              ? { print_config_uuid: outcome.printConfigUuid }
              : {}),
            delivery_state: outcome.deliveryState,
          });
          continue;
        }
        results.push({
          ...successTemplate,
          print_job_item_uuid: itemUuid,
          status: "success",
          ...(outcome.printConfigUuid
            ? { print_config_uuid: outcome.printConfigUuid }
            : {}),
          delivery_state: "printed",
        });
      }
      continue;
    }

    const skippedTemplate =
      successTemplate?.status === "skipped"
        ? successTemplate
        : failedTemplate?.status === "skipped"
          ? failedTemplate
          : null;
    if (skippedTemplate) {
      results.push(skippedTemplate);
      continue;
    }

    // Items rejected before printing exist only in the failed template. ACK
    // them together with the physical batch results so the job cannot remain
    // indefinitely pending.
    if (!successTemplate && failedTemplate) results.push(failedTemplate);
  }

  return results.length ? { ...basePayload, results } : null;
}

function pendingFailedBeforePrintTotal(result: PendingPrintJobsResult) {
  // นับเฉพาะที่ backend แจ้งชัดใน print_summary เท่านั้น — ตรวจจาก API จริงแล้ว ack_failed_payload
  // เป็น "template" ให้ client กรอกใช้ตอนพิมพ์พลาด (แถว results เป็น status: "failed" เสมอ)
  // ถ้าเอามานับ งานที่สำเร็จปกติจะถูกตีเป็นล้มเหลวปลอม "1/1"
  const summaryTotal = Number(result.printSummary.failed_before_print_total ?? 0);
  return Number.isFinite(summaryTotal) && summaryTotal > 0 ? summaryTotal : 0;
}

function pendingFailedBeforePrintReason(result: PendingPrintJobsResult) {
  const printableItems = new Set(result.ackSuccess?.results.map((item) => item.print_job_item_uuid));
  return result.ackFailed?.results?.find((item) =>
    item.status === "failed" && !printableItems.has(item.print_job_item_uuid)
  )?.reason || result.ackFailed?.results?.find((item) => item.status === "failed")?.reason || undefined;
}

function pendingUncertainItemTotal(result: PendingPrintJobsResult) {
  const total = Number(result.printSummary.uncertain_item_total ?? 0);
  if (Number.isFinite(total) && total > 0) return total;
  return result.printSummary.has_uncertain_delivery === true ? 1 : 0;
}

function pendingUncertainTicketTotal(result: PendingPrintJobsResult) {
  const reconciliation = result.printSummary.reconciliation;
  if (reconciliation && typeof reconciliation === "object" && "print_jobs_uncertain" in reconciliation) {
    const total = reconciliation.print_jobs_uncertain;
    if (typeof total === "number" && Number.isSafeInteger(total) && total > 0) return total;
  }
  return pendingUncertainItemTotal(result);
}

function waitForRemoteSharedStatusPoll(delayMs: number) {
  return new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, delayMs);
  });
}

function requestedPrintJobResult(
  result: PendingPrintJobsResult,
): KitchenPrintResult | null {
  const requestedStatus = textValue(
    result.printSummary.requested_job_status,
  ).toLowerCase();
  const requestedTotal = Math.max(
    0,
    Number(result.printSummary.requested_job_total ?? 0),
  );
  const requestedSuccessTotal = Math.max(
    0,
    Number(result.printSummary.requested_job_success_total ?? 0),
  );
  const requestedFailedTotal = Math.max(
    0,
    Number(result.printSummary.requested_job_failed_total ?? 0),
  );

  if (isClearedPrintJob(result)) {
    const skippedTotal = Math.max(0, Number(result.printSummary.requested_job_skipped_total ?? 0));
    const failedCount = Math.max(1, requestedFailedTotal + skippedTotal, requestedTotal - requestedSuccessTotal);
    return {
      successCount: requestedSuccessTotal,
      failedCount,
      total: Math.max(requestedTotal, requestedSuccessTotal + failedCount),
      errorMessage: "Print job was cleared. Use a new manual print request.",
    };
  }

  if (requestedStatus === "success") {
    const successCount = Math.max(1, requestedSuccessTotal, requestedTotal);
    return {
      successCount,
      failedCount: 0,
      total: successCount,
    };
  }

  const terminalPartialFailure =
    requestedStatus === "partial" &&
    requestedTotal > 0 &&
    requestedSuccessTotal + requestedFailedTotal >= requestedTotal;
  if (requestedStatus === "failed" || terminalPartialFailure) {
    const failedCount = Math.max(
      1,
      requestedFailedTotal,
      requestedTotal - requestedSuccessTotal,
    );
    return {
      successCount: requestedSuccessTotal,
      failedCount,
      total: Math.max(requestedTotal, requestedSuccessTotal + failedCount),
    };
  }

  return null;
}

function isClearedPrintJob(result: PendingPrintJobsResult) {
  return textValue(result.printSummary.requested_job_status).toLowerCase() === "skipped" ||
    result.printSummary.print_queue_cleared === true ||
    result.printSummary.manual_reprint_required === true;
}

async function waitForRemoteSharedPrintCompletion({
  input,
  jobUuid,
  loginUuid,
  initialResult,
  observingActivePrint = false,
}: {
  input: ExecuteKitchenPrintInput;
  jobUuid: string;
  loginUuid: string;
  initialResult?: KitchenPrintResult;
  observingActivePrint?: boolean;
}): Promise<KitchenPrintResult> {
  let latestPendingResult: KitchenPrintResult = {
    successCount: 0,
    failedCount: 0,
    total: 0,
    ...initialResult,
    pending: true,
  };
  input.onProgress?.({
    total: initialResult?.total ?? 0,
    completed: (initialResult?.successCount ?? 0) + (initialResult?.failedCount ?? 0),
    successCount: initialResult?.successCount ?? 0,
    failedCount: initialResult?.failedCount ?? 0,
    phase: initialResult ? "printing" : "fetching",
  });

  // Resolve the requester itself. The pending query stored on a remote Shared
  // job intentionally points at the owner, so reusing it here could expose the
  // owner's payload to the requester. This loop only observes the stable job
  // summary; the owner remains the sole consumer that fetches, prints and ACKs.
  const knownDeviceCode = observingActivePrint
    ? textValue(input.pending_query?.device_code || input.device_code)
    : "";
  let requesterIdentity:
    | { ok: true; agent: Pick<AgentInfo, "agent_id" | "device_code"> }
    | { ok: false; error: string };
  try {
    requesterIdentity = knownDeviceCode
      ? { ok: true as const, agent: {
        device_code: knownDeviceCode,
        agent_id: textValue(input.pending_query?.agent_id || input.agent_id),
      } }
      : await resolvePrinterDeviceIdentity();
  } catch (error) {
    if (observingActivePrint) return latestPendingResult;
    throw error;
  }
  if (!requesterIdentity.ok) {
    if (observingActivePrint) return latestPendingResult;
    throw new ServiceError(requesterIdentity.error, 503);
  }

  const requester = requesterIdentity.agent;
  // A poll count alone lets slow status reads extend this dialog for minutes.
  // Cancel only the observation GET; the owner's durable job keeps running.
  const observationDeadline = Date.now() + REMOTE_SHARED_STATUS_OBSERVATION_MS;
  const observationController = new AbortController();
  let endObservation!: () => void;
  const observationEnded = new Promise<null>((resolve) => {
    endObservation = () => {
      resolve(null);
      observationController.abort();
    };
  });
  const observationTimer = globalThis.setTimeout(
    endObservation,
    REMOTE_SHARED_STATUS_OBSERVATION_MS,
  );
  try {
    for (
      let pollIndex = 0;
      pollIndex < REMOTE_SHARED_STATUS_MAX_POLLS;
      pollIndex += 1
    ) {
      const remainingMs = observationDeadline - Date.now();
      if (remainingMs <= 0) return latestPendingResult;

      // An adapter may ignore timeout/abort. Race every GET against the same
      // total budget so its late response cannot hold or complete this observer.
      const pendingResult = await Promise.race([
        getPendingPrintJobs({
          print_job_uuid: jobUuid,
          login_uuid_fk: loginUuid,
          device_code: textValue(requester.device_code),
          agent_id: textValue(requester.agent_id),
          // Observe committed delivery without running the owner's queue repair,
          // routing or rendering again after the paper has already printed.
          status_only: true,
        }, {
          timeout: remainingMs,
          signal: observationController.signal,
        }),
        observationEnded,
      ]);
      if (!pendingResult || Date.now() >= observationDeadline) {
        endObservation();
        return latestPendingResult;
      }
      const terminalResult = requestedPrintJobResult(pendingResult);
      if (terminalResult) {
        clearPrintJobObservation(loginUuid, jobUuid);
        input.onProgress?.({
          total: terminalResult.total,
          completed: terminalResult.total,
          successCount: terminalResult.successCount,
          failedCount: terminalResult.failedCount,
          phase: "done",
        });
        return terminalResult;
      }

      if (pendingResult.printSummary.requested_job_found === false) {
        throw new ServiceError("Shared print job was not found", 404);
      }

      const total = Math.max(
        1,
        latestPendingResult.total,
        Number(pendingResult.printSummary.requested_job_total ?? 0),
      );
      const successCount = Math.max(
        0,
        latestPendingResult.successCount,
        Number(pendingResult.printSummary.requested_job_success_total ?? 0),
      );
      const failedCount = Math.max(
        0,
        latestPendingResult.failedCount,
        Number(pendingResult.printSummary.requested_job_failed_total ?? 0),
      );
      latestPendingResult = { ...latestPendingResult, successCount, failedCount, total, pending: true };
      input.onProgress?.({
        total,
        completed: Math.min(total, successCount + failedCount),
        successCount,
        failedCount,
        phase: "printing",
      });

      if (pollIndex === REMOTE_SHARED_STATUS_MAX_POLLS - 1) break;
      const pollDelayMs = Math.min(
        REMOTE_SHARED_STATUS_POLL_INTERVAL_MS,
        observationDeadline - Date.now(),
      );
      if (pollDelayMs <= 0) break;
      await waitForRemoteSharedStatusPoll(pollDelayMs);
    }

    return latestPendingResult;
  } catch (error) {
    const originalError = error instanceof ServiceError ? error.originalError : error;
    const observationAborted = observationController.signal.aborted && isCancel(originalError);
    const observationTimedOut =
      isAxiosError(originalError) && originalError.code === "ECONNABORTED" && Date.now() >= observationDeadline;
    // Only stop observing the owner's durable job. Never dispatch or ACK from
    // this requester when the result is still unknown, including a stalled GET.
    if (observingActivePrint || observationAborted || observationTimedOut) return latestPendingResult;
    throw error;
  } finally {
    globalThis.clearTimeout(observationTimer);
  }
}

async function printKitchenBatchJob(
  batch: PrintOpsBatchPayload,
  localAgent: AgentInfo,
  onProgress?: (completed: number, total: number) => void,
) {
  if (!batch.jobs.length) return;
  await printBatchWithLocalAgent(
    batch.jobs,
    localAgent,
    textValue(batch.cut_mode) || "per_ticket",
    onProgress,
  );
}

async function executePrintJobs(
  input: ExecuteKitchenPrintInput,
  options: {
    ack: boolean;
    idempotent?: boolean;
    kitchenSemantics?: boolean;
    requireCompletionConfirmation?: boolean;
    backgroundAcknowledgement?: boolean;
  },
): Promise<KitchenPrintResult> {
  const isCurrentSession = createSessionGuard();
  const jobUuid = input.pending_query?.print_job_uuid ?? input.print_job?.print_job_uuid;
  const loginUuid = input.pending_query?.login_uuid_fk ?? input.login_uuid_fk;

  if (!jobUuid || !loginUuid) {
    return {
      successCount: 0,
      failedCount: 0,
      total: 0,
    };
  }

  if (mustObservePrintJob(loginUuid, jobUuid)) {
    return waitForRemoteSharedPrintCompletion({ input, jobUuid, loginUuid, observingActivePrint: true });
  }

  if (shouldDeferSharedPrintToOwner({
    pendingRemoteShared: input.pending_query?.remote_shared_print,
    queuedRemoteShared: input.print_job?.remote_shared_print,
  })) {
    return waitForRemoteSharedPrintCompletion({ input, jobUuid, loginUuid });
  }

  input.onProgress?.({
    total: 0,
    completed: 0,
    successCount: 0,
    failedCount: 0,
    phase: "fetching",
  });

  const pendingParams =
    input.pending_query?.device_code &&
      input.pending_query.print_job_uuid &&
      input.pending_query.login_uuid_fk
      ? input.pending_query
      : {
        print_job_uuid: jobUuid,
        login_uuid_fk: loginUuid,
        ...(await resolvePrinterDeviceContext({
          login_uuid_fk: loginUuid,
          device_code: input.pending_query?.device_code ?? input.device_code,
          agent_id: input.pending_query?.agent_id ?? input.agent_id,
          print_mode: input.pending_query?.print_mode ?? input.print_mode,
        })),
      };

  let localAgentPromise: Promise<AgentInfo> | null = null;
  const sharedLocalAgent = () => {
    // All physical batches on this client share one fresh identity read.
    localAgentPromise ??= getLocalAgentInfo().catch((error: unknown) => {
      if (error && typeof error === "object") {
        (error as { delivery_state?: string }).delivery_state = "not_sent";
        throw error;
      }
      const wrapped = new ServiceError(getPrinterErrorMessage(error), 503);
      (wrapped as ServiceError & { delivery_state?: string }).delivery_state = "not_sent";
      throw wrapped;
    });
    return localAgentPromise;
  };
  if (!options.kitchenSemantics && !Capacitor.isNativePlatform() && textValue(pendingParams.agent_id) &&
      !isBrowserPrinterAgentId(pendingParams.agent_id) && !isSunmiBuiltinPrinterTarget(pendingParams)) {
    // Backend preparation and local identity are independent reads. Start both
    // together; the captured identity must still pass the exact-target checks
    // before any print POST. A response with no local work need not await it.
    void sharedLocalAgent().catch(() => undefined);
  }

  const pendingResult = await getPendingPrintJobs(pendingParams);
  if (!isCurrentSession()) return { successCount: 0, failedCount: 0, total: 0, pending: true };

  // Cancellation wins over a stale cached payload. A cleared queue UUID must
  // never reach the transport or receive an ACK that could revive it.
  if (isClearedPrintJob(pendingResult)) {
    const cleared = requestedPrintJobResult(pendingResult);
    if (cleared) {
      clearPrintJobObservation(loginUuid, jobUuid);
      input.onProgress?.({
        ...cleared,
        completed: cleared.total,
        phase: "done",
      });
      return cleared;
    }
  }

  const pending = pendingResult.jobs;
  const batchPayloads = pendingResult.batchPayloads;
  const globalAckSuccess = pendingResult.ackSuccess;
  const globalAckFailed = pendingResult.ackFailed;
  const hasDeferredRemoteDelivery = options.kitchenSemantics === true &&
    pendingResult.printSummary.has_deferred_remote_delivery === true;

  if (pendingResult.hasBatchPayloads && batchPayloads.length === 0) {
    const uncertainTotal = pendingUncertainTicketTotal(pendingResult);
    if (uncertainTotal > 0) {
      input.onProgress?.({
        total: uncertainTotal,
        completed: 0,
        successCount: 0,
        failedCount: 0,
        phase: "done",
      });
      return {
        successCount: 0,
        failedCount: uncertainTotal,
        total: uncertainTotal,
        errorMessage: UNCERTAIN_DELIVERY_MESSAGE,
      };
    }

    if (hasDeferredRemoteDelivery) {
      // This executor has no physical payload left. Other assigned printers
      // keep their durable work; their unobserved counts are not local success.
      input.onProgress?.({
        total: 0,
        completed: 0,
        successCount: 0,
        failedCount: 0,
        phase: "done",
      });
      return { successCount: 0, failedCount: 0, total: 0, pending: true };
    }

    // งานครัว: backend/agent จัดการคิวพิมพ์และยืนยันสถานะออเดอร์เองทั้งหมด
    // เมนูที่ไม่มี config เครื่องพิมพ์ backend รายงานเป็น failed_before_print แต่ยังยืนยันออเดอร์ให้ตามปกติ
    // จึงไม่ใช่ความล้มเหลวฝั่ง client ส่วนเอกสารยังต้องแจ้ง cashier ว่าพิมพ์ไม่ออก
    const failedBeforePrintTotal = pendingFailedBeforePrintTotal(pendingResult);
    const failedCount = options.kitchenSemantics
      ? 0
      : failedBeforePrintTotal;
    if (failedBeforePrintTotal > 0) {
      // Document jobs with no printable route still have a durable queue item.
      // Close that item with the backend-provided failure ACK so repeated
      // invoice/payment/QR attempts cannot leave pending jobs behind. Kitchen
      // keeps its existing backend-owned confirmation semantics unchanged.
      if (!options.kitchenSemantics && options.ack && globalAckFailed) {
        try {
          await ackPrintJob(ackPayloadWithLogin(globalAckFailed, loginUuid));
        } catch (error) {
          console.error("[printer] failed-before-print ACK failed", error);
        }
      }

      input.onProgress?.({
        total: failedCount,
        completed: failedCount,
        successCount: 0,
        failedCount,
        phase: "done",
      });

      return {
        successCount: 0,
        failedCount,
        total: failedCount,
        ...(failedCount > 0
          ? { errorMessage: pendingFailedBeforePrintReason(pendingResult) }
          : {}),
      };
    }

    // Another shared-owner browser may win the socket race and ACK this exact
    // job before the requester fetches it. Empty pending payloads then mean
    // "already printed", not "failed". The stable print_job_uuid keeps this
    // result tied to the current print round.
    const requestedResult = requestedPrintJobResult(pendingResult);
    if (requestedResult) {
      clearPrintJobObservation(loginUuid, jobUuid);
      input.onProgress?.({
        total: requestedResult.total,
        completed: requestedResult.total,
        successCount: requestedResult.successCount,
        failedCount: requestedResult.failedCount,
        phase: "done",
      });
      return requestedResult;
    }

    const requestedStatus = textValue(
      pendingResult.printSummary.requested_job_status,
    ).toLowerCase();
    if (requestedStatus === "pending" || requestedStatus === "partial") {
      const requestedTotal = Math.max(
        0,
        Number(pendingResult.printSummary.requested_job_total ?? 0),
      );
      const requestedSuccessTotal = Math.max(
        0,
        Number(pendingResult.printSummary.requested_job_success_total ?? 0),
      );
      const requestedFailedTotal = Math.max(
        0,
        Number(pendingResult.printSummary.requested_job_failed_total ?? 0),
      );
      const total = Math.max(1, requestedTotal);
      input.onProgress?.({
        total,
        completed: requestedSuccessTotal + requestedFailedTotal,
        successCount: requestedSuccessTotal,
        failedCount: requestedFailedTotal,
        phase: "done",
      });
      return {
        successCount: requestedSuccessTotal,
        failedCount: requestedFailedTotal,
        total,
        pending: true,
      };
    }

    input.onProgress?.({
      total: 0,
      completed: 0,
      successCount: 0,
      failedCount: 0,
      phase: "done",
    });

    return {
      successCount: 0,
      failedCount: 0,
      total: 0,
    };
  }

  if (batchPayloads.length > 0) {
    const total = batchPayloads.reduce(
      (sum, batch) => sum + printBatchJobTotal(batch),
      0
    );
    const outcomes: BatchPrintOutcome[] = [];
    let successCount = 0;
    let failedCount = 0;
    const deliveredByBatch = batchPayloads.map(() => 0);
    let reportedDeliveredTotal = 0;
    let reportedFailedCount = 0;
    // Mixed kitchen jobs can assign LAN and Internet printers to different
    // executors. Finishing this device's batches cannot complete the whole job.
    let hasPendingDelivery = hasDeferredRemoteDelivery;
    const canConfirmDelivery = !hasPendingDelivery &&
      pendingFailedBeforePrintTotal(pendingResult) === 0 &&
      pendingUncertainTicketTotal(pendingResult) === 0 &&
      batchPayloads.every(isMobilePrintBatch);
    let lastErrorMessage: string | undefined;

    input.onProgress?.({
      total,
      completed: 0,
      successCount: 0,
      failedCount: 0,
      phase: "printing",
    });

    const batchOutcomes = await Promise.all(
      batchPayloads.map((batch, batchIndex) => {
        const ledgerKey = deliveryLedgerKey(jobUuid, batch);
        const stored = options.idempotent ? readStoredDelivery(ledgerKey, batch) : null;
        const mobileBatch = isMobilePrintBatch(batch);
        const printConfigUuid = textValue(
          batch.print_config_uuid || batch.jobs?.[0]?.print_config_uuid
        );
        const reportDeliveredTickets = (completed: number) => {
          const batchTotal = printBatchJobTotal(batch);
          deliveredByBatch[batchIndex] = Math.min(
            batchTotal,
            Math.max(deliveredByBatch[batchIndex], completed),
          );
          const deliveredTotal = deliveredByBatch.reduce(
            (sum, delivered) => sum + delivered,
            0,
          );
          if (
            deliveredTotal === reportedDeliveredTotal &&
            failedCount === reportedFailedCount
          ) {
            return;
          }
          reportedDeliveredTotal = deliveredTotal;
          reportedFailedCount = failedCount;
          input.onProgress?.({
            total,
            completed: deliveredTotal + failedCount,
            successCount: deliveredTotal,
            failedCount,
            phase: "printing",
            ...(canConfirmDelivery && total > 0 && deliveredTotal === total && failedCount === 0
              ? { deliveryComplete: true }
              : {}),
          });
        };
        const reportOutcome = (outcome: BatchPrintOutcome) => {
          if (!outcome.acknowledge) {
            hasPendingDelivery = true;
            return outcome;
          }
          const batchTotal = printBatchJobTotal(batch);
          if (outcome.success) {
            successCount += batchTotal;
            reportDeliveredTickets(batchTotal);
          } else {
            const deliveredJobs = Math.min(
              batchTotal,
              Math.max(0, Math.floor(outcome.deliveredJobs ?? 0)),
            );
            const remainingJobs = Math.max(0, batchTotal - deliveredJobs);
            // A full-looking progress prefix cannot erase a failed final
            // document response. Keep confirmed sheets without reporting the
            // receipt complete while the authoritative result is an error.
            if (!options.kitchenSemantics) lastErrorMessage = outcome.errorMessage || lastErrorMessage || "Printer batch failed";
            if (deliveredJobs > 0) {
              successCount += deliveredJobs;
              reportDeliveredTickets(deliveredJobs);
            }

            if (remainingJobs > 0) {
              // An unsuccessful attempt is terminal for this print UUID,
              // including uncertain delivery. Only an explicit new print may
              // send paper again; keep the confirmed prefix as success.
              failedCount += remainingJobs;
              lastErrorMessage = outcome.errorMessage || lastErrorMessage;
            }
          }

          // Emit the final batch state for transports that have no earlier
          // per-ticket signal; live Agent/mobile updates are deduplicated.
          reportDeliveredTickets(deliveredByBatch[batchIndex]);
          return outcome;
        };

        if (stored) {
          return Promise.resolve<BatchPrintOutcome>({
            acknowledge: true,
            deliveryState: stored.deliveryState,
            deliveredItemUuids: stored.deliveredItemUuids,
            deliveredJobs: stored.deliveredJobs,
            errorMessage: stored.errorMessage,
            itemUuids: batchPrintJobItemUuids(batch),
            ledgerKey,
            printConfigUuid,
            success: stored.deliveryState === "printed",
          }).then(reportOutcome);
        }

        return runOnPrinterQueue(printerBatchQueueKey(batch), async () => {
          const cancelledBeforeSend = (): BatchPrintOutcome => ({
            acknowledge: false,
            deliveryState: "not_sent",
            itemUuids: batchPrintJobItemUuids(batch),
            ledgerKey,
            printConfigUuid,
            success: false,
          });
          if (!isCurrentSession()) return cancelledBeforeSend();
          // A second request can reach this queue while the first is printing.
          const queuedStored = options.idempotent
            ? readStoredDelivery(ledgerKey, batch)
            : null;
          if (queuedStored) {
            return {
              acknowledge: true,
              deliveryState: queuedStored.deliveryState,
              deliveredItemUuids: queuedStored.deliveredItemUuids,
              deliveredJobs: queuedStored.deliveredJobs,
              errorMessage: queuedStored.errorMessage,
              itemUuids: batchPrintJobItemUuids(batch),
              ledgerKey,
              printConfigUuid,
              success: queuedStored.deliveryState === "printed",
            };
          }

          let transportStarted = false;
          try {
            if (mobileBatch) {
              if (options.idempotent) reserveNativeDelivery(ledgerKey);
              transportStarted = true;
              await printKitchenMobileBatch(
                batch,
                // Shared-owner execution has no UI observer. Keep confirmed
                // tickets so a later failure only ACKs the remaining sheets.
                (completed) => {
                  const deliveredJobs = Math.min(printBatchJobTotal(batch), Math.max(0, Math.floor(completed)));
                  if (options.idempotent) {
                    // Persist the confirmed prefix while later tickets remain
                    // in flight; a restart can ACK it without sending it again.
                    storeDelivery(ledgerKey, {
                      deliveryState: "unknown",
                      deliveredJobs,
                      deliveredItemUuids: deliveredBatchItemUuids(batch, deliveredJobs),
                      errorMessage: "Printer delivery was interrupted. Use a new manual print request.",
                    });
                  }
                  reportDeliveredTickets(completed);
                },
                jobUuid,
                isCurrentSession,
              );
            } else {
              const localAgent = await sharedLocalAgent();
              // A queued USB send may outlive the login that requested it.
              // Once transport starts, retain its delivery evidence and ACK.
              if (!isCurrentSession()) return cancelledBeforeSend();
              transportStarted = true;
              await printKitchenBatchJob(
                batch,
                localAgent,
                // Recording native completion must not add Agent polling to
                // background workers that have no screen observing progress.
                printExecutionProgress.get(jobUuid)?.observers.size
                  ? reportDeliveredTickets
                  : undefined,
              );
            }

            if (options.idempotent) {
              storeDelivery(ledgerKey, { deliveryState: "printed" });
            }
            return {
              acknowledge: true,
              deliveryState: "printed" as const,
              itemUuids: batchPrintJobItemUuids(batch),
              ledgerKey,
              printConfigUuid,
              success: true,
            };
          } catch (error) {
            if (!transportStarted && !isCurrentSession()) return cancelledBeforeSend();
            if (isPrinterJobInProgress(error)) {
              markPrintJobForObservation(loginUuid, jobUuid);
              return {
                acknowledge: false,
                deliveryState: "unknown" as const,
                itemUuids: batchPrintJobItemUuids(batch),
                ledgerKey,
                printConfigUuid,
                success: false,
              };
            }
            const errorMessage = getPrinterErrorMessage(error);
            const deliveryState = getPrinterDeliveryState(error);
            const batchTotal = printBatchJobTotal(batch);
            const deliveredJobs = Math.min(
              batchTotal,
              completedBatchJobs(error, deliveredByBatch[batchIndex]),
            );
            const deliveredItemUuids = deliveredBatchItemUuids(
              batch,
              deliveredJobs,
            );
            if (options.idempotent) {
              storeDelivery(ledgerKey, {
                deliveryState,
                deliveredItemUuids,
                deliveredJobs,
                errorMessage,
              });
            }
            return {
              // UNKNOWN is a real terminal delivery result, not an absent ACK.
              // Persist it per printer so a later poll cannot resend bytes to a
              // printer that may already have produced paper.
              acknowledge: true,
              deliveryState,
              deliveredItemUuids,
              deliveredJobs,
              errorMessage,
              itemUuids: batchPrintJobItemUuids(batch),
              ledgerKey,
              printConfigUuid,
              success: false,
            };
          }
        }).then(reportOutcome);
      })
    );
    outcomes.push(...batchOutcomes);

    // ACK ตามผลของแต่ละเครื่อง: กระดาษที่ออกจากเครื่องก่อนหน้าต้องอัปเดต
    // order item ได้ แม้เครื่องถัดไปจะติดต่อไม่ได้ ไม่ตีทุก batch เป็น failed รวมกัน
    const ackPayload = options.ack
      ? batchAckPayload({
        failedPayload: globalAckFailed,
        outcomes,
        successPayload: globalAckSuccess,
      })
      : null;
    if (ackPayload) {
      const acknowledgement = (async () => {
        try {
          await ackPrintJob(ackPayloadWithLogin(ackPayload, loginUuid));
          for (const outcome of outcomes) {
            if (options.idempotent && outcome.acknowledge && outcome.success) {
              clearStoredDelivery(outcome.ledgerKey);
            }
          }
        } catch (error) {
          // Keep the local ledger. A repeated request will ACK the recorded
          // result without sending the bytes to this printer again.
          console.error("[printer] print batch ACK failed", error);
        }
      })();
      if (options.idempotent &&
          (options.backgroundAcknowledgement || batchPayloads.some(isMobilePrintBatch))) {
        // The transport has completed and its result is recorded before ACK.
        // Document printing can release the cashier while Backend records it;
        // Agent kitchen jobs still wait for their stock/table updates.
        // Keep the executor reserved until ACK settles so socket/UI consumers
        // share this result instead of fetching and sending the job again.
        printAcknowledgements.set(jobUuid, acknowledgement);
        void acknowledgement.then(() => {
          if (printAcknowledgements.get(jobUuid) === acknowledgement) {
            printAcknowledgements.delete(jobUuid);
          }
        });
      } else {
        await acknowledgement;
      }
    }

    // Summary failures have no transport batch to contribute an outcome. Count
    // them after physical delivery so a printed kitchen sheet cannot stand in
    // for a missing receipt, or conceal an earlier uncertain printer delivery.
    // Kitchen retains its established no-printer confirmation behavior.
    const preparationFailures = options.kitchenSemantics ? 0 : pendingFailedBeforePrintTotal(pendingResult);
    const uncertainTickets = pendingUncertainTicketTotal(pendingResult);
    const summaryFailures = preparationFailures + uncertainTickets;
    const completionError = lastErrorMessage || (uncertainTickets > 0
      ? UNCERTAIN_DELIVERY_MESSAGE
      : preparationFailures > 0 ? pendingFailedBeforePrintReason(pendingResult) || "Document could not be prepared for printing" : undefined);
    const result: KitchenPrintResult = {
      successCount,
      failedCount: failedCount + summaryFailures,
      total: total + summaryFailures,
      ...(hasPendingDelivery && failedCount + summaryFailures === 0 ? { pending: true } : {}),
      ...(completionError ? { errorMessage: completionError } : {}),
    };

    if (mustObservePrintJob(loginUuid, jobUuid)) {
      return waitForRemoteSharedPrintCompletion({
        input, jobUuid, loginUuid, observingActivePrint: true,
        initialResult: result,
      });
    }

    input.onProgress?.({
      total: result.total,
      completed: result.total,
      successCount: result.successCount,
      failedCount: result.failedCount,
      phase: "done",
    });

    return result;

  }

  const printItems = pending.flatMap((job) => job.print_items ?? []);
  const cutMode = kitchenCutMode(input, pending);

  const items = printItems.filter((item) => {
    if (!item.can_print) return true;
    return Boolean(item.job);
  });

  let successCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let hasPendingDelivery = hasDeferredRemoteDelivery;
  let lastErrorMessage: string | undefined;
  const batchItems: PendingPrintItem[] = [];

  for (const item of items) {
    let physicalPrinted = false;
    let printedLedgerKey = "";
    try {
      if (item.skip_without_print && item.ack_skipped_payload) {
        if (options.ack) {
          await ackPrintJob(
            ackPayloadWithLogin(item.ack_skipped_payload, loginUuid)
          );
        }

        skippedCount++;

        reportKitchenProgress(
          input,
          items.length,
          successCount,
          failedCount,
          skippedCount
        );

        continue;
      }

      if (!item.can_print) {
        // งานครัว: เมนูที่พิมพ์ไม่ได้ (เช่น ไม่มี config เครื่องพิมพ์) — backend ยืนยันสถานะออเดอร์ให้เอง
        // ส่ง ack ให้ backend ปิดงานตามปกติ แต่ไม่นับเป็นความล้มเหลวฝั่ง client (workflow ใหม่)
        if (options.kitchenSemantics) {
          if (item.ack_failed_payload) {
            await ackPrintJob(
              ackPayloadWithLogin(
                failPayload(item.ack_failed_payload, item.error || "Item cannot print"),
                loginUuid
              )
            ).catch(() => undefined);
          }

          skippedCount++;

          reportKitchenProgress(
            input,
            items.length,
            successCount,
            failedCount,
            skippedCount
          );

          continue;
        }

        throw new ServiceError(item.error || "Item cannot print", 400);
      }

      if (!item.job || (options.ack && !item.ack_success_payload)) {
        throw new ServiceError("Print job payload missing", 400);
      }

      if (isSunmiBuiltinPrinterTarget(item.job)) {
        throw Object.assign(new ServiceError("SUNMI business jobs require the canonical server-prepared SDK batch", 400), { delivery_state: "not_sent" });
      }

      if (!isBrowserDevicePrintJob(item.job)) {
        batchItems.push(item);
        continue;
      }

      const job = item.job;
      printedLedgerKey = await runLegacyPrintAttempt(jobUuid, [item], cutMode, () => dispatchPrintJob(job));
      physicalPrinted = true;

      if (options.ack && item.ack_success_payload) {
        await ackPrintJob(
          ackPayloadWithLogin(
            deliveredPayload(
              item.ack_success_payload,
              textValue(item.job?.print_config_uuid),
            ),
            loginUuid,
          )
        );
      }

      successCount++;
      clearStoredDelivery(printedLedgerKey);
    } catch (error) {
      if (physicalPrinted) {
        // The paper result is already durable. An ACK response failure must
        // not change it into a failed print or permit another physical send.
        successCount++;
        console.error("[printer] legacy print ACK failed", error);
        continue;
      }
      if (isPrinterJobInProgress(error)) {
        markPrintJobForObservation(loginUuid, jobUuid);
        hasPendingDelivery = true;
        continue;
      }
      lastErrorMessage = getPrinterErrorMessage(error);
      if (!options.ack || !item.ack_failed_payload) {
        failedCount++;
        continue;
      }

      const deliveryState = getPrinterDeliveryState(error);
      await ackPrintJob(
        ackPayloadWithLogin(
          failPayload(
            item.ack_failed_payload,
            lastErrorMessage,
            deliveryState,
            textValue(item.job?.print_config_uuid),
          ),
          loginUuid
        )
      );

      failedCount++;
    }

    reportKitchenProgress(
      input,
      items.length,
      successCount,
      failedCount,
      skippedCount
    );

  }

  for (const batchGroup of groupKitchenBatchItems(batchItems, cutMode)) {
    let physicalPrinted = false;
    try {
      const printedLedgerKey = await runLegacyPrintAttempt(
        jobUuid,
        batchGroup.items,
        batchGroup.cutMode,
        async () => printBatchWithLocalAgent(
          batchGroup.items.map((item) => item.job as PrintJob),
          localAgentPromise ? await sharedLocalAgent() : undefined,
          batchGroup.cutMode,
        ),
      );
      physicalPrinted = true;
      successCount += batchGroup.items.length;

      if (options.ack) {
        for (const item of batchGroup.items) {
          if (!item.ack_success_payload) continue;

          await ackPrintJob(
            ackPayloadWithLogin(
              deliveredPayload(
                item.ack_success_payload,
                textValue(item.job?.print_config_uuid),
              ),
              loginUuid,
            )
          );

        }
      }
      clearStoredDelivery(printedLedgerKey);
    } catch (error) {
      if (physicalPrinted) {
        console.error("[printer] legacy batch ACK failed", error);
        continue;
      }
      if (isPrinterJobInProgress(error)) {
        markPrintJobForObservation(loginUuid, jobUuid);
        hasPendingDelivery = true;
        continue;
      }
      lastErrorMessage = getPrinterErrorMessage(error);
      const deliveryState = getPrinterDeliveryState(error);
      for (const item of batchGroup.items) {
        if (!options.ack || !item.ack_failed_payload) {
          failedCount++;
          continue;
        }

        await ackPrintJob(
          ackPayloadWithLogin(
            failPayload(
              item.ack_failed_payload,
              lastErrorMessage,
              deliveryState,
              textValue(item.job?.print_config_uuid),
            ),
            loginUuid
          )
        );

        failedCount++;
      }
    }

    reportKitchenProgress(
      input,
      items.length,
      successCount,
      failedCount,
      skippedCount
    );

  }

  if (mustObservePrintJob(loginUuid, jobUuid)) {
    return waitForRemoteSharedPrintCompletion({
      input, jobUuid, loginUuid, observingActivePrint: true,
      initialResult: { successCount, failedCount, total: items.length, ...(lastErrorMessage ? { errorMessage: lastErrorMessage } : {}) },
    });
  }

  input.onProgress?.({
    total: items.length,
    completed: items.length,
    successCount,
    failedCount,
    phase: "done",
  });

  return {
    successCount,
    failedCount,
    total: items.length,
    ...(hasPendingDelivery && failedCount === 0 ? { pending: true } : {}),
    ...(lastErrorMessage ? { errorMessage: lastErrorMessage } : {}),
  };
}

export async function executeKitchenPrintJobs(input: ExecuteKitchenPrintInput): Promise<KitchenPrintResult> {
  const jobUuid = textValue(
    input.pending_query?.print_job_uuid ?? input.print_job?.print_job_uuid
  );
  if (!jobUuid) {
    return executePrintJobs(input, {
      ack: true,
      idempotent: true,
      kitchenSemantics: true,
    });
  }

  const onProgress = observePrintExecution(jobUuid, input.onProgress);
  const executions = shouldDeferSharedPrintToOwner({
    pendingRemoteShared: input.pending_query?.remote_shared_print,
    queuedRemoteShared: input.print_job?.remote_shared_print,
  }) ? printObservations : printExecutions;
  const existing = executions.get(jobUuid);
  if (existing) return existing;

  const execution = executePrintJobs({ ...input, onProgress }, {
    ack: true,
    idempotent: true,
    kitchenSemantics: true,
    requireCompletionConfirmation: true,
  });
  trackPrintExecution(jobUuid, execution, executions);
  return execution;
}

function trackPrintExecution(
  jobUuid: string,
  execution: Promise<KitchenPrintResult>,
  executions: Map<string, Promise<KitchenPrintResult>>,
) {
  executions.set(jobUuid, execution);
  const cleanup = () => {
    if (executions.get(jobUuid) !== execution) return;
    executions.delete(jobUuid);
    if (!printExecutions.has(jobUuid) && !printObservations.has(jobUuid)) {
      const progress = printExecutionProgress.get(jobUuid);
      if (progress) {
        progress.settled = true;
        progress.observers.clear();
      }
      printExecutionProgress.delete(jobUuid);
    }
  };
  void execution.then(() => {
    // Only a physical executor owns the delivery/ACK reservation. Observers
    // never block a receiver and cannot erase another actor's live progress.
    const acknowledgement = executions === printExecutions
      ? printAcknowledgements.get(jobUuid) : undefined;
    if (acknowledgement) void acknowledgement.then(cleanup);
    else cleanup();
  }, cleanup);
}

function executeDocumentPrintJobs(
  input: ExecuteInvoicePrintInput,
): Promise<KitchenPrintResult> {
  const jobUuid = textValue(
    input.pending_query?.print_job_uuid ?? input.print_job?.print_job_uuid
  );
  if (!jobUuid) {
    return executePrintJobs(input, { ack: true, idempotent: true, backgroundAcknowledgement: true });
  }

  const onProgress = observePrintExecution(jobUuid, input.onProgress);
  const executions = shouldDeferSharedPrintToOwner({
    pendingRemoteShared: input.pending_query?.remote_shared_print,
    queuedRemoteShared: input.print_job?.remote_shared_print,
  }) ? printObservations : printExecutions;
  const existing = executions.get(jobUuid);
  if (existing) return existing;

  const execution = executePrintJobs({ ...input, onProgress }, {
    ack: true, idempotent: true, backgroundAcknowledgement: true,
  });
  trackPrintExecution(jobUuid, execution, executions);
  return execution;
}

export async function executeInvoicePrintJobs(input: ExecuteInvoicePrintInput): Promise<KitchenPrintResult> {
  return executeDocumentPrintJobs(input);
}

export async function executeReportPrintJobs(input: ExecuteReportPrintInput): Promise<KitchenPrintResult> {
  return executeDocumentPrintJobs(input);
}
