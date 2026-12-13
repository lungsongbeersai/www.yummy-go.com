import type { Product, SizeOption } from "@/services/product";
import type { Size } from "@/services/size";

export type StatusSortFk = "1" | "2" | "3";
export type BinaryFlag = "1" | "2";
export type DetailStockSummary = "deduct" | "noDeduct" | "mixed";

export type SizeSelectOption =
  | Size
  | SizeOption
  | NonNullable<Product["details"]>[number];

// กลุ่มตัวเลือกในชุดอาหารไม่มีช่องกรอกชื่อแล้ว ชื่อภายในถูกสร้างจากรายการ SET
// ที่เลือกในแถวแม่เพื่อคงสัญญา API เดิมไว้
export type SetChoiceGroupMode = "none" | "one" | "many";

export interface SetDetailOptionGroupRow {
  id: string;
  set_detail_option_group_uuid?: string;
  set_child_option_uuid_fk: string;
  group_name_la: string;
  group_name_eng: string;
  max_select: string;
  taste_uuid_fks: string[];
}

export interface DetailRow {
  id: string;
  pro_detail_uuid: string;
  size_uuid_fk: string;
  pro_detail_bprice: string;
  pro_detail_code: string;
  pro_detail_sprice: string;
  pro_detail_qty_stock: string;
  pro_detail_stock: BinaryFlag;
  pro_detail_setqty_cut_stock: string;
  pro_detail_enabled: BinaryFlag;
  pro_detail_status: BinaryFlag;
  pro_detail_cus_qtyBuy: string;
  pro_detail_cus_qtyFree: string;
  pro_detail_sDate: string;
  pro_detail_eDate: string;
  pro_detail_sTime: string;
  pro_detail_eTime: string;
  // "none" = ไม่มีกลุ่ม (บังคับรวมเหมือนเดิม) — เฉพาะสินค้าแบบ Set (statusSortFk "2")
  set_choice_group_mode: SetChoiceGroupMode;
  // ชื่อกลุ่มที่แถวนี้เป็นสมาชิก (0 ตัวขึ้นไป) — มีความหมายเมื่อ mode ไม่ใช่ "none" เท่านั้น
  set_choice_group_names: string[];
  // น้ำจิ้ม/รสชาติที่เลือกได้เฉพาะเมื่อเลือก detail นี้ในสินค้า Set
  set_taste_max_select: string;
  set_taste_uuid_fks: string[];
  // แถวลูก/ตัวเลือกย่อยของแถวแม่ SET แต่ละแถว
  set_option_groups: SetDetailOptionGroupRow[];
}

export interface ToppingSelection {
  topping_uuid_fk: string;
  topping_price: string;
}

export interface TasteSelection {
  taste_uuid: string;
  taste_sort: number;
}

export interface RequiredProductFormState {
  prodNameLa: string;
  cateUuidFk: string;
  uniteUuidFk: string;
  details: DetailRow[];
  statusSortFk: StatusSortFk;
  prodToppingStatus: BinaryFlag;
  selectedToppings: ToppingSelection[];
  prodTasteMaxSelect?: string;
  selectedTastes?: TasteSelection[];
  availableTasteUuids?: string[];
  // Optional so pure-logic callers can validate a subset; undefined skips that check.
  prodSetPrice?: string;
  prodStatusImge?: BinaryFlag;
  hasProductImage?: boolean;
  colorValue?: string;
}

export interface ProductSavePayloadState extends RequiredProductFormState {
  branchUuid: string;
  prodCode: string;
  prodNameEng: string;
  prodOrderPoint: string;
  prodNotification: BinaryFlag;
  prodSetPrice: string;
  prodStatusImge: BinaryFlag;
  prodImage?: File | string;
  prodToppingMaxSelect?: string;
}
