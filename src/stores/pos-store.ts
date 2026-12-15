"use client";

import { ServiceError } from "@/lib/api";

import { create } from "zustand";
import { resolvePosPrinterContext } from "@/stores/pos-store/printer-context";
import * as posService from "@/services/pos";
import { ProductSortStatus } from "@/services/pos";
import type {
  BillDiscountInput,
  BranchMenuQRResponse,
  CancelOrderItemInput,
  CancelOrderItemResponse,
  CleanupDraftOrderItemsInput,
  CartOrder,
  CateProductItem,
  CateWithProducts,
  ConfirmToKitchenPendingQuery,
  ConfirmOrderItemServedInput,
  HeldOrder,
  ConfirmToKitchenInput,
  ConfirmToKitchenResponse,
  CreateOrderInput,
  CreateOrderResponse,
  CreateBranchMenuQRRequest,
  CreateTableQRRequest,
  CreateTableQRResponse,
  FetchCartParams,
  FetchCateProductsResponse,
  FetchCateProductsParams,
  FetchJoinMoveTableParams,
  FetchPosParams,
  GetProdItemParams,
  InitOrderWithoutTableInput,
  InitOrderWithoutTableResponse,
  ItemDiscountInput,
  JoinTableMultiInput,
  MoveTableInput,
  MoveTableZone,
  OrderHistory,
  PaymentInput,
  PaymentResponse,
  PosZone,
  PrintInvoiceRequest,
  PrintInvoiceResponse,
  ProdItem,
  ReconfirmToKitchenInput,
  ReconfirmToKitchenResponse,
  ReprintReceiptRequest,
  SplitBillInput,
  SplitBillResponse,
  TableQRResponse,
  UpdateOrderNoteInput,
  UpdateQtyInput,
  ProductSortStatus as ProductSortStatusType
} from "@/services/pos";
import {
  countPosMenuProducts,
  emptyPosMenuBySort,
  firstPosMenuStatusWithProducts,
  nextPosMenuCategoryUuid,
  preferredPosMenuStatus,
  updateZonesTableOrderState,
  updateZonesTableStatus,
  type PosMenuBySort
} from "@/stores/pos-store/helpers";
import { createSessionGuard, registerSessionStoreReset } from "@/stores/session-store-registry";
import { errorMessage } from "@/stores/store-utils";

const inFlightTableFetches = new Map<string, Promise<PosZone[]>>();
let lastLoadedTableScopeKey = "";
let lastLoadedTableAt = 0;
let posTableFetchVersion = 0;

const PRODUCT_ITEM_CACHE_TTL_MS = 30_000;
const PRODUCT_ITEM_CACHE_MAX_ENTRIES = 100;
type ProductItemCacheEntry = {
  expiresAt: number;
  value: ProdItem;
};

const productItemCache = new Map<string, ProductItemCacheEntry>();
const inFlightProductItemFetches = new Map<string, Promise<ProdItem>>();
let productItemCacheVersion = 0;

function productItemCacheKey(params: GetProdItemParams) {
  return `${textValue(params.lang).toLowerCase()}|${textValue(params.prodUuid)}`;
}

function clearProductItemCache() {
  productItemCacheVersion += 1;
  productItemCache.clear();
  inFlightProductItemFetches.clear();
}

function cacheProductItem(key: string, value: ProdItem) {
  if (productItemCache.size >= PRODUCT_ITEM_CACHE_MAX_ENTRIES) {
    const oldestKey = productItemCache.keys().next().value;
    if (oldestKey) productItemCache.delete(oldestKey);
  }
  productItemCache.set(key, {
    expiresAt: Date.now() + PRODUCT_ITEM_CACHE_TTL_MS,
    value,
  });
}

function fetchProductItem(params: GetProdItemParams) {
  const key = productItemCacheKey(params);
  const cached = productItemCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value);
  if (cached) productItemCache.delete(key);

  const activeRequest = inFlightProductItemFetches.get(key);
  if (activeRequest) return activeRequest;

  const requestCacheVersion = productItemCacheVersion;
  const request = posService.getProdItem(params).then((result) => {
    if (requestCacheVersion === productItemCacheVersion) {
      cacheProductItem(key, result);
    }
    return result;
  });
  inFlightProductItemFetches.set(key, request);

  const clearPendingRequest = () => {
    if (inFlightProductItemFetches.get(key) === request) {
      inFlightProductItemFetches.delete(key);
    }
  };
  void request.then(clearPendingRequest, clearPendingRequest);
  return request;
}

function tableScopeKey(params: FetchPosParams) {
  return [
    textValue(params.branch_uuid_fk),
    textValue(params.zone_uuid),
    textValue(params.lang).toLowerCase(),
  ].join("|");
}

function fetchTables(params: FetchPosParams) {
  const key = tableScopeKey(params);
  const activeRequest = inFlightTableFetches.get(key);
  if (activeRequest) return activeRequest;

  const request = posService
    .getPosTables(params)
    .then((result) => result.data ?? [])
    .finally(() => {
      if (inFlightTableFetches.get(key) === request) inFlightTableFetches.delete(key);
    });
  inFlightTableFetches.set(key, request);
  return request;
}

function textValue(value: unknown) {
  return String(value ?? "").trim();
}

let posMenuLifecycleVersion = 0;
let posMenuRequestVersion = 0;
let posMenuSortSelectionVersion = 0;
// เพิ่มทุกครั้งที่เรียก loadCart (ต่างจาก posMenuLifecycleVersion ที่เพิ่มเฉพาะตอน reset) — กัน
// response ของ request เก่าที่ค้างอยู่ (เช่น สลับแท็บระหว่างที่ยิง updateQty ค้างอยู่) มาถึงหลัง
// request ใหม่กว่าแล้วเขียนทับ cart ด้วยข้อมูลเก่ากว่า
let posCartFetchVersion = 0;

function initialPosMenuState() {
  return {
    categories: [] as CateWithProducts[],
    selectedCateUuid: "",
    menuBySort: emptyPosMenuBySort(),
    pendingMenuSorts: [] as ProductSortStatusType[],
    loadingMenu: false,
    submittedSearch: "",
    activeSort: ProductSortStatus.NORMAL as ProductSortStatusType,
  };
}

function assertCurrentSession(isCurrentSession: () => boolean) {
  if (!isCurrentSession()) {
    throw new Error("Session changed while the request was in progress");
  }
}

interface PosState {
  zones: PosZone[];
  zoneOptions: PosZone[];
  products: CateProductItem[];
  categories: CateWithProducts[];
  selectedCateUuid: string;
  menuBySort: PosMenuBySort;
  pendingMenuSorts: ProductSortStatusType[];
  loadingMenu: boolean;
  submittedSearch: string;
  activeSort: ProductSortStatusType;
  selectedProduct: ProdItem | null;
  cart: CartOrder | CartOrder[] | null;
  joinMoveZones: MoveTableZone[];
  tableQr: TableQRResponse | CreateTableQRResponse | null;
  orderHistory: OrderHistory[];
  lastPayment: PaymentResponse | null;
  lastSplitBill: SplitBillResponse | null;
  lastKitchenConfirm: ConfirmToKitchenResponse | null;
  lastKitchenReconfirm: ReconfirmToKitchenResponse | null;
  lastInvoice: PrintInvoiceResponse | null;
  tableUuid: string;
  tableName: string;
  // ร้านไม่มีโต๊ะ (store_table_status === 2): order_uuid ของบิลที่กำลังเปิดอยู่
  // backend ผูกไว้กับ login token เอง (ดู initOrderWithoutTable) จึงไม่ต้อง
  // persist ฝั่ง client — เรียก init ใหม่ทุกครั้งที่เข้าหน้านี้ก็ได้ค่าเดิมกลับมา
  counterOrderUuid: string;
  loading: boolean;
  loadingCart: boolean;
  saving: boolean;
  activeKitchenConfirmations: number;
  error: string | null;
  setZones: (zones: PosZone[]) => void;
  setProducts: (products: CateProductItem[]) => void;
  setActiveSort: (activeSort: ProductSortStatusType) => void;
  resetMenu: () => void;
  setCart: (cart: CartOrder | CartOrder[] | null) => void;
  invalidateCart: () => void;
  setTable: (tableUuid: string, tableName?: string) => void;
  setCounterOrderUuid: (orderUuid: string) => void;
  beginKitchenConfirmation: () => void;
  endKitchenConfirmation: () => void;
  updateTableCustomerOrderState: (tableUuid: string, customerOrderState: boolean) => void;
  updateTableStatus: (tableUuid: string, tableStatus: number) => void;
  loadTables: (
    params: FetchPosParams,
    options?: { maxAgeMs?: number },
  ) => Promise<PosZone[]>;
  refreshTables: (params: FetchPosParams) => Promise<PosZone[]>;
  loadProductCategories: (
    params: FetchCateProductsParams,
    options?: { isCurrent?: () => boolean },
  ) => Promise<FetchCateProductsResponse>;
  loadMenu: (params: {
    branchUuid: string;
    language: string;
    cateUuid?: string;
    query?: string;
    refreshCategories?: boolean;
    preferCategorySort?: boolean;
    // Silent refresh: keep the current menu on screen instead of flashing the
    // loading skeleton during a background reachability refresh.
    background?: boolean;
  }) => Promise<PosMenuBySort>;
  loadProducts: (params: FetchCateProductsParams) => Promise<CateProductItem[]>;
  loadProductItem: (params: GetProdItemParams) => Promise<ProdItem>;
  prefetchProductItem: (params: GetProdItemParams) => Promise<ProdItem>;
  loadCart: (
    params: FetchCartParams,
    options?: { background?: boolean },
  ) => Promise<CartOrder | CartOrder[] | null>;
  createOrder: (input: CreateOrderInput) => Promise<CreateOrderResponse>;
  initOrderWithoutTable: (input: InitOrderWithoutTableInput) => Promise<InitOrderWithoutTableResponse>;
  // พักบิล (ร้านไม่มีโต๊ะ): เคลียร์ counterOrderUuid เพื่อให้หน้าออเดอร์เปิดบิลใหม่เอง
  holdCounterOrder: (orderUuid: string) => Promise<void>;
  loadHeldOrders: () => Promise<HeldOrder[]>;
  // ถ้ามีบิลปัจจุบันที่มีรายการ (currentOrderUuid) จะพักให้ก่อนแล้วค่อยเรียกบิลที่เลือก
  resumeHeldOrder: (orderUuid: string, currentOrderUuid?: string) => Promise<void>;
  updateQty: (input: UpdateQtyInput) => ReturnType<typeof posService.updateOrderItemQty>;
  applyItemDiscount: (input: ItemDiscountInput) => ReturnType<typeof posService.applyItemDiscount>;
  applyBillDiscount: (input: BillDiscountInput) => ReturnType<typeof posService.applyBillDiscount>;
  deleteItem: (orderItemUuid: string) => ReturnType<typeof posService.deleteOrderItem>;
  loadJoinMoveTables: (params: FetchJoinMoveTableParams) => Promise<MoveTableZone[]>;
  moveTable: (input: MoveTableInput) => ReturnType<typeof posService.moveTable>;
  joinTables: (input: JoinTableMultiInput) => ReturnType<typeof posService.joinTableMulti>;
  loadTableQr: (tableUuid: string) => Promise<TableQRResponse>;
  confirmKitchen: (input: ConfirmToKitchenInput) => Promise<ConfirmToKitchenResponse>;
  // เอกสารพิมพ์ครัวซ้ำ — ต่างจาก confirmKitchen ตรงที่รับเฉพาะ item ที่ยืนยันแล้ว
  // ไม่ apply สถานะ/ตัด stock ซ้ำ
  reconfirmKitchen: (input: ReconfirmToKitchenInput) => Promise<ReconfirmToKitchenResponse>;
  confirmServed: (input: ConfirmOrderItemServedInput) => ReturnType<typeof posService.confirmOrderItemServed>;
  cancelItem: (input: CancelOrderItemInput) => Promise<CancelOrderItemResponse>;
  cleanupDraftOrderItems: (
    input: CleanupDraftOrderItemsInput,
  ) => ReturnType<typeof posService.cleanupDraftOrderItems>;
  updateNote: (input: UpdateOrderNoteInput) => ReturnType<typeof posService.updateOrderNote>;
  createPayment: (input: PaymentInput) => Promise<PaymentResponse>;
  splitBill: (input: SplitBillInput) => Promise<SplitBillResponse>;
  // รองรับ preview (print=0) และคิวพิมพ์จากปุ่ม (print=1) โดยใช้ login สำหรับ resolve route
  createTableQr: (params: CreateTableQRRequest & { login_uuid_fk: string }) => Promise<CreateTableQRResponse>;
  // QR เมนูอย่างเดียว (ระดับสาขา) — มีคิวเครื่องพิมพ์จริงแบบเดียวกับ createTableQr แล้ว
  // (P-72) จึงบังคับ login_uuid_fk ที่ระดับ store เหมือนกัน
  createBranchMenuQr: (
    params: CreateBranchMenuQRRequest & { login_uuid_fk: string },
  ) => Promise<BranchMenuQRResponse>;
  printInvoice: (params: PrintInvoiceRequest) => Promise<PrintInvoiceResponse>;
  reprintReceipt: (params: ReprintReceiptRequest) => Promise<ConfirmToKitchenPendingQuery | null>;
  setOrderHistory: (orders: CartOrder[]) => void;
  reset: () => void;
}

export const usePosStore = create<PosState>((set, get) => ({
  zones: [],
  zoneOptions: [],
  products: [],
  ...initialPosMenuState(),
  selectedProduct: null,
  cart: null,
  joinMoveZones: [],
  tableQr: null,
  orderHistory: [],
  lastPayment: null,
  lastSplitBill: null,
  lastKitchenConfirm: null,
  lastKitchenReconfirm: null,
  lastInvoice: null,
  tableUuid: "",
  tableName: "",
  counterOrderUuid: "",
  loading: false,
  loadingCart: false,
  saving: false,
  activeKitchenConfirmations: 0,
  error: null,
  setZones: (zones) => set({ zones }),
  setProducts: (products) => set({ products }),
  setActiveSort: (activeSort) => {
    // Even clicking the current tab is an explicit choice that a pending
    // category load must not replace with its automatic default.
    posMenuSortSelectionVersion += 1;
    set((state) => ({
      activeSort,
      loadingMenu: state.pendingMenuSorts.includes(activeSort),
    }));
  },
  resetMenu: () => {
    posMenuLifecycleVersion += 1;
    clearProductItemCache();
    set(initialPosMenuState());
  },
  invalidateCart: () => {
    posCartFetchVersion += 1;
    set({ cart: null, loadingCart: true });
  },
  setCart: (cart) => {
    // Explicit replacements invalidate reads started before a committed mutation.
    posCartFetchVersion += 1;
    set({ cart, loadingCart: false });
  },
  setTable: (tableUuid, tableName = "") => set({ tableUuid, tableName }),
  setCounterOrderUuid: (orderUuid) => set({ counterOrderUuid: orderUuid }),
  // confirmation ครอบคลุมทั้ง API + งานพิมพ์/refresh ใน workflow ไม่ใช่แค่ request
  // แรก เพื่อไม่ให้ Back cleanup draft แทรกระหว่างสองช่วงนี้ได้
  beginKitchenConfirmation: () =>
    set((state) => ({
      activeKitchenConfirmations: state.activeKitchenConfirmations + 1,
    })),
  endKitchenConfirmation: () =>
    set((state) => ({
      activeKitchenConfirmations: Math.max(0, state.activeKitchenConfirmations - 1),
    })),
  // patch ทั้ง zones (มุมมองที่กรองอยู่) และ zoneOptions (รายการเต็มทุกโซน)
  // ไม่งั้น badge ระดับโซนที่ต้องอ่านจาก zoneOptions จะไม่เห็นออเดอร์ใหม่ของ
  // โซนอื่นที่ไม่ได้เลือกดูอยู่
  updateTableCustomerOrderState: (tableUuid, customerOrderState) =>
    set((state) => {
      const zones = updateZonesTableOrderState(state.zones, tableUuid, customerOrderState);
      return {
        zones,
        zoneOptions:
          state.zoneOptions === state.zones
            ? zones
            : updateZonesTableOrderState(state.zoneOptions, tableUuid, customerOrderState),
      };
    }),
  updateTableStatus: (tableUuid, tableStatus) =>
    set((state) => {
      const zones = updateZonesTableStatus(state.zones, tableUuid, tableStatus);
      return {
        zones,
        zoneOptions:
          state.zoneOptions === state.zones
            ? zones
            : updateZonesTableStatus(state.zoneOptions, tableUuid, tableStatus),
      };
    }),
  loadTables: async (params, options) => {
    const isCurrentSession = createSessionGuard();
    const scopeKey = tableScopeKey(params);
    const currentZones = get().zones;
    const maxAgeMs = Math.max(0, options?.maxAgeMs ?? 0);
    if (
      maxAgeMs > 0 &&
      lastLoadedTableScopeKey === scopeKey &&
      currentZones.length > 0 &&
      Date.now() - lastLoadedTableAt < maxAgeMs
    ) {
      return currentZones;
    }

    const requestVersion = ++posTableFetchVersion;
    const canKeepCurrentTables =
      lastLoadedTableScopeKey === scopeKey && get().zones.length > 0;
    set({ loading: !canKeepCurrentTables, error: null });
    try {
      const zones = await fetchTables(params);
      if (isCurrentSession() && requestVersion === posTableFetchVersion) {
        lastLoadedTableScopeKey = scopeKey;
        lastLoadedTableAt = Date.now();
        set({
          zones,
          ...(!params.zone_uuid ? { zoneOptions: zones } : {}),
          loading: false
        });
      }
      return zones;
    } catch (error) {
      if (isCurrentSession() && requestVersion === posTableFetchVersion) {
        set({ error: errorMessage(error), loading: false });
      }
      throw error;
    }
  },
  refreshTables: async (params) => {
    const isCurrentSession = createSessionGuard();
    const requestVersion = ++posTableFetchVersion;
    const scopeKey = tableScopeKey(params);
    try {
      const zones = await fetchTables(params);
      if (isCurrentSession() && requestVersion === posTableFetchVersion) {
        lastLoadedTableScopeKey = scopeKey;
        lastLoadedTableAt = Date.now();
        set({
          zones,
          ...(!params.zone_uuid ? { zoneOptions: zones } : {}),
          loading: false,
        });
      }
      return zones;
    } catch (error) {
      if (isCurrentSession() && requestVersion === posTableFetchVersion) {
        set({ error: errorMessage(error) });
      }
      throw error;
    }
  },
  loadProductCategories: async (params, options) => {
    const isCurrentSession = createSessionGuard();
    const canPublish = () => isCurrentSession() && (options?.isCurrent?.() ?? true);
    try {
      const result = await posService.fetchCateProducts(params);
      const categories = result.categories ?? [];
      if (canPublish()) {
        set({
          products: categories.flatMap((category: CateWithProducts) => category.products ?? []),
          error: null
        });
      }
      return result;
    } catch (error) {
      if (canPublish()) set({ error: errorMessage(error) });
      throw error;
    }
  },
  loadMenu: async ({
    branchUuid,
    language,
    cateUuid = "",
    query = "",
    refreshCategories = false,
    preferCategorySort = false,
    background = false
  }) => {
    const isCurrentSession = createSessionGuard();
    const menuLifecycleVersion = posMenuLifecycleVersion;
    const menuRequestVersion = ++posMenuRequestVersion;
    const menuSortSelectionVersion = posMenuSortSelectionVersion;
    const isCurrentMenuLifecycle = () =>
      isCurrentSession() &&
      menuLifecycleVersion === posMenuLifecycleVersion &&
      menuRequestVersion === posMenuRequestVersion;
    if (!branchUuid) {
      get().resetMenu();
      return emptyPosMenuBySort();
    }

    if (refreshCategories) clearProductItemCache();
    if (!background) set({
      loadingMenu: true,
      error: null,
      // Never expose the previous category's SET/promotion while only the
      // new normal group is ready. Switching tabs keeps its own Loading.
      menuBySort: emptyPosMenuBySort(),
      pendingMenuSorts: [ProductSortStatus.NORMAL, ProductSortStatus.SET, ProductSortStatus.PROMOTION],
    });
    try {
      let nextCateUuid = textValue(cateUuid);
      const nextQuery = query ?? "";
      let normalCatalog: FetchCateProductsResponse | null = null;

      if (refreshCategories) {
        const catalog = await get().loadProductCategories({
          branchUuidFk: branchUuid,
          ...(nextCateUuid ? { cateUuid: nextCateUuid } : {}),
          lang: language,
          search: "",
          statusSortFk: ProductSortStatus.NORMAL
        }, { isCurrent: isCurrentMenuLifecycle });
        // A newer category/search may already be visible. Do not launch its
        // stale predecessor's remaining requests or replace the latest grid.
        if (!isCurrentMenuLifecycle()) return emptyPosMenuBySort();
        const categories = catalog.categories ?? [];
        nextCateUuid = nextPosMenuCategoryUuid({
          categories,
          defaultCateUuid: catalog.defaultCateUuid,
          requestedCateUuid: nextCateUuid,
          selectedCateUuid: catalog.selectedCateUuid
        });
        normalCatalog = catalog;
        if (isCurrentMenuLifecycle()) set({ categories });
      }

      const searchQuery = nextQuery.trim();
      const selectCategorySort = preferCategorySort && Boolean(nextCateUuid) && !searchQuery;
      const hasManualSortSelection = () =>
        menuSortSelectionVersion !== posMenuSortSelectionVersion;
      let menuBySort = emptyPosMenuBySort();
      if (nextCateUuid || searchQuery) {
        const publishMenuGroup = (
          statusSortFk: ProductSortStatusType,
          categories: CateWithProducts[],
        ) => {
          if (!isCurrentMenuLifecycle()) return;
          set((state) => {
            const pendingMenuSorts = state.pendingMenuSorts.filter((status) => status !== statusSortFk);
            return {
              // Publish each independent group as soon as it arrives; the
              // active tab need not wait for unrelated slower groups.
              menuBySort: {
                ...state.menuBySort,
                [statusSortFk]: categories,
              },
              selectedCateUuid: nextCateUuid,
              submittedSearch: nextQuery,
              pendingMenuSorts,
              loadingMenu: selectCategorySort && !hasManualSortSelection()
                ? pendingMenuSorts.length > 0
                : pendingMenuSorts.includes(state.activeSort),
            };
          });
        };
        const request = (statusSortFk: ProductSortStatusType) =>
          get().loadProductCategories({
            branchUuidFk: branchUuid,
            ...(searchQuery ? {} : { cateUuid: nextCateUuid }),
            lang: language,
            search: searchQuery,
            statusSortFk
          }, { isCurrent: isCurrentMenuLifecycle }).then((result) => {
            publishMenuGroup(statusSortFk, result.categories ?? []);
            return result;
          });
        if (normalCatalog && !searchQuery) {
          publishMenuGroup(
            ProductSortStatus.NORMAL,
            normalCatalog.categories ?? [],
          );
        }
        // The category-discovery request is already the NORMAL menu for the
        // selected category. Reuse it on initial loads instead of issuing the
        // same expensive catalog query twice.
        const [normal, setMenu, promotion] = await Promise.all([
          normalCatalog && !searchQuery
            ? Promise.resolve(normalCatalog)
            : request(ProductSortStatus.NORMAL),
          request(ProductSortStatus.SET),
          request(ProductSortStatus.PROMOTION)
        ]);
        menuBySort = {
          [ProductSortStatus.NORMAL]: normal.categories ?? [],
          [ProductSortStatus.SET]: setMenu.categories ?? [],
          [ProductSortStatus.PROMOTION]: promotion.categories ?? []
        };
      }

      if (isCurrentMenuLifecycle()) {
        set((state) => ({
          activeSort:
            selectCategorySort
              ? hasManualSortSelection()
                ? state.activeSort
                : preferredPosMenuStatus(menuBySort, state.activeSort)
              : countPosMenuProducts(menuBySort[state.activeSort]) > 0
                ? state.activeSort
                : firstPosMenuStatusWithProducts(menuBySort),
          selectedCateUuid: nextCateUuid,
          submittedSearch: nextQuery,
          menuBySort
        }));
      }
      return menuBySort;
    } catch (error) {
      if (!isCurrentMenuLifecycle()) return emptyPosMenuBySort();
      // The remaining parallel groups must not erase this error or publish
      // more of a failed request after Loading has been released.
      posMenuRequestVersion += 1;
      set({ error: errorMessage(error), loadingMenu: false, pendingMenuSorts: [] });
      throw error;
    } finally {
      if (isCurrentMenuLifecycle()) set({ loadingMenu: false, pendingMenuSorts: [] });
    }
  },
  loadProducts: async (params) => {
    const isCurrentSession = createSessionGuard();
    set({ loading: true, error: null });
    try {
      const result = await posService.fetchCateProducts(params);
      const products = (result.categories ?? []).flatMap((category) => category.products ?? []);
      if (isCurrentSession()) set({ products, loading: false });
      return products;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), loading: false });
      throw error;
    }
  },
  loadProductItem: async (params) => {
    const isCurrentSession = createSessionGuard();
    const selectedProduct = await fetchProductItem(params);
    if (isCurrentSession()) set({ selectedProduct });
    return selectedProduct;
  },
  prefetchProductItem: (params) => fetchProductItem(params),
  loadCart: async (params, options) => {
    const isCurrentSession = createSessionGuard();
    const requestVersion = ++posCartFetchVersion;
    const isCurrentCartRequest = () =>
      isCurrentSession() && requestVersion === posCartFetchVersion;
    if (!options?.background) set({ loadingCart: true, error: null });
    try {
      const result = await posService.fetchCart(params);
      const cart = result.orders ?? result.data ?? null;
      if (isCurrentCartRequest()) set({ cart, loadingCart: false });
      return cart;
    } catch (error) {
      if (isCurrentCartRequest()) set({ error: errorMessage(error), loadingCart: false });
      throw error;
    }
  },
  createOrder: async (input) => {
    const isCurrentSession = createSessionGuard();
    set({ saving: true, error: null });
    try {
      const result = await posService.createOrder(input);
      clearProductItemCache();
      if (isCurrentSession()) set({ saving: false });
      return result;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error), saving: false });
      throw error;
    }
  },
  initOrderWithoutTable: async (input) => {
    const isCurrentSession = createSessionGuard();
    try {
      const result = await posService.initOrderWithoutTable(input);
      if (isCurrentSession()) set({ counterOrderUuid: textValue(result.order_uuid) });
      return result;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error) });
      throw error;
    }
  },
  holdCounterOrder: async (orderUuid) => {
    const isCurrentSession = createSessionGuard();
    await posService.holdOrder(orderUuid);
    if (isCurrentSession()) set({ counterOrderUuid: "" });
  },
  loadHeldOrders: async () => {
    const result = await posService.fetchHeldOrders();
    return Array.isArray(result.orders) ? result.orders : [];
  },
  resumeHeldOrder: async (orderUuid, currentOrderUuid) => {
    const isCurrentSession = createSessionGuard();
    let parkedCurrent = false;
    if (currentOrderUuid && currentOrderUuid !== orderUuid) {
      await posService.holdOrder(currentOrderUuid);
      parkedCurrent = true;
    }
    try {
      const result = await posService.resumeHeldOrder(orderUuid);
      if (isCurrentSession()) set({ counterOrderUuid: textValue(result.order_uuid) });
    } catch (error) {
      // บิลปัจจุบันถูกพักไปแล้ว: ปล่อยให้หน้าออเดอร์เปิดบิลใหม่แทนที่จะชี้บิลที่พักอยู่
      if (parkedCurrent && isCurrentSession()) set({ counterOrderUuid: "" });
      throw error;
    }
  },
  updateQty: async (input) => {
    const result = await posService.updateOrderItemQty(input);
    clearProductItemCache();
    return result;
  },
  applyItemDiscount: (input) => posService.applyItemDiscount(input),
  applyBillDiscount: (input) => posService.applyBillDiscount(input),
  deleteItem: (orderItemUuid) => posService.deleteOrderItem(orderItemUuid),
  loadJoinMoveTables: async (params) => {
    const isCurrentSession = createSessionGuard();
    const result = await posService.fetchJoinMoveTables(params);
    const joinMoveZones = result.data ?? [];
    if (isCurrentSession()) set({ joinMoveZones });
    return joinMoveZones;
  },
  moveTable: (input) => posService.moveTable(input),
  joinTables: (input) => posService.joinTableMulti(input),
  loadTableQr: async (tableUuid) => {
    const isCurrentSession = createSessionGuard();
    const tableQr = await posService.createTableQR({ table_uuid: tableUuid, print: 0 });
    if (isCurrentSession()) set({ tableQr });
    return tableQr;
  },
  confirmKitchen: async (input) => {
    const isCurrentSession = createSessionGuard();
    try {
      const printer = await resolvePosPrinterContext(input);
      assertCurrentSession(isCurrentSession);

      const payload = {
        order_uuid: input.order_uuid,
        login_uuid_fk: input.login_uuid_fk,
        order_item_uuids: input.order_item_uuids,
        lang: input.lang,
        device_code: printer.device_code,
        agent_id: printer.agent_id,
        print_mode: printer.print_mode,
      };

      const lastKitchenConfirm = await posService.confirmToKitchen(payload);

      // การพิมพ์ครัวเป็นหน้าที่ของ workflow ฝั่ง UI (executeKitchenAck) ที่เดียว
      // — เดิม store รันงานพิมพ์ซ้อนอีกชั้นด้วย print_job_uuid เดียวกัน ทำให้พิมพ์/ack ซ้ำ
      // และรอบสองถูก backend รายงานเป็น fail ปลอม ("ພິມບໍ່ສຳເລັດ 1/1") ทั้งที่งานแรกสำเร็จ
      if (isCurrentSession()) set({ lastKitchenConfirm });
      return lastKitchenConfirm;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error) });
      throw error;
    }

  },
  reconfirmKitchen: async (input) => {
    const isCurrentSession = createSessionGuard();
    try {
      const printer = await resolvePosPrinterContext(input);
      assertCurrentSession(isCurrentSession);

      const payload = {
        order_uuid: input.order_uuid,
        order_item_uuids: input.order_item_uuids,
        login_uuid_fk: input.login_uuid_fk,
        lang: input.lang,
        device_code: printer.device_code,
        agent_id: printer.agent_id,
        print_mode: printer.print_mode,
      };

      const lastKitchenReconfirm = await posService.reconfirmToKitchen(payload);

      // เหตุผลเดียวกับ confirmKitchen — การพิมพ์เป็นหน้าที่ของ workflow ฝั่ง UI เท่านั้น
      if (isCurrentSession()) set({ lastKitchenReconfirm });
      return lastKitchenReconfirm;
    } catch (error) {
      if (isCurrentSession()) set({ error: errorMessage(error) });
      throw error;
    }
  },
  confirmServed: (input) => posService.confirmOrderItemServed(input),
  cancelItem: async (input) => {
    const isCurrentSession = createSessionGuard();
    // login_uuid_fk เป็น optional บน CancelOrderItemInput — ไม่มีก็ข้าม resolve printer ไปเลย
    // (ยกเลิกยังสำเร็จตามปกติ แค่ไม่มี print_job ให้พิมพ์ใบเสร็จยกเลิกต่อ)
    const printer = input.login_uuid_fk
      ? await resolvePosPrinterContext({ ...input, login_uuid_fk: input.login_uuid_fk })
      : null;
    assertCurrentSession(isCurrentSession);

    return posService.cancelOrderItem({
      ...input,
      device_code: printer?.device_code ?? input.device_code,
      agent_id: printer?.agent_id ?? input.agent_id,
      print_mode: printer?.print_mode ?? input.print_mode,
    });
  },
  cleanupDraftOrderItems: (input) => posService.cleanupDraftOrderItems(input),
  updateNote: (input) => posService.updateOrderNote(input),
  createPayment: async (input) => {
    const isCurrentSession = createSessionGuard();
    const printer = await resolvePosPrinterContext(input);
    assertCurrentSession(isCurrentSession);

    const lastPayment = await posService.createPayment({
      ...input,
      device_code: printer.device_code,
      agent_id: printer.agent_id,
      print_mode: printer.print_mode
    });
    if (isCurrentSession()) set({ lastPayment });
    return lastPayment;
  },
  splitBill: async (input) => {
    const isCurrentSession = createSessionGuard();
    const printer = await resolvePosPrinterContext(input);
    assertCurrentSession(isCurrentSession);

    const lastSplitBill = await posService.splitBill({
      ...input,
      device_code: printer.device_code,
      agent_id: printer.agent_id,
      print_mode: printer.print_mode
    });
    if (isCurrentSession()) set({ lastSplitBill });
    return lastSplitBill;
  },
  createTableQr: async (params) => {
    const isCurrentSession = createSessionGuard();
    const printer = params.print === 0 ? null : await resolvePosPrinterContext(params);
    assertCurrentSession(isCurrentSession);

    const tableQr = await posService.createTableQR({
      ...params,
      device_code: printer?.device_code,
      agent_id: printer?.agent_id,
      print_mode: printer?.print_mode
    });
    if (isCurrentSession()) set({ tableQr });
    return tableQr;
  },
  createBranchMenuQr: async (params) => {
    const isCurrentSession = createSessionGuard();
    const printer = params.print === 0 ? null : await resolvePosPrinterContext(params);
    assertCurrentSession(isCurrentSession);

    return posService.createBranchMenuQR({
      ...params,
      device_code: printer?.device_code,
      agent_id: printer?.agent_id,
      print_mode: printer?.print_mode,
    });
  },
  printInvoice: async (params) => {
    const isCurrentSession = createSessionGuard();
    const printer = await resolvePosPrinterContext(params);
    assertCurrentSession(isCurrentSession);

    const lastInvoice = await posService.printInvoice({
      ...(typeof params.show_logo === "boolean" ? { show_logo: params.show_logo } : {}),
      login_uuid_fk: params.login_uuid_fk,
      order_uuid: params.order_uuid,
      operation_uuid: params.operation_uuid,
      account_uuid_fk: params.account_uuid_fk,
      lang: params.lang,
      document_type: "invoice",
      device_code: printer.device_code,
      agent_id: printer.agent_id,
      print_mode: printer.print_mode
    });
    if (isCurrentSession()) set({ lastInvoice });
    return lastInvoice;
  },
  reprintReceipt: async (params) => {
    const isCurrentSession = createSessionGuard();
    const printer = await resolvePosPrinterContext(params);
    assertCurrentSession(isCurrentSession);

    const response = await posService.reprintReceipt({
      ...(typeof params.show_logo === "boolean" ? { show_logo: params.show_logo } : {}),
      order_uuid: params.order_uuid,
      ...(params.payment_uuid ? { payment_uuid: params.payment_uuid } : {}),
      operation_uuid: params.operation_uuid,
      login_uuid_fk: params.login_uuid_fk,
      lang: params.lang,
      device_code: printer.device_code,
      agent_id: printer.agent_id,
      print_mode: printer.print_mode
    });
    assertCurrentSession(isCurrentSession);
    const pendingQuery = response.pending_query;
    const printJobUuid = textValue(response.print_job?.print_job_uuid) ||
      textValue(pendingQuery?.print_job_uuid);

    if (!printJobUuid) {
      const reason = textValue(response.print_queue_error?.message) ||
        textValue(response.fallback_print?.reason);
      if (reason || response.fallback_print?.safe_not_queued === true) {
        throw new ServiceError(reason || "Receipt printer unavailable", 503, undefined, response);
      }
      return null;
    }
    if (pendingQuery?.print_job_uuid && textValue(pendingQuery.print_job_uuid) !== printJobUuid) {
      throw new Error("Receipt print job identity mismatch");
    }
    const remoteShared = pendingQuery?.remote_shared_print ?? response.print_job?.remote_shared_print;

    return {
      ...pendingQuery,
      print_job_uuid: printJobUuid,
      login_uuid_fk: params.login_uuid_fk,
      device_code: textValue(pendingQuery?.device_code) || printer.device_code,
      agent_id: textValue(pendingQuery?.agent_id) || printer.agent_id,
      print_mode: textValue(pendingQuery?.print_mode) || printer.print_mode,
      ...(typeof remoteShared === "boolean" ? { remote_shared_print: remoteShared } : {}),
    };
  },
  setOrderHistory: (orders) => set({ orderHistory: posService.cartOrdersToHistory(orders) }),
  reset: () => {
    posCartFetchVersion += 1;
    posMenuLifecycleVersion += 1;
    posTableFetchVersion += 1;
    lastLoadedTableScopeKey = "";
    lastLoadedTableAt = 0;
    inFlightTableFetches.clear();
    clearProductItemCache();
    set({
      zones: [],
      zoneOptions: [],
      products: [],
      ...initialPosMenuState(),
      selectedProduct: null,
      cart: null,
      joinMoveZones: [],
      tableQr: null,
      orderHistory: [],
      lastPayment: null,
      lastSplitBill: null,
      lastKitchenConfirm: null,
      lastKitchenReconfirm: null,
      lastInvoice: null,
      tableUuid: "",
      tableName: "",
      counterOrderUuid: "",
      loading: false,
      loadingCart: false,
      saving: false,
      activeKitchenConfirmations: 0,
      error: null
    });
  }
}));

registerSessionStoreReset("pos", () => usePosStore.getState().reset());
