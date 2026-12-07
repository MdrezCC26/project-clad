import type { Prisma } from "@prisma/client";

import prisma from "../db.server";
import { notifyMissionControl } from "./missionControl.server";
import { customerIdsMatch, shopStringFilter } from "./projectAccess.server";
import { deliveryPinForMove } from "./projectMovePin";

/**
 * Admin-only project maintenance (Shopify Admin → "Move & merge"):
 *  - moveJobsToProject: move selected orders, of any status, from one project to another.
 *  - mergeProjects: move everything from project A into project B, then delete A.
 *
 * What travels with an order: its lines, delivery phases, Shopify order / draft order links
 * (all keyed by jobId, so they follow automatically), plus its approval requests and activity
 * history (keyed by projectId too, so they are re-pointed here). Order numbers and lifecycle are
 * untouched. Mission Control is re-sent each moved order so it shows the new project.
 */

type Tx = Prisma.TransactionClient;

const PROJECT_SHIP_SELECT = {
  id: true,
  name: true,
  shop: true,
  ownerCustomerId: true,
  receiveMode: true,
  shipAddress1: true,
  shipAddress2: true,
  shipCity: true,
  shipProvince: true,
  shipPostal: true,
  shipCountry: true,
} as const;

type ProjectForMove = Prisma.ProjectGetPayload<{ select: typeof PROJECT_SHIP_SELECT }>;

export class ProjectMoveError extends Error {}

async function loadProjectPair(
  tx: Tx,
  shop: string,
  fromProjectId: string,
  toProjectId: string,
): Promise<{ from: ProjectForMove; to: ProjectForMove }> {
  if (!fromProjectId || !toProjectId) {
    throw new ProjectMoveError("Choose both projects.");
  }
  if (fromProjectId === toProjectId) {
    throw new ProjectMoveError("Pick two different projects.");
  }
  const rows = await tx.project.findMany({
    where: { id: { in: [fromProjectId, toProjectId] }, shop: shopStringFilter(shop) },
    select: PROJECT_SHIP_SELECT,
  });
  const from = rows.find((r) => r.id === fromProjectId);
  const to = rows.find((r) => r.id === toProjectId);
  if (!from || !to) throw new ProjectMoveError("One of the projects no longer exists.");
  return { from, to };
}

/** Moves jobs inside an open transaction. Returns the moved jobs (id + name), in move order. */
async function moveJobsTx(
  tx: Tx,
  from: ProjectForMove,
  to: ProjectForMove,
  jobIds: string[] | "all",
): Promise<{ id: string; name: string }[]> {
  const jobs = await tx.job.findMany({
    where: {
      projectId: from.id,
      ...(jobIds === "all" ? {} : { id: { in: jobIds } }),
    },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      name: true,
      deliveryMode: true,
      fulfillmentMethod: true,
      shipAddress1: true,
      shipCity: true,
      shipProvince: true,
      shipPostal: true,
      shipCountry: true,
    },
  });
  if (jobIds !== "all" && jobs.length !== jobIds.length) {
    throw new ProjectMoveError(
      "Some of the selected orders are no longer in that project. Reload and try again.",
    );
  }
  if (jobs.length === 0) return [];

  const last = await tx.job.aggregate({
    where: { projectId: to.id },
    _max: { sortOrder: true },
  });
  let sortOrder = last._max.sortOrder ?? 0;

  for (const job of jobs) {
    sortOrder += 1;
    const pin = deliveryPinForMove(job, from, to);
    await tx.job.update({
      where: { id: job.id },
      data: { projectId: to.id, sortOrder, ...(pin ?? {}) },
    });
  }

  const ids = jobs.map((j) => j.id);
  /* Order- and line-level approvals (jobId set) follow their order. */
  await tx.approvalRequest.updateMany({
    where: { projectId: from.id, jobId: { in: ids } },
    data: { projectId: to.id },
  });
  /* The order's own history follows it. */
  await tx.projectActivityEvent.updateMany({
    where: { projectId: from.id, jobId: { in: ids } },
    data: { projectId: to.id },
  });

  return jobs.map((j) => ({ id: j.id, name: j.name }));
}

export async function moveJobsToProject(args: {
  shop: string;
  fromProjectId: string;
  toProjectId: string;
  jobIds: string[];
}): Promise<{ moved: number; fromName: string; toName: string }> {
  const jobIds = Array.from(new Set(args.jobIds.filter(Boolean)));
  if (jobIds.length === 0) throw new ProjectMoveError("Select at least one order to move.");

  const result = await prisma.$transaction(async (tx) => {
    const { from, to } = await loadProjectPair(tx, args.shop, args.fromProjectId, args.toProjectId);
    const moved = await moveJobsTx(tx, from, to, jobIds);
    for (const job of moved) {
      await tx.projectActivityEvent.createMany({
        data: [
          {
            projectId: from.id,
            jobId: null,
            type: "order_moved_out",
            visibility: "member",
            payload: { jobName: job.name, toProjectName: to.name },
          },
          {
            projectId: to.id,
            jobId: job.id,
            type: "order_moved_in",
            visibility: "member",
            payload: { jobName: job.name, fromProjectName: from.name },
          },
        ],
      });
    }
    return { moved, fromName: from.name, toName: to.name };
  });

  for (const job of result.moved) notifyMissionControl(job.id);
  return { moved: result.moved.length, fromName: result.fromName, toName: result.toName };
}

export async function mergeProjects(args: {
  shop: string;
  fromProjectId: string;
  toProjectId: string;
}): Promise<{
  movedOrders: number;
  movedComments: number;
  addedMembers: number;
  fromName: string;
  toName: string;
}> {
  const result = await prisma.$transaction(
    async (tx) => {
      const { from, to } = await loadProjectPair(tx, args.shop, args.fromProjectId, args.toProjectId);

      const moved = await moveJobsTx(tx, from, to, "all");

      /* Remaining project history (not tied to a moved order) and comments. */
      await tx.projectActivityEvent.updateMany({
        where: { projectId: from.id },
        data: { projectId: to.id },
      });
      const comments = await tx.projectComment.updateMany({
        where: { projectId: from.id },
        data: { projectId: to.id },
      });

      /* Everyone who could open A can open B: A's owner and members join B (edit for the
         owner, their existing role otherwise). People already on B keep B's role. */
      const [fromMembers, toMembers] = await Promise.all([
        tx.projectMember.findMany({ where: { projectId: from.id } }),
        tx.projectMember.findMany({ where: { projectId: to.id } }),
      ]);
      const onTarget = (customerId: string) =>
        customerIdsMatch(customerId, to.ownerCustomerId) ||
        toMembers.some((m) => customerIdsMatch(m.customerId, customerId));
      const candidates: { customerId: string; role: "view" | "edit" }[] = [
        { customerId: from.ownerCustomerId, role: "edit" },
        ...fromMembers.map((m) => ({ customerId: m.customerId, role: m.role })),
      ];
      let addedMembers = 0;
      const added: string[] = [];
      for (const c of candidates) {
        if (!c.customerId || onTarget(c.customerId)) continue;
        if (added.some((id) => customerIdsMatch(id, c.customerId))) continue;
        await tx.projectMember.create({
          data: { projectId: to.id, customerId: c.customerId, role: c.role },
        });
        added.push(c.customerId);
        addedMembers += 1;
      }

      await tx.projectActivityEvent.create({
        data: {
          projectId: to.id,
          type: "project_merged",
          visibility: "member",
          payload: { fromProjectName: from.name, orderCount: moved.length },
        },
      });

      /* A is now empty apart from project-level approval requests and its share link, which
         belong to A and go with it. */
      await tx.project.delete({ where: { id: from.id } });

      return {
        moved,
        movedComments: comments.count,
        addedMembers,
        fromName: from.name,
        toName: to.name,
      };
    },
    { timeout: 30_000 },
  );

  for (const job of result.moved) notifyMissionControl(job.id);
  return {
    movedOrders: result.moved.length,
    movedComments: result.movedComments,
    addedMembers: result.addedMembers,
    fromName: result.fromName,
    toName: result.toName,
  };
}

/** Projects for the admin pickers, newest first, with an order count. */
export async function listProjectsForAdmin(shop: string) {
  const rows = await prisma.project.findMany({
    where: { shop: shopStringFilter(shop) },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      poNumber: true,
      companyName: true,
      createdAt: true,
      _count: { select: { jobs: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    poNumber: r.poNumber,
    companyName: r.companyName,
    createdAt: r.createdAt.toISOString(),
    orderCount: r._count.jobs,
  }));
}

/** Orders in one project, for the move checklist. */
export async function listJobsForAdmin(shop: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, shop: shopStringFilter(shop) },
    select: {
      id: true,
      jobs: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          name: true,
          orderNumber: true,
          purchaseOrderNumber: true,
          orderLifecycleStatus: true,
          createdAt: true,
          _count: { select: { items: true } },
        },
      },
    },
  });
  if (!project) return null;
  return project.jobs.map((j) => ({
    id: j.id,
    name: j.name,
    orderNumber: j.orderNumber,
    purchaseOrderNumber: j.purchaseOrderNumber,
    status: j.orderLifecycleStatus,
    createdAt: j.createdAt.toISOString(),
    lineCount: j._count.items,
  }));
}

/** Owner + member customer ids per project, for searching projects by customer email. */
export async function listProjectCustomerIdsForAdmin(shop: string) {
  const rows = await prisma.project.findMany({
    where: { shop: shopStringFilter(shop) },
    select: { id: true, ownerCustomerId: true, members: { select: { customerId: true } } },
  });
  return rows.map((r) => ({
    projectId: r.id,
    customerIds: [r.ownerCustomerId, ...r.members.map((m) => m.customerId)],
  }));
}

/** One project for the admin Projects tab: details, people and orders. */
export async function loadProjectDetailForAdmin(shop: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, shop: shopStringFilter(shop) },
    select: {
      id: true,
      name: true,
      poNumber: true,
      companyName: true,
      ownerCustomerId: true,
      createdAt: true,
      members: { select: { customerId: true, role: true } },
      jobs: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          name: true,
          orderNumber: true,
          purchaseOrderNumber: true,
          orderLifecycleStatus: true,
          isLocked: true,
          createdAt: true,
          orderLink: { select: { orderName: true } },
          _count: { select: { items: true } },
        },
      },
    },
  });
  if (!project) return null;
  return {
    id: project.id,
    name: project.name,
    poNumber: project.poNumber,
    companyName: project.companyName,
    ownerCustomerId: project.ownerCustomerId,
    createdAt: project.createdAt.toISOString(),
    members: project.members
      .filter((m) => m.customerId !== project.ownerCustomerId)
      .map((m) => ({ customerId: m.customerId, role: m.role })),
    jobs: project.jobs.map((j) => ({
      id: j.id,
      name: j.name,
      orderNumber: j.orderNumber,
      purchaseOrderNumber: j.purchaseOrderNumber,
      status: j.orderLifecycleStatus,
      createdAt: j.createdAt.toISOString(),
      lineCount: j._count.items,
      shopifyOrderName: j.orderLink?.orderName ?? null,
      /* Same rule as the old Settings delete: placed (linked) or locked orders can't be deleted. */
      locked: j.isLocked || Boolean(j.orderLink),
    })),
  };
}
