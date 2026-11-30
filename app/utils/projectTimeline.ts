/**
 * Pure helpers for the project page's Activity timeline (comments + system events in one list).
 * Kept free of React and Prisma so they can be unit tested; the page renders their output.
 */

/* ------------------------------------------------------------------ text */

/**
 * "Order <name>", without doubling the word when the name already starts with it:
 * `12343` → "Order 12343", `Order 2` → "Order 2", `order two` → "order two".
 */
export function orderLabel(name: string | null | undefined): string {
  const n = String(name ?? "").trim();
  if (!n) return "Order";
  return /^order\b/i.test(n) ? n : `Order ${n}`;
}

/** First letter upper-cased; the rest left alone (display only, stored text is not changed). */
export function capitalizeFirst(text: string): string {
  const t = text.trimStart();
  if (!t) return text;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/* ------------------------------------------------------------------ time */

function calendarDayKey(ms: number, timeZone: string): string {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone });
}

/**
 * Relative label for the last 7 days ("Just now", "5m ago", "2h ago", "Yesterday",
 * "3 days ago"); an absolute date ("Nov 20, 2026") after that. Calendar days are counted in
 * `timeZone` so "Yesterday" means yesterday in Ottawa, not on the server.
 */
export function relativeTimeLabel(iso: string, nowMs: number, timeZone: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Math.max(0, nowMs - t);
  const minute = 60_000;
  const day = 86_400_000;
  if (diff < minute) return "Just now";
  if (diff < 60 * minute) return `${Math.floor(diff / minute)}m ago`;

  const today = calendarDayKey(nowMs, timeZone);
  const then = calendarDayKey(t, timeZone);
  if (then === today) return `${Math.floor(diff / (60 * minute))}h ago`;
  if (then === calendarDayKey(nowMs - day, timeZone)) return "Yesterday";

  /* Whole calendar days between the two dates (DST-safe: compare noon-UTC of each day). */
  const dayNumber = (key: string) => Date.parse(`${key}T12:00:00Z`) / day;
  const days = Math.round(dayNumber(today) - dayNumber(then));
  if (days < 7) return `${days} days ago`;

  return new Date(t).toLocaleDateString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/* ------------------------------------------------------------------ icons */

export type TimelineIconKind = "comment" | "moved" | "placed" | "status" | "neutral";

const PLACED_TYPES = new Set([
  "storefront_order_confirmed",
  "order_paid",
  "order_approved",
  "order_approved_work_queue",
]);
const MOVED_TYPES = new Set(["order_moved_in", "order_moved_out", "project_merged"]);
const STATUS_TYPES = new Set([
  "work_order_status",
  "job_item_variant_swapped",
  "approval_requested",
  "approval_request_cancelled",
  "order_rejected",
]);

export function timelineIconKind(entry: { kind: "comment" } | { kind: "activity"; type: string }):
  TimelineIconKind {
  if (entry.kind === "comment") return "comment";
  if (MOVED_TYPES.has(entry.type)) return "moved";
  if (PLACED_TYPES.has(entry.type)) return "placed";
  if (STATUS_TYPES.has(entry.type)) return "status";
  return "neutral";
}

/* ------------------------------------------------------------------ grouping */

export type GroupableTimelineItem = {
  kind: "comment" | "activity";
  /** Activity type; ignored for comments. */
  type?: string;
  createdAt: string;
  /**
   * Where the event came from (the project an order moved from, the actor …). Events only
   * group when type and source match. `null` = never group this event.
   */
  groupSource?: string | null;
};

export type TimelineEntry<T> =
  | { kind: "single"; item: T }
  | { kind: "group"; type: string; source: string; items: T[] };

export const TIMELINE_GROUP_WINDOW_MS = 2 * 60_000;

/**
 * Collapses runs of bulk events: consecutive activity items (list is newest first) with the
 * same type and source, each within `windowMs` of the previous one in the run, become one
 * group entry. Runs of one stay single. Comments never group and break a run.
 */
export function groupTimelineItems<T extends GroupableTimelineItem>(
  items: readonly T[],
  windowMs: number = TIMELINE_GROUP_WINDOW_MS,
): TimelineEntry<T>[] {
  const out: TimelineEntry<T>[] = [];
  let run: T[] = [];

  const flush = () => {
    if (run.length === 1) out.push({ kind: "single", item: run[0] });
    else if (run.length > 1) {
      out.push({
        kind: "group",
        type: run[0].type ?? "",
        source: run[0].groupSource ?? "",
        items: run,
      });
    }
    run = [];
  };

  for (const item of items) {
    const groupable =
      item.kind === "activity" && Boolean(item.type) && item.groupSource != null;
    if (!groupable) {
      flush();
      out.push({ kind: "single", item });
      continue;
    }
    const prev = run[run.length - 1];
    const joins =
      prev &&
      prev.type === item.type &&
      prev.groupSource === item.groupSource &&
      Math.abs(new Date(prev.createdAt).getTime() - new Date(item.createdAt).getTime()) <=
        windowMs;
    if (!joins) flush();
    run.push(item);
  }
  flush();
  return out;
}

/** Headline for a collapsed group, e.g. "4 orders moved here from Calculator Tester". */
export function groupedActivityLabel(type: string, count: number, source: string): string {
  const orders = `${count} ${count === 1 ? "order" : "orders"}`;
  switch (type) {
    case "order_moved_in":
      return source ? `${orders} moved here from ${source}` : `${orders} moved here`;
    case "order_moved_out":
      return source ? `${orders} moved to ${source}` : `${orders} moved to another project`;
    case "order_created":
      return `${count} new orders`;
    case "storefront_order_confirmed":
      return `${orders} confirmed`;
    case "order_paid":
      return `${orders} completed`;
    case "order_approved":
      return `${orders} approved`;
    default:
      return `${count} × ${capitalizeFirst(type.replace(/_/g, " "))}`;
  }
}
