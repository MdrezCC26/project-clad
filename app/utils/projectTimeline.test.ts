import assert from "node:assert/strict";
import test from "node:test";

import {
  capitalizeFirst,
  groupTimelineItems,
  groupedActivityLabel,
  orderLabel,
  relativeTimeLabel,
  timelineIconKind,
} from "./projectTimeline";

const TZ = "America/Toronto";

test("orderLabel does not double the word Order", () => {
  assert.equal(orderLabel("12343"), "Order 12343");
  assert.equal(orderLabel("Order 2"), "Order 2");
  assert.equal(orderLabel("order two"), "order two");
  assert.equal(orderLabel("ORDER-5"), "ORDER-5");
  assert.equal(orderLabel("Ordering phase"), "Order Ordering phase");
  assert.equal(orderLabel(""), "Order");
});

test("capitalizeFirst only touches the first letter", () => {
  assert.equal(capitalizeFirst("storefront order confirmed"), "Storefront order confirmed");
  assert.equal(capitalizeFirst("Already fine"), "Already fine");
  assert.equal(capitalizeFirst("x"), "X");
  assert.equal(capitalizeFirst(""), "");
});

test("relativeTimeLabel: minutes, hours, yesterday, days, then a date", () => {
  const now = Date.parse("2026-11-27T20:00:00Z"); // 3:00 PM in Toronto
  assert.equal(relativeTimeLabel("2026-11-27T19:59:40Z", now, TZ), "Just now");
  assert.equal(relativeTimeLabel("2026-11-27T19:45:00Z", now, TZ), "15m ago");
  assert.equal(relativeTimeLabel("2026-11-27T15:00:00Z", now, TZ), "5h ago");
  assert.equal(relativeTimeLabel("2026-11-26T22:00:00Z", now, TZ), "Yesterday");
  assert.equal(relativeTimeLabel("2026-11-24T15:00:00Z", now, TZ), "3 days ago");
  assert.equal(relativeTimeLabel("2026-11-15T15:00:00Z", now, TZ), "Nov 15, 2026");
});

test("relativeTimeLabel counts calendar days in the given time zone", () => {
  // 00:30 Toronto on the 27th; the event at 23:00 Toronto on the 26th is "Yesterday".
  const now = Date.parse("2026-11-27T05:30:00Z");
  assert.equal(relativeTimeLabel("2026-11-27T04:00:00Z", now, TZ), "Yesterday");
});

test("timelineIconKind maps types to icons", () => {
  assert.equal(timelineIconKind({ kind: "comment" }), "comment");
  assert.equal(timelineIconKind({ kind: "activity", type: "order_moved_in" }), "moved");
  assert.equal(
    timelineIconKind({ kind: "activity", type: "storefront_order_confirmed" }),
    "placed",
  );
  assert.equal(timelineIconKind({ kind: "activity", type: "work_order_status" }), "status");
  assert.equal(timelineIconKind({ kind: "activity", type: "project_created" }), "neutral");
});

const moved = (at: string, source = "Calculator Tester") => ({
  kind: "activity" as const,
  type: "order_moved_in",
  createdAt: at,
  groupSource: source,
});

test("groupTimelineItems collapses a burst of the same event from the same source", () => {
  const items = [
    moved("2026-11-27T13:33:50Z"),
    moved("2026-11-27T13:33:40Z"),
    moved("2026-11-27T13:33:30Z"),
    moved("2026-11-27T13:33:20Z"),
  ];
  const out = groupTimelineItems(items);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, "group");
  if (out[0].kind === "group") {
    assert.equal(out[0].items.length, 4);
    assert.equal(out[0].source, "Calculator Tester");
  }
});

test("groupTimelineItems splits on source, type, gap and comments", () => {
  const out = groupTimelineItems([
    moved("2026-11-27T13:34:00Z", "fhiuwe"),
    moved("2026-11-27T13:33:50Z"),
    moved("2026-11-27T13:33:40Z"),
    { kind: "comment" as const, createdAt: "2026-11-27T13:33:35Z" },
    moved("2026-11-27T13:33:30Z"),
    moved("2026-11-27T13:20:00Z"), // more than 2 minutes after the previous one
    { kind: "activity" as const, type: "project_created", createdAt: "2026-11-27T13:00:00Z", groupSource: null },
  ]);
  assert.deepEqual(
    out.map((e) => (e.kind === "group" ? `group:${e.items.length}` : "single")),
    ["single", "group:2", "single", "single", "single", "single"],
  );
});

test("groupTimelineItems measures the window between neighbours, not from the first", () => {
  const out = groupTimelineItems([
    moved("2026-11-27T13:06:00Z"),
    moved("2026-11-27T13:04:30Z"),
    moved("2026-11-27T13:03:00Z"),
  ]);
  assert.equal(out.length, 1);
});

test("groupedActivityLabel", () => {
  assert.equal(
    groupedActivityLabel("order_moved_in", 4, "Calculator Tester"),
    "4 orders moved here from Calculator Tester",
  );
  assert.equal(groupedActivityLabel("order_moved_out", 2, "Other"), "2 orders moved to Other");
  assert.equal(groupedActivityLabel("storefront_order_confirmed", 3, ""), "3 orders confirmed");
});
