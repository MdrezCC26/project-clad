import { useCallback, useEffect } from "react";
import type { OrderLifecycleStatus } from "@prisma/client";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useNavigate } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { AdminOrderCard } from "../components/AdminOrderCard";
import {
  AdminMoveOrderBox,
  AdminOrderNumberBox,
  AdminProjectTools,
  type AdminProjectDetail,
  type AdminProjectPerson,
} from "../components/AdminProjectTools";
import {
  listProjectCustomerIdsForAdmin,
  listProjectsForAdmin,
  loadProjectDetailForAdmin,
} from "../utils/projectMoveMerge.server";
import { getCustomersByIds } from "../utils/adminCustomers.server";
import { isEmailConfigured } from "../utils/email.server";
import {
  loadAdminOrderQueueJobs,
  type AdminOrderQueueJobRow,
} from "../utils/adminOrderQueue.server";
import { shopStringFilter } from "../utils/projectAccess.server";
import { formatShopDisplayDateTime } from "../utils/preferredDeliveryFormat";

/**
 * Admin Orders: one page, status tabs, a dropdown of orders (newest first) and one order on
 * screen at a time. Replaces the separate Ordered / Delivered / Started & paid pages.
 * Projects tab: pick a project to edit its details and people, email/download its CSV, move or
 * delete its orders, or merge it into another project (was "Move & merge" + Settings → Projects).
 */

const TABS = [
  { id: "ordered", label: "Ordered" },
  { id: "delivered", label: "Delivered" },
  { id: "complete", label: "Complete" },
  { id: "started", label: "Started" },
  { id: "projects", label: "Projects" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const STARTED_STATUSES: OrderLifecycleStatus[] = [
  "draft",
  "pending_review",
  "ready_to_order",
];

const STARTED_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_review: "Pending review",
  ready_to_order: "Ready to order",
  paid: "Order complete",
};

/** Started / complete orders: read-only summary (they are managed on the storefront). */
type SimpleOrderRow = {
  id: string;
  name: string;
  orderNumber: number | null;
  createdAt: string;
  paidAt: string | null;
  projectId: string;
  projectName: string;
  companyName: string | null;
  orderName: string | null;
  status: string;
};

type OptionRow = {
  id: string;
  orderNumber: number | null;
  projectName: string;
  name: string;
  createdAt: string;
  companyName: string | null;
};

function parseTab(raw: string | null): TabId {
  return TABS.some((t) => t.id === raw) ? (raw as TabId) : "ordered";
}

const byNewest = <T extends { createdAt: string }>(a: T, b: T) =>
  b.createdAt.localeCompare(a.createdAt);

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const tab = parseTab(url.searchParams.get("tab"));
  const requestedJob = url.searchParams.get("job");

  /* Every tab needs the project list: the per-order Move box, and the Projects tab. */
  const projects = await listProjectsForAdmin(session.shop);

  let project: AdminProjectDetail | null = null;
  let people: AdminProjectPerson[] = [];
  let peopleError: string | null = null;
  const searchText: Record<string, string> = {};
  if (tab === "projects") {
    /* `from` is the old Move & merge link's parameter. */
    const requested =
      url.searchParams.get("project") || url.searchParams.get("from");
    const projectId =
      projects.find((p) => p.id === requested)?.id ?? projects[0]?.id;
    const [detail, customerIdsByProject] = await Promise.all([
      projectId
        ? loadProjectDetailForAdmin(session.shop, projectId)
        : Promise.resolve(null),
      listProjectCustomerIdsForAdmin(session.shop),
    ]);
    project = detail;

    /* One customer lookup serves both the people list and searching by email. */
    let info: Awaited<ReturnType<typeof getCustomersByIds>> = {};
    try {
      info = await getCustomersByIds(session.shop, [
        ...new Set(customerIdsByProject.flatMap((r) => r.customerIds)),
      ]);
    } catch (error) {
      peopleError = `Couldn't load customer names and emails: ${
        error instanceof Error ? error.message : "lookup failed"
      }`;
    }
    for (const r of customerIdsByProject) {
      searchText[r.projectId] = r.customerIds
        .map((id) => info[id]?.email ?? "")
        .filter(Boolean)
        .join(" ");
    }
    if (detail) {
      const person = (customerId: string, role: AdminProjectPerson["role"]) => {
        const c = info[customerId];
        const name = [c?.firstName, c?.lastName].filter(Boolean).join(" ");
        return {
          customerId,
          role,
          email: c?.email ?? null,
          name: name || null,
        };
      };
      people = [
        person(detail.ownerCustomerId, "owner"),
        ...detail.members.map((m) => person(m.customerId, m.role)),
      ];
    }
  }

  let queueJobs: AdminOrderQueueJobRow[] = [];
  let simpleJobs: SimpleOrderRow[] = [];

  if (tab === "ordered" || tab === "delivered") {
    queueJobs = (await loadAdminOrderQueueJobs(session.shop, [tab])).sort(
      byNewest,
    );
  } else if (tab === "complete" || tab === "started") {
    const jobs = await prisma.job.findMany({
      where: {
        project: { shop: shopStringFilter(session.shop) },
        orderLifecycleStatus:
          tab === "complete" ? "paid" : { in: STARTED_STATUSES },
      },
      orderBy: { createdAt: "desc" },
      include: {
        project: { select: { id: true, name: true, companyName: true } },
        orderLink: { select: { orderName: true } },
      },
    });
    simpleJobs = jobs.map((job) => ({
      id: job.id,
      name: job.name,
      orderNumber: job.orderNumber ?? null,
      createdAt: job.createdAt.toISOString(),
      paidAt: job.paidAt?.toISOString() ?? null,
      projectId: job.project.id,
      projectName: job.project.name,
      companyName: job.project.companyName?.trim() || null,
      orderName: job.orderLink?.orderName ?? null,
      status: job.orderLifecycleStatus,
    }));
  }

  const options: OptionRow[] = (queueJobs.length ? queueJobs : simpleJobs).map(
    (j) => ({
      id: j.id,
      orderNumber: j.orderNumber,
      projectName: j.projectName,
      name: j.name,
      createdAt: j.createdAt,
      companyName: j.companyName,
    }),
  );
  const selectedId =
    options.find((o) => o.id === requestedJob)?.id ?? options[0]?.id ?? null;

  return {
    shop: session.shop,
    tab,
    options,
    selectedId,
    queueJob: queueJobs.find((j) => j.id === selectedId) ?? null,
    simpleJob: simpleJobs.find((j) => j.id === selectedId) ?? null,
    projects,
    project,
    people,
    peopleError,
    searchText,
    emailConfigured: tab === "projects" ? isEmailConfigured() : false,
  };
};

/** "#1141 · 87654 · 6 · 2026-04-21 · Company 123" */
function optionLabel(o: OptionRow): string {
  return [
    o.orderNumber != null ? `#${o.orderNumber}` : "No order #",
    o.projectName,
    o.name,
    o.createdAt.slice(0, 10),
    o.companyName,
  ]
    .filter(Boolean)
    .join(" · ");
}

function SimpleOrderView({ job, shop }: { job: SimpleOrderRow; shop: string }) {
  const projectUrl = `https://${shop}/apps/project-clad/project?id=${encodeURIComponent(job.projectId)}&job=${encodeURIComponent(job.id)}`;
  return (
    <s-section heading="Order">
      <s-stack direction="block" gap="small-200">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-heading>
            {job.orderNumber != null ? `#${job.orderNumber} · ` : ""}
            {job.projectName} — {job.name}
          </s-heading>
          <s-badge tone={job.status === "paid" ? "success" : "neutral"}>
            {STARTED_STATUS_LABEL[job.status] ?? job.status}
          </s-badge>
        </s-stack>
        {job.companyName ? <s-text>{job.companyName}</s-text> : null}
        <s-text color="subdued">
          Created {formatShopDisplayDateTime(job.createdAt)}
          {job.paidAt
            ? ` · Completed ${formatShopDisplayDateTime(job.paidAt)}`
            : ""}
          {job.orderName ? ` · Shopify ${job.orderName}` : ""}
        </s-text>
        <s-link href={projectUrl} target="_blank">
          Open project on the storefront
        </s-link>
      </s-stack>
    </s-section>
  );
}

export default function OrdersPage() {
  const {
    shop,
    tab,
    options,
    selectedId,
    queueJob,
    simpleJob,
    projects,
    project,
    people,
    peopleError,
    searchText,
    emailConfigured,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const chooseProject = useCallback(
    (id: string) =>
      navigate(`/app/orders?tab=projects&project=${encodeURIComponent(id)}`, {
        preventScrollReset: true,
      }),
    [navigate],
  );
  const current = queueJob ?? simpleJob;

  /* s-select is a web component: React 18 doesn't bind onChange to it, so listen directly. */
  useEffect(() => {
    const el = document.getElementById("pc-admin-order-select") as
      | (HTMLElement & { value?: string })
      | null;
    if (!el) return;
    const onChange = () => {
      if (el.value)
        navigate(`/app/orders?tab=${tab}&job=${encodeURIComponent(el.value)}`);
    };
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [navigate, tab, options.length]);

  return (
    <s-page heading="Orders">
      <s-section>
        <s-stack direction="block" gap="base">
          <s-stack direction="inline" gap="small-200">
            {TABS.map((t) => (
              <s-button
                key={t.id}
                variant={t.id === tab ? "primary" : "secondary"}
                href={`/app/orders?tab=${t.id}`}
              >
                {t.label}
              </s-button>
            ))}
          </s-stack>

          {tab === "projects" ? null : options.length === 0 ? (
            <s-paragraph>No orders here.</s-paragraph>
          ) : (
            <s-select
              id="pc-admin-order-select"
              label={`Order (${options.length}, newest first)`}
              name="job"
              value={selectedId ?? undefined}
            >
              {options.map((o) => (
                <s-option key={o.id} value={o.id}>
                  {optionLabel(o)}
                </s-option>
              ))}
            </s-select>
          )}
        </s-stack>
      </s-section>

      {queueJob ? (
        <AdminOrderCard key={queueJob.id} job={queueJob} shop={shop} />
      ) : null}
      {simpleJob ? <SimpleOrderView job={simpleJob} shop={shop} /> : null}
      {tab === "ordered" && queueJob ? (
        <AdminOrderNumberBox
          key={`number-${queueJob.id}`}
          jobId={queueJob.id}
          orderNumber={queueJob.orderNumber}
        />
      ) : null}
      {current ? (
        <AdminMoveOrderBox
          key={`move-${current.id}`}
          jobId={current.id}
          jobName={current.name}
          projectId={current.projectId}
          projectName={current.projectName}
          projects={projects}
        />
      ) : null}

      {tab === "projects" ? (
        <AdminProjectTools
          shop={shop}
          projects={projects}
          searchText={searchText}
          project={project}
          people={people}
          peopleError={peopleError}
          emailConfigured={emailConfigured}
          onChooseProject={chooseProject}
        />
      ) : null}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
