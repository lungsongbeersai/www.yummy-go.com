"use client";

import type { PointerEvent } from "react";
import { Delete } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PaymentStat({
  className,
  hero,
  label,
  tone,
  value,
}: {
  className?: string;
  hero?: boolean;
  label: string;
  /** positive = เงินทอน (เขียว), negative = ยอดค้างชำระ (แดง) */
  tone?: "positive" | "negative";
  value: string;
}) {
  return (
    <div
      className={cn(
        // md: การ์ดแยก 3 ใบเรียงแถว / lg: แถวต่อกันในกล่องสรุปเดียว (กรอบอยู่ที่ตัวห่อด้านนอก)
        "rounded-lg border border-border bg-card p-1.5 sm:p-3 lg:rounded-none lg:border-0 lg:border-b lg:px-4 lg:py-3 lg:last:border-b-0",
        hero && "border-primary/30 bg-primary/10 lg:py-4",
        tone === "positive" && "border-primary/30",
        tone === "negative" && "border-destructive/30",
        className,
      )}
    >
      <p
        className={cn(
          "truncate text-xs font-medium text-muted-foreground",
          hero && "text-primary-text",
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          "mt-0.5 leading-tight font-bold tabular-nums wrap-anywhere sm:mt-1",
          hero
            ? "text-base text-primary-text min-[380px]:text-lg sm:text-2xl lg:text-4xl"
            : "text-xs min-[380px]:text-sm min-[430px]:text-base sm:text-lg lg:text-2xl",
          tone === "positive" && "text-primary-text",
          tone === "negative" && "text-destructive",
        )}
      >
        {value}
      </p>
    </div>
  );
}

export function TenderRow({
  active,
  equivalent,
  label,
  onSelect,
  value,
}: {
  active: boolean;
  equivalent: string;
  label: string;
  onSelect: () => void;
  value: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      data-pos-payment-amount-surface={active ? "true" : undefined}
      className={cn(
        "h-auto min-h-12 w-full justify-between px-3 py-2 text-left sm:min-h-14",
        active && "border-primary/70 bg-muted ring-2 ring-primary/20 hover:bg-muted",
      )}
      onClick={onSelect}
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {equivalent}
        </span>
      </span>
      <span className="shrink-0 font-bold tabular-nums">{value}</span>
    </Button>
  );
}

export function PosNumpad({
  allowDecimal,
  backspaceLabel,
  clearLabel,
  confirmDisabled = false,
  confirmLabel,
  exactLabel,
  onBackspace,
  onClear,
  onConfirm,
  onDecimal,
  onDigit,
  onExact,
  processing,
}: {
  allowDecimal: boolean;
  backspaceLabel: string;
  clearLabel: string;
  confirmDisabled?: boolean;
  confirmLabel: string;
  exactLabel: string;
  onBackspace: () => void;
  onClear: () => void;
  onConfirm: () => void;
  onDecimal: () => void;
  onDigit: (value: string) => void;
  onExact: () => void;
  processing: boolean;
}) {
  const keepAmountFocus = (event: PointerEvent<HTMLButtonElement>) => {
    // WebKit suppresses the subsequent touch click when pointerdown is canceled.
    // Only mouse input needs focus preservation for editing at the current caret.
    if (event.pointerType === "mouse") event.preventDefault();
  };
  const numberClass =
    "h-full min-h-11 min-w-0 rounded-lg text-lg font-semibold tabular-nums sm:text-2xl";
  const actionClass =
    "h-full min-h-11 min-w-0 rounded-lg px-2 text-xs font-semibold sm:text-sm";
  // "พอดี" เป็น shortcut ช่วยกรอกให้ ไม่ใช่ undo แบบ backspace/ล้าง จึงให้สี primary
  // อ่อน ๆ แยกความหมาย ส่วน confirm ให้เป็นสี primary เต็มเพราะเป็น action เดียวกับ
  // ปุ่ม "ยืนยันรับเงิน" หลัก — กันไม่ให้หน้าตาเหมือนปุ่มล้าง/backspace จนกดผิด
  const exactClass = cn(actionClass, "border-primary/40 text-primary-text hover:bg-primary/10");

  return (
    <div className="grid h-full min-h-49 grid-cols-4 grid-rows-4 gap-1.5 min-[430px]:gap-2 sm:min-h-56 lg:h-auto lg:min-h-0 lg:auto-rows-[4.25rem] lg:grid-rows-none">
      {["7", "8", "9"].map((value) => (
        <Button
          key={value}
          type="button"
          variant="outline"
          className={numberClass}
          onPointerDown={keepAmountFocus}
          onClick={() => onDigit(value)}
        >
          {value}
        </Button>
      ))}
      <Button
        type="button"
        variant="outline"
        className={cn(actionClass, "text-muted-foreground")}
        aria-label={backspaceLabel}
        onPointerDown={keepAmountFocus}
        onClick={onBackspace}
      >
        <Delete />
      </Button>

      {["4", "5", "6"].map((value) => (
        <Button
          key={value}
          type="button"
          variant="outline"
          className={numberClass}
          onPointerDown={keepAmountFocus}
          onClick={() => onDigit(value)}
        >
          {value}
        </Button>
      ))}
      <Button
        type="button"
        variant="outline"
        className={cn(actionClass, "text-muted-foreground")}
        onPointerDown={keepAmountFocus}
        onClick={onClear}
      >
        <span className="truncate">{clearLabel}</span>
      </Button>

      {["1", "2", "3"].map((value) => (
        <Button
          key={value}
          type="button"
          variant="outline"
          className={numberClass}
          onPointerDown={keepAmountFocus}
          onClick={() => onDigit(value)}
        >
          {value}
        </Button>
      ))}
      <Button
        type="button"
        variant="outline"
        className={exactClass}
        onPointerDown={keepAmountFocus}
        onClick={onExact}
      >
        <span className="truncate">{exactLabel}</span>
      </Button>

      <Button
        type="button"
        variant="outline"
        className={numberClass}
        onPointerDown={keepAmountFocus}
        onClick={() => onDigit("00")}
      >
        00
      </Button>
      <Button
        type="button"
        variant="outline"
        className={numberClass}
        onPointerDown={keepAmountFocus}
        onClick={() => onDigit("0")}
      >
        0
      </Button>
      <Button
        type="button"
        variant="outline"
        className={numberClass}
        disabled={!allowDecimal}
        onPointerDown={keepAmountFocus}
        onClick={onDecimal}
      >
        .
      </Button>
      <Button
        type="button"
        variant="default"
        className={actionClass}
        disabled={processing || confirmDisabled}
        onPointerDown={keepAmountFocus}
        onClick={onConfirm}
      >
        <span className="truncate">{confirmLabel}</span>
      </Button>
    </div>
  );
}
