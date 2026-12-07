/**
 * The customer discount a saved order line was priced with (set by api/save-job from Shopify's
 * automatic discounts). Stored as hidden line properties: the leading "_" keeps them off
 * customer-facing specs. `priceSnapshot` already holds the discounted unit price.
 * Safe for client bundles (no server-only imports).
 */

export const LIST_PRICE_PROPERTY = "_pc_list_price";
export const DISCOUNT_PROPERTY = "_pc_discount";

export type SavedLineDiscount = {
  /** Unit price before the discount. */
  listUnitPrice: number;
  /** Discount per unit (list − saved unit price). */
  perUnitAmount: number;
  /** Shopify discount title, e.g. "Tester Product". */
  title: string;
};

type PropertyLike = { name?: unknown; value?: unknown };

/**
 * Null when the line has no saved discount, or the stored list price is not above the current
 * unit price (e.g. staff typed a new price since).
 */
export function readSavedLineDiscount(
  properties: unknown,
  unitPrice: number | string,
): SavedLineDiscount | null {
  if (!Array.isArray(properties)) return null;
  let listRaw: string | null = null;
  let title = "";
  for (const p of properties as PropertyLike[]) {
    if (!p || typeof p.name !== "string") continue;
    if (p.name === LIST_PRICE_PROPERTY) listRaw = String(p.value ?? "");
    else if (p.name === DISCOUNT_PROPERTY) title = String(p.value ?? "").trim();
  }
  if (listRaw == null) return null;
  const listCents = Math.round(Number(listRaw) * 100);
  const unitCents = Math.round(Number(unitPrice) * 100);
  if (!Number.isFinite(listCents) || !Number.isFinite(unitCents)) return null;
  if (listCents <= unitCents || unitCents < 0) return null;
  return {
    listUnitPrice: listCents / 100,
    perUnitAmount: (listCents - unitCents) / 100,
    title: title || "Discount",
  };
}

/** Removes the discount note, e.g. when staff set a manual unit price. */
export function withoutSavedLineDiscount<T extends PropertyLike>(properties: T[]): T[] {
  return properties.filter(
    (p) => p?.name !== LIST_PRICE_PROPERTY && p?.name !== DISCOUNT_PROPERTY,
  );
}
