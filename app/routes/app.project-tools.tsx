import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { findCustomerIdByEmail } from "../utils/adminCustomers.server";
import { isEmailConfigured, sendEmail } from "../utils/email.server";
import { getCsvForProjectIds } from "../utils/exportProjectsCsv.server";
import { notifyMissionControlRemove } from "../utils/missionControl.server";
import { shopStringFilter } from "../utils/projectAccess.server";
import { logProjectActivity } from "../utils/projectActivity.server";
import { transferProjectOwner } from "../utils/transferProjectOwner.server";
import {
  assignNextJobOrderNumberForShop,
  setManualJobOrderNumberForShop,
} from "../utils/jobOrderNumber.server";
import {
  mergeProjects,
  moveJobsToProject,
  ProjectMoveError,
} from "../utils/projectMoveMerge.server";

/**
 * Admin project actions (Orders → Projects tab and the per-order Move box): move orders, merge
 * projects, edit project details, people, delete an order, email the project CSV.
 * Shopify staff only (embedded admin auth). See utils/projectMoveMerge.server.ts for what moves.
 * The old Move & merge page redirects to the Projects tab.
 */

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  const url = new URL(request.url);
  url.searchParams.set("tab", "projects");
  return redirect(`/app/orders?${url.searchParams.toString()}`);
};

type ActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

export const action = async ({
  request,
}: ActionFunctionArgs): Promise<ActionResult> => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const projectId = String(form.get("projectId") || "").trim();
  const findProject = () =>
    prisma.project.findFirst({
      where: { id: projectId, shop: shopStringFilter(session.shop) },
    });
  try {
    if (intent === "update-project") {
      const name = String(form.get("name") || "").trim();
      if (!name) return { ok: false, error: "Project name is required." };
      if (!projectId || !(await findProject()))
        return { ok: false, error: "Project not found." };
      await prisma.project.update({
        where: { id: projectId },
        data: {
          name,
          poNumber: String(form.get("poNumber") || "").trim() || null,
          companyName: String(form.get("companyName") || "").trim() || null,
        },
      });
      return { ok: true, message: "Project saved." };
    }
    if (intent === "delete-order") {
      const jobId = String(form.get("jobId") || "").trim();
      const job = await prisma.job.findFirst({
        where: {
          id: jobId,
          projectId,
          project: { shop: shopStringFilter(session.shop) },
        },
        include: { orderLink: true },
      });
      if (!job) return { ok: false, error: "Order not found." };
      if (job.isLocked || job.orderLink) {
        return {
          ok: false,
          error:
            "This order has been placed or locked, so it can't be deleted.",
        };
      }
      await prisma.job.delete({ where: { id: job.id } });
      notifyMissionControlRemove(job.id, session.shop);
      return { ok: true, message: `Deleted order “${job.name}”.` };
    }
    if (intent === "remove-member") {
      const memberCustomerId = String(
        form.get("memberCustomerId") || "",
      ).trim();
      const project = projectId ? await findProject() : null;
      if (!project || !memberCustomerId)
        return { ok: false, error: "Project not found." };
      if (memberCustomerId === project.ownerCustomerId) {
        return { ok: false, error: "The project owner can't be removed." };
      }
      await prisma.projectMember.deleteMany({
        where: { projectId, customerId: memberCustomerId },
      });
      return { ok: true, message: "Member removed." };
    }
    if (intent === "assign-order-number") {
      const r = await assignNextJobOrderNumberForShop(
        session.shop,
        String(form.get("jobId") || ""),
      );
      return r.ok
        ? { ok: true, message: `Assigned order number #${r.orderNumber}.` }
        : { ok: false, error: r.error };
    }
    if (intent === "set-order-number") {
      const n = parseInt(String(form.get("orderNumber") || "").trim(), 10);
      if (!Number.isFinite(n))
        return { ok: false, error: "Enter a whole number (1100 or more)." };
      const r = await setManualJobOrderNumberForShop(
        session.shop,
        String(form.get("jobId") || ""),
        n,
      );
      return r.ok
        ? { ok: true, message: `Saved order number #${r.orderNumber}.` }
        : { ok: false, error: r.error };
    }
    if (intent === "make-owner") {
      /* Same as the storefront's Make owner: the old owner stays on as an editor. */
      const memberCustomerId = String(
        form.get("memberCustomerId") || "",
      ).trim();
      const project = projectId ? await findProject() : null;
      if (!project || !memberCustomerId)
        return { ok: false, error: "Project not found." };
      const result = await transferProjectOwner({
        shop: session.shop,
        projectId,
        previousOwnerCustomerId: project.ownerCustomerId,
        newOwnerCustomerId: memberCustomerId,
      });
      if (!result.ok) return { ok: false, error: result.error };
      await logProjectActivity({
        projectId,
        actorCustomerId: null,
        type: "project_owner_transferred",
        visibility: "member",
        payload: {
          previousOwnerCustomerId: project.ownerCustomerId,
          newOwnerCustomerId: memberCustomerId,
          byStaff: true,
        },
      });
      const who = String(form.get("memberLabel") || "").trim() || "The member";
      return {
        ok: true,
        message: `${who} is now the owner. The previous owner can still edit.`,
      };
    }
    if (intent === "add-member") {
      const email = String(form.get("email") || "").trim();
      const role = form.get("role") === "edit" ? "edit" : "view";
      const project = projectId ? await findProject() : null;
      if (!project) return { ok: false, error: "Project not found." };
      if (!email) return { ok: false, error: "Enter the customer's email." };
      const customerId = await findCustomerIdByEmail(session.shop, email);
      if (!customerId)
        return { ok: false, error: `No customer found with ${email}.` };
      if (customerId === project.ownerCustomerId) {
        return { ok: false, error: "That customer already owns the project." };
      }
      await prisma.projectMember.upsert({
        where: { projectId_customerId: { projectId, customerId } },
        update: { role },
        create: { projectId, customerId, role },
      });
      return {
        ok: true,
        message: `${email} can now ${role === "edit" ? "edit" : "view"} the project.`,
      };
    }
    if (intent === "email-csv") {
      const toEmail = String(form.get("toEmail") || "").trim();
      if (!projectId || !(await findProject()))
        return { ok: false, error: "Project not found." };
      if (!toEmail) return { ok: false, error: "Enter an email address." };
      if (!isEmailConfigured())
        return { ok: false, error: "Email (SMTP) isn't set up on the server." };
      const csv = await getCsvForProjectIds(session.shop, [projectId]);
      await sendEmail({
        to: toEmail,
        subject: "Project export",
        text: "Project export CSV is attached.",
        attachments: [{ filename: "projectclad-projects.csv", content: csv }],
      });
      return { ok: true, message: `CSV sent to ${toEmail}.` };
    }
    if (intent === "move-orders") {
      const r = await moveJobsToProject({
        shop: session.shop,
        fromProjectId: String(form.get("fromProjectId") || ""),
        toProjectId: String(form.get("toProjectId") || ""),
        jobIds: form.getAll("jobId").map(String),
      });
      return {
        ok: true,
        message: `Moved ${r.moved} ${r.moved === 1 ? "order" : "orders"} from “${r.fromName}” to “${r.toName}”.`,
      };
    }
    if (intent === "merge-projects") {
      if (form.get("confirm") !== "yes") {
        return { ok: false, error: "Tick the confirmation box to merge." };
      }
      const r = await mergeProjects({
        shop: session.shop,
        fromProjectId: String(form.get("fromProjectId") || ""),
        toProjectId: String(form.get("toProjectId") || ""),
      });
      return {
        ok: true,
        message:
          `Merged “${r.fromName}” into “${r.toName}”: ${r.movedOrders} ${r.movedOrders === 1 ? "order" : "orders"}, ` +
          `${r.movedComments} ${r.movedComments === 1 ? "comment" : "comments"}, ` +
          `${r.addedMembers} new ${r.addedMembers === 1 ? "member" : "members"}. “${r.fromName}” was deleted.`,
      };
    }
    return { ok: false, error: "Unknown action." };
  } catch (e) {
    if (e instanceof ProjectMoveError) return { ok: false, error: e.message };
    if (intent === "email-csv" || intent === "add-member") {
      console.error("[project-tools]", intent, e);
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Something went wrong.",
      };
    }
    console.error("[project-tools]", e);
    return { ok: false, error: "Something went wrong — nothing was changed." };
  }
};
