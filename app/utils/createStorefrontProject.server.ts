import prisma from "../db.server";
import { getViewerCompanyContext } from "./customerTags.server";
import { logProjectActivity } from "./projectActivity.server";
import { shopifyCustomerIdVariants, shopStringFilter } from "./projectAccess.server";

/** Field limits for the storefront "New project" form (enforced here and as maxLength). */
export const NEW_PROJECT_LIMITS = {
  name: 120,
  poNumber: 60,
  companyName: 120,
} as const;

export type NewProjectInput = {
  name: string;
  poNumber: string;
  companyName: string;
};

/** Trim and validate the form. Returns an error message, or the cleaned values. */
export function parseNewProjectForm(
  formData: FormData,
): { ok: true; value: NewProjectInput } | { ok: false; error: string } {
  const name = String(formData.get("projectName") || "").trim();
  const poNumber = String(formData.get("poNumber") || "").trim();
  const companyName = String(formData.get("companyName") || "").trim();
  if (!name) return { ok: false, error: "Project name is required." };
  if (name.length > NEW_PROJECT_LIMITS.name) {
    return { ok: false, error: `Project name must be ${NEW_PROJECT_LIMITS.name} characters or fewer.` };
  }
  if (poNumber.length > NEW_PROJECT_LIMITS.poNumber) {
    return { ok: false, error: `Project # must be ${NEW_PROJECT_LIMITS.poNumber} characters or fewer.` };
  }
  if (companyName.length > NEW_PROJECT_LIMITS.companyName) {
    return { ok: false, error: `Company must be ${NEW_PROJECT_LIMITS.companyName} characters or fewer.` };
  }
  return { ok: true, value: { name, poNumber, companyName } };
}

/**
 * Create a project with no orders for a storefront customer — the "New project" button on the
 * projects list. Mirrors the project half of save-job's newProject path (owner, edit membership,
 * B2B company key + autofilled company name, company visibility) without a first order; the
 * customer adds orders from the project page.
 *
 * A second submit of the same name / # / company within a minute returns the project the first
 * one made instead of a duplicate (double-click, or resubmitting after a slow response).
 */
export async function createEmptyStorefrontProject(args: {
  shop: string;
  customerId: string;
  input: NewProjectInput;
}): Promise<{ projectId: string; reused: boolean }> {
  const { shop, customerId, input } = args;

  const recent = await prisma.project.findMany({
    where: {
      shop: shopStringFilter(shop),
      ownerCustomerId: { in: shopifyCustomerIdVariants(customerId) },
      createdAt: { gte: new Date(Date.now() - 60_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 15,
    select: { id: true, name: true, poNumber: true, companyName: true },
  });

  const company = await getViewerCompanyContext(shop, customerId);
  const ownerCompanyKey = company.keys[0] ?? null;
  const companyName = input.companyName || company.displayNames[0] || "";

  const norm = (s: string | null | undefined) => (s ?? "").trim();
  const duplicate = recent.find(
    (p) =>
      norm(p.name) === input.name &&
      norm(p.poNumber) === input.poNumber &&
      norm(p.companyName) === companyName,
  );
  if (duplicate) return { projectId: duplicate.id, reused: true };

  const project = await prisma.project.create({
    data: {
      shop,
      name: input.name,
      ownerCustomerId: customerId,
      poNumber: input.poNumber || null,
      companyName: companyName || null,
      ownerCompanyKey,
      visibleToCompany: Boolean(ownerCompanyKey),
      members: { create: { customerId, role: "edit" } },
    },
    select: { id: true },
  });

  await logProjectActivity({
    projectId: project.id,
    type: "project_created",
    visibility: "member",
    actorCustomerId: customerId,
    payload: { projectName: input.name },
  });

  return { projectId: project.id, reused: false };
}
