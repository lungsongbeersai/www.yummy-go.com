import { apiRequest } from "@/lib/api";
import { toApiLanguage } from "@/lib/language";
import type {
  ApiFetchCateProductsResponse,
  ApiProdItemResponse,
} from "@/services/pos/api-types";
import {
  mapApiProdItem,
  normalizeFetchCateProductsResponse,
} from "@/services/pos/normalizers";
import { requiredItems, requiredText } from "@/services/shared/validators";
import type {
  BillDiscountInput,
  BillDiscountResponse,
  BranchMenuQRResponse,
  CancelOrderItemInput,
  CancelOrderItemResponse,
  CartOrder,
  CleanupDraftOrderItemsInput,
  CleanupDraftOrderItemsResponse,
  ConfirmOrderItemServedInput,
  ConfirmToKitchenInput,
  ConfirmToKitchenResponse,
  CreateBranchMenuQRRequest,
  CreateOrderInput,
  CreateOrderResponse,
  CreateTableQRRequest,
  CreateTableQRResponse,
  DeleteOrderItemResponse,
  FetchCartParams,
  FetchCartResponse,
  FetchCateProductsParams,
  FetchJoinMoveTableParams,
  FetchJoinMoveTableResponse,
  FetchPosParams,
  GetProdItemParams,
  InitOrderWithoutTableInput,
  HeldOrderActionResponse,
  HeldOrdersResponse,
  InitOrderWithoutTableResponse,
  ItemDiscountInput,
  ItemDiscountResponse,
  JoinTableMultiInput,
  JoinTableMultiResponse,
  MoveTableInput,
  MoveTableResponse,
  OrderHistory,
  OrderItem,
  PaymentInput,
  PaymentResponse,
  PosResponse,
  PrintInvoiceRequest,
  PrintInvoiceResponse,
  ReconfirmToKitchenInput,
  ReconfirmToKitchenResponse,
  ReprintReceiptRequest,
  ReprintReceiptResponse,
  SplitBillInput,
  SplitBillResponse,
  UpdateOrderNoteInput,
  UpdateOrderNoteResponse,
  UpdateQtyInput,
  UpdateQtyResponse
} from "@/services/pos/types";

function buildFetchCateProductsQuery(params: FetchCateProductsParams) {
  return {
    branch_uuid_fk: params.branchUuidFk,
    ...(params.cateUuid !== undefined ? { cate_uuid: params.cateUuid } : {}),
    ...(params.statusSortFk !== undefined
      ? { status_sort_fk: params.statusSortFk }
      : {}),
    lang: toApiLanguage(params.lang),
    search: params.search ?? "",
  };
}

function buildGetProdItemBody(params: GetProdItemParams) {
  return {
    prod_uuid: params.prodUuid,
    lang: toApiLanguage(params.lang),
  };
}

export async function getPosTables(params: FetchPosParams) {
  requiredText(params.branch_uuid_fk, "branch_uuid_fk");
  return apiRequest<PosResponse>("get", "/api/v1/posAll/fetch_table", {
    params: { ...params, lang: toApiLanguage(params.lang) }
  });
}

export async function fetchCateProducts(params: FetchCateProductsParams) {
  requiredText(params.branchUuidFk, "branch_uuid_fk");
  const response = await apiRequest<ApiFetchCateProductsResponse>(
    "get",
    "/api/v1/posAll/fetch_cate_products",
    {
      params: buildFetchCateProductsQuery(params),
    },
  );
  return normalizeFetchCateProductsResponse(response);
}

export async function getProdItem(params: GetProdItemParams) {
  const result = await apiRequest<ApiProdItemResponse>(
    "post",
    "/api/v1/posAll/get_prod_item",
    {
      data: buildGetProdItemBody(params),
    },
  );
  return mapApiProdItem(result.data);
}

export function createOrder(input: CreateOrderInput) {
  requiredItems(input.items);
  return apiRequest<CreateOrderResponse>("post", "/api/v1/posAll/create_order", { data: input });
}

// ร้านไม่มีโต๊ะ: backend ผูกบิลที่เปิดค้างไว้กับ login token ของแคชเชียร์เอง
// เรียกตอนเข้าหน้าออเดอร์เพื่อสร้างบิลใหม่หรือดึงบิลเดิมที่ยังไม่จ่ายเงินกลับมาต่อ
export function initOrderWithoutTable(input: InitOrderWithoutTableInput) {
  return apiRequest<InitOrderWithoutTableResponse>("post", "/api/v1/posAll/init_order_without_table", { data: input });
}

export const holdOrder = (orderUuid: string) =>
  apiRequest<HeldOrderActionResponse>("post", "/api/v1/posAll/hold_order", {
    data: { order_uuid: orderUuid }
  });

export const fetchHeldOrders = () =>
  apiRequest<HeldOrdersResponse>("get", "/api/v1/posAll/held_orders");

export const resumeHeldOrder = (orderUuid: string) =>
  apiRequest<HeldOrderActionResponse>("post", "/api/v1/posAll/resume_held_order", {
    data: { order_uuid: orderUuid }
  });

export const updateOrderItemQty = (input: UpdateQtyInput) =>
  apiRequest<UpdateQtyResponse>("patch", "/api/v1/posAll/order_item/update_qty", { data: input });

export const applyItemDiscount = (input: ItemDiscountInput) =>
  apiRequest<ItemDiscountResponse>("patch", "/api/v1/posAll/item_discount", { data: input });

export const applyBillDiscount = (input: BillDiscountInput) =>
  apiRequest<BillDiscountResponse>("patch", "/api/v1/posAll/bill_discount", { data: input });

export const fetchCart = (params: FetchCartParams) =>
  apiRequest<FetchCartResponse>("get", "/api/v1/posAll/fetch_cart", {
    params: { ...params, lang: toApiLanguage(params.lang) }
  });

export const deleteOrderItem = (order_item_uuid: string) =>
  apiRequest<DeleteOrderItemResponse>("delete", "/api/v1/posAll/delete_order_item", {
    // Mirror the identifier in the body for clients/proxies that strip DELETE
    // query parameters while preserving the Backend's established query field.
    params: { order_it_uuid: order_item_uuid },
    data: { order_it_uuid: order_item_uuid }
  });

export const fetchJoinMoveTables = (params: FetchJoinMoveTableParams) =>
  apiRequest<FetchJoinMoveTableResponse>("get", "/api/v1/posAll/fetch_join_move_table", {
    params: { ...params, lang: toApiLanguage(params.lang) }
  });

export const moveTable = (input: MoveTableInput) =>
  apiRequest<MoveTableResponse>("post", "/api/v1/posAll/move_table", { data: input });

export const joinTableMulti = (input: JoinTableMultiInput) =>
  apiRequest<JoinTableMultiResponse>("post", "/api/v1/posAll/join_table_multi", { data: input });

export const confirmToKitchen = (input: ConfirmToKitchenInput) =>
  apiRequest<ConfirmToKitchenResponse>(
    "patch",
    input.order_item_uuids?.length
      ? "/api/v1/posAll/confirm_to_kitchen_batch"
      : "/api/v1/posAll/confirm_to_kitchen",
    {
      data: {
        order_uuid: input.order_uuid,
        login_uuid_fk: input.login_uuid_fk,
        lang: toApiLanguage(input.lang),
        device_code: input.device_code,
        agent_id: input.agent_id,
        print_mode: input.print_mode,
        ...(input.order_item_uuids?.length
          ? { order_item_uuids: input.order_item_uuids }
          : {}),
      },
    },
  );

// เอกสารพิมพ์ครัวซ้ำ — คนละ endpoint/method จาก confirm_to_kitchen (POST ไม่ใช่
// PATCH) เพราะไม่ apply สถานะ/ตัด stock ซ้ำ แค่ยิงรายการที่ยืนยันแล้วเข้าคิวพิมพ์ใหม่
export const reconfirmToKitchen = (input: ReconfirmToKitchenInput) =>
  apiRequest<ReconfirmToKitchenResponse>("post", "/api/v1/posAll/reconfirm_to_kitchen", {
    data: {
      order_uuid: input.order_uuid,
      order_item_uuids: input.order_item_uuids,
      login_uuid_fk: input.login_uuid_fk,
      lang: toApiLanguage(input.lang),
      device_code: input.device_code,
      agent_id: input.agent_id,
      print_mode: input.print_mode
    }
  });

export const confirmOrderItemServed = (input: ConfirmOrderItemServedInput) =>
  apiRequest<{ status: string; message: string }>("patch", "/api/v1/posAll/confirm_order_item_served", {
    data: input
  });

export const cancelOrderItem = (input: CancelOrderItemInput) =>
  apiRequest<CancelOrderItemResponse>("patch", "/api/v1/posAll/cancel_order_item", { data: input });

// ล้างเฉพาะ order_item ของผู้เรียก (login token) ที่ยังไม่ยืนยัน (WAITING_CONFIRM)
// บนบิลนี้ — เรียกเฉพาะเมื่อผู้ใช้เลือก "ออกจากโต๊ะ" จาก dialog ตอนออกจากหน้า
// (ดู use-draft-cleanup.ts) ไม่แตะรายการของพนักงานคนอื่นหรือที่ยืนยันไปแล้ว
export const cleanupDraftOrderItems = (input: CleanupDraftOrderItemsInput) =>
  apiRequest<CleanupDraftOrderItemsResponse>(
    "patch",
    "/api/v1/posAll/order_item/cleanup_draft",
    { data: input },
  );

export const updateOrderNote = (input: UpdateOrderNoteInput) =>
  apiRequest<UpdateOrderNoteResponse>("patch", "/api/v1/posAll/update_note", { data: input });

export const createPayment = (input: PaymentInput) =>
  apiRequest<PaymentResponse>("post", "/api/v1/posAll/payment", {
    data: { ...input, lang: toApiLanguage(input.lang) }
  });

export const splitBill = (input: SplitBillInput) =>
  apiRequest<SplitBillResponse>("post", "/api/v1/posAll/split_bill", { data: input });

export const createTableQR = (params: CreateTableQRRequest) =>
  apiRequest<CreateTableQRResponse>("get", "/api/v1/posAll/admin/create_table_qr", {
    params: {
      table_uuid: params.table_uuid,
      operation_uuid: params.operation_uuid,
      lang: toApiLanguage(params.lang),
      login_uuid_fk: params.login_uuid_fk,
      device_code: params.device_code,
      agent_id: params.agent_id,
      print_mode: params.print_mode,
      print: params.print
    }
  });

// สาขาเดียวมี "QR เมนู" ได้ token เดียวเสมอ (ไม่มี qr_ver ให้ regenerate) แต่คิวพิมพ์
// (print_job) ต้องมี device_code/agent_id เหมือน create_table_qr — ไม่งั้น backend
// คืน print_job: null พร้อม fallback_print แทน (ดู CreateBranchMenuQRRequest)
export const createBranchMenuQR = (params: CreateBranchMenuQRRequest) =>
  apiRequest<BranchMenuQRResponse>("get", "/api/v1/posAll/branch_menu_qr/create", {
    params: {
      operation_uuid: params.operation_uuid,
      lang: toApiLanguage(params.lang),
      login_uuid_fk: params.login_uuid_fk,
      device_code: params.device_code,
      agent_id: params.agent_id,
      print_mode: params.print_mode,
      print: params.print
    }
  });

export const printInvoice = (params: PrintInvoiceRequest) =>
  apiRequest<PrintInvoiceResponse>("post", "/api/v1/posAll/print_invoice", {
    data: {
      ...(typeof params.show_logo === "boolean" ? { show_logo: params.show_logo } : {}),
      login_uuid_fk: params.login_uuid_fk,
      order_uuid: params.order_uuid,
      operation_uuid: params.operation_uuid,
      account_uuid_fk: params.account_uuid_fk,
      lang: toApiLanguage(params.lang),
      document_type: params.document_type ?? "invoice",
      device_code: params.device_code,
      agent_id: params.agent_id,
      print_mode: params.print_mode
    }
  });

export const reprintReceipt = (params: ReprintReceiptRequest) =>
  apiRequest<ReprintReceiptResponse>("post", "/api/v1/posAll/reprint_receipt", {
    data: {
      ...(typeof params.show_logo === "boolean" ? { show_logo: params.show_logo } : {}),
      order_uuid: params.order_uuid,
      ...(params.payment_uuid ? { payment_uuid: params.payment_uuid } : {}),
      operation_uuid: params.operation_uuid,
      login_uuid_fk: params.login_uuid_fk,
      lang: toApiLanguage(params.lang),
      device_code: params.device_code,
      agent_id: params.agent_id,
      print_mode: params.print_mode
    }
  });

export function cartOrdersToHistory(orders: CartOrder[]): OrderHistory[] {
  return orders.map((order, index) => ({
    id: index + 1,
    timestamp: String(order.created_at ?? new Date().toISOString()),
    items: (order.items ?? []) as OrderItem[],
    subtotal: Number(order.totals?.subtotal ?? order.totals?.total ?? 0)
  }));
}
