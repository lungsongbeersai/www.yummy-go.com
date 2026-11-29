"use client";

import {
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useResetOnChange } from "@/hooks/use-reset-on-change";
import Image from "next/image";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Clock3,
  CreditCard,
  Landmark,
  Plus,
  Printer,
  ReceiptText,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { documentPrintFeedback } from "./queued-document-print";
import { DocumentLogoCheckbox } from "@/features/printer/document-logo-checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSuppressSoftKeyboard } from "./hooks/use-soft-keyboard-policy";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { money } from "@/lib/format";
import { revealHorizontalItem } from "@/lib/reveal-horizontal-item";
import { cn } from "@/lib/utils";
import { AccountFormDialog } from "@/features/settings/bank-account/bank-account-form-dialogs";
import { CustomerFormDialog } from "@/features/settings/customer/customer-form-dialog";
import type { OrderChannel } from "@/services/pos";
import type { PaymentDialogWorkflow } from "./hooks/use-payment-dialog-workflow";
import { PaymentStat, PosNumpad, TenderRow } from "./payment-dialog-components";
import { PaymentMethodSelector } from "./payment-method-selector";
import { paymentDialogViewportHeight } from "./payment-dialog-viewport";
import {
  currencyMoney,
  currencyOptionLabel,
  customerLabel,
  customerMeta,
  customerUuidOf,
  formatCurrencyInput,
  orderChannelOptions,
  parseAmount,
} from "./payment-dialog-utils";

const DEFAULT_PAYMENT_DIALOG_HEIGHT = "100vh";

function usePaymentDialogHeight(open: boolean) {
  const [height, setHeight] = useState(DEFAULT_PAYMENT_DIALOG_HEIGHT);

  // ปิด dialog = กลับไปความสูงตั้งต้น (แยกจาก effect ที่คอยฟังขนาด viewport)
  useResetOnChange(open, () => {
    if (!open) setHeight(DEFAULT_PAYMENT_DIALOG_HEIGHT);
  });

  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const viewport = window.visualViewport;
    const updateHeight = () => {
      setHeight(paymentDialogViewportHeight(viewport?.height, window.innerHeight));
    };

    updateHeight();
    viewport?.addEventListener("resize", updateHeight);
    viewport?.addEventListener("scroll", updateHeight);
    window.addEventListener("resize", updateHeight);
    window.addEventListener("orientationchange", updateHeight);

    return () => {
      viewport?.removeEventListener("resize", updateHeight);
      viewport?.removeEventListener("scroll", updateHeight);
      window.removeEventListener("resize", updateHeight);
      window.removeEventListener("orientationchange", updateHeight);
    };
  }, [open]);

  return height;
}

interface PaymentSummaryStripItem {
  label: string;
  value: string;
  tone?: "primary" | "strong";
}

function TransferAccountField({
  children,
  className,
  failed,
  labelClassName,
  loading,
  options,
  trailing,
  value,
  onValueChange,
  onAdd,
  addLoading = false,
  addDisabled = false,
}: {
  onAdd?: () => void;
  addLoading?: boolean;
  addDisabled?: boolean;
  children?: ReactNode;
  className?: string;
  failed: boolean;
  labelClassName?: string;
  loading: boolean;
  options: Array<{ label: string; value: string }>;
  trailing?: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <Field className={cn("gap-1.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor="payment-transfer-account" className={labelClassName}>
          {t("pos.transferAccount")}
        </FieldLabel>
        {onAdd ? (
          <Button type="button" variant="outline" size="xs" disabled={addDisabled || addLoading} onClick={onAdd}>
            {addLoading ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
            {t("pos.addTransferAccount")}
          </Button>
        ) : null}
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <Select
          disabled={loading || !options.length}
          value={value}
          onValueChange={onValueChange}
        >
          <SelectTrigger
            id="payment-transfer-account"
            className="h-11 w-full min-w-0 px-2 text-xs font-semibold md:px-3 md:text-sm"
          >
            <SelectValue
              placeholder={
                loading
                  ? t("pos.transferAccountsLoading")
                  : t("pos.selectTransferAccount")
              }
            />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {trailing}
      </div>
      {!loading && (!options.length || failed) ? (
        <FieldDescription className="text-xs font-semibold text-destructive">
          {t("pos.transferAccountsUnavailable")}
        </FieldDescription>
      ) : null}
      {children}
    </Field>
  );
}

/** QR ของบัญชีที่เลือกสำหรับโหมด เงินสด + โอน: จอเล็กเป็นปุ่มย่อ (แตะเพื่อขยาย) ให้ประหยัดความสูง
    จอ md+ แสดงในคอลัมน์ซ้ายเลยเพราะมีที่ว่าง — ไม่ไปกินพื้นที่คอลัมน์กลาง ให้ numpad อยู่ตำแหน่งเดิม */
function SplitTransferQr({
  qrUrl,
  variant,
}: {
  qrUrl: string;
  variant: "thumbnail" | "inline";
}) {
  const { t } = useTranslation();

  if (variant === "inline") {
    return (
      <div className="hidden items-center gap-3 rounded-md border border-border bg-muted/30 p-2 md:flex">
        <Image
          alt={t("pos.accountQr")}
          className="size-20 shrink-0 rounded-md bg-background object-contain p-1 lg:size-24"
          height={96}
          src={qrUrl}
          unoptimized
          width={96}
        />
        <p className="text-xs text-muted-foreground">
          {t("pos.transferPaymentHint")}
        </p>
      </div>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="size-11 shrink-0 p-1 md:hidden"
          aria-label={t("pos.accountQr")}
        >
          <Image
            alt=""
            className="size-full rounded-sm object-contain"
            height={40}
            src={qrUrl}
            unoptimized
            width={40}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-64 gap-2 p-3">
        <Image
          alt={t("pos.accountQr")}
          className="aspect-square w-full rounded-md bg-background object-contain p-2"
          height={232}
          src={qrUrl}
          unoptimized
          width={232}
        />
        <p className="text-center text-xs text-muted-foreground">
          {t("pos.transferPaymentHint")}
        </p>
      </PopoverContent>
    </Popover>
  );
}

function PaymentSummaryStrip({ items }: { items: PaymentSummaryStripItem[] }) {
  return (
    <div className="grid grid-cols-2 items-end gap-3">
      {items.map((item, index) => {
        const primary = item.tone === "primary";
        const hero = index === 0;

        return (
          <div
            key={item.label}
            className={cn(
              "min-w-0",
              !hero && "text-right",
              primary && "text-primary-text",
            )}
          >
            <p
              className={cn(
                "text-xs leading-tight font-medium text-muted-foreground",
              )}
            >
              {item.label}
            </p>
            <p
              className={cn(
                "mt-1 text-base leading-tight font-bold tabular-nums wrap-anywhere",
                hero && "text-xl",
              )}
            >
              {item.value}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function PaymentDialogContent({
  workflow,
}: {
  workflow: PaymentDialogWorkflow;
}) {
  const { t } = useTranslation();
  const {
    activeAmountInputRef,
    activeInputDisplayValue,
    activeInputLak,
    activeSplitField,
    activeTab,
    activeTenderField,
    activeTenderLabel,
    allowDecimalAmount,
    backspaceActiveAmount,
    accountQrUrl,
    canPrintInvoice,
    clearActiveAmount,
    confirmReceiptPrinted,
    confirmOpen,
    currencyDescription,
    currencyOptions,
    customers,
    dueDate,
    exactActiveAmount,
    handleActiveAmountChange,
    handleCurrencyChange,
    handleDialogKeyDown,
    handlePaymentTabChange,
    handlePrintInvoice,
    handleReceiptRecovery,
    insertDecimal,
    insertKeypadValue,
    invoice,
    invoicePrinting,
    isSplitPayment,
    isZeroTotalPayment,
    note,
    onOpenChange,
    orderChannel,
    payment,
    processing,
    printProgress,
    quickAmounts,
    receiptLabel,
    receiptOutcome,
    receiptChecking,
    replaceActiveAmount,
    requestSubmit,
    selectedCurrency,
    selectedTab,
    selectedTransferAccount,
    selectedTransferAccountUuid,
    setActiveSplitField,
    setConfirmOpen,
    setDueDate,
    setNote,
    setOrderChannel,
    setSelectedTransferAccountUuid,
    splitCashInput,
    splitTransferInput,
    submitPayment,
    table,
    totalAmount,
    transferAccountOptions,
    transferAccountsFailed,
    transferAccountsLoading,
    validation,
  } = workflow;
  const {
    customerCreateOpen,
    customerCreateSaving,
    customerOpen,
    customerOptions,
    customerSearch,
    customerSearchLoading,
    customerUuid,
    handleCustomerCreateOpenChange,
    handleCustomerCreateSubmit,
    handleCustomerOpenChange,
    handleCustomerSelect,
    openCustomerCreate,
    selectedCustomerOption,
    setCustomerSearch,
  } = customers;
  const isCashTransfer = activeTab === "cash_transfer";
  const suppressSoftKeyboard = useSuppressSoftKeyboard();
  const printFeedback = documentPrintFeedback(printProgress, receiptOutcome === "pending");
  const receiptBusy = receiptOutcome === "printing" || processing || invoicePrinting || receiptChecking;
  const receiptPreparing = receiptOutcome === "printing" && printFeedback.preparing;
  const receiptFailed = receiptOutcome === "error" || receiptOutcome === "skipped";
  const dialogHeight = usePaymentDialogHeight(workflow.open);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
  const mobileOptionsId = useId();
  useResetOnChange(workflow.open, () => {
    if (!workflow.open) setMobileOptionsOpen(false);
  });
  const dialogStyle = useMemo(
    () =>
      ({
        "--pos-payment-dialog-height": dialogHeight,
      }) as CSSProperties,
    [dialogHeight],
  );

  return (
    <>
      <Dialog
        open={workflow.open}
        onOpenChange={(nextOpen) =>
          receiptOutcome === null && !processing && !customerCreateOpen && onOpenChange(nextOpen)
        }
      >
        {/* Use the visual viewport at every breakpoint. iPad keyboards shrink
            it without shrinking 100dvh, which otherwise hides checkout actions. */}
        <DialogContent
          data-pos-payment-dialog="true"
          aria-busy={receiptOutcome !== null ? receiptPreparing : processing}
          showCloseButton={false}
          className="!left-0 !top-0 grid h-[var(--pos-payment-dialog-height)] max-h-[var(--pos-payment-dialog-height)] w-full max-w-[100vw] !translate-x-0 !translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none border-0 bg-background p-0 duration-200 sm:!left-[50%] sm:!top-2 sm:h-[calc(var(--pos-payment-dialog-height)-1rem)] sm:max-h-[calc(var(--pos-payment-dialog-height)-1rem)] sm:max-w-[calc(100vw-1rem)] sm:!translate-x-[-50%] sm:rounded-lg sm:border xl:max-w-7xl"
          style={dialogStyle}
          onKeyDown={handleDialogKeyDown}
        >
          <DialogHeader className="shrink-0 border-b border-border bg-card px-3 pt-[calc(0.375rem+env(safe-area-inset-top,0px))] pb-1.5 text-left sm:px-4 sm:py-3">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="min-w-0">
                <DialogTitle className="flex min-w-0 items-center gap-2 text-base font-bold sm:text-xl">
                  <CreditCard aria-hidden="true" />
                  <span className="truncate">
                    {isSplitPayment
                      ? t("pos.splitPayment")
                      : t("pos.paymentTitle")}
                  </span>
                </DialogTitle>
                <DialogDescription className="mt-0.5 truncate text-xs sm:text-sm">
                  {t("nav.table")}: {table.table_name}
                  {invoice ? ` - ${t("pos.invoice")}: ${invoice}` : ""}
                  {isSplitPayment ? ` - ${t("pos.splitPayment")}` : ""}
                </DialogDescription>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="hidden items-center gap-2 sm:flex">
                  {isSplitPayment ? (
                    <Badge variant="secondary" className="rounded-full px-3 py-1 font-semibold">
                      {t("pos.splitPayment")}
                    </Badge>
                  ) : null}
                  <Badge variant="outline" className="rounded-full px-3 py-1 font-semibold tabular-nums">
                    {selectedCurrency.code}
                  </Badge>
                </div>
                <DialogClose asChild>
                  <Button
                    type="button"
                    data-pos-payment-dialog-close="true"
                    variant="ghost"
                    size="icon"
                    aria-label={t("actions.close")}
                    className="size-11 shrink-0 rounded-full"
                    disabled={processing || invoicePrinting || receiptOutcome !== null}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </DialogClose>
              </div>
            </div>
            {receiptOutcome === null && invoicePrinting ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-lao text-xs text-muted-foreground sm:text-sm" role="status" aria-live="polite">
                <Printer className="size-4" aria-hidden="true" />
                <span>{t(printFeedback.preparing ? "pos.documentPrintPreparing" : "common.printing")}</span>
                {printFeedback.total > 0 ? (
                  <span className="tabular-nums">{t("pos.documentPrintProgress", { printed: printFeedback.confirmed, total: printFeedback.total })}</span>
                ) : null}
              </div>
            ) : null}
          </DialogHeader>

          {receiptOutcome !== null ? (
            <section
              className="flex min-h-0 items-start justify-center overflow-y-auto bg-muted/30 px-3 py-6 font-lao sm:items-center sm:p-6"
              aria-label={t("pos.receiptPrintTitle")}
              data-pos-paid-receipt="true"
              data-receipt-outcome={receiptOutcome}
            >
              <Card className="w-full max-w-lg gap-5 sm:gap-6">
                <CardHeader className="justify-items-center gap-3 text-center">
                  <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                    {receiptPreparing ? (
                      <Spinner className="size-7" aria-label={t("common.printing")} />
                    ) : receiptOutcome === "pending" ? (
                      <Clock3 className="size-7" aria-hidden="true" />
                    ) : receiptOutcome === "printing" ? (
                      <Printer className="size-7" aria-hidden="true" />
                    ) : (
                      <ReceiptText className="size-7" aria-hidden="true" />
                    )}
                  </div>
                  <CardTitle className="text-lg font-bold leading-relaxed sm:text-xl" aria-live="polite">
                    {t(receiptOutcome === "printing"
                      ? receiptPreparing ? "pos.paidReceiptPreparing" : "pos.paidReceiptPrinting"
                      : receiptOutcome === "pending"
                        ? "pos.paymentReceiptPrintQueued"
                        : receiptOutcome === "browser"
                          ? "pos.browserPrintOpened"
                          : receiptOutcome === "success"
                            ? "common.printSuccess"
                            : "pos.paymentReceiptPrintFailed")}
                  </CardTitle>
                  {receiptLabel ? <p className="w-full text-sm leading-relaxed text-muted-foreground wrap-anywhere">{receiptLabel}</p> : null}
                </CardHeader>
                <CardContent className="grid gap-4 sm:gap-5">
                  {printFeedback.total > 0 && receiptOutcome !== "browser" ? (
                    <div className="grid gap-2" role="status" aria-live="polite">
                      <p className="text-center text-sm font-semibold tabular-nums text-muted-foreground">
                        {t("pos.documentPrintProgress", { printed: printFeedback.confirmed, total: printFeedback.total })}
                      </p>
                      <Progress value={printFeedback.value} aria-label={t("common.printing")} />
                    </div>
                  ) : null}
                  <PaymentStat
                    hero
                    label={t("pos.invoicePrintTotalAmount")}
                    value={money(totalAmount)}
                    className="text-center lg:rounded-lg lg:border lg:border-primary/30 lg:bg-primary/10"
                  />
                  {receiptOutcome !== "success" ? (
                    <Alert variant={receiptFailed ? "destructive" : "default"} role={receiptFailed ? "alert" : "status"}>
                      <AlertDescription className="text-sm leading-relaxed">
                        {t(receiptOutcome === "printing"
                          ? "pos.paidReceiptPrintingHint"
                          : receiptOutcome === "pending"
                            ? "pos.paidReceiptPendingHint"
                            : receiptOutcome === "browser"
                              ? "pos.paidReceiptBrowserHint"
                              : "pos.paidReceiptRetryDescription")}
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  {receiptOutcome === "browser" ? (
                    <div className="grid gap-3">
                      <Button className="h-auto min-h-12 whitespace-normal py-3 text-base font-bold" disabled={receiptBusy} onClick={() => void confirmReceiptPrinted()}>
                        <Check data-icon="inline-start" aria-hidden="true" />
                        {t("pos.paidReceiptConfirmPrinted")}
                      </Button>
                      <Button variant="outline" className="h-auto min-h-12 whitespace-normal py-3" disabled={receiptBusy} onClick={() => void handleReceiptRecovery()}>
                        <Printer data-icon="inline-start" aria-hidden="true" />
                        {t("pos.paidReceiptReopenBrowser")}
                      </Button>
                    </div>
                  ) : receiptOutcome !== "printing" && receiptOutcome !== "success" ? (
                    <Button className="h-auto min-h-12 whitespace-normal py-3 text-base font-bold" disabled={receiptBusy} onClick={() => void handleReceiptRecovery()}>
                      {receiptOutcome === "pending" ? <Clock3 data-icon="inline-start" aria-hidden="true" /> : <Printer data-icon="inline-start" aria-hidden="true" />}
                      {t(receiptOutcome === "pending" ? "pos.paidReceiptCheckStatus" : "pos.paidReceiptPrint")}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </section>
          ) : (
          <Tabs
            value={activeTab}
            className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden bg-muted/30 lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-1 xl:grid-cols-[minmax(0,1fr)_360px]"
            onValueChange={handlePaymentTabChange}
          >
            {/* Phones scroll the form and the complete keypad together. Keep the
                payment action outside that scroll area so it is always reachable. */}
            <div data-pos-payment-fields="true" className="min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain md:grid md:grid-cols-[280px_minmax(0,1fr)] md:overflow-hidden lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
            <aside
              className="border-b border-border bg-background p-3 md:min-h-0 md:overflow-y-auto md:border-b-0 md:border-r lg:p-4"
              data-pos-keypad-ignore="true"
            >
              <div className="grid gap-1.5 md:min-h-0 md:grid-rows-[auto_minmax(0,1fr)] md:gap-3 lg:h-full">
                <PaymentMethodSelector value={activeTab} zeroTotal={isZeroTotalPayment} />

                <div className="min-h-0">
                  <FieldGroup className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-end gap-2 md:grid-cols-1 md:items-stretch md:gap-3">
                    <Field
                      className="min-w-0 gap-0 md:gap-1.5"
                      data-invalid={!customerUuid}
                    >
                      <div className="hidden min-h-8 items-center justify-between gap-2 md:flex">
                        <FieldLabel className="min-w-0 truncate">
                          {t("pos.customer")}
                        </FieldLabel>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="shrink-0"
                          disabled={processing || customerCreateSaving}
                          onClick={openCustomerCreate}
                        >
                          {customerCreateSaving ? (
                            <Spinner data-icon="inline-start" />
                          ) : (
                            <Plus data-icon="inline-start" />
                          )}
                          <span className="hidden min-[430px]:inline">
                            {t("actions.add")} {t("pos.customer")}
                          </span>
                          <span className="min-[430px]:hidden">
                            {t("actions.add")}
                          </span>
                        </Button>
                      </div>
                      <Popover
                        open={customerOpen}
                        onOpenChange={handleCustomerOpenChange}
                      >
                        <PopoverTrigger asChild>
                          <Button
                            aria-label={t("pos.selectCustomer")}
                            aria-busy={customerSearchLoading}
                            aria-expanded={customerOpen}
                            aria-haspopup="listbox"
                            aria-invalid={!customerUuid}
                            className={cn(
                              "h-11 w-full justify-between px-2 text-left text-xs font-semibold md:px-3 md:text-sm",
                              !customerUuid && "border-destructive/60",
                            )}
                            role="combobox"
                            type="button"
                            variant="outline"
                          >
                            <span
                              className={cn(
                                "min-w-0 truncate",
                                !selectedCustomerOption &&
                                  "text-muted-foreground",
                              )}
                            >
                              {selectedCustomerOption
                                ? customerLabel(selectedCustomerOption)
                                : t("pos.selectCustomer")}
                            </span>
                            {customerSearchLoading ? (
                              <Spinner data-icon="inline-end" />
                            ) : (
                              <ChevronsUpDown
                                className="opacity-50"
                                data-icon="inline-end"
                              />
                            )}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent
                          align="start"
                          className="w-[calc(100vw-1rem)] overflow-hidden p-0 md:w-[min(var(--radix-popover-trigger-width),calc(100vw-1rem))]"
                          side="bottom"
                          sideOffset={6}
                        >
                          <Command
                            className="**:data-[slot=command-input-wrapper]:h-11 **:data-[slot=command-input]:h-11 **:data-[slot=command-input]:text-base **:data-[slot=command-item]:min-h-11 **:data-[slot=command-item]:py-2"
                            shouldFilter={false}
                          >
                            <CommandInput
                              placeholder={t("pos.searchCustomer")}
                              value={customerSearch}
                              onValueChange={setCustomerSearch}
                            />
                            <CommandList className="max-h-56 overscroll-contain">
                              <CommandEmpty>
                                {customerSearchLoading
                                  ? t("common.loading")
                                  : t("pos.noCustomerResults")}
                              </CommandEmpty>
                              <CommandGroup>
                                {customerOptions.map((customer) => {
                                  const uuid = customerUuidOf(customer);
                                  if (!uuid) return null;
                                  const meta = customerMeta(customer);

                                  return (
                                    <CommandItem
                                      key={uuid}
                                      value={uuid}
                                      onSelect={() =>
                                        handleCustomerSelect(customer)
                                      }
                                    >
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate font-semibold">
                                          {customerLabel(customer)}
                                        </span>
                                        {meta ? (
                                          <span className="block truncate text-xs text-muted-foreground">
                                            {meta}
                                          </span>
                                        ) : null}
                                      </span>
                                      <Check
                                        className={
                                          uuid === customerUuid
                                            ? "ml-auto opacity-100"
                                            : "ml-auto opacity-0"
                                        }
                                      />
                                    </CommandItem>
                                  );
                                })}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                    </Field>

                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={t("pos.paymentDetails")}
                      aria-controls={mobileOptionsId}
                      aria-expanded={mobileOptionsOpen}
                      className="col-span-full h-11 min-w-0 justify-between gap-2 px-1 text-muted-foreground md:hidden"
                      onClick={() => setMobileOptionsOpen((current) => !current)}
                    >
                      <span>{t("pos.paymentDetails")}</span>
                      <span className="ml-auto truncate text-xs">
                        {t(orderChannelOptions.find((option) => option.value === orderChannel)?.labelKey ?? "pos.orderChannel")} · {selectedCurrency.code}
                      </span>
                      <ChevronDown className={cn("size-4 transition-transform", mobileOptionsOpen && "rotate-180")} />
                    </Button>
                    <div id={mobileOptionsId} className={cn("col-span-full grid-cols-2 gap-3 md:grid md:grid-cols-1", mobileOptionsOpen ? "grid" : "hidden")}>
                    <Field className="min-w-0 gap-1 md:gap-1.5">
                      <FieldLabel className="truncate text-2xs font-semibold text-muted-foreground md:text-sm md:text-foreground">
                        {t("pos.orderChannel")}
                      </FieldLabel>
                      <Select
                        value={String(orderChannel)}
                        onValueChange={(value) =>
                          setOrderChannel(Number(value) as OrderChannel)
                        }
                      >
                        <SelectTrigger
                          aria-label={t("pos.orderChannel")}
                          className="h-11 w-full min-w-0 px-2 text-xs font-semibold md:px-3 md:text-sm"
                        >
                          <SelectValue placeholder={t("pos.orderChannel")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {orderChannelOptions.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={String(option.value)}
                              >
                                {t(option.labelKey)}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field className="min-w-0 gap-1 md:gap-1.5">
                      <FieldLabel className="truncate text-2xs font-semibold text-muted-foreground md:text-sm md:text-foreground">
                        {t("pos.paymentCurrency")}
                      </FieldLabel>
                      <Select
                        value={selectedCurrency.value}
                        onValueChange={handleCurrencyChange}
                        disabled={isZeroTotalPayment}
                      >
                        <SelectTrigger
                          aria-label={t("pos.paymentCurrency")}
                          className="h-11 w-full min-w-0 px-2 text-xs font-semibold md:px-3 md:text-sm"
                        >
                          <SelectValue placeholder={t("pos.paymentCurrency")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {currencyOptions.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {currencyOptionLabel(option)}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <FieldDescription className="hidden text-xs md:block">
                        {currencyDescription}
                      </FieldDescription>
                    </Field>
                    <DocumentLogoCheckbox
                      className="col-span-full rounded-md border border-border px-3 md:hidden"
                      checked={workflow.documentLogo.checked}
                      onCheckedChange={workflow.documentLogo.setShowLogo}
                      disabled={processing || invoicePrinting}
                    />
                    </div>
                    <Field className="col-start-2 row-start-1 gap-0 md:hidden">
                      <FieldLabel className="sr-only">
                        {t("actions.add")} {t("pos.customer")}
                      </FieldLabel>
                      <Button
                        type="button"
                        variant="outline"
                        className="size-11 shrink-0 px-0"
                        aria-label={`${t("actions.add")} ${t("pos.customer")}`}
                        disabled={processing || customerCreateSaving}
                        onClick={openCustomerCreate}
                      >
                        {customerCreateSaving ? <Spinner /> : <Plus />}
                      </Button>
                    </Field>
                    {activeTab === "cash_transfer" ? (
                      <TransferAccountField
                        onAdd={workflow.canCreateAccount ? () => void workflow.openAccountCreate() : undefined}
                        addLoading={workflow.accountCreateLoading}
                        addDisabled={processing || transferAccountsLoading}
                        className="col-span-full min-w-0 gap-1 md:gap-1.5"
                        failed={transferAccountsFailed}
                        labelClassName="max-md:sr-only md:text-sm"
                        loading={transferAccountsLoading}
                        options={transferAccountOptions}
                        trailing={
                          accountQrUrl ? (
                            <SplitTransferQr
                              qrUrl={accountQrUrl}
                              variant="thumbnail"
                            />
                          ) : null
                        }
                        value={selectedTransferAccountUuid}
                        onValueChange={setSelectedTransferAccountUuid}
                      >
                        {accountQrUrl ? (
                          <SplitTransferQr qrUrl={accountQrUrl} variant="inline" />
                        ) : null}
                      </TransferAccountField>
                    ) : null}
                  </FieldGroup>

                </div>
              </div>
            </aside>

            <section className="p-3 md:min-h-0 md:overflow-y-auto md:overscroll-contain lg:p-4">
              <div className="min-h-0 md:h-full">
                {isZeroTotalPayment ? (
                  <div className="grid h-full min-h-0 place-content-center gap-3 rounded-lg border border-border bg-card p-6 text-center">
                    <p className="text-4xl font-bold text-primary-text tabular-nums">{money(0)}</p>
                    <p className="max-w-md text-sm text-muted-foreground">{t("pos.zeroTotalNoPaymentRequired")}</p>
                  </div>
                ) : activeTenderField ? (
                  <div className="grid min-h-0 gap-2 md:h-full md:grid-rows-[auto_auto_minmax(0,1fr)] md:gap-3 lg:mx-auto lg:h-auto lg:max-w-xl lg:grid-rows-none lg:content-start">
                    {/* คอลัมน์นี้ต้องมีลูกตรงกับ grid-rows 3 แถวเสมอ (ยอด / ปุ่มยอดด่วน / numpad) —
                        อย่าเพิ่มกล่องตามโหมดชำระที่นี่ ไม่งั้น numpad ตกไปอยู่แถว implicit แล้วถูกดันลงล่าง
                        ส่วนเลือกบัญชีโอนของ เงินสด + โอน อยู่คอลัมน์ซ้ายแทน */}
                    <div className="relative top-0 z-10 rounded-lg border border-border bg-card p-2 min-[430px]:p-2.5 max-md:portrait:sticky md:z-auto lg:p-4">
                      {/* มือถือโหมด เงินสด + โอน: แถวเงินสด/โอนด้านล่างแสดงยอดและช่องที่กำลังกรอกอยู่แล้ว
                          จึงซ่อนช่องยอดใหญ่ด้วยสายตา (ยังอยู่ใน DOM/โฟกัสได้) ให้ numpad ไม่ถูกดันพ้นจอ */}
                      <Field
                        className={cn(
                          "gap-1 min-[430px]:gap-1.5",
                          isCashTransfer && "max-sm:sr-only",
                        )}
                      >
                        <FieldLabel htmlFor="payment-active-amount">
                          {activeTenderLabel} ({selectedCurrency.code})
                        </FieldLabel>
                        <Input
                          ref={activeAmountInputRef}
                          id="payment-active-amount"
                          data-pos-payment-amount-surface="true"
                          inputMode={
                            suppressSoftKeyboard
                              ? "none"
                              : allowDecimalAmount
                                ? "decimal"
                                : "numeric"
                          }
                          readOnly={suppressSoftKeyboard}
                          value={activeInputDisplayValue}
                          className="h-10 border-0 bg-muted text-right text-lg font-bold tabular-nums shadow-none min-[430px]:h-12 min-[430px]:text-2xl sm:h-14 sm:text-3xl lg:h-16 xl:text-4xl"
                          onChange={handleActiveAmountChange}
                        />
                        <FieldDescription className="hidden text-xs min-[430px]:block sm:text-sm">
                          {t("pos.equivalentLak")}: {money(activeInputLak)}
                        </FieldDescription>
                      </Field>

                      {activeTab === "cash_transfer" ? (
                        <div className="grid grid-cols-2 gap-1.5 sm:mt-2 sm:gap-2">
                          <TenderRow
                            active={activeSplitField === "cash"}
                            label={t("pos.cashAmount")}
                            value={currencyMoney(
                              parseAmount(splitCashInput),
                              selectedCurrency,
                            )}
                            equivalent={money(payment.cash)}
                            onSelect={() => setActiveSplitField("cash")}
                          />
                          <TenderRow
                            active={activeSplitField === "transfer"}
                            label={t("pos.transferAmount")}
                            value={currencyMoney(
                              parseAmount(splitTransferInput),
                              selectedCurrency,
                            )}
                            equivalent={money(payment.transfer)}
                            onSelect={() => setActiveSplitField("transfer")}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div
                      data-pos-payment-quick-amounts="true"
                      role="group"
                      aria-label={t("pos.amountReceived")}
                      className="flex min-w-0 touch-pan-x snap-x snap-proximity gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain py-1 [scrollbar-width:none] [-webkit-overflow-scrolling:touch] min-[430px]:gap-2 [&::-webkit-scrollbar]:hidden"
                      onFocusCapture={(event) => {
                        const button = event.target.closest<HTMLButtonElement>("button");
                        if (button) revealHorizontalItem(event.currentTarget, button);
                      }}
                    >
                      {quickAmounts.map((amount) => (
                        <Button
                          key={amount}
                          type="button"
                          variant="outline"
                          data-pos-payment-quick-amount={amount}
                          className="h-11 min-w-28 shrink-0 snap-start px-3 font-semibold tabular-nums lg:h-12"
                          onPointerDown={(event) => {
                            // Canceling touch pointerdown prevents WebKit's click.
                            if (event.pointerType === "mouse") event.preventDefault();
                          }}
                          onClick={() => {
                            const value = formatCurrencyInput(
                              amount,
                              selectedCurrency,
                            );
                            replaceActiveAmount(value, value.length);
                          }}
                        >
                          <span className="whitespace-nowrap text-xs min-[430px]:text-sm">
                            {currencyMoney(amount, selectedCurrency)}
                          </span>
                        </Button>
                      ))}
                    </div>

                    <PosNumpad
                      allowDecimal={allowDecimalAmount}
                      clearLabel={t("pos.clearAmount")}
                      confirmLabel={t("pos.numpadConfirm")}
                      confirmDisabled={Boolean(validation) || invoicePrinting}
                      exactLabel={t("pos.exactAmount")}
                      backspaceLabel={t("pos.backspaceAmount")}
                      onBackspace={backspaceActiveAmount}
                      onClear={clearActiveAmount}
                      onConfirm={requestSubmit}
                      onDecimal={insertDecimal}
                      onDigit={insertKeypadValue}
                      onExact={exactActiveAmount}
                      processing={processing}
                    />
                  </div>
                ) : activeTab === "transfer" ? (
                  <div className="grid min-h-0 place-items-center rounded-lg border border-border bg-card p-3 sm:p-4 lg:h-full">
                    <div className="grid w-full max-w-130 gap-3">
                      <TransferAccountField
                        onAdd={workflow.canCreateAccount ? () => void workflow.openAccountCreate() : undefined}
                        addLoading={workflow.accountCreateLoading}
                        addDisabled={processing || transferAccountsLoading}
                        failed={transferAccountsFailed}
                        loading={transferAccountsLoading}
                        options={transferAccountOptions}
                        value={selectedTransferAccountUuid}
                        onValueChange={setSelectedTransferAccountUuid}
                      />
                      <div className="grid min-h-0 place-items-center rounded-lg border border-border bg-muted/30 p-3">
                        {accountQrUrl ? (
                          <Image
                            alt={t("pos.accountQr")}
                            className="aspect-square max-h-[min(42dvh,18rem)] w-full max-w-[min(42dvh,18rem)] rounded-md bg-background object-contain p-3 shadow-sm"
                            height={288}
                            src={accountQrUrl}
                            unoptimized
                            width={288}
                          />
                        ) : (
                          <Landmark className="text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex justify-center">
                        <Badge className="rounded-full px-3 py-1 font-black">
                          {t("pos.paymentTransfer")}
                        </Badge>
                      </div>
                      {accountQrUrl ? (
                        <p className="text-center text-sm text-muted-foreground">
                          {t("pos.transferPaymentHint")}
                        </p>
                      ) : (
                        <p className="text-center text-sm font-semibold text-muted-foreground">
                          {t("pos.noAccountQr")}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid min-h-0 rounded-lg border border-border bg-card p-3 sm:p-4 lg:h-full">
                    <div className="grid min-h-0 content-start gap-3">
                      <div className="flex items-center gap-2">
                        <Clock3 />
                        <Badge className="rounded-full px-3 py-1 font-black">
                          {t("pos.paymentArrears")}
                        </Badge>
                      </div>
                      <FieldGroup className="grid gap-3">
                        <Field className="gap-1.5">
                          <FieldLabel htmlFor="payment-due-date">
                            {t("pos.dueDate")}
                          </FieldLabel>
                          <Input
                            id="payment-due-date"
                            className="h-11"
                            type="date"
                            value={dueDate}
                            onChange={(event) => setDueDate(event.target.value)}
                          />
                        </Field>
                        <Field className="gap-1.5">
                          <FieldLabel htmlFor="payment-note">
                            {t("pos.note")}
                          </FieldLabel>
                          <Textarea
                            id="payment-note"
                            className="min-h-24 resize-none lg:min-h-32"
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                            placeholder={t("pos.paymentNotePlaceholder")}
                          />
                        </Field>
                      </FieldGroup>
                    </div>
                  </div>
                )}
              </div>
            </section>
            </div>

            <aside
              data-pos-payment-summary="true"
              className="relative z-10 flex min-h-0 shrink-0 flex-col border-t border-border bg-background p-3 pb-[calc(0.75rem+var(--pos-system-bottom-safe-area))] md:overflow-y-auto md:overscroll-contain lg:border-l lg:border-t-0 lg:p-4 lg:pb-[calc(1rem+var(--pos-system-bottom-safe-area))]"
              data-pos-keypad-ignore="true"
            >
              <DocumentLogoCheckbox
                className="mb-2 hidden shrink-0 rounded-md border border-border px-3 md:flex"
                checked={workflow.documentLogo.checked}
                onCheckedChange={workflow.documentLogo.setShowLogo}
                disabled={processing || invoicePrinting}
              />
              <div className="grid min-h-0 gap-1.5 md:hidden">
                <PaymentSummaryStrip
                  items={[
                    {
                      label: t("pos.amountDue"),
                      value: money(totalAmount),
                      tone: "primary",
                    },
                    {
                      label:
                        payment.balance > 0
                          ? t("pos.remainingAmount")
                          : t("pos.changeAmount"),
                      value: money(
                        payment.balance > 0
                          ? payment.balance
                          : payment.change,
                      ),
                      tone: "strong",
                    },
                  ]}
                />

                {validation ? (
                  <p
                    role="alert"
                    className="line-clamp-2 min-h-4 text-xs leading-tight font-semibold text-destructive"
                  >
                    {t(validation)}
                  </p>
                ) : null}

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-auto min-h-12 min-w-0 gap-1.5 border-warning/30 bg-warning/10 px-2 py-2 text-xs text-warning-text hover:bg-warning/20 hover:text-warning-text sm:text-sm"
                    disabled={!canPrintInvoice}
                    onClick={() => void handlePrintInvoice()}
                  >
                    {invoicePrinting && printFeedback.preparing ? <Spinner /> : <Printer />}
                    <span className="min-w-0 whitespace-normal text-center leading-snug">{t("pos.printInvoice")}</span>
                  </Button>
                  <Button
                    type="button"
                    className="h-auto min-h-12 min-w-0 gap-1.5 px-2 py-2 text-base font-bold"
                    disabled={Boolean(validation) || processing || invoicePrinting}
                    onClick={requestSubmit}
                  >
                    {processing ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <ReceiptText data-icon="inline-start" />
                    )}
                    <span className="min-w-0 whitespace-normal text-center leading-snug">{t("pos.payNow")}</span>
                  </Button>
                </div>
              </div>

              <div className="hidden min-h-0 gap-1.5 md:grid md:grid-cols-1 md:grid-rows-[auto_auto] md:gap-2 lg:flex-1 lg:grid-rows-[minmax(0,1fr)_auto]">
                {/* สรุปยอดเป็นกล่องเดียวแบบใบเสร็จ: ยอดต้องชำระเด่นสุด แล้วรับเงิน/เงินทอนเป็นแถวใต้ —
                    เงินทอนสีเขียว ยอดค้างสีแดง ให้แคชเชียร์แยกได้ทันทีว่าต้องทอนหรือยังขาดอยู่ */}
                <div data-pos-payment-totals="true" className="grid min-h-0 grid-cols-3 gap-1.5 md:gap-2 lg:max-h-full lg:grid-cols-1 lg:content-start lg:self-start lg:gap-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:rounded-xl lg:border lg:border-border lg:bg-card">
                  <PaymentStat
                    label={t("pos.amountDue")}
                    value={money(totalAmount)}
                    hero
                  />
                  <PaymentStat
                    label={t("pos.amountReceived")}
                    value={money(payment.received)}
                  />
                  <PaymentStat
                    label={
                      payment.balance > 0
                        ? t("pos.remainingAmount")
                        : t("pos.changeAmount")
                    }
                    value={money(
                      payment.balance > 0 ? payment.balance : payment.change,
                    )}
                    tone={
                      payment.balance > 0
                        ? "negative"
                        : payment.change > 0
                          ? "positive"
                          : undefined
                    }
                  />
                </div>

                <div className="grid min-w-0 content-end gap-1.5 md:gap-2">
                  {validation ? (
                    <p
                      role="alert"
                      className="min-h-4 text-xs font-medium text-destructive sm:min-h-5 sm:text-sm"
                    >
                      {t(validation)}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-3 gap-1.5 md:gap-2 lg:grid-cols-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-auto min-h-12 min-w-0 gap-1.5 border-warning/30 bg-warning/20 px-2 py-2 text-xs text-warning-text hover:bg-warning/30 hover:text-warning-text dark:bg-warning/20 dark:hover:bg-warning/30"
                      disabled={!canPrintInvoice}
                      onClick={() => void handlePrintInvoice()}
                    >
                      {invoicePrinting && printFeedback.preparing ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <Printer data-icon="inline-start" />
                      )}
                      <span className="min-w-0 whitespace-normal text-center leading-snug">{t("pos.printInvoice")}</span>
                    </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        className="h-12 min-w-0 border-destructive/20 px-2 lg:col-span-2 lg:row-start-2"
                        disabled={processing || invoicePrinting}
                        onClick={() => onOpenChange(false)}
                      >
                        <X data-icon="inline-start" aria-hidden="true" />
                        <span className="truncate">{t("pos.closePaymentWindow")}</span>
                      </Button>
                      <Button
                        type="button"
                        className="h-auto min-h-12 min-w-0 gap-1.5 px-2 py-2 text-base font-bold lg:col-start-2 lg:row-start-1"
                        disabled={Boolean(validation) || processing || invoicePrinting}
                        onClick={requestSubmit}
                      >
                        {processing ? (
                          <Spinner data-icon="inline-start" />
                        ) : (
                          <ReceiptText data-icon="inline-start" />
                        )}
                        <span className="min-w-0 whitespace-normal text-center leading-snug">
                          {t("pos.payNow")}
                        </span>
                      </Button>
                  </div>
                </div>
              </div>
            </aside>
          </Tabs>
          )}
        </DialogContent>
      </Dialog>

      <AccountFormDialog
        key={`payment-account:${workflow.accountCreateOpen}`}
        banks={workflow.accountBanks}
        branchUuid={workflow.accountBranchUuid}
        editing={null}
        open={workflow.accountCreateOpen}
        saving={workflow.accountCreateSaving}
        onOpenChange={(nextOpen) => {
          if (!workflow.accountCreateSaving) workflow.setAccountCreateOpen(nextOpen);
        }}
        onSave={workflow.savePaymentAccount}
      />

      <CustomerFormDialog
        editing={null}
        open={customerCreateOpen}
        saving={customerCreateSaving}
        onOpenChange={handleCustomerCreateOpenChange}
        onSubmit={handleCustomerCreateSubmit}
      />

      <AlertDialog
        open={confirmOpen && receiptOutcome === null}
        onOpenChange={(nextOpen) => !processing && setConfirmOpen(nextOpen)}
      >
        <AlertDialogContent data-pos-payment-confirm-dialog="true" className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg gap-0 overflow-y-auto rounded-2xl p-0 shadow-2xl sm:max-w-xl">
          <AlertDialogHeader className="w-full !place-items-center gap-2 border-b border-border bg-muted/25 px-5 py-4 !text-center sm:!place-items-center sm:px-8 sm:py-7 sm:!text-center">
            <div className="mb-1 flex size-12 items-center justify-center justify-self-center rounded-full bg-primary/10 text-primary-text sm:size-14">
              <ReceiptText className="size-6 sm:size-7" aria-hidden="true" />
            </div>
            <AlertDialogTitle className="w-full text-center text-xl font-black sm:text-2xl">
              {t("pos.confirmPayment")}
            </AlertDialogTitle>
            <AlertDialogDescription className="mx-auto w-full max-w-md text-center text-sm leading-relaxed sm:text-base">
              {t("pos.confirmPaymentDescription", {
                amount: money(totalAmount),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="p-5 sm:p-7">
            <dl className="overflow-hidden rounded-xl border border-border bg-card text-sm shadow-sm sm:text-base">
              <div className="flex min-h-14 items-center justify-between gap-4 px-4 py-3 sm:px-5">
                <dt className="text-muted-foreground">
                  {t("pos.paymentMethod")}
                </dt>
                <dd className="max-w-[65%] text-right font-bold">
                  {selectedTab
                    ? t(selectedTab.labelKey)
                    : t("pos.paymentTitle")}
                </dd>
              </div>
              {selectedTransferAccount && payment.transfer > 0 ? (
                <div className="flex min-h-14 items-center justify-between gap-4 border-t border-border px-4 py-3 sm:px-5">
                  <dt className="text-muted-foreground">
                    {t("pos.transferAccount")}
                  </dt>
                  <dd className="max-w-[65%] text-right font-bold">
                    {selectedTransferAccount.label}
                  </dd>
                </div>
              ) : null}
              <div className="flex min-h-14 items-center justify-between gap-4 border-t border-border px-4 py-3 sm:px-5">
                <dt className="text-muted-foreground">
                  {t("pos.amountReceived")}
                </dt>
                <dd className="max-w-[65%] text-right text-base font-black tabular-nums sm:text-lg">
                  {money(payment.received)}
                </dd>
              </div>
              <div className="flex min-h-16 items-center justify-between gap-4 border-t border-border bg-muted/35 px-4 py-3 sm:px-5">
                <dt className="font-bold">
                  {payment.balance > 0
                    ? t("pos.remainingAmount")
                    : t("pos.changeAmount")}
                </dt>
                <dd
                  className={cn(
                    "max-w-[65%] text-right text-lg font-black tabular-nums sm:text-xl",
                    payment.balance > 0
                      ? "text-destructive"
                      : "text-primary-text",
                  )}
                >
                  {money(
                    payment.balance > 0
                      ? payment.balance
                      : payment.change,
                  )}
                </dd>
              </div>
            </dl>

            <AlertDialogFooter className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:justify-stretch">
              <AlertDialogCancel
                className="h-12 text-base font-bold sm:h-14"
                disabled={processing}
              >
                {t("actions.cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                className="h-12 text-base font-black sm:h-14"
                disabled={processing || invoicePrinting}
                onClick={() => void submitPayment()}
              >
                {processing ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <ReceiptText data-icon="inline-start" />
                )}
                {t("pos.confirmPayment")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
