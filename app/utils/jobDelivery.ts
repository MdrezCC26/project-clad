/** Shared delivery resolution for project + job (storefront UI and server actions). */

/** Fallback when shop setting is unavailable (see `getShopDeliveryFee`). */
export const PROJECT_DELIVERY_FEE = 15;

export type DeliveryFeeResolver = number | (() => number);

export type JobDeliveryMode = "inherit" | "pickup" | "delivery";

export type ShipToFields = {
  shipAddress1?: string | null;
  shipCity?: string | null;
  shipProvince?: string | null;
  shipPostal?: string | null;
  shipCountry?: string | null;
};

export function hasCompleteShipToDetails(ship: ShipToFields): boolean {
  return Boolean(
    ship.shipAddress1?.trim() &&
      ship.shipCity?.trim() &&
      ship.shipProvince?.trim() &&
      ship.shipPostal?.trim(),
  );
}

export function formatShipToOneLine(ship: ShipToFields): string | null {
  const parts = [
    ship.shipAddress1?.trim(),
    ship.shipCity?.trim(),
    ship.shipProvince?.trim(),
    ship.shipPostal?.trim(),
  ].filter(Boolean) as string[];
  if (parts.length === 0) return null;
  const country = ship.shipCountry?.trim() || "Canada";
  return [...parts, country].join(", ");
}

export function normalizeJobDeliveryMode(
  raw: string | null | undefined,
): JobDeliveryMode {
  const v = String(raw || "")
    .trim()
    .toLowerCase();
  if (v === "pickup" || v === "delivery") return v;
  return "inherit";
}

export type ResolvedJobDelivery = {
  mode: JobDeliveryMode;
  method: "pickup" | "delivery";
  /** Fee per delivery drop: the order's staff override when set, else the shop flat fee. */
  fee: number;
  /** True when `fee` comes from the order's `deliveryFeeOverride`. */
  feeIsOverride: boolean;
  addressLine: string | null;
  /** The address this order ships to (order's own, else the project default); null for pickup. */
  ship: ShipToFields | null;
  /** True when the displayed address comes from job-level ship fields. */
  usesJobAddress: boolean;
};

function resolveDeliveryFeeAmount(feeResolver?: DeliveryFeeResolver): number {
  if (feeResolver == null) return PROJECT_DELIVERY_FEE;
  return typeof feeResolver === "function" ? feeResolver() : feeResolver;
}

/** Parses a stored fee override (Prisma Decimal, number or string); null when unset or invalid. */
export function parseDeliveryFeeOverride(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(typeof raw === "object" ? String(raw) : raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * The one place that decides how an order is received, where it ships and what each delivery
 * drop costs. Order page, emails, invoices, Shopify draft orders and packing slips all use it,
 * so an order's own delivery settings win everywhere and the project's are only the default.
 *
 * - `deliveryMode: "pickup"` / `"delivery"`: the order's own choice. Delivery ships to the
 *   order's address when complete, else the project's.
 * - `"inherit"` (default): follow the project. Legacy orders whose `fulfillmentMethod` was set at
 *   Order now keep that method.
 */
export function resolveJobDelivery(
  job: ShipToFields & {
    deliveryMode?: string | null;
    fulfillmentMethod?: string | null;
    deliveryFeeOverride?: unknown;
  },
  project: ShipToFields & {
    receiveMode?: string | null;
  },
  feeResolver?: DeliveryFeeResolver,
): ResolvedJobDelivery {
  const override = parseDeliveryFeeOverride(job.deliveryFeeOverride);
  const deliveryFee = override ?? resolveDeliveryFeeAmount(feeResolver);
  const mode = normalizeJobDeliveryMode(job.deliveryMode);

  const pickupResolved = (
    resolvedMode: JobDeliveryMode,
  ): ResolvedJobDelivery => ({
    mode: resolvedMode,
    method: "pickup",
    fee: 0,
    feeIsOverride: false,
    addressLine: null,
    ship: null,
    usesJobAddress: false,
  });

  const deliveryResolved = (
    resolvedMode: JobDeliveryMode,
  ): ResolvedJobDelivery => {
    const usesJobAddress = hasCompleteShipToDetails(job);
    const ship = usesJobAddress ? job : project;
    const hasAddress = usesJobAddress || hasCompleteShipToDetails(project);
    return {
      mode: resolvedMode,
      method: "delivery",
      /* No address yet → nothing to deliver to, so nothing charged until one is added. */
      fee: hasAddress ? deliveryFee : 0,
      feeIsOverride: hasAddress && override != null,
      addressLine: formatShipToOneLine(ship),
      ship: hasAddress
        ? {
            shipAddress1: ship.shipAddress1 ?? null,
            shipCity: ship.shipCity ?? null,
            shipProvince: ship.shipProvince ?? null,
            shipPostal: ship.shipPostal ?? null,
            shipCountry: ship.shipCountry?.trim() || "Canada",
          }
        : null,
      usesJobAddress,
    };
  };

  if (mode === "pickup") return pickupResolved("pickup");
  if (mode === "delivery") return deliveryResolved("delivery");

  /* inherit — legacy: honor fulfillmentMethod once set at Order now */
  const legacyMethod = String(job.fulfillmentMethod || "")
    .trim()
    .toLowerCase();
  if (legacyMethod === "pickup") return pickupResolved("inherit");
  if (legacyMethod === "delivery") return deliveryResolved("inherit");

  const projectPickup =
    project.receiveMode === "pickup" || !hasCompleteShipToDetails(project);
  if (projectPickup) return pickupResolved("inherit");
  return deliveryResolved("inherit");
}

/** Multi-line address for emails / documents (street; city, province postal; country). */
export function shipToLines(ship: ShipToFields | null | undefined): string[] {
  if (!ship) return [];
  return [
    ship.shipAddress1,
    [ship.shipCity, ship.shipProvince, ship.shipPostal].filter((v) => v?.trim()).join(", "),
    ship.shipCountry?.trim() || (ship.shipAddress1?.trim() ? "Canada" : ""),
  ]
    .map((l) => String(l ?? "").trim())
    .filter(Boolean);
}

export function deliveryFeeForJob(
  job: Parameters<typeof resolveJobDelivery>[0],
  project: Parameters<typeof resolveJobDelivery>[1],
  feeResolver?: DeliveryFeeResolver,
): number {
  return resolveJobDelivery(job, project, feeResolver).fee;
}

export function jobIsDeliveryForDisplay(
  job: Parameters<typeof resolveJobDelivery>[0],
  project: Parameters<typeof resolveJobDelivery>[1],
  feeResolver?: DeliveryFeeResolver,
): boolean {
  return resolveJobDelivery(job, project, feeResolver).method === "delivery";
}

/** Prisma `Job` update/create fragment for delivery mode + ship fields. */
export function jobDeliveryPrismaData(
  deliveryMode: JobDeliveryMode,
  ship: ShipToFields & { shipCountry?: string | null },
) {
  if (deliveryMode === "pickup") {
    return {
      deliveryMode: "pickup" as const,
      fulfillmentMethod: "pickup" as const,
      shipAddress1: null,
      shipCity: null,
      shipProvince: null,
      shipPostal: null,
      shipCountry: null,
    };
  }
  if (deliveryMode === "delivery") {
    return {
      deliveryMode: "delivery" as const,
      fulfillmentMethod: "delivery" as const,
      shipAddress1: ship.shipAddress1 ?? null,
      shipCity: ship.shipCity ?? null,
      shipProvince: ship.shipProvince ?? null,
      shipPostal: ship.shipPostal ?? null,
      shipCountry: ship.shipCountry ?? "Canada",
    };
  }
  /* Omit fulfillmentMethod so Prisma leaves the column unset (inherit). */
  return {
    deliveryMode: "inherit" as const,
    shipAddress1: null,
    shipCity: null,
    shipProvince: null,
    shipPostal: null,
    shipCountry: null,
  };
}

/** Customer/staff delivery plan edits are allowed until the order is fully delivered or paid. */
export function isOrderDeliveryPlanLocked(
  orderLifecycleStatus: string | null | undefined,
): boolean {
  const ls = String(orderLifecycleStatus || "")
    .trim()
    .toLowerCase();
  return ls === "delivered" || ls === "paid";
}

/** Reorder from a line is available once the order is fully delivered or paid. */
export function isReorderEligibleOrderLifecycle(
  orderLifecycleStatus: string | null | undefined,
): boolean {
  return isOrderDeliveryPlanLocked(orderLifecycleStatus);
}

/** True when Prisma/client errors indicate Job delivery columns are missing on the DB. */
export function isJobDeliverySchemaError(e: unknown): boolean {
  if (e instanceof Error) {
    const msg = e.message;
    if (
      /deliveryMode|JobDeliveryMode|deliveryPlanMode|deliveryBatchByItemJson|shipAddress1.*Job|Unknown argument/i.test(
        msg,
      )
    ) {
      return true;
    }
  }
  return false;
}
