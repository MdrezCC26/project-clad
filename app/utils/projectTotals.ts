/**
 * One calculation for a project's money, used by the project page header ("Project total")
 * and the Project total panel, so the two can never disagree again.
 *
 * Scope: the totals count **placed** orders only (ordered / delivered / paid). Quotes are
 * listed in the status breakdown but not added in — a quote is not money owed yet.
 *
 * Tax is summed per order (each rounded the way that order's Payment summary rounds it), so
 * the project figures add up to exactly what the orders show, cent for cent.
 */
import { orderTaxFromSubtotal } from "./orderDisplayTax";

export type ProjectTotalsJob = {
  orderLifecycleStatus: string;
  /** Line items only (quantity × unit price), as the order header's Subtotal shows. */
  subtotal: number;
  /** Delivery fees for the order (0 for pickup), as its Payment summary shows. */
  deliveryFee: number;
};

export type ProjectStatusBucketKey = "quoted" | "ordered" | "delivered";

export type ProjectStatusBucket = {
  key: ProjectStatusBucketKey;
  label: string;
  count: number;
  /** Sum of the orders' line subtotals (before delivery and tax). */
  subtotal: number;
};

export type ProjectTotals = {
  /** Only buckets with at least one order, in Quoted → Ordered → Delivered order. */
  buckets: ProjectStatusBucket[];
  placedCount: number;
  subtotal: number;
  delivery: number;
  tax: number;
  total: number;
};

/**
 * Order lifecycle → breakdown row.
 *   draft, pending_review, ready_to_order → Quoted   (not placed yet)
 *   ordered                               → Ordered
 *   delivered, paid                       → Delivered (paid = delivered and settled)
 */
export function projectStatusBucketKey(status: string): ProjectStatusBucketKey | null {
  switch (status) {
    case "draft":
    case "pending_review":
    case "ready_to_order":
      return "quoted";
    case "ordered":
      return "ordered";
    case "delivered":
    case "paid":
      return "delivered";
    default:
      return null;
  }
}

const BUCKET_LABELS: Record<ProjectStatusBucketKey, string> = {
  quoted: "Quoted",
  ordered: "Ordered",
  delivered: "Delivered",
};

const cents = (n: number) => Math.round(n * 100) / 100;

export function computeProjectTotals(jobs: readonly ProjectTotalsJob[]): ProjectTotals {
  const byKey = new Map<ProjectStatusBucketKey, ProjectStatusBucket>();
  let placedCount = 0;
  let subtotal = 0;
  let delivery = 0;
  let tax = 0;

  for (const job of jobs) {
    const key = projectStatusBucketKey(job.orderLifecycleStatus);
    if (!key) continue;
    const lineSubtotal = Number.isFinite(job.subtotal) ? job.subtotal : 0;
    const fee = Number.isFinite(job.deliveryFee) ? job.deliveryFee : 0;

    const bucket = byKey.get(key) ?? {
      key,
      label: BUCKET_LABELS[key],
      count: 0,
      subtotal: 0,
    };
    bucket.count += 1;
    bucket.subtotal = cents(bucket.subtotal + lineSubtotal);
    byKey.set(key, bucket);

    if (key === "quoted") continue;
    placedCount += 1;
    subtotal += lineSubtotal;
    delivery += fee;
    tax += orderTaxFromSubtotal(lineSubtotal + fee, { pricesIncludeTax: false });
  }

  subtotal = cents(subtotal);
  delivery = cents(delivery);
  tax = cents(tax);
  return {
    buckets: (["quoted", "ordered", "delivered"] as const)
      .map((key) => byKey.get(key))
      .filter((b): b is ProjectStatusBucket => Boolean(b)),
    placedCount,
    subtotal,
    delivery,
    tax,
    total: cents(subtotal + delivery + tax),
  };
}

const CAD = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** `$1,234.56` — CAD, two decimals, thousands separators. */
export function formatCad(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  return CAD.format(Number.isFinite(num) ? num : 0);
}
