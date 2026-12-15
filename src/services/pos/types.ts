import type { ApiEntity } from "@/services/shared/types";
import {
  OrderChannelEnum as OrderChannelEnumValue,
  OrderItemStatus as OrderItemStatusValue,
  OrderSourceEnum as OrderSourceEnumValue,
  PaymentMethod as PaymentMethodValue,
  ProductImageStatus as ProductImageStatusValue,
  ProductSortStatus as ProductSortStatusValue,
  TableStatus as TableStatusValue,
} from "@/config/pos-constants";
import type {
  OrderChannel as OrderChannelType,
  OrderItemStatus as OrderItemStatusType,
  OrderSource as OrderSourceType,
  PaymentMethod as PaymentMethodType,
  ProductImageStatus as ProductImageStatusType,
  ProductSortStatus as ProductSortStatusType,
  TableStatus as TableStatusType,
} from "@/config/pos-constants";

export const ProductSortStatus = ProductSortStatusValue;
export type ProductSortStatus = ProductSortStatusType;

export const ProductImageStatus = ProductImageStatusValue;
export type ProductImageStatus = ProductImageStatusType;

export const TableStatus = TableStatusValue;
export type TableStatus = TableStatusType;

export const OrderItemStatus = OrderItemStatusValue;
export type OrderItemStatus = OrderItemStatusType;

export const OrderSourceEnum = OrderSourceEnumValue;
export type OrderSource = OrderSourceType;

export const OrderChannelEnum = OrderChannelEnumValue;
export type OrderChannel = OrderChannelType;

export const PaymentMethod = PaymentMethodValue;
export type PaymentMethod = PaymentMethodType;

export interface PosTable extends ApiEntity {
  table_uuid: string;
  table_name: string;
  table_status: number;
  datetime_in?: string | null;
  number_of_seats?: number | string | null;
  customer_order_state?: boolean;
}

export interface PosZone extends ApiEntity {
  zone_uuid: string;
  zone_name: string;
  tables: PosTable[];
}

export interface PosResponse extends ApiEntity {
  status: string;
  message: string;
  data: PosZone[];
}

export interface FetchPosParams {
  branch_uuid_fk: string;
  zone_uuid?: string;
  lang?: string;
}

export interface EmitTableStatusResponse extends ApiEntity {
  ok?: boolean;
  customer_order_state?: boolean;
}

export interface ProdDetail {
  proDetailUuid: string;
  proDetailId?: number | string;
  proDetailSort?: number | string;
  sizeUuidFk?: string;
  sizeName?: string;
  price?: number | string;
  proDetailSprice?: number | string;
  qtyStock?: number;
  proDetailQtyStock?: number | string;
  proDetailEnabled?: number;
  proDetailStatus?: number;
  cutStock?: number;
  proDetailCusQtyBuy?: number;
  proDetailCusQtyFree?: number;
  proDetailSDate?: string | null;
  proDetailEDate?: string | null;
  proDetailSTime?: string | null;
  proDetailETime?: string | null;
  defaultQty?: number;
  /** Maximum sauces/tastes selectable specifically for this SET option. */
  setTasteMaxSelect?: number | string;
  /** Sauces/tastes allowed when this SET option is selected. */
  setTastes?: ProdTaste[];
  /** Maximum child SET options selectable below this parent detail. */
  setChildOptionMaxSelect?: number | string;
  setOptionGroups?: ProdSetDetailOptionGroup[];
  // แถวหนึ่งเป็นสมาชิกได้หลายกลุ่มพร้อมกัน — [] = ไม่มีกลุ่ม (บังคับรวมเหมือนเดิม)
  setChoiceGroupUuidFks?: string[];
}

export interface ProdSetDetailOptionGroup {
  setDetailOptionGroupUuid: string;
  setChildOptionUuidFk?: string;
  groupName?: string;
  groupNameLa?: string;
  groupNameEng?: string;
  maxSelect?: number | string;
  groupSort?: number | string;
  tasteUuidFks?: string[];
  tastes?: ProdTaste[];
}

export interface ProdSetChoiceGroup {
  setChoiceGroupUuid: string;
  groupName?: string;
  groupNameLa?: string;
  groupNameEng?: string;
  maxSelect?: number | string;
  groupSort?: number | string;
}

export interface ProdTopping {
  prodToppingUuid: string;
  toppingUuidFk?: string;
  toppingUuid?: string;
  toppingName?: string;
  toppingNameLa?: string;
  toppingNameEng?: string;
  toppingPrice?: number | string;
  toppingEnabled?: number;
  toppingStatus?: number;
}

export interface ProdTaste {
  tasteUuid: string;
  prodUuidFk?: string;
  tasteName?: string;
  tasteNameLa?: string;
  tasteNameEng?: string;
  tasteStatus?: number | string;
  tasteSort?: number | string;
}

export interface ProdItem {
  prodUuid: string;
  prodCode?: string;
  prodName: string;
  prodStatusImge: ProductImageStatus;
  prodImage: string;
  prodColor?: string;
  prodPrice?: number | string;
  typeGroup?: string;
  uniteName?: string;
  prodSetPrice?: number | string | null;
  proDetailSprice?: number | string;
  prodToppingMaxSelect?: number | string;
  prodTasteMaxSelect?: number | string;
  hasTastes?: boolean;
  statusSortFk?: ProductSortStatus;
  details: ProdDetail[];
  toppings: ProdTopping[];
  tastes?: ProdTaste[];
  setChoiceGroups?: ProdSetChoiceGroup[];
}

export interface GetProdItemParams {
  prodUuid: string;
  lang?: string;
  cateUuid?: string;
  search?: string;
  statusSortFk?: ProductSortStatus;
}

export interface PosProduct {
  prodUuid: string;
  prodCode?: string;
  prodSort?: number | string;
  prodName: string;
  prodImage: string;
  prodStatusImge: ProductImageStatus;
  prodColor?: string;
  statusSortFk: ProductSortStatus;
  statusName?: string;
  promoState?: string;
  promoExpired?: boolean;
  promoMsg?: string;
  prodPrice?: number | string;
  typeGroup?: string;
  uniteName?: string;
  prodSetPrice?: number | string | null;
}

export interface CateProductItem extends PosProduct {
  proDetailSprice?: number | string;
  minPrice?: number | string;
  maxPrice?: number | string;
  canAdd: boolean;
  hasOptions: boolean;
  optionsMsg: string;
  soldOutManual?: boolean;
  soldOutMsg?: string;
  stockSoldOut?: boolean;
  stockAvailable?: boolean;
  countOptionAll: number;
  countOptionEnabled: number;
  countToppingEnabled: number;
  countTasteEnabled?: number;
  prodTasteMaxSelect?: number | string;
  hasTastes?: boolean;
  customerBuy?: number;
  customerFree?: number;
  proDetailUuid?: string;
}

export interface CateWithProducts {
  cateUuid: string;
  cateName: string;
  cateIcon?: string;
  products: CateProductItem[];
}

export interface FetchCateProductsResponse {
  status: string;
  message: string;
  lang?: string;
  search?: string;
  branchUuidFk?: string;
  specialProducts?: CateProductItem[];
  totalSpecial?: number;
  selectedCateUuid?: string;
  categories: CateWithProducts[];
  defaultCateUuid?: string;
  total?: number;
}

export interface FetchCateProductsParams {
  branchUuidFk: string;
  cateUuid?: string;
  search?: string;
  statusSortFk?: ProductSortStatus;
  lang?: string;
}

export interface CartToppingPayload {
  prod_topping_uuid_fk: string;
  topping_qty: number;
}

export interface OrderItemOption {
  label: string;
  qty: number;
  price?: number;
  type?: "size" | "taste" | "topping";
}

export interface OrderItem extends ApiEntity {
  id?: number;
  title?: string;
  price?: number;
  quantity?: number;
}

export interface OrderHistory extends ApiEntity {
  id: number;
  timestamp: string;
  items: OrderItem[];
  subtotal: number;
}

export type CreateOrderTopping = CartToppingPayload;

export interface CreateOrderTaste {
  taste_uuid_fk: string;
}

export interface CreateOrderItem extends ApiEntity {
  prod_detail_uuid_fk: string;
  set_instance_uuid?: string;
  /** Number of whole SETs selected in the product modal; child order_it_qty keeps its per-SET multiplier. */
  set_quantity?: number;
  /** Choice groups through which this SET detail was selected. [] marks an always-included detail. */
  set_choice_group_uuid_fks?: string[];
  set_option_group_selections?: Array<{
    set_detail_option_group_uuid_fk: string;
    taste_uuid_fks: string[];
  }>;
  order_it_qty: number;
  order_it_status: number;
  order_it_note?: string;
  toppings?: CreateOrderTopping[];
  tastes?: CreateOrderTaste[];
  prod_uuid_fk?: string;
  pro_detail_uuid_fk?: string;
  qty?: number;
}

export interface CreateOrderInput extends ApiEntity {
  table_uuid?: string;
  table_uuid_fk?: string;
  branch_uuid_fk: string;
  order_created_by: string;
  order_source: OrderSource;
  order_channel: OrderChannel;
  order_service_rate: number;
  order_vat_rate: number;
  login_uuid_fk?: string;
  lang?: string;
  items: CreateOrderItem[];
}

export interface CreateOrderResponse extends ApiEntity {
  status: string;
  message: string;
  order_uuid?: string;
}

// พักบิล (ร้านไม่มีโต๊ะ): บิลที่พักยังเป็น order_check_bill = 1 แต่ backend
// ข้ามมันตอนหา "บิลเปิดปัจจุบัน" ของแคชเชียร์
export interface HeldOrder extends ApiEntity {
  order_uuid: string;
  order_invoice?: string;
  order_hold: number;
  order_qty: number;
  order_total: number;
  order_grand_total: number;
  order_paid_total: number;
}

export interface HeldOrdersResponse extends ApiEntity {
  status: string;
  message: string;
  orders: HeldOrder[];
}

export interface HeldOrderActionResponse extends HeldOrder {
  status: string;
  message: string;
  branch_uuid_fk?: string;
}

export interface InitOrderWithoutTableInput extends ApiEntity {
  branch_uuid_fk: string;
  order_source: OrderSource;
  order_channel: OrderChannel;
}

// ร้านไม่มีโต๊ะ (store_table_status === 2): backend ผูก
// "บิลที่เปิดค้างอยู่" กับ login token ของแคชเชียร์เอง
// เรียกตอนเข้าหน้าออเดอร์เพื่อสร้างบิลใหม่ (created)
// หรือดึงบิลเดิมที่ยังไม่จ่ายเงินกลับมาต่อ (resumed)
// แทนการ persist order_uuid ฝั่ง client
export interface InitOrderWithoutTableResponse extends ApiEntity {
  status: string;
  message: string;
  created: boolean;
  resumed: boolean;
  mode: string;
  order_uuid: string;
  order_invoice?: string;
  branch_uuid_fk?: string;
  table_uuid_fk?: string | null;
  order_created_by?: string;
  order_status?: number;
  order_check_bill?: number;
  order_qty?: number;
  order_total?: number;
  order_grand_total?: number;
  order_paid_total?: number;
  order_balance?: number;
  store_uuid_fk?: string;
  store_table_status?: number;
  lak_rounding_version?: number;
  use_table?: boolean;
  show_table?: boolean;
}

export type ChangeType = "INCREASE" | "DECREASE";

export type UpdateQtyInput =
  | {
      order_item_uuid: string;
      change_type: ChangeType;
      change_qty: number;
      new_qty?: never;
    }
  | {
      order_item_uuid: string;
      new_qty: number;
      change_type?: never;
      change_qty?: never;
    };

export interface UpdateQtyResponse extends ApiEntity {}

export type DiscountTypeCode = "PCT" | "AMT";

export interface ItemDiscountInput extends ApiEntity {
  order_item_uuid: string;
  order_it_discount_type: DiscountTypeCode;
  order_it_discount_value: number;
}

export interface ItemDiscountResponse extends ApiEntity {}

export interface BillDiscountInput extends ApiEntity {
  order_uuid: string;
  order_discount_type: DiscountTypeCode;
  order_discount_value: number;
}

export interface BillDiscountResponse extends ApiEntity {}

export interface CartTotals extends ApiEntity {
  total?: number;
  subtotal?: number;
  vat_rate?: number;
  order_qty?: number;
  order_total?: number;
  order_subtotal?: number;
  order_discount_amount?: number;
  order_item_discount_amount?: number;
  order_service_amount?: number;
  order_vat_status?: number;
  order_amount_before_vat?: number;
  order_vat_amount?: number;
  order_grand_total?: number;
}

export interface CartTopping extends ApiEntity {
  prod_topping_uuid?: string;
  prod_topping_uuid_fk?: string;
  topping_name?: string;
  topping_qty?: number;
  topping_price?: number;
  topping_line_total?: number;
  is_set_component?: boolean;
  set_child_options?: CartSetChildOption[];
  tastes?: CartTaste[];
}

export interface CartSetChildOption {
  set_detail_option_group_uuid_fk?: string;
  set_child_option_uuid_fk?: string;
  child_option_name_la?: string;
  child_option_name_eng?: string;
  group_name_la?: string;
  group_name_eng?: string;
  taste_uuid_fks?: string[];
}

export interface CartTaste extends ApiEntity {
  taste_uuid_fk?: string;
  taste_uuid?: string;
  taste_name?: string;
  taste_name_la?: string;
  taste_name_eng?: string;
}

export interface CartItemDetail extends ApiEntity {
  size_name?: string;
  order_it_qty?: number;
  set_quantity?: number;
  order_it_promo_sale_qty?: number;
  order_it_promo_free_qty?: number;
  total_receive_qty?: number;
  sale_qty?: number;
  free_qty?: number;
  unit_price?: number;
  topping_unit_total?: number;
  base_line_total?: number;
  topping_line_total?: number;
  order_it_discount_type?: string;
  order_it_discount_value?: number;
  order_it_discount_amount?: number;
  gross_total?: number;
  net_total?: number;
  order_it_note?: string;
  order_it_status?: number;
  order_it_status_text?: string;
  // login_uuid ของพนักงานที่เพิ่มรายการนี้ — ใช้แยก draft (WAITING_CONFIRM) ของ
  // แต่ละคนบนโต๊ะเดียวกัน ดู use-draft-cleanup.ts
  order_it_created_by?: string | null;
  // ชื่อแสดงผลของผู้สร้างรายการ; รายการจาก QR ลูกค้าจะได้คำว่า "ลูกค้า"
  order_it_created_by_name?: string | null;
  affects_total?: boolean;
}

export interface CartItem extends ApiEntity {
  order_item_uuid?: string;
  order_it_uuid?: string;
  order_it_uuids?: string[];
  order_it_statuses?: number[];
  // รายการเบิกของฝากถูกส่งมารวมใน fetch_cart เพื่อแสดงประวัติบนบิลเท่านั้น
  // ไม่มี order_it_uuid และห้ามนำไปคิดเงิน/ส่งครัว/แก้ไขเหมือน order item ปกติ
  is_deposit_redemption?: boolean;
  withdrawal_uuid?: string;
  deposit_uuid_fk?: string;
  deposit_no?: string;
  qty_withdrawn?: number;
  withdrawn_at?: string;
  chargeable?: boolean;
  set_instance_uuid?: string | null;
  set_quantity?: number;
  prod_uuid?: string;
  prod_uuid_fk?: string;
  pro_detail_uuid?: string;
  pro_detail_uuid_fk?: string;
  // 1 = สินค้าตัดสต๊อกจริง (เช่นขวดเครื่องดื่ม), 0 = ไม่มีสต๊อกให้นับ (อาหารปรุงสด)
  pro_detail_stock?: number;
  prod_code?: string;
  product_code?: string;
  unit_name?: string;
  prod_name?: string;
  title?: string;
  prod_image?: string;
  prod_status_imge?: number;
  qty?: number;
  total?: number;
  detail?: CartItemDetail;
  toppings?: CartTopping[];
  tastes?: CartTaste[];
  set_child_options?: CartSetChildOption[];
}

export interface CartOrder extends ApiEntity {
  order_uuid: string;
  lak_rounding_version?: number;
  order_invoice?: string;
  table_uuid_fk?: string;
  table_name_la?: string;
  table_name_eng?: string;
  charge_status?: number;
  table_call_waiter?: number;
  branch_vat_status?: number;
  vat_name?: number;
  branch_charge_status?: number;
  charge_name?: number;
  branch_qr?: string;
  vat_enabled?: boolean;
  service_enabled?: boolean;
  order_discount_type?: string | number;
  order_discount_value?: number;
  items?: CartItem[];
  totals?: CartTotals;
  sum_detail_total?: number;
  sum_topping_total?: number;
  sum_discount_total?: number;
  sum_service_total?: number;
  sum_vat_total?: number;
  sum_grand_total?: number;
  service_charge_amount?: number;
  amount_before_vat?: number;
  grand_total?: number;
  vat_amount?: number;
  vat_rate?: number;
  vat_status?: number;
  service_charge_rate?: number;
}

export interface FetchCartStatusRule extends ApiEntity {
  not_confirmed_status?: number;
  total_counts_statuses?: number[];
}

export interface FetchCartResponse extends ApiEntity {
  status: string;
  message: string;
  data?: CartOrder[] | CartOrder;
  orders?: CartOrder[] | CartOrder;
  totals?: CartTotals;
  status_rule?: FetchCartStatusRule;
}

// ร้านมีโต๊ะ query ด้วย table_uuid;
// ร้านไม่มีโต๊ะ (store_table_status === 2)
// query ด้วย order_uuid ของบิลปัจจุบัน + branch_uuid_fk แทน
export type FetchCartParams =
  | {
      table_uuid: string;
      lang?: string;
    }
  | {
      order_uuid: string;
      branch_uuid_fk: string;
      lang?: string;
    };

export interface MoveTableItem extends ApiEntity {}

export interface MoveTableZone extends ApiEntity {
  zone_uuid?: string;
  zone_name?: string;
  tables?: MoveTableItem[];
}

export interface FetchJoinMoveTableParams {
  branch_uuid_fk?: string;
  table_status?: number | "";
  lang?: string;
}

export interface FetchJoinMoveTableResponse extends ApiEntity {
  data?: MoveTableZone[];
}

export interface MoveTableInput {
  from_table_uuid: string;
  to_table_uuid: string;
}

export interface MoveTableResponse extends ApiEntity {}

export interface JoinTableMultiInput {
  from_table_uuids: string[];
  to_table_uuid: string;
}

export interface JoinTableMergedFrom extends ApiEntity {}

export interface JoinTableMultiResponse extends ApiEntity {}

export interface TableQRNextAction extends ApiEntity {
  print_endpoint?: string;
}

export interface TableQRSummary extends ApiEntity {
  table_status?: number;
  branch_uuid_fk?: string;
  zone_uuid_fk?: string;
}

export interface TableQRResponse extends ApiEntity {
  status?: string;
  message?: string;
  lang?: string;
  table_uuid?: string;
  table_name?: string;
  qr_enabled?: boolean;
  qr_ver?: number;
  table_token?: string;
  regenerated?: boolean;
  reused_existing_qr?: boolean;
  next_action?: TableQRNextAction;
  summary?: TableQRSummary;
  qr_url?: string;
  qr_image?: string;
  image_url?: string;
  token?: string;
  qr_token?: string;
  t?: string;
  url?: string;
  public_url?: string;
  menu_url?: string;
  link?: string;
  print_endpoint?: string;
  role_code?: string;
  print_mode?: string;
  login_uuid_fk?: string;
  // ทุกฟิลด์คิวพิมพ์เป็น null ได้จริงเวลาไม่มี device_code (ดูตัวอย่างจริงใน
  // branch-menu-qr-dialog.tsx comment ข้างบน — endpoint ตระกูลเดียวกัน)
  print_job?: ConfirmToKitchenPrintJob | null;
  pending_query?: ConfirmToKitchenPendingQuery | null;
  ack_template?: ConfirmToKitchenAckTemplate | null;
  fallback_print?: unknown;
  reason?: string | null;
  debug_queue?: unknown;
}

export interface CreateTableQRRequest {
  table_uuid: string;
  operation_uuid?: string;
  lang?: string;
  login_uuid_fk?: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
  // 0 = สร้าง/แสดง QR เท่านั้น, 1 = สร้างคิวพิมพ์จริง
  print?: 0 | 1;
}

// endpoint admin/create_table_qr คืน shape เดียวกับ TableQRResponse (สร้าง/regenerate
// QR โต๊ะทั้งคู่) แยกชื่อไว้เพราะฝั่ง caller ต้องแยกแยะว่ามาจาก action ไหน
export type CreateTableQRResponse = TableQRResponse;

export interface CreateBranchMenuQRRequest {
  operation_uuid?: string;
  lang?: string;
  login_uuid_fk?: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
  // จำนวนชุดที่ต้องการพิมพ์ — backend ฝังไว้ใน print_job/fallback_print ที่คืนกลับมา
  print?: number;
}

export interface BranchMenuQRJob extends ApiEntity {
  type?: string;
  document_type?: string;
  role_code?: string;
  lang?: string;
  qr_url?: string;
  branch_name?: string;
  branch_uuid?: string;
}

export interface BranchMenuQRFallbackPrint extends ApiEntity {
  mode?: string;
  role_code?: string;
  printer?: string | null;
  payload?: BranchMenuQRJob;
  reason?: string | null;
}

export interface BranchMenuQRPrintPolicy extends ApiEntity {
  role_code?: string;
  print_mode?: string;
  can_mobile_print?: boolean;
  can_agent_print?: boolean;
  can_windows_print?: boolean;
  reason?: string | null;
}

// QR เมนูอย่างเดียว (ສ້າງ QR ເມນູອາຫານ) — ระดับสาขา ไม่ผูกโต๊ะ ไม่มี qr_ver/
// qr_enabled ให้ revoke — แต่มีคิวพิมพ์แบบเดียวกับ TableQRResponse (job/print_job/
// fallback_print/print_policy) เมื่อส่ง device_code/agent_id ไปด้วย ไม่งั้น backend
// คืน print_job: null พร้อม fallback_print (ดู table-qr-printing.ts สำหรับ pattern เดียวกัน)
export interface BranchMenuQRResponse extends ApiEntity {
  branch_uuid_fk?: string;
  branch_name?: string;
  token?: string;
  qr_url?: string;
  role_code?: string;
  job?: BranchMenuQRJob;
  print_job?: ConfirmToKitchenPrintJob | null;
  pending_query?: ConfirmToKitchenPendingQuery;
  fallback_print?: BranchMenuQRFallbackPrint | null;
  print_policy?: BranchMenuQRPrintPolicy;
}

export interface DeleteOrderItemResponse extends ApiEntity {}

export interface UpdateOrderNoteInput {
  order_it_uuid: string;
  order_it_note: string;
}

export interface UpdateOrderNoteResponse extends ApiEntity {}

export interface PaymentInput extends ApiEntity {
  show_logo?: boolean;
  print_queue_ticket?: boolean;
  payment_uuid?: string;
  order_uuid: string;
  table_uuid?: string;
  customer_uuid_fk?: string;
  account_uuid_fk?: string;
  payment_method: PaymentMethod;
  order_channel: OrderChannel;
  amount: number;
  cash_payment_amount: number;
  transfer_payment_amount: number;
  change_amount?: number;
  payment_currency?: "LAK" | "THB" | "USD";
  foreign_paid?: string | number;
  foreign_cash_paid?: string | number;
  foreign_transfer_paid?: string | number;
  settle_exact?: boolean;
  paid_at?: string | null;
  due_date?: string;
  note?: string;
  lang?: string;
  login_uuid_fk: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
}

export interface PaymentRecord extends ApiEntity {
  payment_uuid?: string;
  order_uuid_fk?: string;
  customer_uuid_fk?: string;
  account_uuid_fk?: string | null;
  payment_method?: number;
  amount?: string | number;
  cash_payment_amount?: string | number;
  transfer_payment_amount?: string | number;
  change_amount?: string | number;
  payment_currency?: "LAK" | "THB" | "USD";
  exchange_rate?: string | number;
  foreign_paid?: string | number;
  due_date?: string | null;
  payment_status?: number;
  note?: string;
  paid_at?: string;
}

export interface PaymentTotals extends ApiEntity {
  order_grand_total?: number;
  order_balance?: number;
  order_paid_total?: number;
  paid_cash?: number;
  paid_transfer?: number;
  change?: number;
}

export interface AutomaticReceiptPrintSkip {
  reason: "DOCUMENT_PRINT_ROLE_NOT_CONFIGURED";
  role_code: "receipt";
}

export interface PaymentResponse extends ApiEntity {
  receipt_payload?: ApiEntity | null;
  status?: string;
  message?: string;
  order_uuid?: string;
  order_invoice?: string;
  payment?: PaymentRecord;
  payment_committed?: boolean;
  print_skipped?: AutomaticReceiptPrintSkip | null;
  print_queue_error?: PrintQueueError | null;
  totals?: PaymentTotals;
  is_fully_paid?: boolean;
  order_check_bill_after?: number;
  order_status_after?: number;
  print_job?: ConfirmToKitchenPrintJob;
  next_action?: ConfirmToKitchenNextAction;
  pending_query?: ConfirmToKitchenPendingQuery;
  ack_template?: ConfirmToKitchenAckTemplate;
  fallback_print?: ApiEntity | null;
}

// รายการละ 1 คู่เสมอ: { [order_it_uuid]: จำนวนที่แยกจ่าย } — แยกจ่ายบางส่วนของ
// รายการเดียวกันได้ (เช่น เบียร์ 10 ขวด จ่ายก่อน 2 ขวด ที่เหลือ 8 ขวดยังค้างอยู่)
export type SplitBillItemQuantity = Record<string, number>;

export interface SplitBillInput extends ApiEntity {
  show_logo?: boolean;
  operation_uuid?: string;
  sync_event_uuid?: string;
  new_order_uuid?: string;
  payment_uuid?: string;
  split_item_uuid_map?: Record<string, string>;
  order_uuid: string;
  table_uuid?: string;
  order_item_uuids: SplitBillItemQuantity[];
  document_type: "receipt" | "invoice";
  order_channel: OrderChannel;
  customer_uuid_fk: string;
  account_uuid_fk?: string;
  payment_method: PaymentMethod;
  amount: number;
  cash_payment_amount: number;
  transfer_payment_amount: number;
  change_amount: number;
  payment_currency?: "LAK" | "THB" | "USD";
  foreign_paid?: string | number;
  foreign_cash_paid?: string | number;
  foreign_transfer_paid?: string | number;
  settle_exact?: boolean;
  due_date?: string;
  note: string;
  lang: "la" | "en";
  login_uuid_fk: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
}

export interface SplitBillOrderSummary extends ApiEntity {}

export interface SplitBillTotals extends ApiEntity {}

export interface SplitBillPaymentSummary extends ApiEntity {}

export interface SplitBillResponseData extends ApiEntity {
  new_order?: CartOrder;
  source_order?: CartOrder;
}

export interface SplitBillResponse extends ApiEntity {
  print_payload?: ApiEntity | null;
  status?: string;
  message?: string;
  order_uuid?: string;
  new_order_uuid?: string;
  print_order_uuid?: string;
  new_order?: CartOrder;
  new_order_invoice?: string;
  order_invoice?: string;
  payment?: PaymentRecord;
  payment_committed?: boolean;
  print_skipped?: AutomaticReceiptPrintSkip | null;
  print_queue_error?: PrintQueueError | null;
  fallback_print?: ApiEntity | null;
  print_job?: ConfirmToKitchenPrintJob;
  next_action?: ConfirmToKitchenNextAction;
  pending_query?: ConfirmToKitchenPendingQuery;
  ack_template?: ConfirmToKitchenAckTemplate;
  source_order?: CartOrder;
  data?: SplitBillResponseData;
}

export interface ConfirmToKitchenInput {
  order_uuid: string;
  login_uuid_fk: string;
  order_item_uuids?: string[];
  lang?: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
}

export interface ConfirmSummary extends ApiEntity {}

export interface ConfirmToKitchenPrintJob extends ApiEntity {
  print_job_uuid?: string;
  job_status?: string;
  order_uuid?: string;
  requested_total?: number;
  remote_shared_print?: boolean;
  requester_device_code?: string;
  target_device_code?: string;
  print_batch_uuid?: string;
  login_uuid_fk?: string;
  agent_id?: string;
  agent_name?: string;
  device_code?: string;
  print_mode?: string;
  print_client?: string;
  print_config_uuid?: string;
  printer_name?: string;
  interface_value?: string;
  printer_type?: string;
  paper_width_mm?: number;
  job_total?: number;
  cut_mode?: string;
  jobs?: ApiEntity[];
  ack_success_payload?: ApiEntity;
  ack_failed_payload?: ApiEntity;
}

export interface ConfirmToKitchenNextAction extends ApiEntity {}

export interface ConfirmToKitchenPendingQuery {
  print_job_uuid: string;
  login_uuid_fk: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
  remote_shared_print?: boolean;
  agent_ready?: boolean;
}

export interface ConfirmToKitchenAckTemplate extends ApiEntity {}

export interface ConfirmPartialItem extends ApiEntity {}

export interface PrintQueueError {
  order_uuid?: string;
  message: string;
}

export interface ConfirmToKitchenResponse extends ApiEntity {
  status: string;
  message: string;
  order_uuid?: string;
  login_uuid_fk?: string;
  agent_id?: string;
  agent_name?: string;
  device_code?: string;
  print_mode?: string;
  print_client?: string;
  print_config_uuid?: string;
  printer_name?: string;
  interface_value?: string;
  printer_type?: string;
  paper_width_mm?: number;
  job_total?: number;
  cut_mode?: string;
  jobs?: ApiEntity[];
  ack_success_payload?: ApiEntity;
  ack_failed_payload?: ApiEntity;
  print_job?: ConfirmToKitchenPrintJob;
  pending_query?: ConfirmToKitchenPendingQuery;
  print_queue_error?: PrintQueueError | null;
}

// เอกสารพิมพ์ครัวซ้ำ (เครื่องพิมพ์ครัวหาย/กระดาษหมดตอนพิมพ์รอบแรก) — คนละ endpoint
// จาก confirm_to_kitchen เพราะรับเฉพาะ order_item_uuids ที่ "ยืนยันแล้ว" อยู่ก่อน
// ไม่ apply สถานะ/ตัด stock ซ้ำ แค่ยิงเข้าคิวเครื่องพิมพ์ใหม่เท่านั้น
export interface ReconfirmToKitchenInput {
  order_uuid: string;
  order_item_uuids: string[];
  login_uuid_fk: string;
  lang?: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
}

export interface ReconfirmPrinterConfigState extends ApiEntity {
  has_any_kitchen_bar_config?: boolean;
  any_config_category_total?: number;
  device_mapped_category_total?: number;
}

export interface ReconfirmPrintProgress extends ApiEntity {
  total?: number;
  completed?: number;
  successCount?: number;
  failedCount?: number;
  phase?: string;
  message?: string;
}

export interface ReconfirmSummary extends ApiEntity {
  requested_total?: number;
  reprint_total?: number;
  queued_total?: number;
  no_printer_total?: number;
  not_reprintable_total?: number;
}

export interface ReconfirmReprintItem extends ApiEntity {
  order_item_uuid?: string;
  confirmed_qty?: number;
  stock_cut_qty?: number;
}

export interface ReconfirmNoPrinterItem extends ApiEntity {
  order_item_uuid?: string;
  cate_uuid_fk?: string;
  reason?: string;
}

// print_job/pending_query เป็น pattern เดียวกับ ConfirmToKitchenResponse — ถ้ามี
// device_code/agent_id ที่ map เครื่องพิมพ์ได้จริง backend จะคืนคิวจริงให้ยิงผ่าน
// executeInvoice ต่อ (ดู use-selected-table-cart-panel-workflow.ts) ถ้าไม่มีเครื่องพิมพ์
// map ไว้เลย (ตัวอย่างจริงที่ได้มา) จะได้ print_job.print_job_uuid: null แทน
export interface ReconfirmToKitchenResponse extends ApiEntity {
  status: string;
  message: string;
  mode?: string;
  lang?: string;
  order_uuid?: string;
  login_uuid_fk?: string;
  branch_uuid_fk?: string;
  table_uuid?: string;
  zone_uuid?: string;
  printer_config_state?: ReconfirmPrinterConfigState;
  print_job?: ConfirmToKitchenPrintJob | null;
  next_action?: ConfirmToKitchenNextAction | null;
  pending_query?: ConfirmToKitchenPendingQuery | null;
  ack_template?: ConfirmToKitchenAckTemplate | null;
  print_progress?: ReconfirmPrintProgress;
  reprint_summary?: ReconfirmSummary;
  reprint_items?: ReconfirmReprintItem[];
  not_reprintable_item_uuids?: string[];
  no_printer_items?: ReconfirmNoPrinterItem[];
  print_queue_error?: PrintQueueError | null;
}

export interface ConfirmOrderItemServedInput {
  order_it_uuid: string;
}

// ============================================================
// ORDER QUEUE
// ============================================================
//
// Backend response (new):
//
// {
//   status: "success",
//   message: "success",
//   selected: "waiting_to_send",
//   sections: [
//     {
//       key: "waiting_to_send",
//       title: "ລໍຖ້າສົ່ງຄົົວ",
//       status: 1,
//       total: 2,
//       selected: true,
//       items: [
//         {
//           order_item_uuid: "...",
//           table_name: "T11",
//           order_it_q: 408,
//           order_it_date_time: "2026-08-24 00:00:00",
//           open_minutes: 2355,
//           order_item_status: 1,
//           product_name: "...",
//           product_image: "...",
//           qty: 1,
//           note: "",
//           kitchen_print_queued: false,
//           can_send_to_kitchen: true,
//           can_confirm_served: false
//         }
//       ]
//     }
//   ]
// }
//
// Frontend uses the API response as the source of truth.
// There is no orders[] nesting anymore.
// There is no flattenOrderQueueSection() step anymore.
//

export interface OrderQueueItem {
  order_item_uuid: string;

  table_name: string | null;

  order_it_q: number;

  order_it_date_time: string;

  /** Optional during rolling deploys against a backend that predates this field. */
  kitchen_confirmed_at?: string | null;

  open_minutes: number;

  order_item_status: number;

  product_name: string;

  set_child_options?: CartSetChildOption[];

  product_image: string;

  qty: number;

  note: string;

  kitchen_print_queued: boolean;

  can_send_to_kitchen: boolean;

  can_confirm_served: boolean;
}

export interface OrderQueueSection {
  key: string;

  title: string;

  status: number;

  total: number;

  selected: boolean;

  items: OrderQueueItem[];
}

export interface FetchOrderQueueParams {
  branch_uuid_fk: string;

  status: number;

  lang?: string;
}

export interface FetchOrderQueueResponse {
  status: string;

  message: string;

  selected: string;

  sections: OrderQueueSection[];
}

export interface SendToKitchenInput {
  order_item_uuids: string[];

  device_code?: string;

  agent_id?: string;

  print_mode?: string;

  lang?: string;
}

export interface SendToKitchenResponse extends ApiEntity {
  status: string;

  message: string;

  login_uuid_fk?: string;

  print_job?: ConfirmToKitchenPrintJob;

  pending_query?: ConfirmToKitchenPendingQuery;

  print_jobs?: ConfirmToKitchenPrintJob[];

  pending_queries?: ConfirmToKitchenPendingQuery[];

  print_queue_errors?: PrintQueueError[];

  // Batch send-to-kitchen mirrors the /posAll/confirm_to_kitchen envelope.
  // The print_jobs[] / pending_queries[] arrays above stay authoritative for a
  // batch that spans several orders.
  mode?: string;

  order_uuid?: string | null;

  printer_config_state?: ApiEntity | null;

  next_action?: ConfirmToKitchenNextAction | null;

  ack_template?: ConfirmToKitchenAckTemplate | null;

  print_progress?: ApiEntity;

  confirm_summary?: ConfirmSummary;

  partial_items?: ConfirmPartialItem[];

  confirmed_items?: ApiEntity[];

  skipped_items?: ApiEntity[];

  apply_failed_items?: ApiEntity[];

  no_printer_confirm_items?: ApiEntity[];

  print_queue_error?: PrintQueueError | null;
}

export interface ConfirmOrderItemsServedInput {
  order_item_uuids: string[];

  lang?: string;
}

// device_code/agent_id/print_mode/cancel_reason เป็น optional
// เพราะ endpoint เดียวกันนี้ถูกเรียกจากตะกร้า POS แบบเดิม
// ด้วย order_it_uuid อย่างเดียว
export interface CancelOrderItemInput {
  order_it_uuid: string;

  // จำนวนที่ต้องการยกเลิก (1..จำนวนคงเหลือ); ไม่ส่ง = ยกเลิกทั้งรายการแบบเดิม
  order_it_qty?: number;

  login_uuid_fk?: string;

  device_code?: string;

  agent_id?: string;

  print_mode?: string;

  cancel_reason?: string;

  lang?: string;
}

// print_job/pending_query เหมือน ConfirmToKitchenResponse แต่ใช้ document executor:
// ACK ปิดคิวเอกสารเท่านั้น ส่วน backend จะ apply สถานะ/stock หลัง ACK เฉพาะ
// source=confirm_to_kitchen จึงไม่เปลี่ยนผลยกเลิกที่ endpoint ทำเสร็จแล้ว
export interface CancelOrderItemResponse extends ApiEntity {
  status: string;

  message: string;

  cancelled_qty?: number;

  print_job?: ConfirmToKitchenPrintJob;

  pending_query?: ConfirmToKitchenPendingQuery;
}

export interface CleanupDraftOrderItemsInput {
  order_uuid: string;
}

export interface CleanupDraftOrderItemsResponse extends ApiEntity {
  status: string;
  message: string;
  order_uuid: string;
  cleaned_count: number;
  cleaned_item_uuids: string[];
  deleted_order: boolean;
  table_freed: boolean;
}

export interface PrintInvoiceRequest extends ApiEntity {
  show_logo?: boolean;
  order_uuid: string;
  operation_uuid: string;
  login_uuid_fk: string;
  account_uuid_fk?: string;
  lang?: string;
  document_type?: "invoice";
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
}

export interface PrintInvoiceResponse extends ApiEntity {
  status?: string;
  message?: string;
  order_uuid?: string;
  order_invoice?: string;
  print_job?: ConfirmToKitchenPrintJob;
  next_action?: ConfirmToKitchenNextAction;
  pending_query?: ConfirmToKitchenPendingQuery;
  ack_template?: ConfirmToKitchenAckTemplate;
  totals?: PaymentTotals;
  fallback_print?: ApiEntity | null;
}

export interface ReprintReceiptRequest {
  show_logo?: boolean;
  order_uuid: string;
  payment_uuid?: string;
  operation_uuid: string;
  login_uuid_fk: string;
  lang?: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
}

export type ReprintReceiptPrintJob = ConfirmToKitchenPrintJob;

export interface ReprintReceiptResponse {
  receipt_payload?: ApiEntity | null;
  print_job?: ReprintReceiptPrintJob | null;
  pending_query?: ConfirmToKitchenPendingQuery | null;
  fallback_print?: ApiEntity | null;
  print_queue_error?: PrintQueueError | null;
}
