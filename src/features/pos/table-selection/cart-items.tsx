"use client";

import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import {
  Ban,
  BadgePercent,
  ChefHat,
  ClipboardCheck,
  Gift,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  ShoppingBag,
  StickyNote,
  Tag,
  Trash2,
  UserRound,
  Utensils,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { TabsTrigger } from "@/components/ui/tabs";
import { money } from "@/lib/format";
import { useKitchenCancelPermission } from "@/hooks/use-kitchen-cancel-permission";
import { KITCHEN_CANCEL_RESTRICTED_STORE_UUID } from "@/lib/kitchen-cancel-permissions";
import { promotionQuantity } from "@/lib/pos/cart-quantity";
import { shouldUnoptimizeProductImage } from "@/lib/pos/product-media";
import { cartItemSelectionNames, cartSelectionNames } from "@/lib/pos/set-child-options";
import { cn } from "@/lib/utils";
import type { CartItem } from "@/services/pos";
import { authStoreUuid, useAuthStore } from "@/stores/auth-store";
import { usePermissionsSidebarStore } from "@/stores/permissions-sidebar-store";
import type { CartItemAction, CartTab } from "./types";
import {
  cartItemActionUuid,
  cartItemBaseUnitPrice,
  cartItemDisplayName,
  cartItemMedia,
  cartItemName,
  cartItemQty,
  cartItemRemovalActions,
  cartItemStatus,
  cartItemTotal,
  cartItemUuid,
  cartToppingDisplay,
  formatPlainValue,
  formatPositiveMoneyValue,
  formatQuantityValue,
  formatRate,
  isCanceledCartItem,
  isDepositRedemptionItem,
  isServedCartItem,
  optionalBoolean,
  optionalNumber,
  optionalString,
  positiveNumber,
  type CartItemMedia,
} from "./utils";

export function CartTabTrigger({
  active,
  count,
  disabled = false,
  label,
  neutral = false,
  shortLabel,
  value,
}: {
  active: boolean;
  count: number;
  disabled?: boolean;
  label: string;
  neutral?: boolean;
  shortLabel?: string;
  value: CartTab;
}) {
  return (
    <TabsTrigger
      value={value}
      disabled={disabled}
      aria-label={`${label}: ${count}`}
      title={label}
      // data-active: (ตัว variant เดียวกับที่ TabsTrigger ฐานใช้เอง) แทน data-[state=active]:
      // ของเดิม — สอง syntax นี้ต่างกันเป็นคนละ utility ในสาย twMerge ทำให้ merge ไม่ชนกันจริง
      // ผลลัพธ์เลยเดายากว่าใครชนะ ใช้ variant เดียวกันเพื่อให้ค่านี้ override ฐานได้ชัวร์เสมอ
      className={cn(
        "h-full min-w-0 gap-1.5 rounded-lg px-2.5 text-sm font-black transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        neutral
          ? "text-muted-foreground hover:bg-card hover:text-card-foreground data-active:bg-primary data-active:text-primary-foreground data-active:shadow-sm dark:text-muted-foreground dark:hover:text-card-foreground dark:data-active:bg-primary dark:data-active:text-primary-foreground"
          : "text-primary-foreground/80 hover:bg-primary-foreground/10 hover:text-primary-foreground data-active:bg-primary data-active:text-primary-foreground data-active:shadow-sm dark:text-primary-foreground/80 dark:hover:text-primary-foreground dark:data-active:bg-primary dark:data-active:text-primary-foreground"
      )}
    >
      <span className="min-w-0 truncate sm:hidden">{shortLabel ?? label}</span>
      <span className="hidden min-w-0 truncate sm:inline">{label}</span>
      <Badge
        className={cn(
          "h-6 shrink-0 rounded-full border-transparent px-2 text-xs font-black",
          active
            ? "bg-primary-foreground/20 text-primary-foreground"
            : neutral
            ? "bg-card text-muted-foreground"
            : "bg-primary-foreground/15 text-primary-foreground"
        )}
      >
        {count}
      </Badge>
    </TabsTrigger>
  );
}

export function CartTabItems({
  actingItemUuid,
  actionDisabled,
  canItemDiscount = true,
  canSplitItem,
  canConfirmKitchenItem,
  canMutateItem,
  cardSurface = false,
  compact = false,
  editable = false,
  items,
  onChangeQty,
  onConfirmKitchen,
  onConfirmServed,
  onEditNote,
  onItemDiscount,
  onOpenItemAction,
  onOpenQuantityDialog,
  onReprintKitchen,
  onSetSplitItemQuantity,
  onToggleSplitItem,
  quantityOverrides,
  splitSelectionDisabled = false,
  splitSelectedItemUuids,
  updatingItemUuid,
}: {
  actingItemUuid: string | null;
  actionDisabled: boolean;
  canItemDiscount?: boolean;
  canSplitItem?: (item: CartItem) => boolean;
  canConfirmKitchenItem: (item: CartItem) => boolean;
  canMutateItem?: (item: CartItem) => boolean;
  cardSurface?: boolean;
  compact?: boolean;
  editable?: boolean;
  items: CartItem[];
  onChangeQty: (item: CartItem, changeQty: number) => void;
  onConfirmKitchen: (item: CartItem) => void;
  onConfirmServed: (item: CartItem) => void;
  onEditNote: (item: CartItem) => void;
  onItemDiscount: (item: CartItem) => void;
  onOpenItemAction: (action: CartItemAction, item: CartItem) => void;
  onOpenQuantityDialog: (item: CartItem) => void;
  onReprintKitchen: (item: CartItem) => void;
  onSetSplitItemQuantity?: (item: CartItem, quantity: number) => void;
  onToggleSplitItem?: (item: CartItem) => void;
  quantityOverrides?: Record<string, number>;
  splitSelectionDisabled?: boolean;
  splitSelectedItemUuids?: Map<string, number>;
  updatingItemUuid: string | null;
}) {
  const canCancelKitchen = useKitchenCancelPermission();
  if (!items.length) return <CartPanelEmpty cardSurface={cardSurface} />;

  return (
    <div
      data-cart-items="true"
      data-cart-item-surface={cardSurface ? "card" : undefined}
      className={cn(
        "flex min-h-full flex-col",
        cardSurface ? "gap-2 bg-transparent p-2" : "bg-background"
      )}
    >
      {items.map((item, index) => {
        const rowKey = String(
          item.withdrawal_uuid ??
            item.order_item_uuid ??
            item.order_it_uuid ??
            item.prod_uuid ??
            item.product_uuid ??
            index
        );

        if (isDepositRedemptionItem(item)) {
          return (
            <DepositRedemptionItemRow
              key={rowKey}
              cardSurface={cardSurface}
              compact={compact}
              item={item}
            />
          );
        }

        const itemUuid = cartItemActionUuid(item);
        const quantityItemUuid = cartItemUuid(item);
        const splitEligible = canSplitItem ? canSplitItem(item) : false;
        const splitSelectedQty = itemUuid
          ? splitSelectedItemUuids?.get(itemUuid)
          : undefined;
        const itemCanMutate = canMutateItem ? canMutateItem(item) : true;

        return (
          <CartItemRow
            key={rowKey}
            editable={editable && itemCanMutate}
            item={item}
            actionDisabled={actionDisabled}
            acting={itemUuid === actingItemUuid}
            canConfirmKitchen={canConfirmKitchenItem(item)}
            canItemDiscount={canItemDiscount}
            canCancelKitchen={canCancelKitchen}
            cardSurface={cardSurface}
            compact={compact}
            quantityOverride={
              quantityItemUuid
                ? quantityOverrides?.[quantityItemUuid]
                : undefined
            }
            splitEligible={splitEligible}
            splitSelectionDisabled={splitSelectionDisabled}
            splitSelected={splitEligible && splitSelectedQty !== undefined}
            splitSelectedQty={splitSelectedQty}
            updating={cartItemUuid(item) === updatingItemUuid}
            onChangeQty={onChangeQty}
            onConfirmKitchen={onConfirmKitchen}
            onConfirmServed={onConfirmServed}
            onEditNote={onEditNote}
            onItemDiscount={onItemDiscount}
            onOpenItemAction={onOpenItemAction}
            onOpenQuantityDialog={onOpenQuantityDialog}
            onReprintKitchen={onReprintKitchen}
            onSetSplitItemQuantity={onSetSplitItemQuantity}
            onToggleSplitItem={onToggleSplitItem}
          />
        );
      })}
    </div>
  );
}

function DepositRedemptionItemRow({
  cardSurface,
  compact,
  item,
}: {
  cardSurface: boolean;
  compact: boolean;
  item: CartItem;
}) {
  const title = cartItemDisplayName(
    cartItemName(item),
    optionalString(item.detail?.size_name)
  );

  return (
    <div
      data-cart-item-surface={cardSurface ? "card" : undefined}
      className={cn(
        cardSurface
          ? "rounded-xl border border-border bg-card shadow-xs"
          : "border-b border-border/80 bg-background last:border-b-0",
        compact ? "px-2.5 py-2" : "px-2.5 py-2.5 sm:px-3"
      )}
    >
      <div
        className={cn(
          "grid min-w-0 items-center gap-2",
          compact
            ? "grid-cols-[40px_minmax(0,1fr)]"
            : "grid-cols-[40px_minmax(0,1fr)] sm:grid-cols-[44px_minmax(0,1fr)]"
        )}
      >
        <CartProductMedia
          compact={compact}
          media={{ type: "empty" }}
          title={title}
        />
        <p
          className={cn(
            "min-w-0 wrap-break-word font-bold text-foreground",
            compact ? "text-sm leading-4.5" : "text-sm leading-5 sm:text-base"
          )}
        >
          {title}
        </p>
      </div>
    </div>
  );
}

function CartPanelEmpty({ cardSurface }: { cardSurface: boolean }) {
  const { t } = useTranslation();

  return (
    <Empty
      data-cart-empty-surface={cardSurface ? "card" : undefined}
      className={cn(
        "min-h-60 flex-1 p-8",
        cardSurface
          ? "m-2 rounded-xl border border-dashed border-border bg-card/70"
          : "border-0 bg-background"
      )}
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-16 rounded-full bg-primary/10 text-primary-text"
        >
          <ShoppingBag />
        </EmptyMedia>
        <EmptyTitle className="text-sm font-black text-muted-foreground">
          {t("pos.noOrder")}
        </EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
}

function CartItemRow({
  acting,
  actionDisabled,
  canConfirmKitchen,
  canItemDiscount,
  canCancelKitchen,
  cardSurface,
  compact,
  editable,
  item,
  onChangeQty,
  onConfirmKitchen,
  onConfirmServed,
  onEditNote,
  onItemDiscount,
  onOpenItemAction,
  onOpenQuantityDialog,
  onReprintKitchen,
  quantityOverride,
  onSetSplitItemQuantity,
  onToggleSplitItem,
  splitEligible,
  splitSelectionDisabled,
  splitSelected,
  splitSelectedQty,
  updating,
}: {
  acting: boolean;
  actionDisabled: boolean;
  canConfirmKitchen: boolean;
  canItemDiscount: boolean;
  canCancelKitchen: boolean;
  cardSurface: boolean;
  compact: boolean;
  editable: boolean;
  item: CartItem;
  onChangeQty: (item: CartItem, changeQty: number) => void;
  onConfirmKitchen: (item: CartItem) => void;
  onConfirmServed: (item: CartItem) => void;
  onEditNote: (item: CartItem) => void;
  onItemDiscount: (item: CartItem) => void;
  onOpenItemAction: (action: CartItemAction, item: CartItem) => void;
  onOpenQuantityDialog: (item: CartItem) => void;
  onReprintKitchen: (item: CartItem) => void;
  quantityOverride?: number;
  onSetSplitItemQuantity?: (item: CartItem, quantity: number) => void;
  onToggleSplitItem?: (item: CartItem) => void;
  splitEligible: boolean;
  splitSelectionDisabled?: boolean;
  splitSelected?: boolean;
  splitSelectedQty?: number;
  updating: boolean;
}) {
  const { t, i18n } = useTranslation();
  const detail = item.detail;
  const qty = quantityOverride ?? cartItemQty(item);
  const qtyStep = promotionQuantity(detail, qty).qtyStep;
  const total = cartItemTotal(item);
  const rawTitle = cartItemName(item);
  const media = cartItemMedia(item);
  const statusText = optionalString(detail?.order_it_status_text);
  const statusValue = cartItemStatus(item);
  const itemUuid = cartItemActionUuid(item);
  const affectsTotal = optionalBoolean(detail?.affects_total);
  const orderQty = optionalNumber(
    detail?.order_it_qty,
    item.qty,
    item.quantity,
    item.item_qty
  );
  const promoSaleQty = positiveNumber(detail?.order_it_promo_sale_qty);
  const promoFreeQty = positiveNumber(detail?.order_it_promo_free_qty);
  const totalReceiveQty = optionalNumber(detail?.total_receive_qty);
  const saleQty = optionalNumber(detail?.sale_qty);
  const freeQty = positiveNumber(detail?.free_qty);
  const baseLineTotal = optionalNumber(detail?.base_line_total);
  const toppingLineTotal = positiveNumber(detail?.topping_line_total);
  const grossTotal = optionalNumber(detail?.gross_total);
  const discountAmount = positiveNumber(detail?.order_it_discount_amount);
  const discountValue = positiveNumber(detail?.order_it_discount_value);
  const discountType = optionalString(detail?.order_it_discount_type);
  const note = optionalString(detail?.order_it_note);
  const creatorName = optionalString(detail?.order_it_created_by_name);
  const sizeName = optionalString(detail?.size_name);
  const title = cartItemDisplayName(rawTitle, sizeName);
  const toppings = item.toppings ?? [];
  const selectionNames = cartItemSelectionNames(item, i18n.resolvedLanguage);
  const hasPromo =
    promoSaleQty !== null || promoFreeQty !== null || freeQty !== null;
  const hasDiscount =
    discountAmount !== null ||
    discountValue !== null ||
    Boolean(optionalString(detail?.order_it_discount_type));
  const baseWithToppingTotal =
    baseLineTotal !== null || toppingLineTotal !== null
      ? (baseLineTotal ?? 0) + (toppingLineTotal ?? 0)
      : null;
  const originalTotal =
    [grossTotal, baseWithToppingTotal, baseLineTotal].find(
      (value) => value !== null && value > total
    ) ?? null;
  const priceQty = orderQty ?? qty;
  const displayUnitPrice = cartItemBaseUnitPrice(item);
  const promoBuyQty = positiveNumber(saleQty, promoSaleQty);
  const promoFreeDisplayQty = positiveNumber(freeQty, promoFreeQty);
  const promoReceiveQty = positiveNumber(totalReceiveQty);
  const discountLabel =
    discountValue !== null
      ? discountType === "PCT"
        ? `${formatRate(discountValue)}%`
        : money(discountValue)
      : formatPositiveMoneyValue(discountAmount);
  const hasDetailContent = Boolean(
    displayUnitPrice !== null ||
      originalTotal !== null ||
      hasPromo ||
      hasDiscount ||
      affectsTotal === false ||
      toppings.length ||
      selectionNames.length ||
      toppingLineTotal !== null ||
      discountAmount !== null ||
      creatorName ||
      note
  );
  const isCanceled = isCanceledCartItem(item);
  const removalActions = cartItemRemovalActions(item, editable);
  const canCancel = canCancelKitchen && removalActions.canCancel;
  const canDelete = removalActions.canDelete;
  const canConfirmServed =
    !editable &&
    statusValue !== 0 &&
    statusValue !== 1 &&
    !isCanceled &&
    !isServedCartItem(item);
  // ปริ้นครัวซ้ำได้เฉพาะรายการที่ยืนยันแล้ว (เดียวกับ bucket ของ canCancel/canConfirmServed)
  // — ยังไม่ยืนยัน (0/1) หรือถูกยกเลิก/เสิร์ฟแล้วไม่มีอะไรให้พิมพ์ซ้ำ
  const canReprintKitchen =
    !editable &&
    statusValue !== 0 &&
    statusValue !== 1 &&
    !isCanceled &&
    !isServedCartItem(item);
  const splitSelectable = Boolean(
    splitEligible && itemUuid && onToggleSplitItem
  );
  // รายการที่แยกบิลไม่ได้ (เช่น ยกเลิกแล้ว) ยังต้องกันช่อง checkbox ไว้ ไม่งั้นรูป/ชื่อสินค้า
  // เยื้องซ้ายไม่ตรงกับแถวอื่นในรายการเดียวกัน
  const reserveSplitColumn = Boolean(onToggleSplitItem);
  const splitEnabled = splitSelectable && !splitSelectionDisabled;
  const isWaitingConfirm = statusValue === 0;

  function toggleSplitSelection() {
    if (!splitEnabled) return;
    onToggleSplitItem?.(item);
  }

  return (
    <div
      data-cart-item-surface={cardSurface ? "card" : undefined}
      role={splitEnabled ? "button" : undefined}
      aria-pressed={splitEnabled ? Boolean(splitSelected) : undefined}
      tabIndex={splitEnabled ? 0 : undefined}
      onClick={splitEnabled ? toggleSplitSelection : undefined}
      onKeyDown={
        splitEnabled
          ? (event) => {
              // Nested checkboxes and action buttons handle their own keyboard events.
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                toggleSplitSelection();
              }
            }
          : undefined
      }
      className={cn(
        "transition-colors [contain-intrinsic-size:196px] [content-visibility:auto]",
        cardSurface
          ? "rounded-xl border border-border bg-card shadow-xs"
          : "border-b border-border/80 bg-background last:border-b-0 hover:bg-muted/20",
        compact ? "px-2.5 py-2" : "px-2.5 py-2.5 sm:px-3",
        !isCanceled &&
          isWaitingConfirm &&
          (cardSurface
            ? "border-l-4 border-l-warning bg-warning/10"
            : "border-l-4 border-l-warning bg-warning/10 hover:bg-warning/15"),
        isCanceled &&
          (cardSurface
            ? "border-l-4 border-l-destructive bg-destructive/5"
            : "bg-destructive/5 hover:bg-destructive/10"),
        splitSelectable && !splitEnabled && "cursor-not-allowed opacity-60",
        splitEnabled && "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        cardSurface && splitEnabled && "hover:border-primary/40",
        splitSelected &&
          (cardSurface
            ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20 hover:bg-primary/10"
            : "bg-primary/5 ring-1 ring-inset ring-primary/20 hover:bg-primary/10")
      )}
    >
      <div
        className={cn(
          "grid min-w-0 gap-2",
          compact
            ? reserveSplitColumn
              ? "grid-cols-[36px_40px_minmax(0,1fr)]"
              : "grid-cols-[40px_minmax(0,1fr)]"
            : reserveSplitColumn
            ? "grid-cols-[40px_40px_minmax(0,1fr)] sm:grid-cols-[40px_44px_minmax(0,1fr)]"
            : "grid-cols-[40px_minmax(0,1fr)] sm:grid-cols-[44px_minmax(0,1fr)]"
        )}
      >
        {splitSelectable ? (
          <Label
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-lg",
              compact && "size-9",
              splitEnabled ? "cursor-pointer" : "cursor-not-allowed"
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <Checkbox
              aria-label={t("common.selectRow", { name: title })}
              checked={Boolean(splitSelected)}
              disabled={!splitEnabled}
              className="size-5.5 after:-inset-y-3 rounded-md border-border bg-background shadow-none transition-colors hover:border-primary/60 focus-visible:ring-primary/30 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:data-[state=checked]:bg-primary"
              onCheckedChange={toggleSplitSelection}
            />
          </Label>
        ) : reserveSplitColumn ? (
          <span aria-hidden="true" />
        ) : null}
        <CartProductMedia compact={compact} media={media} title={title} />
        <div className="min-w-0">
          <div className="flex min-w-0 items-start gap-1">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <p
                className={cn(
                  "min-w-0 wrap-break-word font-bold text-foreground",
                  compact
                    ? "text-sm leading-4.5"
                    : "text-sm leading-5 sm:text-base"
                )}
              >
                {title}
              </p>
              {statusText || isWaitingConfirm ? (
                <Badge
                  className={cn(
                    "rounded-md border-transparent font-semibold shadow-none",
                    compact ? "h-5 px-1.5 text-2xs" : "h-6 px-2 text-2xs",
                    isCanceled
                      ? "bg-destructive text-destructive-foreground"
                      : isWaitingConfirm
                      ? "bg-warning/15 text-warning-text"
                      : "bg-secondary text-secondary-foreground"
                  )}
                >
                  {statusText ?? t("pos.cartStatusWaitingConfirm")}
                </Badge>
              ) : statusValue !== null ? (
                <Badge
                  className={cn(
                    "rounded-md font-semibold shadow-none",
                    compact ? "h-5 px-1.5 text-2xs" : "h-6 px-2 text-2xs",
                    isCanceled && "bg-destructive text-destructive-foreground"
                  )}
                >
                  {formatPlainValue(statusValue)}
                </Badge>
              ) : null}
            </div>
            <div onClick={(event) => event.stopPropagation()}>
              <CartItemActionMenu
                canCancel={canCancel}
                canDelete={canDelete}
                canConfirmKitchen={statusValue === 1}
                confirmKitchenDisabled={!canConfirmKitchen || actionDisabled}
                canConfirmServed={canConfirmServed}
                canItemDiscount={canItemDiscount}
                canReprintKitchen={canReprintKitchen}
                reprintKitchenDisabled={!canConfirmKitchen || actionDisabled}
                disabled={actionDisabled}
                itemUuid={itemUuid}
                pending={acting}
                onCancel={() => onOpenItemAction("cancel", item)}
                onConfirmKitchen={() => onConfirmKitchen(item)}
                onConfirmServed={() => onConfirmServed(item)}
                onDelete={() => onOpenItemAction("delete", item)}
                onEditNote={() => onEditNote(item)}
                onItemDiscount={() => onItemDiscount(item)}
                onReprintKitchen={() => onReprintKitchen(item)}
              />
            </div>
          </div>

          {hasDetailContent ? (
            <div className={cn("grid gap-0.5", compact ? "mt-1" : "mt-1.5")}>
              {displayUnitPrice !== null ? (
                <CartDetailRow
                  icon={<Tag />}
                  tone="price"
                  right={
                    originalTotal !== null ? (
                      <span className="line-through opacity-70">
                        {money(originalTotal)}
                      </span>
                    ) : null
                  }
                >
                  <span className="tabular-nums">
                    {formatQuantityValue(priceQty)} x {money(displayUnitPrice)}
                  </span>
                </CartDetailRow>
              ) : null}

              {hasPromo ? (
                <CartPromoBlock
                  buyQty={promoBuyQty}
                  freeQty={promoFreeDisplayQty}
                  receiveQty={promoReceiveQty}
                />
              ) : null}

              {hasDiscount && discountLabel ? (
                <CartDetailRow
                  icon={<BadgePercent />}
                  tone="discount"
                  right={
                    discountAmount !== null ? `-${money(discountAmount)}` : null
                  }
                >
                  {discountLabel}
                </CartDetailRow>
              ) : null}

              {affectsTotal === false ? (
                <CartDetailRow tone="muted">
                  {t("pos.affectsTotal")}: {t("pos.no")}
                </CartDetailRow>
              ) : null}
              {creatorName ? (
                <CartDetailRow icon={<UserRound />} tone="muted">
                  {t("pos.orderCreatedBy", { name: creatorName })}
                </CartDetailRow>
              ) : null}
              {selectionNames.length ? <CartSelectionsList names={selectionNames} /> : null}
              {toppings.length || toppingLineTotal !== null ? (
                <CartToppingsList
                  toppingTotal={toppingLineTotal}
                  toppings={toppings}
                />
              ) : null}
              {note ? <CartNote text={note} /> : null}
            </div>
          ) : null}

          <div
            className={cn(
              "flex min-w-0 items-center justify-between gap-2",
              compact ? "mt-1.5" : "mt-2"
            )}
          >
            <p
              className={cn(
                "min-w-0 truncate font-bold leading-5 text-foreground tabular-nums",
                compact ? "text-sm" : "text-sm sm:text-base",
                isCanceled && "text-destructive"
              )}
            >
              {money(total)}
            </p>
            {splitSelected && qty > 1 && onSetSplitItemQuantity ? (
              <div onClick={(event) => event.stopPropagation()}>
                <SplitQuantityStepper
                  compact={compact}
                  qty={splitSelectedQty ?? qty}
                  maxQty={qty}
                  disabled={!splitEnabled}
                  onDecrease={() =>
                    onSetSplitItemQuantity(item, (splitSelectedQty ?? qty) - 1)
                  }
                  onIncrease={() =>
                    onSetSplitItemQuantity(item, (splitSelectedQty ?? qty) + 1)
                  }
                />
              </div>
            ) : editable ? (
              <CartQuantityStepper
                compact={compact}
                qty={qty}
                updating={updating}
                onDecrease={() => onChangeQty(item, -qtyStep)}
                onIncrease={() => onChangeQty(item, qtyStep)}
                onOpenQuantityDialog={() => onOpenQuantityDialog(item)}
                qtyStep={qtyStep}
              />
            ) : (
              <CartQuantityBadge compact={compact} qty={qty} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type CartDetailTone =
  | "muted"
  | "price"
  | "promo"
  | "discount"
  | "note"
  | "taste"
  | "topping";

function CartDetailRow({
  children,
  className,
  icon,
  right,
  tone = "muted",
}: {
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
  right?: ReactNode;
  tone?: CartDetailTone;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-start justify-between gap-2 text-2xs font-medium leading-4.5 sm:text-xs",
        tone === "price" && "text-foreground/75",
        tone === "promo" && "text-primary-text",
        tone === "discount" && "text-destructive",
        tone === "note" && "text-muted-foreground",
        tone === "taste" && "text-muted-foreground",
        tone === "topping" && "text-muted-foreground",
        tone === "muted" && "text-muted-foreground",
        className
      )}
    >
      <span className="flex min-w-0 items-start gap-1.5">
        {icon ? (
          <span className="mt-0.5 flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5">
            {icon}
          </span>
        ) : null}
        <span className="min-w-0 wrap-break-word">{children}</span>
      </span>
      {right ? (
        <span
          className={cn(
            "shrink-0 text-right font-black tabular-nums",
            tone === "discount" ? "text-destructive" : "text-foreground/75"
          )}
        >
          {right}
        </span>
      ) : null}
    </div>
  );
}

function CartItemActionMenu({
  canCancel,
  canConfirmKitchen,
  canConfirmServed,
  canDelete,
  canItemDiscount,
  canReprintKitchen,
  confirmKitchenDisabled,
  disabled,
  itemUuid,
  onCancel,
  onConfirmKitchen,
  onConfirmServed,
  onDelete,
  onEditNote,
  onItemDiscount,
  onReprintKitchen,
  pending,
  reprintKitchenDisabled,
}: {
  canCancel: boolean;
  canConfirmKitchen: boolean;
  canConfirmServed: boolean;
  canDelete: boolean;
  canItemDiscount: boolean;
  canReprintKitchen: boolean;
  confirmKitchenDisabled: boolean;
  disabled: boolean;
  itemUuid: string | null;
  onCancel: () => void;
  onConfirmKitchen: () => void;
  onConfirmServed: () => void;
  onDelete: () => void;
  onEditNote: () => void;
  onItemDiscount: () => void;
  onReprintKitchen: () => void;
  pending: boolean;
  reprintKitchenDisabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  const loadPermissions = usePermissionsSidebarStore((state) => state.load);
  const actionDisabled = disabled || !itemUuid;

  function refreshPermissions(open: boolean) {
    if (!open) return;
    const user = useAuthStore.getState().user;
    const storeUuid = authStoreUuid(user);
    if (!user || storeUuid.trim().toLowerCase() !== KITCHEN_CANCEL_RESTRICTED_STORE_UUID) return;
    // The POS may stay open while another terminal revokes this role's grant.
    // Loading clears the cancellation capability until the API verifies it.
    void loadPermissions(storeUuid, user.status, i18n.language, { force: true });
  }

  return (
    <DropdownMenu onOpenChange={refreshPermissions}>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t("common.actions")}
          type="button"
          size="icon-sm"
          variant="ghost"
          className="size-8 shrink-0 rounded-full bg-muted/40 text-muted-foreground hover:bg-muted"
          disabled={disabled || pending}
        >
          {pending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <MoreVertical data-icon="inline-start" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuGroup>
          {canConfirmKitchen ? (
            <DropdownMenuItem
              disabled={confirmKitchenDisabled}
              onSelect={onConfirmKitchen}
            >
              <ChefHat />
              {t("pos.confirmToKitchen")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem disabled={actionDisabled} onSelect={onEditNote}>
            <Pencil />
            {t("pos.editNote")}
          </DropdownMenuItem>
          {canItemDiscount ? (
            <DropdownMenuItem
              disabled={actionDisabled}
              onSelect={onItemDiscount}
            >
              <BadgePercent />
              {t("pos.itemDiscount")}
            </DropdownMenuItem>
          ) : null}
          {canConfirmServed ? (
            <DropdownMenuItem
              disabled={actionDisabled}
              onSelect={onConfirmServed}
            >
              <ClipboardCheck />
              {t("pos.confirmServed")}
            </DropdownMenuItem>
          ) : null}
          {canReprintKitchen ? (
            <DropdownMenuItem
              disabled={reprintKitchenDisabled}
              onSelect={onReprintKitchen}
            >
              <Printer />
              {t("pos.reprintKitchen")}
            </DropdownMenuItem>
          ) : null}
          {canDelete || canCancel ? <DropdownMenuSeparator /> : null}
          {canDelete ? (
            <DropdownMenuItem
              disabled={actionDisabled}
              variant="destructive"
              onSelect={onDelete}
            >
              <Trash2 />
              {t("pos.deleteItem")}
            </DropdownMenuItem>
          ) : null}
          {canCancel ? (
            <DropdownMenuItem
              disabled={actionDisabled}
              variant="destructive"
              onSelect={onCancel}
            >
              <Ban />
              {t("pos.cancelItem")}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CartPromoBlock({
  buyQty,
  freeQty,
  receiveQty,
}: {
  buyQty: number | null;
  freeQty: number | null;
  receiveQty: number | null;
}) {
  const { t } = useTranslation();
  const buyFreeText = [
    buyQty !== null ? `${t("pos.buyShort")} ${buyQty}` : null,
    freeQty !== null ? `${t("pos.freeShort")} ${freeQty}` : null,
  ]
    .filter(Boolean)
    .join(" + ");

  if (!buyFreeText && receiveQty === null) return null;

  return (
    <CartDetailRow icon={<Gift />} tone="promo">
      {[
        buyFreeText,
        receiveQty !== null
          ? `${t("pos.receiveShort")} ${formatQuantityValue(receiveQty)}`
          : null,
      ]
        .filter(Boolean)
        .join(" / ")}
    </CartDetailRow>
  );
}

function CartNote({ text }: { text: string }) {
  const { t } = useTranslation();

  return (
    <CartDetailRow icon={<StickyNote />} tone="note">
      <span className="text-foreground/70">{t("pos.note")}: </span>
      <span>{text}</span>
    </CartDetailRow>
  );
}

function CartProductMedia({
  compact,
  media,
  title,
}: {
  compact: boolean;
  media: CartItemMedia;
  title: string;
}) {
  const colorStyle =
    media.type === "color"
      ? ({ backgroundColor: media.color } satisfies CSSProperties)
      : undefined;

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-md border border-border bg-muted shadow-sm",
        compact ? "size-10" : "size-10 sm:size-11"
      )}
      style={colorStyle}
    >
      {media.type === "image" ? (
        <Image
          src={media.src}
          unoptimized={shouldUnoptimizeProductImage(media.src)}
          alt={title}
          fill
          quality={60}
          sizes={compact ? "40px" : "(max-width: 640px) 40px, 44px"}
          className="object-contain"
        />
      ) : media.type === "color" ? (
        <>
          <span
            className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/10"
            aria-hidden="true"
          />
          <span
            className="absolute inset-0 grid place-items-center"
            aria-hidden="true"
          >
            <span className="grid size-7 place-items-center rounded-full bg-black/25 text-white shadow-sm backdrop-blur-[1px]">
              <Utensils className="size-4" />
            </span>
          </span>
        </>
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <ShoppingBag />
        </div>
      )}
    </div>
  );
}

function CartToppingsList({
  toppingTotal,
  toppings,
}: {
  toppingTotal: number | null;
  toppings: NonNullable<CartItem["toppings"]>;
}) {
  const { t, i18n } = useTranslation();

  return (
    <div className="grid gap-0.5">
      {toppingTotal !== null && !toppings.length ? (
        <CartDetailRow
          className="pl-5"
          tone="topping"
          right={`+${money(toppingTotal)}`}
        >
          + {t("pos.toppingTotal")}
        </CartDetailRow>
      ) : null}
      {toppings.map((topping, index) => {
        const name = optionalString(topping.topping_name) ?? "-";
        const { qty, total } = cartToppingDisplay(topping);
        const selectionNames = cartSelectionNames(topping, i18n.resolvedLanguage);

        return (
          <div key={`${name}-${index}`} className="grid gap-0.5">
            <CartDetailRow
              className="pl-5"
              tone="topping"
              right={total !== null ? `+${money(total)}` : null}
            >
              + {name}
              {qty !== null ? ` x${formatQuantityValue(qty)}` : ""}
            </CartDetailRow>
            {selectionNames.length ? (
              <div className="pl-3">
                <CartSelectionsList names={selectionNames} />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function CartSelectionsList({
  names,
}: {
  names: string[];
}) {
  return (
    <div className="font-lao grid gap-0.5">
      {names.map((name, index) => (
        <CartDetailRow key={`${name}-${index}`} className="pl-5" tone="taste">
          • {name}
        </CartDetailRow>
      ))}
    </div>
  );
}

// จำนวนที่เลือกแยกจ่ายของรายการเดียว (1..จำนวนเต็มของรายการ) — คนละอันกับ CartQuantityStepper
// ที่แก้จำนวนจริงในออเดอร์ ตัวนี้แค่ปรับ selection ฝั่ง client ไม่ยิง API เปลี่ยนจำนวนสินค้า
function SplitQuantityStepper({
  compact,
  disabled,
  maxQty,
  onDecrease,
  onIncrease,
  qty,
}: {
  compact: boolean;
  disabled: boolean;
  maxQty: number;
  onDecrease: () => void;
  onIncrease: () => void;
  qty: number;
}) {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        // overflow-hidden — เหตุผลเดียวกับ CartQuantityStepper ด้านบน
        "flex shrink-0 items-center overflow-hidden rounded-full border border-primary/50 bg-primary/5 shadow-sm",
        compact ? "h-9" : "h-11"
      )}
    >
      <Button
        aria-label={`${t("pos.qty")} -`}
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn(
          "rounded-full bg-primary/10 text-primary-text hover:bg-primary/20",
          compact ? "size-8" : "size-10"
        )}
        disabled={disabled || qty <= 1}
        onClick={onDecrease}
      >
        <Minus className={compact ? "size-3.5" : undefined} />
      </Button>
      <span
        className={cn(
          "min-w-7 text-center font-black text-primary-text tabular-nums",
          compact ? "text-sm" : "text-sm sm:text-base"
        )}
      >
        {qty}
      </span>
      <Button
        aria-label={`${t("pos.qty")} +`}
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn(
          "rounded-full bg-primary/10 text-primary-text hover:bg-primary/20",
          compact ? "size-8" : "size-10"
        )}
        disabled={disabled || qty >= maxQty}
        onClick={onIncrease}
      >
        <Plus className={compact ? "size-3.5" : undefined} />
      </Button>
    </div>
  );
}

function CartQuantityStepper({
  compact,
  onDecrease,
  onIncrease,
  onOpenQuantityDialog,
  qty,
  qtyStep,
  updating,
}: {
  compact: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
  onOpenQuantityDialog: () => void;
  qty: number;
  qtyStep: number;
  updating: boolean;
}) {
  const { t } = useTranslation();
  const locked = updating;

  return (
    <div
      className={cn(
        // overflow-hidden กันมุมโค้ง rounded-full ของปุ่มลูกแต่ละอัน (ที่ตอนนี้มี bg-muted/40
        // ตอนพักด้วยแล้ว) โผล่พ้นขอบเนียน ๆ ของแคปซูลแม่ — ปัญหาเดียวกับที่ TabsList เจอมาก่อน
        // (ดูคอมเมนต์ที่ selected-table-cart-panel-content.tsx) ตอนที่ยังไม่มีพื้นหลังให้ปุ่มลูก
        // มองไม่เห็นปัญหานี้เลย พอเพิ่มพื้นหลังเข้าไปทำให้ปุ่มมีรูปทรงจริงที่มองเห็นได้ ปัญหาที่ซ่อนอยู่
        // เดิมเลยโผล่ออกมา (ขอบล่างแบนดูเหมือนโดนตัด)
        "flex shrink-0 items-center overflow-hidden rounded-full border border-border bg-background shadow-sm",
        compact ? "h-9" : "h-11"
      )}
    >
      <Button
        aria-label={`${t("pos.qty")} -`}
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn(
          "rounded-full bg-muted/40 text-muted-foreground hover:bg-muted",
          compact ? "size-8" : "size-10"
        )}
        disabled={locked || qty <= qtyStep}
        onClick={onDecrease}
      >
        <Minus className={compact ? "size-3.5" : undefined} />
      </Button>
      <Button
        aria-label={t("pos.editQuantity")}
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn(
          "min-w-7 rounded-full bg-muted/40 px-1 text-center font-black text-foreground tabular-nums hover:bg-muted",
          compact ? "h-8 text-sm" : "h-10 text-sm"
        )}
        disabled={locked}
        onClick={onOpenQuantityDialog}
      >
        {updating ? <Spinner /> : qty}
      </Button>
      <Button
        aria-label={`${t("pos.qty")} +`}
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn(
          "rounded-full bg-muted/40 text-muted-foreground hover:bg-muted",
          compact ? "size-8" : "size-10"
        )}
        disabled={locked}
        onClick={onIncrease}
      >
        <Plus className={compact ? "size-3.5" : undefined} />
      </Button>
    </div>
  );
}

function CartQuantityBadge({
  compact,
  qty,
}: {
  compact: boolean;
  qty: number;
}) {
  return (
    <Badge
      className={cn(
        "rounded-full border-border bg-muted font-black text-muted-foreground",
        compact ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm"
      )}
    >
      x{qty}
    </Badge>
  );
}
