import { sessionStorage } from "../shopify.server";

/**
 * Customer-specific automatic discounts (e.g. a fixed % for one customer, set in Shopify →
 * Discounts) at the moment a cart is saved to a project.
 *
 * The saved unit price is the price Shopify charges this customer, not the list price, and it
 * stays fixed once saved: later changes to the discount only affect parts saved afterwards.
 * Shopify works it out (`draftOrderCalculate` with `acceptAutomaticDiscounts`), so the browser
 * can't claim a discount it doesn't have. Nothing is created in Shopify.
 */

export type CustomerDiscountLine = {
  variantId: string;
  quantity: number;
  /** Verified list unit price (decimal string). */
  unitPrice: string;
};

export type CustomerDiscountResult = {
  /** Unit price after line-level automatic discounts (decimal string, 2 dp). */
  unitPrice: string;
  /** Set only when Shopify discounted the line. */
  discount?: { listUnitPrice: string; title: string };
};

/** Hidden line properties: defined with their reader in `lineDiscount.ts`. */
export { DISCOUNT_PROPERTY, LIST_PRICE_PROPERTY } from "./lineDiscount";

const API_VERSION = "2026-04";

type CalculateResponse = {
  data?: {
    draftOrderCalculate?: {
      calculatedDraftOrder?: {
        lineItems: Array<{
          uuid: string;
          approximateDiscountedUnitPriceSet: { shopMoney: { amount: string } };
        }>;
        platformDiscounts: Array<{
          title: string;
          presentationLevel: string;
          allocations: Array<{ target?: { uuid?: string } | null }>;
        }>;
      } | null;
      userErrors: Array<{ message: string }>;
    };
  };
  errors?: Array<{ message: string }>;
};

async function offlineAccessToken(shop: string): Promise<string | null> {
  const sessions = await sessionStorage.findSessionsByShop(shop);
  return sessions.find((s) => !s.isOnline)?.accessToken ?? null;
}

function toCents(amount: string): number {
  return Math.round(Number(amount) * 100);
}

/**
 * Returns one result per input line, in order. Lines without a discount (or customers without
 * one) come back at their list price. Throws when Shopify can't be asked; the caller decides
 * whether to fall back to list prices.
 */
export async function applyCustomerAutomaticDiscounts(args: {
  shop: string;
  customerId: string;
  lines: CustomerDiscountLine[];
  currencyCode?: string;
}): Promise<CustomerDiscountResult[]> {
  const { shop, customerId, lines } = args;
  const unchanged = lines.map((l) => ({ unitPrice: Number(l.unitPrice).toFixed(2) }));
  if (!lines.length || !/^\d+$/.test(customerId.trim())) return unchanged;

  const accessToken = await offlineAccessToken(shop);
  if (!accessToken) throw new Error("No offline session for discount pricing.");

  const query = `#graphql
    mutation ProjectCladSaveDiscounts($input: DraftOrderInput!) {
      draftOrderCalculate(input: $input) {
        calculatedDraftOrder {
          lineItems {
            uuid
            approximateDiscountedUnitPriceSet { shopMoney { amount } }
          }
          platformDiscounts {
            title
            presentationLevel
            allocations { target { ... on CalculatedDraftOrderLineItem { uuid } } }
          }
        }
        userErrors { message }
      }
    }`;

  const input = {
    purchasingEntity: { customerId: `gid://shopify/Customer/${customerId.trim()}` },
    acceptAutomaticDiscounts: true,
    lineItems: lines.map((l) => ({
      variantId: `gid://shopify/ProductVariant/${l.variantId}`,
      quantity: l.quantity,
      priceOverride: {
        amount: Number(l.unitPrice).toFixed(2),
        currencyCode: args.currencyCode ?? "CAD",
      },
    })),
  };

  const response = await fetch(
    `https://${shop}/admin/api/${API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query, variables: { input } }),
    },
  );
  if (!response.ok) {
    throw new Error(`draftOrderCalculate HTTP ${response.status}`);
  }
  const json = (await response.json()) as CalculateResponse;
  const result = json.data?.draftOrderCalculate;
  const problems = [
    ...(json.errors ?? []).map((e) => e.message),
    ...(result?.userErrors ?? []).map((e) => e.message),
  ];
  if (problems.length) throw new Error(`draftOrderCalculate: ${problems.join("; ")}`);
  const calculated = result?.calculatedDraftOrder;
  if (!calculated || calculated.lineItems.length !== lines.length) {
    throw new Error("draftOrderCalculate returned an unexpected number of lines.");
  }

  /* Line-level discounts only: they are what the saved unit price carries. */
  const titlesByLine = new Map<string, string[]>();
  for (const d of calculated.platformDiscounts ?? []) {
    if (d.presentationLevel !== "line_level") continue;
    for (const a of d.allocations ?? []) {
      const uuid = a.target?.uuid;
      if (!uuid) continue;
      const list = titlesByLine.get(uuid) ?? [];
      if (!list.includes(d.title)) list.push(d.title);
      titlesByLine.set(uuid, list);
    }
  }

  return lines.map((line, i) => {
    const calc = calculated.lineItems[i];
    const listCents = toCents(line.unitPrice);
    const discountedCents = toCents(calc.approximateDiscountedUnitPriceSet.shopMoney.amount);
    /* Never above list, never negative; equal means no discount for this customer. */
    if (!Number.isFinite(discountedCents) || discountedCents >= listCents || discountedCents < 0) {
      return unchanged[i];
    }
    return {
      unitPrice: (discountedCents / 100).toFixed(2),
      discount: {
        listUnitPrice: (listCents / 100).toFixed(2),
        title: (titlesByLine.get(calc.uuid) ?? []).join(", ") || "Discount",
      },
    };
  });
}
