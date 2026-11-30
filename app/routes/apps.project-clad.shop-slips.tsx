import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { requireAppProxyCustomer } from "../utils/appProxy.server";
import { viewerHasAdminTag } from "../utils/customerTags.server";
import { isProjectMember, shopStringFilter } from "../utils/projectAccess.server";
import { buildCombinedShopSlipsHtml } from "../utils/shopSlipDocument.server";

/**
 * Every Ordered order's shop slip / packing slip in one printable document (project page →
 * Project total → "Packing slips"). Same access rule and same sheets as the single-order
 * `shop-slip` route; orders print oldest first, each starting on a new page.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop, customerId, customerEmail } = requireAppProxyCustomer(request);
  const url = new URL(request.url);
  const projectId = String(url.searchParams.get("id") || "").trim();

  if (!projectId) {
    throw new Response("Missing parameters", { status: 400 });
  }

  const viewerIsAppAdmin = await viewerHasAdminTag(shop, customerId, customerEmail);

  const project = await prisma.project.findFirst({
    where: { id: projectId, shop: shopStringFilter(shop) },
    include: {
      members: true,
      jobs: {
        where: { orderLifecycleStatus: "ordered" },
        orderBy: { createdAt: "asc" },
        include: { items: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });

  if (!project) {
    throw new Response("Not found", { status: 404 });
  }

  if (!isProjectMember(project, customerId, viewerIsAppAdmin)) {
    throw new Response("Forbidden", { status: 403 });
  }

  if (project.jobs.length === 0) {
    throw new Response("No ordered orders to print", { status: 404 });
  }

  return new Response(buildCombinedShopSlipsHtml({ project, jobs: project.jobs }), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-cache, must-revalidate",
    },
  });
};
