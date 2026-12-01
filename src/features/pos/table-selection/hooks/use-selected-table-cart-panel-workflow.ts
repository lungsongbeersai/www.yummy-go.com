"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  withCustomerDisplayOrderMode,
  withCustomerDisplayPaymentMode,
} from "@/features/customer-display/shared/customer-display-sync";
import { canManageDiscounts, canManagePayments } from "@/lib/permissions";
import { isBranchRealtimeEvent, subscribeBranchVatUpdated, type BranchVatUpdatedPayload } from "@/lib/socket";
import type {
  CartItem,
  CartOrder,
  PosTable,
  SplitBillItemQuantity,
} from "@/services/pos";
import type { PrintProgress, PrinterDeviceContext } from "@/services/printer";
import { useAppStore } from "@/stores/app-store";
import { useAuthStore } from "@/stores/auth-store";
import { usePosStore } from "@/stores/pos-store";
import { usePrinterStore } from "@/stores/printer-store";
import { useToastStore } from "@/stores/toast-store";
import { createSessionGuard } from "@/stores/session-store-registry";
import { useExportCurrent } from "@/hooks/use-export-current";
import { currentKitchenCancelPermission, useKitchenCancelPermission } from "@/hooks/use-kitchen-cancel-permission";
import type {
  CartItemAction,
  CartItemActionTarget,
  CartTab,
  ConfirmAllProgress,
  ConfirmItemStage,
  DiscountDraft,
} from "../types";
import { finishCommittedCartItemAction } from "../committed-cart-item-action";
import { CartItemActionUnavailableError, currentCartItemAction, isMissingCartItemError } from "../cart-item-action-state";
import { kitchenConfirmPrintOutcome } from "../kitchen-confirm-print-outcome";
import { checkoutDocumentActionGuard } from "../queued-document-print";
import { createKitchenPrintProgressHandler, runKitchenConfirmation } from "../kitchen-confirmation-workflow";
import {
  billDiscountButtonValue,
  buildCustomerDisplayPayload,
  canPayFullBill,
  canSettleZeroTotalBill,
  cartDisplayQuantityCount,
  cartDisplaySummary,
  cartItemActionUuid,
  cartItemActionUuids,
  cartItemDiscountMaxAmount,
  cartItemQty,
  cartItemUuid,
  cartOrdersBelongToTable,
  cartOrderInvoice,
  cartOrders,
  cartOrderUuidForItem,
  cartSummary,
  CONFIRM_ORDER_PROGRESS_TOTAL,
  confirmOrderProgressStep,
  discountDraftValue,
  firstCartOrderUuid,
  formatRate,
  isNewOrderCartItem,
  isDraftOwnedBy,
  isOrderHistoryCartItem,
  isWaitingCartItem,
  isSplitPaymentEligibleItem,
  newOrderTabItems,
  newOrderConfirmGroups,
  normalizeDiscountType,
  optionalNumber,
  optionalString,
  primaryCartOrder,
  pruneSelectedItemQuantities,
  splitPaymentSelection,
  visibleCartItems,
  type SplitItemQuantities,
} from "../utils";
import { useCustomerDisplayWorkflow } from "./use-customer-display-workflow";
import { useResetOnChange, useResetOnDeps } from "@/hooks/use-reset-on-change";

type CartPanelData = CartOrder | CartOrder[] | null;
const CART_QUANTITY_DEBOUNCE_MS = 200;

type QueuedQuantityUpdate = {
  item: CartItem;
  itemUuid: string;
  targetQty: number;
  waiters: Array<(success: boolean) => void>;
};

type PaymentContext = {
  kind: "full" | "split";
  orders: CartOrder[];
  splitBillItemUuids?: SplitBillItemQuantity[];
  summary: ReturnType<typeof cartSummary>;
  tableUuid: string;
};

interface UseSelectedTableCartPanelWorkflowParams {
  cart: CartPanelData;
  newOrderFocusKey?: number;
  onCartRefresh: () => Promise<void>;
  onPaymentCompleted?: () => Promise<void>;
  onTableActionComplete: (nextTableUuid?: string) => Promise<void>;
  printerContext?: PrinterDeviceContext | null;
  table: PosTable | null;

}

export function useSelectedTableCartPanelWorkflow({
  cart,
  newOrderFocusKey = 0,
  onCartRefresh,
  onPaymentCompleted,
  onTableActionComplete,
  printerContext,
  table,
}: UseSelectedTableCartPanelWorkflowParams) {
  const { t } = useTranslation();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const canCancelKitchen = useKitchenCancelPermission();
  const language = useAppStore((state) => state.language);
  const updateQty = usePosStore((state) => state.updateQty);
  const confirmKitchen = usePosStore((state) => state.confirmKitchen);
  const beginKitchenConfirmation = usePosStore(
    (state) => state.beginKitchenConfirmation,
  );
  const endKitchenConfirmation = usePosStore(
    (state) => state.endKitchenConfirmation,
  );
  const reconfirmKitchen = usePosStore((state) => state.reconfirmKitchen);
  const deleteItem = usePosStore((state) => state.deleteItem);
  const cancelItem = usePosStore((state) => state.cancelItem);
  const confirmServed = usePosStore((state) => state.confirmServed);
  const updateNote = usePosStore((state) => state.updateNote);
  const applyItemDiscount = usePosStore((state) => state.applyItemDiscount);
  const applyBillDiscount = usePosStore((state) => state.applyBillDiscount);
  const executeKitchen = usePrinterStore((state) => state.executeKitchen);
  const executeInvoice = usePrinterStore((state) => state.executeInvoice);
  const showToast = useToastStore((state) => state.show);
  const selectedTable = table?.table_uuid ? table : null;
  const hasSelectedTable = Boolean(selectedTable);
  const tableUuid = selectedTable?.table_uuid ?? "";
  // หนึ่งการชำระต้องผูกกับหนึ่ง order_uuid เท่านั้น บิลซ้ำเก่าของโต๊ะเดียวกัน
  // ห้ามถูกรวมเข้ายอดหน้าจอ เพราะ Backend จะชำระ/พิมพ์เฉพาะบิลล่าสุด
  const displayCart = useMemo(
    () => (hasSelectedTable ? primaryCartOrder(cart) : null),
    [cart, hasSelectedTable],
  );
  const orders = useMemo(() => cartOrders(displayCart), [displayCart]);
  const displayItems = useMemo(() => visibleCartItems(displayCart), [displayCart]);
  const newOrderItems = useMemo(
    () => displayItems.filter(isNewOrderCartItem),
    [displayItems],
  );
  const waitingItems = useMemo(
    () => displayItems.filter(isWaitingCartItem),
    [displayItems],
  );
  const newOrderDisplayItems = useMemo(
    () => newOrderTabItems(displayItems),
    [displayItems],
  );
  const printerAgent = usePrinterStore((state) => state.agent);
  const resolvedPrinterContext = useMemo<PrinterDeviceContext | null>(
    () =>
      printerAgent?.device_code
        ? {
            device_code: printerAgent.device_code,
            agent_id: printerAgent.agent_id,
            agent_name: printerAgent.agent_name,
            print_mode: undefined,
          }
        : null,
    [printerAgent],
  );
  const activePrinterContext = printerContext ?? resolvedPrinterContext;
  const historyItems = useMemo(
    () => displayItems.filter(isOrderHistoryCartItem),
    [displayItems],
  );
  const summary = useMemo(() => cartSummary(displayCart), [displayCart]);
  const confirmGroups = useMemo(
    () => newOrderConfirmGroups(orders),
    [orders],
  );
  const preferredTab: CartTab =
    newOrderDisplayItems.length || !historyItems.length ? "new" : "history";
  const [activeTab, setActiveTab] = useState<CartTab>(preferredTab);
  const previousTableUuidRef = useRef(tableUuid);
  const previousNewOrderFocusKeyRef = useRef(newOrderFocusKey);
  const [updatingItemUuid, setUpdatingItemUuid] = useState<string | null>(null);
  const [queuedQuantityItemUuid, setQueuedQuantityItemUuid] = useState<string | null>(null);
  const [quantityOverrides, setQuantityOverrides] = useState<Record<string, number>>({});
  const queuedQuantityRef = useRef<QueuedQuantityUpdate | null>(null);
  const quantityDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [synchronizingKitchenConfirmation, setSynchronizingKitchenConfirmation] =
    useState(false);
  const [confirmAllProgress, setConfirmAllProgress] =
    useState<ConfirmAllProgress | null>(null);
  const [confirmingItemStage, setConfirmingItemStage] =
    useState<ConfirmItemStage | null>(null);
  // State จะล็อก UI ใน render ถัดไป แต่ ref ล็อก synchronous ตั้งแต่ event แรก ป้องกัน
  // double-click ส่ง confirm_to_kitchen_batch ซ้ำก่อน React มีโอกาส render ปุ่ม disabled
  // และใช้ตัวเดียวกันทั้งยืนยันรวม/รายสินค้าเพื่อไม่ให้สอง flow วิ่งซ้อนกัน
  const kitchenConfirmationInFlightRef = useRef(false);
  const kitchenReprintInFlightRef = useRef(false);
  const itemActionInFlightRef = useRef(false);
  const [itemActionTarget, setItemActionTarget] =
    useState<CartItemActionTarget | null>(null);
  const [actingItemUuid, setActingItemUuid] = useState<string | null>(null);
  const [printingItemUuid, setPrintingItemUuid] = useState<string | null>(null);
  const [noteTarget, setNoteTarget] = useState<CartItem | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [quantityTarget, setQuantityTarget] = useState<CartItem | null>(null);
  // ref ไม่ใช่ state เพราะไม่ต้องมีผลกับการ render ใดๆ — ใช้แค่ฝากค่าข้ามไปให้ effect ที่ตรวจ
  // cart รอบถัดไปอ่าน ถ้าเป็น state จะโดน lint react-hooks/set-state-in-effect ตอน clear ค่าทิ้ง
  const pendingQuantityCheckRef = useRef<{
    checkStockAdjustment: boolean;
    itemUuid: string;
    requestedQty: number;
    trackedAt: number;
  } | null>(null);
  const [itemDiscountTarget, setItemDiscountTarget] = useState<CartItem | null>(
    null,
  );
  const [itemDiscountDraft, setItemDiscountDraft] = useState<DiscountDraft>({
    type: "PCT",
    value: "",
  });
  const [billDiscountOpen, setBillDiscountOpen] = useState(false);
  const [billDiscountDraft, setBillDiscountDraft] = useState<DiscountDraft>({
    type: "PCT",
    value: "",
  });
  const [billDiscountPending, setBillDiscountPending] = useState(false);
  const [tableActionsOpen, setTableActionsOpen] = useState(false);
  const [tableQrOpen, setTableQrOpen] = useState(false);
  const [depositDialogOpen, setDepositDialogOpen] = useState(false);
  // ไม่ผูกกับ selectedTable — QR เมนูอย่างเดียวเป็นระดับสาขา ใช้ได้แม้ไม่มีโต๊ะ
  // เลือกอยู่ หรือร้านไม่มีโต๊ะ (store_table_status === 2)
  const [branchMenuQrOpen, setBranchMenuQrOpen] = useState(false);
  const [paymentContext, setPaymentContext] = useState<PaymentContext | null>(
    null,
  );
  const [paymentAccountQrUrl, setPaymentAccountQrUrl] = useState<string | null>(
    null,
  );
  const [splitSelectedItemUuids, setSplitSelectedItemUuids] =
    useState<SplitItemQuantities>(() => new Map());
  const taxRate = formatRate(summary.taxRate);
  // VAT_INCLUDED ต้องบอกว่าภาษีรวมอยู่ในราคาแล้ว ยอดชำระจึงไม่บวกซ้ำ
  const taxIncluded = summary.taxStatus === 2;
  const taxLabel = taxRate
    ? t(taxIncluded ? "pos.taxIncludedWithPercent" : "pos.taxWithPercent", {
        percent: taxRate,
      })
    : t("pos.taxPercent");
  const serviceRate = formatRate(summary.serviceRate);
  const serviceLabel = serviceRate
    ? t("pos.serviceWithPercent", { percent: serviceRate })
    : t("pos.serviceTotal");
  const branchUuid = user?.branch_uuid ?? "";

  // สาขาแก้ VAT config -> ดึงยอดใหม่จาก Backend เสมอ (socket เป็นแค่สัญญาณ)
  useEffect(() => {
    if (!branchUuid) return;

    function handleVatUpdated(payload: BranchVatUpdatedPayload) {
      if (!isBranchRealtimeEvent(payload, branchUuid)) return;
      void onCartRefresh().catch(() => undefined);
    }

    return subscribeBranchVatUpdated(branchUuid, handleVatUpdated);
  }, [branchUuid, onCartRefresh]);

  const invoice = cartOrderInvoice(orders);
  const visibleItemCount = cartDisplayQuantityCount(displayCart);
  const currentOrderUuid = useMemo(() => firstCartOrderUuid(orders), [orders]);
  const isCurrentKitchenView = useExportCurrent(
    JSON.stringify(["cart-kitchen", tableUuid, currentOrderUuid, language]),
  );
  const currentOrder = useMemo(
    () => orders.find((entry) => optionalString(entry.order_uuid)),
    [orders],
  );
  const billDiscountValueLabel = billDiscountButtonValue(currentOrder);
  const splitEligibleItems = useMemo(
    () =>
      historyItems.filter(
        (item) =>
          isSplitPaymentEligibleItem(item) &&
          Boolean(cartOrderUuidForItem(orders, item)),
      ),
    [historyItems, orders],
  );
  const splitSelection = useMemo(
    () => splitPaymentSelection(orders, splitSelectedItemUuids),
    [orders, splitSelectedItemUuids],
  );
  const displaySummary = useMemo(
    () => cartDisplaySummary(summary, splitSelection?.summary),
    [splitSelection, summary],
  );
  const splitSelectedItems = splitSelection?.orders[0]?.items ?? [];
  const splitSelectedTotal = splitSelection?.summary.grandTotal ?? 0;
  const splitSelectedCount = splitSelectedItems.length;
  const actionTargetUuid = itemActionTarget
    ? cartItemActionUuid(itemActionTarget.item)
    : null;
  const actionTargetIsSet = Boolean(itemActionTarget?.item.set_instance_uuid);
  const nonQuantityActionsLocked = Boolean(
    !hasSelectedTable ||
    confirming ||
    synchronizingKitchenConfirmation ||
    actingItemUuid ||
    billDiscountPending,
  );
  const cartActionsLocked = Boolean(
    nonQuantityActionsLocked || updatingItemUuid || queuedQuantityItemUuid,
  );
  const canConfirm =
    Boolean(user?.uuid) && confirmGroups.length > 0 && !cartActionsLocked;
  // Waiter (status 7) takes orders only — collecting payment and applying
  // discounts stay with roles accountable for the till (lib/permissions.ts).
  const userCanManagePayments = canManagePayments(user?.status);
  const userCanManageDiscounts = canManageDiscounts(user?.status);
  const canPayBill = Boolean(
    user?.uuid &&
    userCanManagePayments &&
    canPayFullBill({
      currentOrderUuid,
      grandTotal: summary.grandTotal,
      historyItemCount: historyItems.length,
      newOrderItemCount: newOrderItems.length,
      waitingItemCount: waitingItems.length,
      zeroTotalPayable: canSettleZeroTotalBill(orders),
    }) &&
    !cartActionsLocked,
  );
  const canSelectSplitItems = Boolean(
    user?.uuid &&
    currentOrderUuid &&
    splitEligibleItems.length > 0 &&
    !cartActionsLocked,
  );
  const canPaySplitSelection = Boolean(
    user?.uuid &&
    userCanManagePayments &&
    splitSelection &&
    splitSelectedCount > 0 &&
    !cartActionsLocked,
  );
  const itemDiscountMaxAmount = itemDiscountTarget
    ? cartItemDiscountMaxAmount(itemDiscountTarget)
    : null;
  const quantityPending = Boolean(
    quantityTarget &&
      (updatingItemUuid === cartItemUuid(quantityTarget) ||
        queuedQuantityItemUuid === cartItemUuid(quantityTarget)),
  );
  const billDiscountMaxAmount = summary.subtotal;
  const itemDiscountValue = discountDraftValue(
    itemDiscountDraft,
    itemDiscountMaxAmount,
  );
  const billDiscountValue = discountDraftValue(
    billDiscountDraft,
    billDiscountMaxAmount,
  );
  const currentCustomerDisplayPayload = useMemo(() => {
    if (!selectedTable) return null;

    const orderPayload = buildCustomerDisplayPayload({
      cart: displayCart,
      summary,
      table: selectedTable,
    });

    if (!paymentContext) return withCustomerDisplayOrderMode(orderPayload);

    const paymentAmount = Math.max(
      0,
      Number(
        paymentContext.kind === "full"
          ? summary.grandTotal
          : paymentContext.summary.grandTotal,
      ),
    );

    return withCustomerDisplayPaymentMode(orderPayload, {
      amount: paymentAmount,
      invoice: cartOrderInvoice(paymentContext.orders) ?? invoice,
      qrUrl: paymentAccountQrUrl,
    });
  }, [
    displayCart,
    invoice,
    paymentAccountQrUrl,
    paymentContext,
    selectedTable,
    summary,
  ]);
  const customerDisplay = useCustomerDisplayWorkflow(
    currentCustomerDisplayPayload,
  );

  useEffect(() => {
    setActiveTab((current) => {
      if (previousTableUuidRef.current !== tableUuid) {
        previousTableUuidRef.current = tableUuid;
        return preferredTab;
      }
      if (current === "history" && !historyItems.length) return preferredTab;
      if (current === "new" && !newOrderDisplayItems.length) return preferredTab;
      return current;
    });
  }, [
    historyItems.length,
    newOrderDisplayItems.length,
    preferredTab,
    tableUuid,
  ]);

  useEffect(() => {
    if (!hasSelectedTable) return;
    if (previousNewOrderFocusKeyRef.current === newOrderFocusKey) return;

    previousNewOrderFocusKeyRef.current = newOrderFocusKey;

    setActiveTab("new");
    setSplitSelectedItemUuids((current) =>
      current.size ? new Map() : current,
    );
  }, [hasSelectedTable, newOrderFocusKey]);

  useEffect(
    () => () => {
      if (quantityDebounceTimerRef.current) {
        clearTimeout(quantityDebounceTimerRef.current);
        quantityDebounceTimerRef.current = null;
      }
      const queued = queuedQuantityRef.current;
      queuedQuantityRef.current = null;
      for (const resolve of queued?.waiters ?? []) resolve(false);
    },
    [tableUuid],
  );

  // เปลี่ยนโต๊ะ = ทิ้ง dialog / ค่าดราฟต์ / รายการที่เลือกของโต๊ะเดิมทั้งหมด
  // ทำระหว่าง render แทน effect เพื่อไม่ให้ commit เฟรมที่ยังถือ state ของโต๊ะเก่า
  // (เฟรมนั้นจะดัน payload ของโต๊ะเก่าออกจอลูกค้าไปหนึ่งครั้งก่อนถูกล้าง)
  useResetOnChange(tableUuid, () => {
    setQueuedQuantityItemUuid(null);
    setQuantityOverrides({});
    setItemActionTarget(null);
    setActingItemUuid(null);
    setPrintingItemUuid(null);
    setNoteTarget(null);
    setNoteDraft("");
    setItemDiscountTarget(null);
    setItemDiscountDraft({ type: "PCT", value: "" });
    setBillDiscountOpen(false);
    setBillDiscountDraft({ type: "PCT", value: "" });
    setBillDiscountPending(false);
    setTableActionsOpen(false);
    setTableQrOpen(false);
    setBranchMenuQrOpen(false);
    setDepositDialogOpen(false);
    setPaymentContext(null);
    setSplitSelectedItemUuids(new Map());
    setConfirmAllProgress(null);
  });

  // ออกจากแท็บประวัติ = ทิ้งรายการที่ติ๊กไว้สำหรับแยกบิล เพราะเลือกได้เฉพาะแท็บประวัติ
  useResetOnChange(activeTab, () => {
    if (activeTab === "history") return;

    setSplitSelectedItemUuids((current) =>
      current.size ? new Map() : current,
    );
  });

  // ล้างรายการชำระเงินที่ค้างไว้ทันทีที่มันไม่ตรงกับโต๊ะ/ออเดอร์ปัจจุบันแล้ว
  // ตรวจระหว่าง render เพื่อไม่ให้มีเฟรมที่หน้าจ่ายเงินยังอ้างออเดอร์ผิดโต๊ะ
  // ลู่เข้าเสมอ: หลัง setPaymentContext(null) รอบถัดไปจะ return ตั้งแต่บรรทัดแรก
  useResetOnDeps([paymentContext, selectedTable], () => {
    if (!paymentContext || !selectedTable) return;
    if (
      paymentContext.tableUuid === selectedTable.table_uuid &&
      cartOrdersBelongToTable(paymentContext.orders, selectedTable)
    )
      return;

    setPaymentContext(null);
  });

  // ตัดรายการที่ติ๊กไว้แต่หลุดจากบิลไปแล้วออก (และ clamp จำนวนถ้ารายการถูกแก้จำนวนจากที่อื่น)
  // pruneSelectedItemQuantities คืน Map เดิมถ้าไม่มีอะไรเปลี่ยน จึงไม่เกิด render ซ้ำโดยไม่จำเป็น
  useResetOnChange(splitEligibleItems, () => {
    setSplitSelectedItemUuids((current) =>
      pruneSelectedItemQuantities(current, splitEligibleItems),
    );
  });

  const clearQuantityOverride = useCallback((itemUuid: string) => {
    setQuantityOverrides((current) => {
      if (!(itemUuid in current)) return current;
      const next = { ...current };
      delete next[itemUuid];
      return next;
    });
  }, []);

  async function flushQueuedQuantity() {
    const queued = queuedQuantityRef.current;
    if (!queued || updatingItemUuid) return;

    if (quantityDebounceTimerRef.current) {
      clearTimeout(quantityDebounceTimerRef.current);
      quantityDebounceTimerRef.current = null;
    }
    queuedQuantityRef.current = null;
    setQueuedQuantityItemUuid(null);
    setUpdatingItemUuid(queued.itemUuid);

    let success = false;
    try {
      // ใช้จำนวนเป้าหมายแบบ absolute เพื่อรวมการกดรัวหลายครั้งเป็น request เดียว
      // และไม่ให้ response ที่ช้าจาก delta ก่อนหน้าทำจำนวนย้อนกลับ
      await updateQty({
        order_item_uuid: queued.itemUuid,
        new_qty: queued.targetQty,
      });
      pendingQuantityCheckRef.current = {
        checkStockAdjustment: queued.targetQty > cartItemQty(queued.item),
        itemUuid: queued.itemUuid,
        requestedQty: queued.targetQty,
        trackedAt: Date.now(),
      };
      await onTableActionComplete();
      success = true;
    } catch (error) {
      // API หรือ refresh ล้มเหลว: คืนเลขบนจอไปหา source of truth เดิมทันที
      // และไม่เก็บ ref ไว้ให้ cart refresh รอบอื่นมาเทียบผิด request
      pendingQuantityCheckRef.current = null;
      clearQuantityOverride(queued.itemUuid);
      showToast({
        title: t("pos.cartUpdateFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      setUpdatingItemUuid(null);
      for (const resolve of queued.waiters) resolve(success);
    }
  }

  // ปุ่ม +/- เปลี่ยนตัวเลขบนจอทันที แล้ว debounce สั้น ๆ รวม tap ที่ติดกันเป็น
  // PATCH เดียว เมื่อ request เริ่มแล้วค่อยล็อก stepper จน cart จาก server กลับมา
  function changeCartItemQty(
    item: CartItem,
    changeQty: number,
    flushImmediately = false,
  ) {
    const itemUuid = cartItemUuid(item);
    const queued = queuedQuantityRef.current;
    if (
      !itemUuid ||
      changeQty === 0 ||
      nonQuantityActionsLocked ||
      updatingItemUuid ||
      (queued && queued.itemUuid !== itemUuid)
    ) {
      return Promise.resolve(false);
    }

    const currentQty = queued?.targetQty ?? cartItemQty(item);
    const targetQty = currentQty + changeQty;
    if (!Number.isInteger(targetQty) || targetQty <= 0) return Promise.resolve(false);

    let resolveResult: (success: boolean) => void = () => undefined;
    const result = new Promise<boolean>((resolve) => {
      resolveResult = resolve;
    });
    const nextQueue: QueuedQuantityUpdate = queued
      ? {
          ...queued,
          targetQty,
          waiters: [...queued.waiters, resolveResult],
        }
      : {
          item,
          itemUuid,
          targetQty,
          waiters: [resolveResult],
        };
    queuedQuantityRef.current = nextQueue;
    setQueuedQuantityItemUuid(itemUuid);
    setQuantityOverrides((current) => ({ ...current, [itemUuid]: targetQty }));

    if (quantityDebounceTimerRef.current) {
      clearTimeout(quantityDebounceTimerRef.current);
    }

    if (flushImmediately) {
      void flushQueuedQuantity();
    } else {
      quantityDebounceTimerRef.current = setTimeout(() => {
        quantityDebounceTimerRef.current = null;
        void flushQueuedQuantity();
      }, CART_QUANTITY_DEBOUNCE_MS);
    }
    return result;
  }

  // รอ cart รีเฟรชจริงก่อนค่อยเทียบ — ตอน changeCartItemQty resolve เองยังเห็น cart ค่าเก่าของ
  // render รอบนี้อยู่ (prop ใหม่มาถึงตอน re-render เท่านั้น) ใช้ effect แทน useResetOnChange เพราะ
  // นี่คือ side effect ที่มองเห็นได้ (โชว์ toast) ต้องรันหลัง commit จริง ไม่ใช่ระหว่าง render
  useEffect(() => {
    const pending = pendingQuantityCheckRef.current;
    if (!pending) return;

    pendingQuantityCheckRef.current = null;
    clearQuantityOverride(pending.itemUuid);
    // เกิน 15 วิ ถือว่า refresh ของ request เดิมหลุดไปแล้ว ไม่เอามาเทียบกับ cart ที่รีเฟรชด้วยเหตุผลอื่น
    if (Date.now() - pending.trackedAt > 15_000) return;

    const matchedItem = displayItems.find(
      (entry) => cartItemUuid(entry) === pending.itemUuid,
    );
    const actualQty = matchedItem ? cartItemQty(matchedItem) : null;
    if (
      pending.checkStockAdjustment &&
      actualQty !== null &&
      actualQty < pending.requestedQty
    ) {
      showToast({
        title: t("pos.cartQuantityAdjusted"),
        description: t("pos.cartQuantityAdjustedDescription", {
          requested: pending.requestedQty,
          actual: actualQty,
        }),
        tone: "info",
      });
    }
  }, [clearQuantityOverride, displayItems, showToast, t]);

  function openQuantityDialog(item: CartItem) {
    setQuantityTarget(item);
  }

  async function submitQuantityChange(newQty: number) {
    if (!quantityTarget) return;

    const delta = newQty - cartItemQty(quantityTarget);
    if (delta === 0) {
      setQuantityTarget(null);
      return;
    }

    const success = await changeCartItemQty(quantityTarget, delta, true);
    if (success) setQuantityTarget(null);
  }

  async function executeKitchenAck(
    response: Awaited<ReturnType<typeof confirmKitchen>>,
    fallbackLoginUuid: string,
    printerCtx?: PrinterDeviceContext | null,
    onProgress?: (progress: PrintProgress) => void,
  ) {
    const printJob = response.print_job;
    const printJobUuid = optionalString(
      printJob?.print_job_uuid,
      response.pending_query?.print_job_uuid,
    );
    if (!printJobUuid) {
      return response.print_queue_error?.message
        ? {
            successCount: 0,
            failedCount: 1,
            total: 1,
            errorMessage: response.print_queue_error.message,
          }
        : { successCount: 0, failedCount: 0, total: 0 };
    }

    const loginUuid = optionalString(
      response.pending_query?.login_uuid_fk,
      response.login_uuid_fk,
      fallbackLoginUuid,
    );
    if (!loginUuid) throw new Error("login_uuid_fk is required");

    return executeKitchen({
      print_job: printJob,
      pending_query: response.pending_query,
      login_uuid_fk: loginUuid,
      device_code: printerCtx?.device_code,
      agent_id: printerCtx?.agent_id,
      print_mode: printerCtx?.print_mode,
      onProgress,
    });
  }

  // ใบเสร็จยกเลิกใช้ document executor เพื่อ ACK ปิดคิวเอกสาร แต่ backend จะ apply
  // สถานะ/stock หลัง ACK เฉพาะงานครัว จึงไม่เปลี่ยนผลยกเลิกที่ PATCH ทำเสร็จแล้ว
  // หากพิมพ์ไม่สำเร็จไม่ throw ทับผลธุรกิจ แค่รายงานผลกลับไปให้ toast รอง
  async function executeCancelReceiptPrint(
    response: Awaited<ReturnType<typeof cancelItem>>,
    fallbackLoginUuid: string,
    printerCtx?: PrinterDeviceContext | null,
  ) {
    const printJob = response.print_job;
    const printJobUuid = optionalString(
      printJob?.print_job_uuid,
      response.pending_query?.print_job_uuid,
    );
    if (!printJobUuid) return { successCount: 0, failedCount: 0, total: 0 };

    const loginUuid = optionalString(
      response.pending_query?.login_uuid_fk,
      fallbackLoginUuid,
    );
    if (!loginUuid) return { successCount: 0, failedCount: 0, total: 0 };

    return executeInvoice({
      print_job: printJob,
      pending_query: response.pending_query,
      login_uuid_fk: loginUuid,
      device_code: printerCtx?.device_code,
      agent_id: printerCtx?.agent_id,
      print_mode: printerCtx?.print_mode,
    });
  }

  // Backend ยืนยัน order ก่อนส่งงานพิมพ์ จึงต้องแยกข้อความสถานะธุรกิจ
  // ออกจากผลการพิมพ์ เพื่อไม่ให้ผู้ใช้เข้าใจว่า order ยังไม่ยืนยันเมื่อ printer ล่ม
  function showKitchenConfirmResult(result: {
    successCount: number;
    failedCount: number;
    total: number;
    errorMessage?: string;
    pending?: boolean;
  }) {
    const outcome = kitchenConfirmPrintOutcome(result);

    if (outcome === "queued") {
      showToast({ title: t("orderQueue.kitchenPrintQueued"), tone: "info" });
      return;
    }

    if (outcome === "incomplete") {
      const printProgress = result.total > 0
        ? t("pos.confirmAllPrintProgress", {
            success: result.successCount,
            total: result.total,
          })
        : "";
      showToast({
        title: t("pos.kitchenPrintIncomplete"),
        description: [
          printProgress,
          result.failedCount > 0
            ? `${t("report.printFailed")} ${result.failedCount}/${result.total || result.failedCount}`
            : "",
          result.errorMessage,
        ]
          .filter(Boolean)
          .join(" — "),
        tone: "warning",
      });
      return;
    }

    showToast({ title: t("pos.orderConfirmed"), tone: "success" });
  }

  async function confirmNewOrder() {
    if (
      !user?.uuid ||
      !confirmGroups.length ||
      cartActionsLocked ||
      kitchenConfirmationInFlightRef.current
    ) return;

    const isCurrentSession = createSessionGuard();
    kitchenConfirmationInFlightRef.current = true;
    setConfirming(true);
    beginKitchenConfirmation();
    await runKitchenConfirmation({
      isCurrent: isCurrentKitchenView,
      confirmAndPrint: async (closeLoading) => {
        const printResult: {
          successCount: number;
          failedCount: number;
          total: number;
          errorMessage?: string;
          pending?: boolean;
        } = { successCount: 0, failedCount: 0, total: 0, pending: false };
        const setProgress = (
          completed: number,
          label: string,
          printProgress?: { successCount: number; total: number },
        ) => {
          if (!isCurrentKitchenView()) return;
          const safeCompleted = Math.min(
            completed,
            CONFIRM_ORDER_PROGRESS_TOTAL,
          );
          const printTotal = Math.max(0, Math.floor(printProgress?.total ?? 0));
          setConfirmAllProgress({
            completed: safeCompleted,
            label,
            ...(printTotal > 0
              ? {
                  printSuccessCount: Math.min(
                    Math.max(0, Math.floor(printProgress?.successCount ?? 0)),
                    printTotal,
                  ),
                  printTotal,
                }
              : {}),
            total: CONFIRM_ORDER_PROGRESS_TOTAL,
          });
        };

        setProgress(
          confirmOrderProgressStep({ phase: "preparing" }),
          t("pos.confirmAllPreparing"),
        );

        for (const [groupIndex, group] of confirmGroups.entries()) {
          if (!isCurrentSession()) return;
          setProgress(
            confirmOrderProgressStep({
              groupCount: confirmGroups.length,
              groupIndex,
              phase: "confirming",
            }),
            t("pos.confirmAllConfirming"),
          );
          const response = await confirmKitchen({
            order_uuid: group.orderUuid,
            login_uuid_fk: user.uuid,
            order_item_uuids: group.itemUuids,
            device_code: activePrinterContext?.device_code,
            agent_id: activePrinterContext?.agent_id,
            print_mode: activePrinterContext?.print_mode,
          });
          if (!isCurrentSession()) return;

          const result = await executeKitchenAck(
            response,
            user.uuid,
            activePrinterContext,
            createKitchenPrintProgressHandler({
              onProgress: (progress) => {
                const label =
                  progress.phase === "fetching"
                    ? t("pos.confirmAllFetchingPrintJobs")
                    : t("pos.confirmAllPrinting");

                setProgress(
                  confirmOrderProgressStep({
                    groupCount: confirmGroups.length,
                    groupIndex,
                    phase:
                      progress.phase === "fetching" ? "fetching" : "printing",
                    printingCompleted: progress.completed,
                    printingTotal: progress.total,
                  }),
                  label,
                  {
                    successCount:
                      printResult.successCount + progress.successCount,
                    total: printResult.total + progress.total,
                  },
                );
              },
              onDeliveryComplete:
                groupIndex === confirmGroups.length - 1 &&
                printResult.successCount === printResult.total &&
                printResult.failedCount === 0 &&
                !printResult.pending &&
                !printResult.errorMessage
                  ? closeLoading
                  : undefined,
            }),
          );
          printResult.successCount += result.successCount;
          printResult.failedCount += result.failedCount;
          printResult.total += result.total;
          printResult.pending = printResult.pending || result.pending === true;
          if (result.errorMessage) printResult.errorMessage = result.errorMessage;

          setProgress(
            confirmOrderProgressStep({
              groupCount: confirmGroups.length,
              groupIndex,
              phase: "group-complete",
            }),
            t("pos.confirmAllPrinting"),
            {
              successCount: printResult.successCount,
              total: printResult.total,
            },
          );
        }

        if (isCurrentKitchenView()) showKitchenConfirmResult(printResult);
      },
      onConfirmationError: (error) => {
        showToast({
          title: t("pos.orderConfirmFailed"),
          description: error instanceof Error ? error.message : "",
          tone: "error",
        });
      },
      closeLoading: () => {
        setConfirming(false);
        setConfirmAllProgress(null);
        setSynchronizingKitchenConfirmation(true);
      },
      refresh: onTableActionComplete,
      onRefreshError: showKitchenCartRefreshError,
      release: () => {
        if (isCurrentSession()) endKitchenConfirmation();
        setSynchronizingKitchenConfirmation(false);
        kitchenConfirmationInFlightRef.current = false;
      },
    });
  }

  async function confirmSingleItemToKitchen(item: CartItem) {
    const itemUuid = cartItemActionUuid(item);
    const orderUuid = cartOrderUuidForItem(orders, item);
    if (
      !user?.uuid ||
      !orderUuid ||
      !itemUuid ||
      cartActionsLocked ||
      kitchenConfirmationInFlightRef.current
    ) return;

    const isCurrentSession = createSessionGuard();
    kitchenConfirmationInFlightRef.current = true;
    setActingItemUuid(itemUuid);
    setConfirmingItemStage("confirming");
    beginKitchenConfirmation();
    await runKitchenConfirmation({
      isCurrent: isCurrentKitchenView,
      confirmAndPrint: async (closeLoading) => {
        const response = await confirmKitchen({
          order_uuid: orderUuid,
          login_uuid_fk: user.uuid,
          order_item_uuids: cartItemActionUuids(item),
          device_code: activePrinterContext?.device_code,
          agent_id: activePrinterContext?.agent_id,
          print_mode: activePrinterContext?.print_mode,
        });
        if (!isCurrentSession()) return;
        const result = await executeKitchenAck(
          response,
          user.uuid,
          activePrinterContext,
          createKitchenPrintProgressHandler({
            onProgress: (progress) => {
              if (isCurrentKitchenView()) setConfirmingItemStage(
                progress.phase === "fetching" ? "fetching" : "printing",
              );
            },
            onDeliveryComplete: closeLoading,
          }),
        );
        if (isCurrentKitchenView()) showKitchenConfirmResult(result);
      },
      onConfirmationError: (error) => {
        showToast({
          title: t("pos.confirmToKitchenFailed"),
          description: error instanceof Error ? error.message : "",
          tone: "error",
        });
      },
      closeLoading: () => {
        setActingItemUuid(null);
        setConfirmingItemStage(null);
        setSynchronizingKitchenConfirmation(true);
      },
      refresh: onCartRefresh,
      onRefreshError: showKitchenCartRefreshError,
      release: () => {
        if (isCurrentSession()) endKitchenConfirmation();
        setSynchronizingKitchenConfirmation(false);
        kitchenConfirmationInFlightRef.current = false;
      },
    });
  }

  function showKitchenCartRefreshError(error: unknown) {
    showToast({
      title: t("pos.cartUpdateFailed"),
      description: error instanceof Error ? error.message : "",
      tone: "error",
    });
  }

  // ปริ้นครัวซ้ำ — คนละ endpoint/response shape จาก confirmKitchen (ดู
  // ReconfirmToKitchenResponse) แต่ print_job/pending_query/print_queue_error
  // เป็น pattern เดียวกัน จึงยิงผ่าน executeKitchen (document executor เดิม) ได้เลย
  async function executeReconfirmAck(
    response: Awaited<ReturnType<typeof reconfirmKitchen>>,
    fallbackLoginUuid: string,
    printerCtx?: PrinterDeviceContext | null,
  ) {
    const printJob = response.print_job ?? undefined;
    const printJobUuid = optionalString(
      printJob?.print_job_uuid,
      response.pending_query?.print_job_uuid,
    );
    if (!printJobUuid) {
      return response.print_queue_error?.message
        ? {
            successCount: 0,
            failedCount: 1,
            total: 1,
            errorMessage: response.print_queue_error.message,
          }
        : { successCount: 0, failedCount: 0, total: 0 };
    }

    const loginUuid = optionalString(
      response.pending_query?.login_uuid_fk,
      response.login_uuid_fk,
      fallbackLoginUuid,
    );
    if (!loginUuid) throw new Error("login_uuid_fk is required");

    return executeKitchen({
      print_job: printJob,
      pending_query: response.pending_query ?? undefined,
      login_uuid_fk: loginUuid,
      device_code: printerCtx?.device_code,
      agent_id: printerCtx?.agent_id,
      print_mode: printerCtx?.print_mode,
    });
  }

  function showReprintKitchenResult(
    response: Awaited<ReturnType<typeof reconfirmKitchen>>,
    result: {
      successCount: number;
      failedCount: number;
      total: number;
      errorMessage?: string;
      pending?: boolean;
    },
  ) {
    if (result.failedCount > 0) {
      showToast({
        title: t("pos.reprintKitchenFailed"),
        description: [
          `${t("report.printFailed")} ${result.failedCount}/${result.total || result.failedCount}`,
          result.errorMessage,
        ]
          .filter(Boolean)
          .join(" — "),
        tone: "error",
      });
      return;
    }

    if (result.pending) {
      showToast({ title: t("orderQueue.kitchenPrintQueued"), tone: "info" });
      return;
    }

    // backend ตอบ success แต่ไม่มีเครื่องพิมพ์ map ไว้เลย (no_printer_total > 0) —
    // ไม่ใช่ error ทางเทคนิค แต่ก็ไม่ได้พิมพ์อะไรจริง ใช้ message ของ backend เอง
    if ((response.reprint_summary?.no_printer_total ?? 0) > 0) {
      showToast({
        title: t("pos.reprintKitchenFailed"),
        description: response.message,
        tone: "error",
      });
      return;
    }

    showToast({ title: t("common.printSuccess"), tone: "success" });
  }

  async function reprintSingleItemToKitchen(item: CartItem) {
    const itemUuid = cartItemActionUuid(item);
    const orderUuid = cartOrderUuidForItem(orders, item);
    if (!user?.uuid || !orderUuid || !itemUuid || cartActionsLocked || kitchenReprintInFlightRef.current) return;
    const release = checkoutDocumentActionGuard.acquire(JSON.stringify([
      "kitchen-reprint", user.uuid, orderUuid, [...cartItemActionUuids(item)].sort(),
    ]));
    if (!release) {
      showToast({ title: t("common.printing"), description: t("common.printingDescription"), tone: "info" });
      return;
    }

    const isCurrentSession = createSessionGuard();
    kitchenReprintInFlightRef.current = true;
    setActingItemUuid(itemUuid);
    setPrintingItemUuid(itemUuid);
    try {
      const response = await reconfirmKitchen({
        order_uuid: orderUuid,
        login_uuid_fk: user.uuid,
        order_item_uuids: cartItemActionUuids(item),
        device_code: activePrinterContext?.device_code,
        agent_id: activePrinterContext?.agent_id,
        print_mode: activePrinterContext?.print_mode,
      });
      if (!isCurrentSession()) return;
      const result = await executeReconfirmAck(response, user.uuid, activePrinterContext);
      if (isCurrentKitchenView()) showReprintKitchenResult(response, result);
    } catch (error) {
      if (!isCurrentKitchenView()) return;
      showToast({
        title: t("pos.reprintKitchenFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      release();
      kitchenReprintInFlightRef.current = false;
      if (isCurrentKitchenView()) {
        setActingItemUuid(null);
        setPrintingItemUuid(null);
      }
    }
  }

  async function confirmItemAction(cancelQuantity?: number) {
    if (!itemActionTarget || !actionTargetUuid || actingItemUuid || itemActionInFlightRef.current) return;
    if (itemActionTarget.action === "cancel" && !canCancelKitchen) {
      setItemActionTarget(null);
      return;
    }
    const isCurrentSession = createSessionGuard();
    itemActionInFlightRef.current = true;

    setActingItemUuid(actionTargetUuid);
    try {
      // Refresh before destructive actions; the dialog may have been opened
      // before another terminal changed or removed this item's persisted row.
      const expectedOrderUuid = firstCartOrderUuid(orders);
      await onTableActionComplete();
      if (!isCurrentSession()) return;
      const latestCart = primaryCartOrder(usePosStore.getState().cart);
      const latestOrders = cartOrders(latestCart);
      const currentItem = firstCartOrderUuid(latestOrders) === expectedOrderUuid
        ? currentCartItemAction(visibleCartItems(latestCart), actionTargetUuid, itemActionTarget.action, currentKitchenCancelPermission())
        : null;
      if (!currentItem) throw new CartItemActionUnavailableError();
      setItemActionTarget({ action: itemActionTarget.action, item: currentItem });
      const currentIsSet = Boolean(currentItem.set_instance_uuid);
      const successKey = itemActionTarget.action === "delete" ? "pos.itemActionSuccess" : "pos.itemCancelSuccess";
      let cancellation: Awaited<ReturnType<typeof cancelItem>> | undefined;
      if (itemActionTarget.action === "delete") {
        await deleteItem(actionTargetUuid);
      } else {
        const availableQuantity = cartItemQty(currentItem);
        if (!currentIsSet && (
          !Number.isInteger(cancelQuantity) ||
          Number(cancelQuantity) < 1 ||
          Number(cancelQuantity) > availableQuantity
        )) {
          throw new Error(
            t("pos.cancelItemQuantityHelp", { max: availableQuantity }),
          );
        }
        cancellation = await cancelItem({
          order_it_uuid: actionTargetUuid,
          ...(currentIsSet
            ? {}
            : { order_it_qty: Number(cancelQuantity) }),
          login_uuid_fk: user?.uuid,
        });
      }
      setItemActionTarget(null);
      showToast({ title: t(successKey), tone: "success" });
      const committedCancellation = cancellation;
      const outcome = await finishCommittedCartItemAction({
        invalidate: () => {
          const store = usePosStore.getState();
          if (firstCartOrderUuid(cartOrders(primaryCartOrder(store.cart))) === expectedOrderUuid) store.invalidateCart();
        },
        refresh: onTableActionComplete,
        print: committedCancellation
          ? () => executeCancelReceiptPrint(committedCancellation, user?.uuid ?? "", activePrinterContext)
          : undefined,
      });
      if (outcome.refreshError) {
        showToast({ title: t("pos.cartUpdateFailed"), description: outcome.refreshError instanceof Error ? outcome.refreshError.message : "", tone: "error" });
      }
      if (outcome.printError) {
        showToast({ title: t("report.printFailed"), description: outcome.printError instanceof Error ? outcome.printError.message : "", tone: "info" });
      }
      const cancelPrintResult = outcome.printResult;
      if (cancelPrintResult && cancelPrintResult.failedCount > 0) {
        showToast({
          title: t("report.printFailed"),
          description: [
            `${cancelPrintResult.failedCount}/${cancelPrintResult.total || cancelPrintResult.failedCount}`,
            cancelPrintResult.errorMessage,
          ]
            .filter(Boolean)
            .join(" — "),
          tone: "info",
        });
      }
    } catch (error) {
      if (error instanceof CartItemActionUnavailableError || isMissingCartItemError(error)) {
        setItemActionTarget(null);
        try {
          if (!(error instanceof CartItemActionUnavailableError)) await onTableActionComplete();
          showToast({ title: t("pos.itemActionUnavailable"), description: t("pos.itemActionReloaded"), tone: "info" });
        } catch (refreshError) {
          showToast({ title: t("pos.itemActionFailed"), description: refreshError instanceof Error ? refreshError.message : "", tone: "error" });
        }
        return;
      }
      showToast({
        title: t("pos.itemActionFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      itemActionInFlightRef.current = false;
      setActingItemUuid(null);
    }
  }

  function openNoteDialog(item: CartItem) {
    setNoteTarget(item);
    setNoteDraft(optionalString(item.detail?.order_it_note) ?? "");
  }

  function openItemDiscountDialog(item: CartItem) {
    if (!userCanManageDiscounts) return;

    const value = optionalNumber(item.detail?.order_it_discount_value);
    setItemDiscountTarget(item);
    setItemDiscountDraft({
      type: normalizeDiscountType(item.detail?.order_it_discount_type, value),
      value: value !== null ? String(value) : "",
    });
  }

  function openBillDiscountDialog() {
    if (!hasSelectedTable || !userCanManageDiscounts) return;

    const order = orders.find((entry) => optionalString(entry.order_uuid));
    const value = optionalNumber(order?.order_discount_value);
    setBillDiscountDraft({
      type: normalizeDiscountType(order?.order_discount_type, value),
      value: value !== null ? String(value) : "",
    });
    setBillDiscountOpen(true);
  }

  async function saveNote() {
    const itemUuid = noteTarget ? cartItemActionUuid(noteTarget) : null;
    if (!itemUuid || actingItemUuid) return;

    setActingItemUuid(itemUuid);
    try {
      await updateNote({ order_it_uuid: itemUuid, order_it_note: noteDraft });
      await onCartRefresh();
      showToast({ title: t("pos.noteUpdated"), tone: "success" });
      setNoteTarget(null);
      setNoteDraft("");
    } catch (error) {
      showToast({
        title: t("pos.noteUpdateFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      setActingItemUuid(null);
    }
  }

  async function saveItemDiscount() {
    const itemUuid = itemDiscountTarget
      ? cartItemActionUuid(itemDiscountTarget)
      : null;
    if (!itemUuid || itemDiscountValue === null || actingItemUuid || !userCanManageDiscounts)
      return;

    setActingItemUuid(itemUuid);
    try {
      await applyItemDiscount({
        order_item_uuid: itemUuid,
        order_it_discount_type: itemDiscountDraft.type,
        order_it_discount_value: itemDiscountValue,
      });
      await onCartRefresh();
      showToast({ title: t("pos.discountUpdated"), tone: "success" });
      setItemDiscountTarget(null);
      setItemDiscountDraft({ type: "PCT", value: "" });
    } catch (error) {
      showToast({
        title: t("pos.discountUpdateFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      setActingItemUuid(null);
    }
  }

  async function saveBillDiscount() {
    if (
      !hasSelectedTable ||
      !currentOrderUuid ||
      billDiscountValue === null ||
      billDiscountPending ||
      !userCanManageDiscounts
    )
      return;

    setBillDiscountPending(true);
    try {
      await applyBillDiscount({
        order_uuid: currentOrderUuid,
        order_discount_type: billDiscountDraft.type,
        order_discount_value: billDiscountValue,
      });
      await onCartRefresh();
      showToast({ title: t("pos.discountUpdated"), tone: "success" });
      setBillDiscountOpen(false);
      setBillDiscountDraft({ type: "PCT", value: "" });
    } catch (error) {
      showToast({
        title: t("pos.discountUpdateFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      setBillDiscountPending(false);
    }
  }

  async function markItemServed(item: CartItem) {
    const itemUuid = cartItemActionUuid(item);
    if (!itemUuid || cartActionsLocked) return;

    setActingItemUuid(itemUuid);
    try {
      await confirmServed({ order_it_uuid: itemUuid });
      await onCartRefresh();
      showToast({ title: t("pos.servedUpdated"), tone: "success" });
    } catch (error) {
      showToast({
        title: t("pos.servedUpdateFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    } finally {
      setActingItemUuid(null);
    }
  }

  function openFullPayment() {
    if (!selectedTable || !userCanManagePayments) return;

    if (!cartOrdersBelongToTable(orders, selectedTable)) {
      showToast({ title: t("pos.paymentMissingOrder"), tone: "error" });
      return;
    }

    setPaymentContext({
      kind: "full",
      orders,
      summary,
      tableUuid: selectedTable.table_uuid,
    });
  }

  function toggleSplitItem(item: CartItem) {
    const itemUuid = cartItemActionUuid(item);
    const itemOrderUuid = cartOrderUuidForItem(orders, item);
    if (
      !canSelectSplitItems ||
      !itemUuid ||
      !itemOrderUuid ||
      !isSplitPaymentEligibleItem(item)
    )
      return;

    setSplitSelectedItemUuids((current) => {
      const currentSelection = splitPaymentSelection(orders, current);
      if (
        !current.has(itemUuid) &&
        currentSelection?.orderUuid &&
        currentSelection.orderUuid !== itemOrderUuid
      ) {
        return new Map([[itemUuid, cartItemQty(item)]]);
      }

      const next = new Map(current);
      if (next.has(itemUuid)) {
        next.delete(itemUuid);
      } else {
        // ค่าเริ่มต้นตอนติ๊กเลือก = จำนวนเต็มของรายการ ผู้ใช้ค่อยลดด้วย stepper
        // ถ้าต้องการแยกจ่ายแค่บางส่วน (เช่น เบียร์ 10 ขวด จ่ายก่อน 2 ขวด)
        next.set(itemUuid, cartItemQty(item));
      }
      return next;
    });
  }

  function setSplitItemQuantity(item: CartItem, quantity: number) {
    const itemUuid = cartItemActionUuid(item);
    if (!canSelectSplitItems || !itemUuid) return;

    const fullQty = cartItemQty(item);
    const clamped = Math.min(Math.max(Math.round(quantity), 1), fullQty);

    setSplitSelectedItemUuids((current) => {
      if (!current.has(itemUuid) || current.get(itemUuid) === clamped)
        return current;
      const next = new Map(current);
      next.set(itemUuid, clamped);
      return next;
    });
  }

  function requestSelectedSplitPayment() {
    if (!selectedTable) return;

    if (!splitSelection) {
      showToast({ title: t("pos.splitPaymentSelectRequired"), tone: "error" });
      return;
    }
    if (!canPaySplitSelection) return;
    if (!cartOrdersBelongToTable(splitSelection.orders, selectedTable)) {
      showToast({ title: t("pos.paymentMissingOrder"), tone: "error" });
      return;
    }

    setPaymentContext({
      kind: "split",
      orders: splitSelection.orders,
      splitBillItemUuids: splitSelection.orderItemUuids,
      summary: splitSelection.summary,
      tableUuid: selectedTable.table_uuid,
    });
  }

  function handleTabChange(value: string) {
    if (!hasSelectedTable) return;

    const nextTab = value as CartTab;
    if (nextTab === activeTab) return;

    setActiveTab(nextTab);
    if (nextTab !== "history") {
      setSplitSelectedItemUuids(new Map());
    }
    void onCartRefresh().catch((error) => {
      showToast({
        title: t("pos.orderFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
    });
  }

  function openEmployeeOrderPage() {
    if (!selectedTable) return;

    const params = new URLSearchParams({
      table_uuid: selectedTable.table_uuid,
      table_name: selectedTable.table_name,
    });

    router.replace(`/posAll/order?${params.toString()}`);
  }

  function openTableActions() {
    if (!hasSelectedTable) return;
    setTableActionsOpen(true);
  }

  function openTableQr() {
    if (!hasSelectedTable) return;
    setTableQrOpen(true);
  }

  function openBranchMenuQr() {
    setBranchMenuQrOpen(true);
  }

  async function handlePaymentCompleted() {
    if (paymentContext?.kind === "split") {
      setSplitSelectedItemUuids(new Map());
    } else if (paymentContext?.kind === "full" && user?.store_table_status === 2) {
      // ร้านไม่มีโต๊ะ: จ่ายเงินเต็มบิลแล้ว เลิกยึด order_uuid เดิม รอบถัดไปเปิดบิลใหม่
      // (split ยังไม่เคลียร์ เพราะอาจเหลือรายการค้างจ่ายอยู่ใน order เดียวกัน)
      usePosStore.getState().setCounterOrderUuid("");
    }
    if (onPaymentCompleted) {
      await onPaymentCompleted();
      return;
    }
    await onTableActionComplete();
  }

  function canConfirmKitchenItem(item: CartItem) {
    return Boolean(
      user?.uuid &&
      cartItemActionUuid(item) &&
      cartOrderUuidForItem(orders, item),
    );
  }

  function canMutateItem(item: CartItem) {
    return !isNewOrderCartItem(item) || isDraftOwnedBy(item, user?.uuid ?? "");
  }

  function canSplitItem(item: CartItem) {
    return (
      isSplitPaymentEligibleItem(item) &&
      Boolean(cartOrderUuidForItem(orders, item))
    );
  }

  function openItemAction(action: CartItemAction, item: CartItem) {
    if (action === "cancel" && !canCancelKitchen) return;
    setItemActionTarget({ action, item });
  }

  return {
    actionTargetIsSet,
    actionTargetUuid,
    activeTab,
    actingItemUuid,
    billDiscountDraft,
    billDiscountMaxAmount,
    billDiscountOpen,
    billDiscountPending,
    billDiscountValue,
    billDiscountValueLabel,
    canConfirm,
    canConfirmKitchenItem,
    canManageDiscounts: userCanManageDiscounts,
    canMutateItem,
    canPayBill,
    canPaySplitSelection,
    canSelectSplitItems,
    canSplitItem,
    cartActionsLocked,
    changeCartItemQty,
    confirmAllProgress,
    confirming,
    confirmingItemStage,
    confirmItemAction,
    confirmNewOrder,
    confirmSingleItemToKitchen,
    reprintSingleItemToKitchen,
    currentOrderUuid,
    customerDisplay,
    depositDialogOpen,
    displayItems,
    displaySummary,
    handlePaymentCompleted,
    handleTabChange,
    hasSelectedTable,
    historyItems,
    invoice,
    itemActionTarget,
    itemDiscountDraft,
    itemDiscountMaxAmount,
    itemDiscountTarget,
    itemDiscountValue,
    language,
    branchMenuQrOpen,
    markItemServed,
    newOrderDisplayItems,
    newOrderItems,
    noteDraft,
    noteTarget,
    openBillDiscountDialog,
    openBranchMenuQr,
    openEmployeeOrderPage,
    openFullPayment,
    openItemAction,
    openItemDiscountDialog,
    openNoteDialog,
    openQuantityDialog,
    openTableActions,
    openTableQr,
    paymentContext,
    printingItemUuid,
    quantityPending,
    quantityOverrides,
    quantityTarget,
    requestSelectedSplitPayment,
    saveBillDiscount,
    saveItemDiscount,
    saveNote,
    selectedTable,
    serviceLabel,
    setBillDiscountDraft,
    setBillDiscountOpen,
    setBranchMenuQrOpen,
    setItemActionTarget,
    setItemDiscountDraft,
    setItemDiscountTarget,
    setNoteDraft,
    setNoteTarget,
    setDepositDialogOpen,
    setPaymentContext,
    setPaymentAccountQrUrl,
    setQuantityTarget,
    setSplitItemQuantity,
    setTableActionsOpen,
    setTableQrOpen,
    splitSelectedCount,
    splitSelectedItemUuids,
    splitSelectedTotal,
    submitQuantityChange,
    summary,
    tableActionsOpen,
    tableQrOpen,
    taxLabel,
    toggleSplitItem,
    updatingItemUuid,
    user,
    visibleItemCount,
    waitingItems,
  };
}

export type SelectedTableCartPanelWorkflow = ReturnType<
  typeof useSelectedTableCartPanelWorkflow
>;
