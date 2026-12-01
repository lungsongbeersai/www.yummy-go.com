import { describe, expect, it } from "vitest";
import {
  buildOrderQueueTabs,
  canCancelQueueItem,
  canSelectQueueItem,
  displayWaitMinutes,
  formatQueueWait,
  groupQueueRowsByTable,
  isQueueRowLate,
  liveWaitMinutes,
  queueItemAction,
  queueWaitParts,
  queueWaitUrgency,
  resolveProductMedia,
  summarizeQueue,
  waitBadgeVariant
} from "@/features/pos/order-queue/order-queue-view";
import type { OrderQueueItem } from "@/services/pos";

// จำลอง t ของ i18next แบบตรงไปตรงมา: คืน key + ค่าที่แทน เพื่อยืนยันว่าเลือก key ถูกตัว
function fakeT(key: string, options?: Record<string, unknown>) {
  const suffix = options
    ? Object.entries(options)
        .map(([name, value]) => `${name}=${String(value)}`)
        .join(",")
    : "";
  return suffix ? `${key}(${suffix})` : key;
}

function item(overrides: Partial<OrderQueueItem> = {}): OrderQueueItem {
  return {
    order_item_uuid: "item-1",
    table_name: "T01",
    order_it_q: 1,
    order_it_date_time: "2026-08-25 10:00:00",
    open_minutes: 5,
    order_item_status: 1,
    product_name: "Product",
    product_image: "",
    qty: 1,
    note: "",
    kitchen_print_queued: false,
    can_send_to_kitchen: true,
    can_confirm_served: false,
    ...overrides
  };
}

describe("queueWaitUrgency", () => {
  it("marks waits under 10 minutes as fresh", () => {
    expect(queueWaitUrgency(0)).toBe("fresh");
    expect(queueWaitUrgency(9)).toBe("fresh");
  });

  it("marks waits of 10-19 minutes as aging", () => {
    expect(queueWaitUrgency(10)).toBe("aging");
    expect(queueWaitUrgency(19)).toBe("aging");
  });

  it("marks waits of 20 minutes or more as late", () => {
    expect(queueWaitUrgency(20)).toBe("late");
    expect(queueWaitUrgency(2355)).toBe("late");
  });

  it("maps urgency to a built-in Badge variant", () => {
    expect(waitBadgeVariant("fresh")).toBe("secondary");
    expect(waitBadgeVariant("aging")).toBe("outline");
    expect(waitBadgeVariant("late")).toBe("destructive");
  });
});

describe("buildOrderQueueTabs", () => {
  it("orders tabs as working queue then history, not API array order", () => {
    const tabs = buildOrderQueueTabs([
      { status: 1, title: "Wait", total: 2 },
      { status: 2, title: "Kitchen", total: 18 },
      { status: 4, title: "Served", total: 6 },
      { status: 9, title: "Cancelled", total: 2 }
    ]);

    expect(tabs.map((tab) => tab.status)).toEqual([1, 2, 4, 9]);
  });

  it("hides the ORDERED (0, waiting for customer) tab even when the API still sends it", () => {
    const tabs = buildOrderQueueTabs([
      { status: 1, title: "Wait", total: 2 },
      { status: 0, title: "Customer", total: 1 },
      { status: 2, title: "Kitchen", total: 18 }
    ]);

    expect(tabs.some((tab) => tab.status === 0)).toBe(false);
    expect(tabs.map((tab) => tab.status)).toEqual([1, 2]);
  });
});

describe("canSelectQueueItem", () => {
  it("allows kitchen send only when the backend flags it", () => {
    expect(canSelectQueueItem(item({ can_send_to_kitchen: true }), 1)).toBe(true);
    expect(canSelectQueueItem(item({ can_send_to_kitchen: false }), 1)).toBe(false);
  });

  it("does not allow selecting customer-pending tickets", () => {
    expect(canSelectQueueItem(item(), 0)).toBe(false);
  });

  it("never allows selecting cancelled tickets even if a flag lingers", () => {
    expect(canSelectQueueItem(item({ can_confirm_served: true }), 9)).toBe(false);
  });

  it("never allows selecting served tickets — cancellation is not allowed once served", () => {
    expect(
      canSelectQueueItem(
        item({ can_send_to_kitchen: false, can_confirm_served: false }),
        4
      )
    ).toBe(false);
    // แม้มี flag ค้างอยู่ (ข้อมูลผิดปกติจาก backend) ก็ยังต้องเลือกไม่ได้ — เสิร์ฟแล้วคือปิดประตูแน่นอน
    expect(
      canSelectQueueItem(
        item({ can_send_to_kitchen: true, can_confirm_served: true }),
        4
      )
    ).toBe(false);
  });
});

describe("canCancelQueueItem", () => {
  it("keeps unsent cancellation available without kitchen cancellation permission", () => {
    expect(canCancelQueueItem(item({ can_send_to_kitchen: true }), 1, false)).toBe(true);
  });

  it("requires permission once a waiting item has a durable kitchen print job", () => {
    const queuedItem = item({ kitchen_print_queued: true });
    expect(canCancelQueueItem(queuedItem, 1, false)).toBe(false);
    expect(canCancelQueueItem(queuedItem, 1, true)).toBe(true);
  });

  it.each([2, 3])("requires permission for kitchen status %s while preserving serve selection", (order_item_status) => {
    const sentItem = item({ order_item_status, can_send_to_kitchen: false, can_confirm_served: true });
    expect(canCancelQueueItem(sentItem, 2, false)).toBe(false);
    expect(canCancelQueueItem(sentItem, 2, true)).toBe(true);
    expect(canSelectQueueItem(sentItem, 2)).toBe(true);
  });

  it("checks the item's latest status even while the waiting tab is still open", () => {
    const sentItem = item({ order_item_status: 2, can_send_to_kitchen: false, can_confirm_served: true });
    expect(canCancelQueueItem(sentItem, 1, false)).toBe(false);
  });

  it.each([4, 9, 99])("rejects completed and unknown status %s even with stale action flags", (order_item_status) => {
    expect(canCancelQueueItem(item({ order_item_status, can_confirm_served: true }), 2, true)).toBe(false);
  });

  it("preserves view-only tabs and backend action restrictions", () => {
    expect(canCancelQueueItem(item({ can_send_to_kitchen: false, can_confirm_served: false }), 1, true)).toBe(false);
    expect(canCancelQueueItem(item({ can_confirm_served: true }), 4, true)).toBe(false);
    expect(canCancelQueueItem(item({ can_confirm_served: true }), 9, true)).toBe(false);
  });
});

describe("queueItemAction", () => {
  it("derives the action from the backend flags, not the item status", () => {
    // status บอกว่ายังรอส่งครัว แต่ flag บอกว่าส่งไม่ได้แล้ว — ต้องเชื่อ flag
    expect(
      queueItemAction(item({ order_item_status: 1, can_send_to_kitchen: false }))
    ).toBeNull();

    expect(
      queueItemAction(
        item({
          order_item_status: 2,
          can_send_to_kitchen: false,
          can_confirm_served: true
        })
      )
    ).toBe("serve");
  });

  it("prefers sending to the kitchen when both flags are set", () => {
    expect(
      queueItemAction(
        item({ can_send_to_kitchen: true, can_confirm_served: true })
      )
    ).toBe("send");
  });
});

describe("queueWaitParts", () => {
  it("splits total minutes into days, hours and minutes", () => {
    expect(queueWaitParts(18)).toEqual({
      days: 0,
      hours: 0,
      minutes: 18,
      totalMinutes: 18
    });
    expect(queueWaitParts(65)).toEqual({
      days: 0,
      hours: 1,
      minutes: 5,
      totalMinutes: 65
    });
    // 2355 นาที = 1 วัน 15 ชม 15 นาที (ค่าจริงจาก API)
    expect(queueWaitParts(2355)).toEqual({
      days: 1,
      hours: 15,
      minutes: 15,
      totalMinutes: 2355
    });
  });

  it("clamps negative and non-numeric input to zero", () => {
    expect(queueWaitParts(-10).totalMinutes).toBe(0);
    expect(queueWaitParts(Number.NaN).totalMinutes).toBe(0);
  });
});

describe("formatQueueWait", () => {
  it("uses the coarsest unit that still communicates the wait", () => {
    expect(formatQueueWait(18, fakeT)).toBe("orderQueue.waitMinutes(count=18)");
    expect(formatQueueWait(65, fakeT)).toBe(
      "orderQueue.hoursMinutes(hours=1,minutes=5)"
    );
    expect(formatQueueWait(2355, fakeT)).toBe(
      "orderQueue.waitDaysHours(days=1,hours=15)"
    );
  });
});

describe("liveWaitMinutes", () => {
  it("advances the server wait by the time elapsed since the fetch", () => {
    expect(liveWaitMinutes(18, 0)).toBe(18);
    expect(liveWaitMinutes(18, 3)).toBe(21);
  });

  it("never rewinds the server value", () => {
    expect(liveWaitMinutes(18, -5)).toBe(18);
  });
});

describe("displayWaitMinutes", () => {
  it("keeps ticking with time-since-load for waiting/sent-to-kitchen tabs", () => {
    expect(displayWaitMinutes(18, 3, 1)).toBe(21); // WAITING_CONFIRM
    expect(displayWaitMinutes(18, 3, 2)).toBe(21); // SENT_TO_KITCHEN
  });

  it("freezes at the server snapshot for served/cancelled tabs, ignoring time since load", () => {
    expect(displayWaitMinutes(18, 3, 4)).toBe(18); // SERVED
    expect(displayWaitMinutes(18, 3, 9)).toBe(18); // CANCELLED
    expect(displayWaitMinutes(18, 999, 4)).toBe(18);
  });

  it("never rewinds below zero for served/cancelled either", () => {
    expect(displayWaitMinutes(-10, 3, 4)).toBe(0);
  });
});

describe("resolveProductMedia", () => {
  it("resolves a URL to an image media", () => {
    expect(resolveProductMedia("https://example.com/a.jpg")).toEqual({
      type: "image",
      src: "https://example.com/a.jpg"
    });
  });

  it.each(["#10B981", "#fff", "#ffffffaa"])(
    "resolves a hex color %s to a color media",
    (hex) => {
      expect(resolveProductMedia(hex)).toEqual({ type: "color", color: hex });
    }
  );

  it("resolves an empty string to empty media", () => {
    expect(resolveProductMedia("")).toEqual({ type: "empty" });
    expect(resolveProductMedia("   ")).toEqual({ type: "empty" });
  });

  it("does not misclassify a non-hex string starting with # as color", () => {
    expect(resolveProductMedia("#not-a-color")).toEqual({
      type: "image",
      src: "#not-a-color"
    });
  });
});

function row(uuid: string, tableName: string | null, waitMinutes: number) {
  return { item: item({ order_item_uuid: uuid, table_name: tableName }), waitMinutes };
}

describe("groupQueueRowsByTable", () => {
  it("keeps first-seen table order and item order inside each ticket", () => {
    const groups = groupQueueRowsByTable([
      row("a", "T02", 12),
      row("b", "T01", 8),
      row("c", "T02", 3),
      row("d", "T01", 9)
    ]);

    expect(groups.map((group) => group.key)).toEqual(["T02", "T01"]);
    expect(groups[0].rows.map((entry) => entry.item.order_item_uuid)).toEqual(["a", "c"]);
    expect(groups[1].rows.map((entry) => entry.item.order_item_uuid)).toEqual(["b", "d"]);
  });

  it("uses the longest wait in the ticket, not the first row", () => {
    const [group] = groupQueueRowsByTable([row("a", "T01", 2), row("b", "T01", 14)]);
    expect(group.oldestWait).toBe(14);
  });

  it("merges blank, null and padded table names into consistent keys", () => {
    const groups = groupQueueRowsByTable([
      row("a", null, 1),
      row("b", "  ", 1),
      row("c", " T01 ", 1),
      row("d", "T01", 1)
    ]);

    expect(groups.map((group) => [group.key, group.rows.length])).toEqual([
      ["", 2],
      ["T01", 2]
    ]);
  });

  it("returns no tickets for an empty queue", () => {
    expect(groupQueueRowsByTable([])).toEqual([]);
  });
});

describe("isQueueRowLate", () => {
  it("uses the 10-minute manage threshold for orders waiting to be sent", () => {
    expect(isQueueRowLate(9, 1)).toBe(false);
    expect(isQueueRowLate(10, 1)).toBe(true);
  });

  it("uses the 20-minute threshold once orders are in the kitchen", () => {
    expect(isQueueRowLate(19, 2)).toBe(false);
    expect(isQueueRowLate(20, 2)).toBe(true);
  });

  it("never flags finished tabs", () => {
    expect(isQueueRowLate(500, 4)).toBe(false);
    expect(isQueueRowLate(500, 9)).toBe(false);
  });
});

describe("summarizeQueue", () => {
  it("counts items, distinct real tables, oldest wait and late rows", () => {
    expect(
      summarizeQueue(
        [row("a", "T01", 4), row("b", "T01", 11), row("c", "T02", 2), row("d", null, 15)],
        1
      )
    ).toEqual({ items: 4, tables: 2, oldestWait: 15, late: 2 });
  });

  it("returns zeros for an empty queue", () => {
    expect(summarizeQueue([], 2)).toEqual({ items: 0, tables: 0, oldestWait: 0, late: 0 });
  });
});
