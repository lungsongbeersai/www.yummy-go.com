"use client";

import { useEffect, useState } from "react";
import { ReceiptText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { money } from "@/lib/format";
import type { HeldOrder } from "@/services/pos";
import { usePosStore } from "@/stores/pos-store";
import { useToastStore } from "@/stores/toast-store";

// พักบิล (ร้านไม่มีโต๊ะ): รายการบิลที่พักไว้ของวันนี้ แตะเพื่อเรียกกลับมาขายต่อ
export function HeldBillsDialog({
  currentOrderUuid,
  onOpenChange,
  open,
}: {
  // บิลปัจจุบันที่มีรายการ — จะถูกพักให้อัตโนมัติก่อนเรียกบิลที่เลือก
  currentOrderUuid?: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const { t } = useTranslation();
  const loadHeldOrders = usePosStore((state) => state.loadHeldOrders);
  const resumeHeldOrder = usePosStore((state) => state.resumeHeldOrder);
  const showToast = useToastStore((state) => state.show);
  const [orders, setOrders] = useState<HeldOrder[]>([]);
  // true until the first read of each opening finishes (reset when closed)
  const [loading, setLoading] = useState(true);
  const [resumingUuid, setResumingUuid] = useState("");
  const [failed, setFailed] = useState("");

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const rows = await loadHeldOrders();
        if (cancelled) return;
        setOrders(rows);
        setFailed("");
      } catch (error) {
        if (cancelled) return;
        setOrders([]);
        setFailed(error instanceof Error ? error.message : t("pos.orderFailed"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadHeldOrders, open, reloadKey, t]);

  const resume = async (orderUuid: string) => {
    if (resumingUuid) return;
    setResumingUuid(orderUuid);
    try {
      await resumeHeldOrder(orderUuid, currentOrderUuid);
      handleOpenChange(false);
    } catch (error) {
      showToast({
        title: t("pos.orderFailed"),
        description: error instanceof Error ? error.message : "",
        tone: "error",
      });
      setReloadKey((key) => key + 1);
    } finally {
      setResumingUuid("");
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setLoading(true);
      setFailed("");
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("pos.heldBills")}</DialogTitle>
          <DialogDescription>{t("pos.heldBillsHint")}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          ) : failed ? (
            <p className="p-4 text-sm text-destructive">{failed}</p>
          ) : orders.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t("pos.heldBillsEmpty")}
            </p>
          ) : (
            orders.map((order) => (
              <Button
                key={order.order_uuid}
                type="button"
                variant="outline"
                className="h-auto justify-start gap-3 px-3 py-3 text-left"
                disabled={Boolean(resumingUuid)}
                onClick={() => void resume(order.order_uuid)}
              >
                {resumingUuid === order.order_uuid ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <ReceiptText data-icon="inline-start" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-bold">
                    {order.order_invoice || order.order_uuid}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("pos.itemCount", { count: Number(order.order_qty) })}
                  </span>
                </span>
                <span className="shrink-0 font-black tabular-nums">
                  {money(Number(order.order_grand_total || order.order_total))}
                </span>
              </Button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
