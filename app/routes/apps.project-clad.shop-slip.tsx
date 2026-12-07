import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { requireAppProxyCustomer } from "../utils/appProxy.server";
import { fetchCustomerTagsRest } from "../utils/adminCustomers.server";
import {
  hasTag,
  normalizeStorefrontCustomerId,
  viewerHasAdminTag,
} from "../utils/customerTags.server";
import { resolveJobDelivery } from "../utils/jobDelivery";
import { mapPhasesToViews, totalDeliveryFeesFromPhases } from "../utils/jobDeliveryPhases";
import { hasPricingAccess } from "../utils/pricingAccess.server";
import { isProjectMember, shopStringFilter } from "../utils/projectAccess.server";
import { getShopDeliveryFee } from "../utils/shopDeliveryFee.server";
import { buildShopSlipHtml, type ShopSlipPricing } from "../utils/shopSlipDocument.server";

/**
 * Standalone shop cut sheet / packing slip document (no default export: HTML only).
 * `prices=1` adds unit prices, line totals and the Payment summary totals, for viewers who can
 * see prices on the project page (same rule: not an `NA` customer, or pricing password unlocked).
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop, customerId, customerEmail } = requireAppProxyCustomer(request);
  const url = new URL(request.url);
  const projectId = String(url.searchParams.get("id") || "").trim();
  const jobId = String(url.searchParams.get("jobId") || "").trim();
  const withPrices = url.searchParams.get("prices") === "1";

  if (!projectId || !jobId) {
    throw new Response("Missing parameters", { status: 400 });
  }

  const viewerIsAppAdmin = await viewerHasAdminTag(
    shop,
    customerId,
    customerEmail,
  );

  const project = await prisma.project.findFirst({
    where: { id: projectId, shop: shopStringFilter(shop) },
    include: {
      members: true,
      jobs: {
        where: { id: jobId },
        include: {
          items: { orderBy: { sortOrder: "asc" } },
          deliveryPhases: { include: { lines: true }, orderBy: { sequence: "asc" } },
        },
      },
    },
  });

  if (!project?.jobs[0]) {
    throw new Response("Not found", { status: 404 });
  }

  if (!isProjectMember(project, customerId, viewerIsAppAdmin)) {
    throw new Response("Forbidden", { status: 403 });
  }

  const job = project.jobs[0];
  let pricing: ShopSlipPricing | null = null;
  if (withPrices) {
    const tags = viewerIsAppAdmin
      ? []
      : await fetchCustomerTagsRest(shop, normalizeStorefrontCustomerId(customerId));
    const canViewPricing =
      viewerIsAppAdmin || !hasTag(tags, "NA") || hasPricingAccess(request, { shop, customerId });
    if (!canViewPricing) {
      throw new Response("Prices are hidden for this account.", { status: 403 });
    }
    /* Delivery exactly as the Payment summary: one fee per confirmed drop. */
    const resolved = resolveJobDelivery(job, project, await getShopDeliveryFee(shop));
    pricing = {
      deliveryFee:
        resolved.method === "delivery"
          ? totalDeliveryFeesFromPhases(mapPhasesToViews(job.deliveryPhases), resolved)
          : 0,
    };
  }

  return new Response(buildShopSlipHtml({ project, job, pricing }), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-cache, must-revalidate",
    },
  });
};
