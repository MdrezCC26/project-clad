/** Order lifecycle values that count toward project-level subtotal / tax / total rollups. */
const PROJECT_SUBTOTAL_LIFECYCLE_STATUSES = new Set([
  "ordered",
  "delivered",
  "paid",
]);

export function jobCountsTowardProjectSubtotal(status: string): boolean {
  return PROJECT_SUBTOTAL_LIFECYCLE_STATUSES.has(status);
}

/**
 * Short label for the order tile header chip (pre-placed orders). An approved order
 * (`ready_to_order`) still reads "Quote": until it is placed it is a quote to the customer.
 * The status itself stays — Order now checks it for customers who need staff approval.
 */
export function prePlacedOrderHeaderChipLabel(status: string): string | null {
  switch (status) {
    case "draft":
    case "ready_to_order":
      return "Quote";
    case "pending_review":
      return "Review";
    default:
      return null;
  }
}

export function isPrePlacedOrderLifecycle(status: string): boolean {
  return (
    status === "draft" ||
    status === "pending_review" ||
    status === "ready_to_order"
  );
}
