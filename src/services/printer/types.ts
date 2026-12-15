// Types/interfaces for the printer service (P3.4 split of printer.ts).
// Shared by config-api.ts, agent-transport.ts and print-jobs.ts — kept
// dependency-free of them so it sits at the bottom of the import graph.
import type { ApiDataResponse, ApiEntity, ApiListResponse, FetchParams } from "@/services/shared/types";
import type { ConfirmToKitchenPendingQuery, ConfirmToKitchenPrintJob } from "@/services/pos";

export interface SearchPrinterResult extends ApiEntity {
  name: string;
  interface_value: string;
  platform: string;
}
export type PrinterSelfTestCommandProfile = "epson" | "xprinter" | "rongta";
export type PrinterSelfTestReadiness = "pending" | "ready" | "manual_required";
export interface PrinterSelfTestInput {
  connect_type: "tcp" | "usb" | "sunmi";
  interface_value: string;
  command_profile?: PrinterSelfTestCommandProfile;
  access_mode?: PrinterAccessMode;
  expected_agent_id?: string;
  expected_device_code?: string;
  self_test_id?: string;
}
export interface PrinterSelfTestResult {
  ok: true;
  status: "command_sent";
  self_test_id?: string;
  readiness?: PrinterSelfTestReadiness;
}
export interface PrinterSelfTestStatusResult {
  ok: true;
  readiness: PrinterSelfTestReadiness;
  self_test_id?: string;
}
export interface PrinterSelfTestCompletionResult {
  ok: true;
  status: "ready";
}
export interface AgentStorageStatus {
  state: "ok" | "low" | "critical" | "unknown";
  available_bytes?: number | null;
  checked_at?: number | null;
}
export interface PrinterReadinessInput {
  interface_value: string;
  expected_agent_id: string;
  expected_device_code: string;
}
export interface PrinterReadinessStatus {
  state: "ready" | "blocked" | "unknown" | "not_applicable";
  reason?: string;
  kind?: "cups" | "win";
  printer_name?: string;
  reasons?: string[];
  queued_job_count?: number;
}
export interface AgentInfo extends ApiEntity {
  supports_printer_support?: boolean;
  printer_support_protocol_version?: number;
  print_mode?: string;
  supports_sunmi_builtin?: boolean;
  supports_tcp_relay?: boolean;
  sunmi_ready?: boolean;
  sunmi_state_code?: number | null;
  paper_width_mm?: number;
  version?: string;
  self_test_profiles?: PrinterSelfTestCommandProfile[];
  supports_self_test_status?: boolean;
  supports_printer_readiness?: boolean;
  storage_status?: AgentStorageStatus;
  agent_id: string;
  agent_name: string;
  store_code?: string | null;
  branch_code?: string | null;
  device_code?: string | null;
  previous_device_code?: string | null;
  hostname?: string;
  platform?: string;
  host?: string;
  port?: number;
  agent_url?: string;
  agent_secret_hash?: string;
  network_addresses?: string[];
}

export type PrinterSupportAction = "diagnose" | "refresh_neighbor" | "pin_neighbor" | "remove_pin";
export type PrinterSupportCommandStatus = "queued" | "running" | "succeeded" | "failed" | "unknown" | "expired";
export interface PrinterSupportNeighbor { mac: string | null; state: string | null }
export interface PrinterSupportResult {
  code: string;
  checked_at: string;
  platform: string;
  admin: boolean;
  changed: boolean;
  rollback_available: boolean;
  tcp?: { state: "open" | "refused" | "timeout" | "error"; code?: string; bytes_sent: 0 };
  neighbor?: PrinterSupportNeighbor;
  network?: { interface_index: number | null; local_ipv4: string; prefix_length: number };
  before?: { neighbor: PrinterSupportNeighbor };
}
export interface PrinterSupportCommand {
  command_uuid: string;
  print_config_uuid: string;
  action: PrinterSupportAction;
  status: PrinterSupportCommandStatus;
  created_at: string;
  expires_at: string;
  finished_at: string | null;
  result: PrinterSupportResult | null;
  error_code: string | null;
}
export interface PrinterSupportSummary {
  printer: Pick<Printer, "print_config_uuid" | "printer_name" | "interface_value" | "device_code" | "agent_id" | "agent_online"> & { configuration_version?: string };
  recent: { success: number; pending: number; failed: number; unknown: number; last_error: string | null; last_error_at: string | null };
  commands: PrinterSupportCommand[];
  capabilities?: { connection_update: boolean; queue_management: boolean };
}
export interface PrinterMaintenanceQueueJob {
  print_job_uuid: string;
  source: string;
  job_status: "pending" | "partial" | "failed";
  item_count: number;
  created_at: string;
  updated_at: string;
}
export interface PrinterMaintenanceQueue {
  print_config_uuid: string;
  configuration_version: string;
  queue_version: string;
  clearable_jobs: PrinterMaintenanceQueueJob[];
  clearable_job_count: number;
  blocked_job_count: number;
  pending_job_count: number;
}
export interface UpdatePrinterConnectionInput {
  print_config_uuid: string;
  configuration_version: string;
  interface_value: string;
}
export interface PrinterConnectionUpdateResult {
  printer: Pick<Printer, "print_config_uuid" | "interface_value"> & { configuration_version: string };
  changed: boolean;
}
export interface ClearPrinterQueueInput {
  request_uuid: string;
  print_config_uuid: string;
  configuration_version: string;
  queue_version: string;
}
export interface PrinterQueueClearResult {
  request_uuid: string;
  cleared_jobs: number;
  cleared_items: number;
}
export interface CreatePrinterSupportCommand {
  print_config_uuid: string;
  action: PrinterSupportAction;
  request_uuid: string;
  evidence_command_uuid?: string;
  verified_mac?: string;
  mac_confirmed?: boolean;
}
export interface PrinterSupportClaim { command: PrinterSupportCommand | null; execution_token?: string }
export interface PrinterSupportExecution {
  status: "succeeded" | "failed" | "unknown";
  result?: PrinterSupportResult;
  error_code?: string;
}
export interface AgentInfoResponse extends ApiEntity {
  ok?: boolean;
  data?: AgentInfo;
  agent?: AgentInfo;
  error?: string;
  message?: string;
}

export interface PendingPrintJobsFullResponse extends ApiEntity {
  data?: PendingPrintJobData[];
  print_batch_payloads?: PrintOpsBatchPayload[];
  print_summary?: PrintSummary;
  ack_success_payload?: AckPayload;
  ack_failed_payload?: AckPayload;
  pending_job_refs?: PendingPrintJobRef[];
}
export interface PrintSummary extends ApiEntity {
  failed_before_print_total?: number;
  has_deferred_remote_delivery?: boolean;
  has_uncertain_delivery?: boolean;
  requested_job_failed_total?: number;
  requested_job_found?: boolean;
  requested_job_status?: string | null;
  requested_job_success_total?: number;
  requested_job_skipped_total?: number;
  requested_job_total?: number;
  print_queue_cleared?: boolean;
  manual_reprint_required?: boolean;
  print_retry_policy?: string;
  uncertain_item_total?: number;
}
export interface InternetPrintSettings {
  available: boolean;
  enabled: boolean;
  can_manage: boolean;
  receivers: Array<{ device_code: string; agent_name: string | null; online: boolean }>;
}

export interface PrinterCategory extends ApiEntity {
  cate_uuid: string;
  cate_name?: string;
  cate_name_la?: string;
  cate_name_eng?: string;
}
export interface PrinterZone extends ApiEntity {
  zone_uuid: string;
  zone_name?: string;
  zone_name_la?: string;
  zone_name_eng?: string;
}
// backend เพิ่งเพิ่ม mapping_type — ZONE ต้องเลือกทั้งโซนและหมวดหมู่ (บังคับคู่กัน), CATEGORY
// เลือกแค่หมวดหมู่ คนละฟิลด์กันตามชนิด: ZONE ใช้ zone_uuid_fk + cate_uuid_fk, CATEGORY ใช้แค่
// cate_uuid_fk (ไม่ใช่ฟิลด์เดียวกันใช้ซ้ำ — ทั้งสองฟิลด์แยกกันจริงบน wire)
export type PrinterMappingType = "ZONE" | "CATEGORY";
export type PrinterSharingMode = "SHARED" | "DEDICATED";
export type PrinterAccessMode = "DIRECT" | "LAN" | "INTERNET";
export type PrinterKitchenCutMode = "per_ticket" | "none";
export type PrinterBatchCutMode = PrinterKitchenCutMode | "end";
export type PrinterSource = "OWN" | "SHARED";
export type PrinterPrintRoleMode = 1 | 2;
export interface PrinterCategoryPrintPermission {
  cate_uuid_fk: string;
  all_roles: boolean;
  allowed_role_ids: number[];
}
export interface PrinterEmployeeRole {
  roles_id: number;
  roles_name: string;
  roles_name_la: string;
  roles_name_eng: string;
}
export interface Printer extends ApiEntity {
  print_config_id?: string;
  print_config_uuid: string;
  branch_uuid_fk?: string;
  login_uuid_fk?: string;
  device_code?: string;
  printer_name: string;
  printer_type?: string;
  connect_type: string;
  interface_value: string;
  agent_url?: string;
  agent_id?: string;
  agent_name?: string;
  print_mode?: string;
  paper_width_mm: number;
  // ใช้เฉพาะตอนส่งรายการอาหารเข้าครัว/บาร์ ไม่กระทบใบเรียกเก็บเงินและใบรับเงิน
  kitchen_cut_mode?: PrinterKitchenCutMode;
  // ค่าเดิมของเครื่องพิมพ์ก่อนมี option นี้คืออนุญาตให้เปิดลิ้นชักเมื่อรับเงิน
  cash_drawer_enabled?: boolean;
  queue_ticket_enabled?: boolean;
  print_show_logo?: boolean;
  // เครื่องรุ่นที่ต้องการเสียงเตือนตอนตัดกระดาษ (เช่น Rongta RP325) — ค่าเดิมคือปิด
  buzzer_on_cut?: boolean;
  // ระยะป้อนกระดาษก่อนตัด (หน่วยบรรทัด) เฉพาะเครื่องนี้ — null/undefined = ใช้ค่ากลางของระบบ
  cut_feed_lines?: number | null;
  is_active: boolean;
  is_active_label?: string;
  created_at?: string;
  updated_at?: string;
  font_size?: number;
  role_codes: string[];
  // Employee authorization is separate from role_codes (printer job types).
  print_role_mode?: PrinterPrintRoleMode;
  category_print_permissions?: PrinterCategoryPrintPermission[];
  // เครื่องพิมพ์ที่บันทึกไว้ก่อน backend เพิ่ม mapping_type จะไม่มีฟิลด์นี้มา — ถือว่าเป็น
  // CATEGORY (พฤติกรรมเดิมก่อนมีโซน) ดู mappingTypeOf() ใน printer-form-utils.ts
  mapping_type?: PrinterMappingType;
  // เครื่องพิมพ์ที่บันทึกไว้ก่อน backend เพิ่ม sharing_mode จะไม่มีฟิลด์นี้มา — ถือว่าเป็น
  // DEDICATED (พฤติกรรมเดิมก่อนมีการแชร์เครื่องพิมพ์) ดู sharingModeOf() ใน printer-form-utils.ts
  sharing_mode?: PrinterSharingMode;
  access_mode?: PrinterAccessMode;
  registered_agent_url?: string | null;
  resolved_agent_url?: string | null;
  // ตั้งโดย backend เมื่อเครื่องนี้ใช้ address เดียวกับ config SHARED ตัวอื่นในสาขา
  // งานจริงจะไปออกที่ตัวนั้น ตัวนี้จึงแสดงไว้เพื่อให้แก้ address หรือลบทิ้งได้
  endpoint_duplicate?: boolean;
  endpoint_duplicate_of?: string | null;
  categories?: PrinterCategory[];
  // มีความหมายทั้งสอง mapping_type: CATEGORY ใช้เป็นหมวดหมู่หลัก, ZONE ใช้เป็นหมวดหมู่ที่บังคับ
  // เลือกคู่กับโซน (ดู zone_uuid_fk ด้านล่าง)
  cate_uuid_fk: string[];
  // มีค่าเฉพาะเครื่องพิมพ์ที่ mapping_type = ZONE เท่านั้น — คนละฟิลด์กับ cate_uuid_fk
  zone_uuid_fk?: string[];
  zones?: PrinterZone[];
  // เครื่องพิมพ์ที่ผู้ใช้/อุปกรณ์ปัจจุบันเป็นเจ้าของ (ดู device_code) เทียบกับที่เห็นเพราะถูกแชร์มาจากอุปกรณ์อื่น
  // (sharing_mode = SHARED ของเจ้าของ) — ทั้ง 6 ฟิลด์นี้ backend เพิ่งเพิ่ม เครื่องพิมพ์เก่าอาจไม่มีมา
  is_owner?: boolean;
  is_shared?: boolean;
  // Management keeps SHARED rows visible even while their owner Agent is
  // offline; routing still excludes them until the heartbeat becomes fresh.
  agent_online?: boolean;
  printer_source?: PrinterSource;
  owner_device_code?: string;
  // สิทธิ์แก้ไข/ลบจริงจาก backend (เจ้าของ = true, เห็นเพราะถูกแชร์มา = false) — UI ต้องเช็คฟิลด์นี้
  // แทนการอนุมานจาก is_owner เอง เผื่อ backend มีเงื่อนไขสิทธิ์เพิ่มเติมในอนาคต
  can_edit?: boolean;
  can_delete?: boolean;
  is_local_device?: boolean;
}
export interface PrinterRole extends ApiEntity { role_code: string; role_name: string }
export interface AgentFile extends ApiEntity {
  agent_file_uuid: string;
  file_name: string;
  file_platform: string;
  file_status: number;
  download_url: string;
}
export interface SearchPrintersResponse extends ApiEntity {
  ok?: boolean;
  mode?: "usb" | "network";
  agent?: AgentInfo;
  data?: SearchPrinterResult[];
  error?: string;
  message?: string;
}
export interface FetchPrinterPayload extends ApiEntity {
  catalog_view?: boolean;
  login_uuid_fk?: string;
  branch_uuid_fk?: string;
  agent_id?: string;
  device_code?: string;
  print_mode?: string;
  total?: number;
  data?: Printer[];
}
export interface FetchPrinterResponse extends Omit<ApiListResponse<Printer>, "data"> {
  data: Printer[] | FetchPrinterPayload;
}
export type PrinterRolesResponse = ApiDataResponse<PrinterRole[]>;
export type AgentFilesResponse = ApiListResponse<AgentFile>;
export interface SavePrinterInput extends ApiEntity {
  print_config_uuid?: string;
  login_uuid_fk: string;
  display_name: string;
  connect_type: "tcp" | "usb" | "sunmi";
  ip?: string;
  port?: number;
  interface_value?: string;
  paper_width_mm: number;
  kitchen_cut_mode: PrinterKitchenCutMode;
  cash_drawer_enabled?: boolean;
  queue_ticket_enabled?: boolean;
  print_show_logo?: boolean;
  buzzer_on_cut?: boolean;
  cut_feed_lines?: number | null;
  role_codes: string[];
  // Omitted fields preserve settings when an older caller edits a printer.
  print_role_mode?: PrinterPrintRoleMode;
  category_print_permissions?: PrinterCategoryPrintPermission[];
  // ไม่ส่งเลย (undefined) เมื่อผู้ใช้ไม่ได้เปิดผูกกับเมนู (ค่าเริ่มต้น "OFF" ในฟอร์ม) — ต่างจาก
  // CATEGORY ที่เป็นการเลือกจริง savePrinter() ใน config-api.ts ต้องคง key นี้หายไปทั้งหมดบน wire
  mapping_type?: PrinterMappingType;
  sharing_mode: PrinterSharingMode;
  access_mode?: PrinterAccessMode;
  // backend บังคับ: mapping_type = ZONE ต้องส่งทั้ง zone_uuid_fk และ cate_uuid_fk (เลือกหมวดหมู่
  // ด้วยเสมอ); mapping_type = CATEGORY ส่งแค่ cate_uuid_fk; ไม่มี mapping_type เลยไม่ส่งทั้งคู่ —
  // savePrinter() ใน config-api.ts เป็นจุดเดียวที่ตัดฟิลด์เหล่านี้ตาม mapping_type
  zone_uuid_fk?: string[];
  cate_uuid_fk?: string[];
  agent_url: string;
  agent_id: string;
  agent_name: string;
  device_code: string;
  print_mode?: string;
  font_size?: number;
}
export type SavePrinterResponse = ApiDataResponse<Printer>;
export interface MigrateMobilePrinterDeviceInput {
  login_uuid_fk: string;
  from_device_code?: string;
  to_device_code: string;
}
export interface MigrateMobilePrinterDeviceResult extends ApiEntity {
  migrated_total?: number;
}
export type MigrateMobilePrinterDeviceResponse =
  ApiDataResponse<MigrateMobilePrinterDeviceResult>;
export interface BuildTestJobRequest extends ApiEntity {
  login_uuid_fk: string;
  print_config_uuid?: string;
  lang?: string;
  open_cash_drawer?: boolean;
  cash_drawer_only?: boolean;
  text?: string;
  display_name?: string;
  printer_name?: string;
  connect_type?: "tcp" | "usb" | "sunmi";
  ip?: string;
  port?: number;
  interface_value?: string;
  paper_width_mm?: number;
  role_codes?: string[];
  agent_url?: string;
  agent_id?: string;
  agent_name?: string;
  device_code?: string;
  print_mode?: string;
  cate_uuid_fk?: string[];
}
export interface PrintJob extends ApiEntity {
  type?: string;
  agent_url?: string;
  agent_id?: string;
  agent_name?: string;
  device_code?: string | null;
  printer_name?: string | null;
  print_config_uuid?: string | null;
  job_id?: string;
  lang: string;
  paper_width_mm: number;
  print_client?: string;
  print_mode?: string;
  cut_mode?: PrinterBatchCutMode;
  open_cash_drawer?: boolean;
  cash_drawer_only?: boolean;
  cut_after?: boolean;
  print_job_item_uuid?: string;
  requested_by?: string;
  interface_value: string;
  printer_type: string;
  ops: Record<string, unknown>[];
  meta?: ApiEntity | null;
}
export type PrinterDeliveryState = "printed" | "not_sent" | "unknown";
export interface PrintOpsAgentResponse extends ApiEntity {
  ok: boolean;
  error?: string;
  message?: string;
}
export interface MobileEscposPayload extends ApiEntity {
  type?: string;
  render_mode?: string;
  printer_type?: string;
  paper_width_mm?: number;
  interface_value?: string;
  lang?: string;
  cut_mode?: string;
  jobs_total?: number;
  escpos_base64?: string | null;
  bytes?: number;
  meta?: ApiEntity | null;
}

export interface PrintOpsBatchPayload extends ApiEntity {
  type?: string;
  cut_mode: string;

  agent_id?: string | null;
  agent_name?: string | null;
  agent_url?: string | null;

  device_code?: string | null;
  print_mode?: string | null;
  print_client?: string | null;

  print_config_uuid?: string | null;
  printer_name?: string | null;
  interface_value?: string | null;
  printer_type?: string | null;
  paper_width_mm?: number | null;

  job_total?: number;
  // Backend groups physical print jobs by printer. Keep the queue-item IDs on
  // the group so the client can ACK successful and failed printers separately.
  print_job_item_uuids?: string[];
  jobs: PrintJob[];

  mobile_ready?: boolean;
  mobile_error?: string | null;
  mobile_escpos?: MobileEscposPayload | null;
}
export interface PrintOpsBatchAgentResponse extends ApiEntity {
  ok: boolean;
  request_id?: string;
  mode?: string;
  cut_mode?: string;
  jobs_total?: number;
  bytes?: number;
  printer?: ApiEntity;
  result?: ApiEntity;
  error?: string;
  message?: string;
  completed?: number;
}
export interface PrintOpsBatchProgressAgentResponse extends ApiEntity {
  ok: boolean;
  progress_id?: string;
  total?: number;
  completed?: number;
  status?: "queued" | "rendering" | "printing" | "done" | "failed";
  error?: string;
}
export interface BuildTestJobResponse extends ApiEntity { data: { printer: ApiEntity; job: PrintJob; routing_warning?: string | null; cash_drawer_enabled?: boolean } }
export interface MobileEscposRenderResponse extends ApiEntity {
  data?: {
    escpos_base64?: string | null;
  } | null;
}
export interface CategoryRole extends ApiEntity { cate_uuid: string; role_codes: string[] }
export interface SaveCategoryRoleInput extends ApiEntity { login_uuid_fk: string; cate_uuid_fk: string; role_codes: string[] }
export interface PrinterCategoryItem extends ApiEntity { cate_uuid: string }
export interface PrinterCategoryRole extends ApiEntity { print_config_uuid: string; categories: PrinterCategoryItem[] }
export interface ResolvedPrinter extends Printer { }
export interface SaveCategoryPrinterInput extends ApiEntity { login_uuid_fk: string; cate_uuid_fk: string[]; print_config_uuid_fk: string }
export interface FetchPrintersParams extends FetchParams {
  login_uuid_fk: string;
  agent_id?: string;
  device_code?: string;
  print_config_uuid?: string;
  include_offline_shared?: boolean;
  management_view?: boolean;
  requester_network_hints?: string[];
}
export interface FetchPrintersForLocalAgentParams extends FetchParams { login_uuid_fk: string }
export interface RegisterPrinterAgentInput {
  login_uuid_fk: string;
  agent_id: string;
  agent_name?: string;
  agent_url: string;
  agent_secret_hash?: string;
  device_code: string;
  platform?: string;
}
export interface RegisterPrinterAgentResult {
  rebound_pending_jobs: number;
  rebound_printer_configs: number;
}
export interface AckResultItem {
  print_job_item_uuid: string;
  status: "success" | "failed" | "skipped";
  reason?: string;
  print_config_uuid?: string | null;
  delivery_state?: PrinterDeliveryState;
}
export interface AckPayload {
  login_uuid_fk?: string;
  print_job_uuid: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
  results: AckResultItem[];
}
export type PrintAckPayload = AckPayload & ApiEntity;
export interface PendingPrintItem extends ApiEntity {
  print_job_item_uuid: string;
  can_print: boolean;
  skip_without_print?: boolean;
  error?: string | null;
  job: PrintJob | null;
  ack_success_payload: AckPayload | null;
  ack_failed_payload: AckPayload | null;
  ack_skipped_payload?: AckPayload | null;
}
export interface PendingPrintJobData extends ApiEntity { print_job_uuid: string; print_items: PendingPrintItem[]; cut_mode?: string }
export interface PendingPrintJobRef extends ApiEntity {
  print_job_uuid: string;
  source?: string | null;
  device_code?: string | null;
  agent_id?: string | null;
  print_mode?: string | null;
  remote_shared_print?: boolean;
}
export type PendingPrintJobsResponse = ApiDataResponse<PendingPrintJobData[]>;
export interface PendingPrintJobsParams {
  print_job_uuid: string;
  login_uuid_fk: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
  relay_device_code?: string;
  agent_ready?: boolean;
  refs_only?: boolean;
  status_only?: boolean;
}
export interface PendingPrintJobsResult {
  jobs: PendingPrintJobData[];
  batchPayloads: PrintOpsBatchPayload[];
  hasBatchPayloads: boolean;
  ackSuccess: AckPayload | null;
  ackFailed: AckPayload | null;
  printSummary: PrintSummary;
  pendingJobRefs?: PendingPrintJobRef[];
}
export interface PrinterDeviceContextParams {
  login_uuid_fk: string;
  device_code?: string;
  agent_id?: string;
  agent_name?: string;
  print_mode?: string;
  print_config_uuid?: string;
  lang?: string;
}
export interface PrinterDeviceContext {
  device_code?: string;
  agent_id?: string;
  agent_name?: string;
  print_mode?: string;
}
export interface AckAppliedItem extends ApiEntity { }
export interface AckResponse extends ApiEntity { }
export interface KitchenPrintResult {
  successCount: number;
  failedCount: number;
  total: number;
  errorMessage?: string;
  pending?: boolean;
}
export interface DefaultCategoryByRoleInput extends ApiEntity {
  login_uuid_fk: string;
  role_codes: string[];
  mapping_type: PrinterMappingType;
  print_config_uuid_fk?: string;
  lang?: string;
}
// รายละเอียดต่อกลุ่มมีฟิลด์คนละชุดตาม mapping_type: ZONE ใช้ zone_uuid/zone_name,
// CATEGORY ใช้ cate_uuid/cate_name — ไม่ใช่ทั้งสองอย่างพร้อมกันในรายการเดียว
export interface DefaultCategoryZoneDetail extends ApiEntity {
  zone_uuid: string;
  zone_name?: string;
  is_default: boolean;
}
export interface DefaultCategoryCategoryDetail extends ApiEntity {
  cate_uuid: string;
  cate_name?: string;
  is_default: boolean;
}
export type DefaultCategoryGroupDetail = DefaultCategoryZoneDetail | DefaultCategoryCategoryDetail;
export interface DefaultCategoryGroup extends ApiEntity {
  status_sort: number;
  status_name: PrinterMappingType;
  mapping_type: PrinterMappingType;
  details: DefaultCategoryGroupDetail[];
}
export interface DefaultCategoryByRoleData extends ApiEntity {
  lang?: string;
  role_codes: string[];
  print_config_uuid_fk?: string | null;
  selected_from_saved_config: boolean;
  mapping_type: PrinterMappingType;
  groups: DefaultCategoryGroup[];
}
export type DefaultCategoryByRoleResponse = ApiDataResponse<DefaultCategoryByRoleData>;
export interface PrintProgress {
  total: number;
  completed: number;
  successCount: number;
  failedCount: number;
  phase: "fetching" | "printing" | "done";
  /** Every assigned printer has confirmed delivery, before transport cleanup. */
  deliveryComplete?: boolean;
}
export interface ExecuteKitchenPrintInput {
  print_job?: ConfirmToKitchenPrintJob;
  pending_query?: ConfirmToKitchenPendingQuery;
  login_uuid_fk?: string;
  device_code?: string;
  agent_id?: string;
  print_mode?: string;
  onProgress?: (progress: PrintProgress) => void;
}
export type ExecuteInvoicePrintInput = ExecuteKitchenPrintInput;
export type ExecuteReportPrintInput = ExecuteKitchenPrintInput;

export type CheckPrinterAgentConnectionResult =
  | { ok: true; agent: AgentInfo; connected?: boolean; error?: string; authorizationFailed?: boolean }
  | { ok: false; error: string; authorizationFailed?: boolean };
