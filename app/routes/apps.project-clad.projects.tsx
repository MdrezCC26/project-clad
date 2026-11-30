import type { ActionFunctionArgs, LinksFunction, LoaderFunctionArgs } from "react-router";
import {
  Link,
  Outlet,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useLocation,
} from "react-router";
import { useMemo } from "react";
import prisma from "../db.server";
import { requireAppProxyCustomer } from "../utils/appProxy.server";
import {
  fetchCustomerTagsRest,
  getCustomersByIds,
  type CustomerInfo,
} from "../utils/adminCustomers.server";
import { deleteStorefrontProject } from "../utils/deleteStorefrontProject.server";
import {
  createEmptyStorefrontProject,
  NEW_PROJECT_LIMITS,
  parseNewProjectForm,
} from "../utils/createStorefrontProject.server";
import { getStorefrontOriginForAppProxyRedirect } from "../utils/storefrontOrigin.server";
import { projectCladGlassStylesHref } from "../utils/projectCladGlassStyles.server";
import { PROJECT_CLAD_GLASS_FONTS_HREF } from "../utils/projectCladGlassFonts";
import { projectCladScriptSrc } from "../utils/projectCladProxyScripts.server";
import {
  getViewerCompanyContext,
  getViewerTagsCached,
  hasTag,
  normalizeStorefrontCustomerId,
  viewerHasAdminTag,
} from "../utils/customerTags.server";
import {
  canAdminProjectMembers,
  customerIdsMatch,
  projectsListWhere,
  shopStringFilter,
} from "../utils/projectAccess.server";
import { GlassSteelFooter } from "../components/GlassSteelFooter";
import { GlassSteelHeader } from "../components/GlassSteelHeader";
import { getStorefrontAppNav } from "../utils/storefrontAppNav";
import type {
  OrderLifecycleStatus,
  ProjectStorefrontStatus,
} from "@prisma/client";

type ProjectListItem = {
  id: string;
  isOwner: boolean;
  /** True when this row is only visible because viewer's `company:*` tag matches the owner's. */
  viaCompany: boolean;
  /** Display name for the owner when the viewer is not the owner. */
  ownerLabel: string | null;
  name: string;
  createdAt: string;
  /**
   * Latest thing that happened on this project (ISO): an order added (any status, quotes and
   * drafts included), any timeline event, or a comment — falling back to when the project was
   * created. Drives the Recent sort so new work surfaces at the top.
   */
  lastActivityAt: string;
  poNumber: string | null;
  companyName: string | null;
  jobCount: number;
  /** Pending approval rows tied to orders/lines (jobId non-empty), not project-level. */
  pendingOrderApprovalCount: number;
  approvedBy: string[];
  approvalStatus: { requested: boolean; approved: boolean };
  storefrontStatus: ProjectStorefrontStatus;
  /** Tiles only show aggregates; line items are resolved on the project detail page. */
  jobs: {
    id: string;
    name: string;
    orderLifecycleStatus: OrderLifecycleStatus;
  }[];
};

/** YYYY.MM.DD — matches dashboard-style project tiles */
function formatProjectTileDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

function getProjectTileMetrics(project: ProjectListItem): {
  deliveredCount: number;
} {
  /* Paid comes after delivered in the lifecycle, so a paid order has been delivered too. */
  const deliveredCount = project.jobs.filter(
    (j) =>
      j.orderLifecycleStatus === "delivered" || j.orderLifecycleStatus === "paid",
  ).length;

  return { deliveredCount };
}

/**
 * Single source of truth for search: rendered into `data-pc-search` so `projects-filters.js` and
 * the server-side matcher below stay in agreement.
 */
function projectSearchHaystack(project: ProjectListItem): string {
  return [
    project.name,
    project.poNumber || "",
    project.companyName || "",
    ...project.jobs.map((job) => job.name),
  ]
    .join(" ")
    .toLowerCase();
}

/** Base path fragment for nested project-detail detection (`.../projects/:id`). */
const STOREFRONT_PROJECTS_LIST_MARKER = "/apps/project-clad/projects";

/** Matches nested detail URLs even with a storefront locale prefix (e.g. `/fr-ca/.../projects/foo`). */
function pathnameHasProjectsListDetailSegment(pathname: string): boolean {
  const marker = `${STOREFRONT_PROJECTS_LIST_MARKER}/`;
  const i = pathname.indexOf(marker);
  if (i === -1) return false;
  const rest = pathname.slice(i + marker.length).split(/[/#?]/)[0] ?? "";
  return rest.length > 0;
}

/**
 * Opens/closes the "New project" <dialog> without React: the button shows it modally, Cancel and
 * a backdrop click close it, it reopens after a server-side validation error, and the submit
 * button locks once pressed so a double-click can't post twice.
 */
const NEW_PROJECT_DIALOG_SCRIPT = `
(function () {
  var dialog = document.querySelector('[data-pc-new-project]');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  function open() {
    if (dialog.open) return;
    dialog.showModal();
    var first = dialog.querySelector('input[name="projectName"]');
    if (first) first.focus();
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-pc-new-project-open]')) { e.preventDefault(); open(); return; }
    if (t.closest('[data-pc-new-project-close]')) { e.preventDefault(); dialog.close(); return; }
    if (t === dialog) dialog.close();
  });
  var form = dialog.querySelector('form');
  if (form) {
    form.addEventListener('submit', function () {
      var btn = form.querySelector('[data-pc-new-project-submit]');
      if (btn) { btn.disabled = true; btn.textContent = 'Creating\\u2026'; }
    });
  }
  /* bfcache restore after the redirect: re-enable the button. */
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted || !form) return;
    var btn = form.querySelector('[data-pc-new-project-submit]');
    if (btn) { btn.disabled = false; btn.textContent = 'Create project'; }
  });
  if (dialog.getAttribute('data-open-on-load') === '1') open();
})();
`.trim();

/** Rows per page. Must match PAGE_SIZE in app/client-scripts/projects-filters.js. */
const PROJECTS_PAGE_SIZE = 10;

/** Sort buttons, in toolbar order. Keys are what projects-filters.js compares against. */
const PROJECT_SORT_OPTIONS = [
  { key: "recent", label: "Recent" },
  { key: "newest", label: "Newest" },
  { key: "oldest", label: "Oldest" },
  { key: "name", label: "Name" },
  { key: "orders", label: "Orders" },
] as const;

type ProjectsStatusFilter = "all" | "approval";
type ProjectsViewFilter = "all" | "mine" | "company";
type ProjectsSortKey = "recent" | "newest" | "oldest" | "name" | "orders";
type ProjectsListUiState = {
  q: string;
  status: ProjectsStatusFilter;
  view: ProjectsViewFilter;
  sort: ProjectsSortKey;
};

function projectMatchesStatusFilter(
  project: ProjectListItem,
  status: ProjectsStatusFilter,
): boolean {
  if (status === "all") return true;
  if (status === "approval") {
    const ar = project.approvalStatus;
    const projectPending = Boolean(ar?.requested && !ar?.approved);
    return projectPending || (project.pendingOrderApprovalCount ?? 0) > 0;
  }
  return true;
}

function projectMatchesViewFilter(
  project: ProjectListItem,
  view: ProjectsViewFilter,
): boolean {
  if (view === "all") return true;
  if (view === "mine") return !project.viaCompany;
  return project.viaCompany;
}

function listRankForSort(p: ProjectListItem): number {
  return p.isOwner ? 0 : p.viaCompany ? 2 : 1;
}

function lastActivityMs(p: ProjectListItem): number {
  const t = new Date(p.lastActivityAt).getTime();
  return Number.isFinite(t) ? t : 0;
}

function sortFilteredProjects(
  list: ProjectListItem[],
  sort: ProjectsSortKey,
): ProjectListItem[] {
  const out = [...list];
  if (sort === "recent") {
    out.sort((a, b) => {
      const ra = listRankForSort(a);
      const rb = listRankForSort(b);
      if (ra !== rb) return ra - rb;
      const oa = lastActivityMs(a);
      const ob = lastActivityMs(b);
      if (oa !== ob) return ob - oa;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return out;
  }
  if (sort === "newest") {
    out.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    return out;
  }
  if (sort === "oldest") {
    out.sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    return out;
  }
  if (sort === "name") {
    out.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
    return out;
  }
  if (sort === "orders") {
    out.sort((a, b) => {
      const d = b.jobCount - a.jobCount;
      if (d !== 0) return d;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    return out;
  }
  return out;
}

function projectsListQueryString(
  base: URLSearchParams,
  updates: Record<string, string | null>,
): string {
  const next = new URLSearchParams(base);
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === "") next.delete(k);
    else next.set(k, v);
  }
  return next.toString();
}

function projectListItemMatchesQuery(project: ProjectListItem, qRaw: string): boolean {
  const q = qRaw.trim().toLowerCase();
  if (!q) return true;
  const hay = projectSearchHaystack(project);
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => hay.includes(part));
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  /* Glass Steel page: loads project-clad-glass.css only — not the legacy proxy bundle and not
     the live theme's CSS (Glass Steel's Tailwind build would fall back to its light defaults
     here, because the theme's settings bridge only renders inside theme.liquid). */
  const glassStylesHref = projectCladGlassStylesHref(request);
  const proxyScriptSrcs = {
    pageNav: projectCladScriptSrc(request, "projects-page-nav.js"),
    filters: projectCladScriptSrc(request, "projects-filters.js"),
    dirtyGuard: projectCladScriptSrc(request, "pc-dirty-guard.js"),
  };
  const { shop, customerId, customerEmail } = requireAppProxyCustomer(request);
  const settings = await prisma.shopSettings.findFirst({
    where: { shop: shopStringFilter(shop) },
  });
  const viewerIsAppAdmin = await viewerHasAdminTag(
    shop,
    customerId,
    customerEmail,
    settings,
  );

  /* Single list: yours (owner or member) + company-visible coworker projects when applicable. */
  const viewerCompanyCtx = viewerIsAppAdmin
    ? { tags: [], displayNames: [], keys: [] as string[] }
    : await getViewerCompanyContext(shop, customerId);

  const projects = await prisma.project.findMany({
    where: projectsListWhere(shop, customerId, viewerIsAppAdmin, {
      scope: "company",
      viewerCompanyKeys: viewerCompanyCtx.keys,
    }),
    include: {
      members: { select: { customerId: true } },
      /* Tiles render aggregates and job names only. Pulling every line item also meant resolving
         every variant through the Storefront and Admin APIs for a list nothing displayed them on. */
      jobs: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          name: true,
          orderLifecycleStatus: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  let hideAddToCart = false;
  let navAccountInitial: string | null = null;
  try {
    const numericId = normalizeStorefrontCustomerId(customerId);
    const [customerInfo, viewerTagsFromRest] = await Promise.all([
      getCustomersByIds(shop, [numericId]),
      getViewerTagsCached(shop, numericId),
    ]);
    const viewer =
      customerInfo[numericId] ?? customerInfo[customerId];
    hideAddToCart =
      hasTag(viewerTagsFromRest, "NA") && !viewerIsAppAdmin;
    const fn = viewer?.firstName?.trim();
    navAccountInitial = fn
      ? fn.charAt(0).toUpperCase()
      : customerEmail?.trim()
        ? customerEmail.trim().charAt(0).toUpperCase()
        : null;
  } catch {
    // If customer lookup fails, show add-to-cart (no NA restriction)
  }

  const projectIds = projects.map((p) => p.id);

  /* These reads are independent of each other; running them serially added round-trips to
     every list render. */
  const [
    lastEventRows,
    lastJobRows,
    lastCommentRows,
    pendingOrderApprovalRows,
    projectLevelApprovals,
    jobLevelApprovals,
  ] = await Promise.all([
    /* "Recent" = latest activity of any kind: timeline events, orders added (a quote saved as a
       draft order counts — it often needs attention), and comments. */
    prisma.projectActivityEvent.groupBy({
      by: ["projectId"],
      where: { projectId: { in: projectIds } },
      _max: { createdAt: true },
    }),
    prisma.job.groupBy({
      by: ["projectId"],
      where: { projectId: { in: projectIds } },
      _max: { createdAt: true },
    }),
    prisma.projectComment.groupBy({
      by: ["projectId"],
      where: { projectId: { in: projectIds }, deletedAt: null },
      _max: { createdAt: true },
    }),
    prisma.approvalRequest.findMany({
      where: {
        projectId: { in: projectIds },
        approvedAt: null,
        NOT: { jobId: "" },
      },
      select: { projectId: true },
    }),
    prisma.approvalRequest.findMany({
      where: {
        projectId: { in: projectIds },
        jobId: "",
        itemId: "",
      },
    }),
    prisma.approvalRequest.findMany({
      where: {
        projectId: { in: projectIds },
        NOT: { jobId: "" },
        itemId: "",
        approvedAt: { not: null },
      },
    }),
  ]);

  const lastActivityByProjectId = new Map<string, Date>();
  for (const row of [...lastEventRows, ...lastJobRows, ...lastCommentRows]) {
    const at = row._max.createdAt;
    if (!at) continue;
    const prev = lastActivityByProjectId.get(row.projectId);
    if (!prev || at > prev) lastActivityByProjectId.set(row.projectId, at);
  }

  const pendingApprovalCountByProjectId = new Map<string, number>();
  for (const row of pendingOrderApprovalRows) {
    pendingApprovalCountByProjectId.set(
      row.projectId,
      (pendingApprovalCountByProjectId.get(row.projectId) ?? 0) + 1,
    );
  }

  const approvalByProjectId = new Map(
    projectLevelApprovals.map((a) => [
      a.projectId,
      { requested: true, approved: Boolean(a.approvedAt) },
    ]),
  );

  const approverCustomerIds = [
    ...new Set(
      jobLevelApprovals
        .map((a) => a.approvedByCustomerId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  /* Owner attribution for rows where the viewer is not the owner. */
  const ownerIds = Array.from(
    new Set(projects.map((p) => p.ownerCustomerId).filter(Boolean)),
  );
  /* Approvers and owners overlap heavily, so one batched lookup serves both label maps. */
  const approverAndOwnerIds = Array.from(
    new Set([...approverCustomerIds, ...ownerIds]),
  );
  const approverInfo =
    approverAndOwnerIds.length > 0
      ? await getCustomersByIds(shop, approverAndOwnerIds).catch(
          () => ({}) as Record<string, CustomerInfo>,
        )
      : ({} as Record<string, CustomerInfo>);
  const ownerInfo = approverInfo;
  const labelForOwner = (id: string): string | null => {
    const c = ownerInfo[id];
    if (!c) return null;
    const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
    return name || c.email || id;
  };

  const payload: ProjectListItem[] = projects.map((project) => {
    const projectJobIds = new Set(project.jobs.map((j) => j.id));
    const projectApprovals = jobLevelApprovals.filter(
      (a) => a.projectId === project.id && projectJobIds.has(a.jobId),
    );
    const approverIds = [
      ...new Set(
        projectApprovals
          .map((a) => a.approvedByCustomerId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const approvedByNames = approverIds
      .map((id) => {
        const c = approverInfo[id];
        if (!c) return null;
        const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
        return name || c.email || id;
      })
      .filter((n): n is string => Boolean(n));

    const isOwnerRow = customerIdsMatch(project.ownerCustomerId, customerId);
    const isExplicitMember =
      !isOwnerRow &&
      project.members.some((m) => customerIdsMatch(m.customerId, customerId));
    const viaCompanyRow =
      !isOwnerRow &&
      !isExplicitMember &&
      !viewerIsAppAdmin &&
      Boolean(project.visibleToCompany) &&
      project.ownerCompanyKey != null &&
      viewerCompanyCtx.keys.includes(project.ownerCompanyKey);

    return {
    id: project.id,
    isOwner: isOwnerRow,
    viaCompany: viaCompanyRow,
    ownerLabel: labelForOwner(project.ownerCustomerId),
    name: project.name,
    createdAt: project.createdAt.toISOString(),
    lastActivityAt: (() => {
      const at = lastActivityByProjectId.get(project.id);
      return (at && at > project.createdAt ? at : project.createdAt).toISOString();
    })(),
    poNumber: project.poNumber,
    companyName: project.companyName,
    storefrontStatus: project.storefrontStatus,
    jobCount: project.jobs.length,
    pendingOrderApprovalCount:
      pendingApprovalCountByProjectId.get(project.id) ?? 0,
    approvedBy: approvedByNames,
    jobs: project.jobs.map((job) => ({
      id: job.id,
      name: job.name,
      orderLifecycleStatus: job.orderLifecycleStatus,
    })),
    approvalStatus: approvalByProjectId.get(project.id) ?? {
      requested: false,
      approved: false,
    },
    };
  });

  const listRank = (p: ProjectListItem) =>
    p.isOwner ? 0 : p.viaCompany ? 2 : 1;

  payload.sort((a, b) => {
    const ra = listRank(a);
    const rb = listRank(b);
    if (ra !== rb) return ra - rb;
    const oa = lastActivityMs(a);
    const ob = lastActivityMs(b);
    if (oa !== ob) return ob - oa;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const storefrontAppNav = getStorefrontAppNav(settings);

  return {
    glassStylesHref,
    proxyScriptSrcs,
    projects: payload,
    shop,
    hideAddToCart,
    storefrontAppNav,
    navAccountInitial,
    viewerIsAppAdmin,
    newProjectLimits: NEW_PROJECT_LIMITS,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, customerId, customerEmail } = requireAppProxyCustomer(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  /* "New project" dialog: a project with no orders yet; the customer adds orders on the
     project page. Posted to this same route so the app proxy's origin check passes. */
  if (intent === "create-project") {
    const parsed = parseNewProjectForm(formData);
    if (!parsed.ok) {
      return data(
        {
          createProjectError: parsed.error,
          createProjectValues: {
            projectName: String(formData.get("projectName") || ""),
            poNumber: String(formData.get("poNumber") || ""),
            companyName: String(formData.get("companyName") || ""),
          },
        },
        { status: 400 },
      );
    }
    const { projectId } = await createEmptyStorefrontProject({
      shop,
      customerId,
      input: parsed.value,
    });
    const origin = getStorefrontOriginForAppProxyRedirect(request, shop);
    return redirect(
      `${origin}/apps/project-clad/project?id=${encodeURIComponent(projectId)}`,
    );
  }

  if (intent !== "delete-project") {
    return new Response("Unsupported action", { status: 400 });
  }

  const projectId = String(formData.get("projectId") || "");
  if (!projectId) {
    return new Response("Project not found", { status: 404 });
  }

  const viewerIsAppAdmin = await viewerHasAdminTag(
    shop,
    customerId,
    customerEmail,
  );

  const project = await prisma.project.findFirst({
    where: { id: projectId, shop: shopStringFilter(shop) },
    include: { members: true },
  });

  if (!project) {
    return new Response("Project not found", { status: 404 });
  }

  const vid = normalizeStorefrontCustomerId(customerId);
  const viewerTagsForDelete = await fetchCustomerTagsRest(shop, vid);
  const viewerHasNATag = hasTag(viewerTagsForDelete, "NA");

  const canAdminMembers = canAdminProjectMembers(
    project,
    customerId,
    viewerIsAppAdmin,
    viewerHasNATag,
  );

  if (!canAdminMembers) {
    throw new Response("Forbidden", { status: 403 });
  }

  await deleteStorefrontProject({
    shop,
    projectId,
    projectName: project.name,
  });
  return redirect(`https://${shop}/apps/project-clad/projects`);
};

export default function ProjectsPage() {
  const {
    glassStylesHref,
    proxyScriptSrcs,
    projects,
    hideAddToCart,
    storefrontAppNav,
    navAccountInitial,
    viewerIsAppAdmin,
    newProjectLimits,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  /* Set only when the "New project" form came back with an error: reopen it with what was typed. */
  const createProjectError =
    actionData && "createProjectError" in actionData ? actionData.createProjectError : null;
  const createProjectValues =
    actionData && "createProjectValues" in actionData ? actionData.createProjectValues : null;
  const { pathname } = useLocation();
  /*
   * Search, filtering and sorting for this list are owned by the vanilla controls script
   * at the bottom of this route: it shows, hides and reorders the rendered cards in place
   * and rewrites the summary counts. These are the values the server renders with, and the
   * same defaults that script initialises itself from, so the two always agree.
   *
   * Deliberately constants rather than state. As state, a keystroke would re-render the
   * card list out from under the script that had just finished mutating those same nodes.
   */
  const listUiState: ProjectsListUiState = {
    q: "",
    status: "all",
    view: "all",
    sort: "recent",
  };
  const listSearchQ = listUiState.q;
  const statusFilter = listUiState.status;
  const viewFilter = listUiState.view;
  const sortKey = listUiState.sort;

  const hasCompanyRows = useMemo(
    () => projects.some((p) => p.viaCompany),
    [projects],
  );
  /* Projects the Approval filter would show — also the badge on that button. */
  const approvalProjectCount = useMemo(
    () => projects.filter((p) => projectMatchesStatusFilter(p, "approval")).length,
    [projects],
  );
  const hasApprovalRows = approvalProjectCount > 0;

  const filteredProjects = useMemo(() => {
    let list = projects.filter((p) =>
      projectListItemMatchesQuery(p, listSearchQ),
    );
    list = list.filter((p) => projectMatchesStatusFilter(p, statusFilter));
    list = list.filter((p) => projectMatchesViewFilter(p, viewFilter));
    return sortFilteredProjects(list, sortKey);
  }, [projects, listSearchQ, statusFilter, viewFilter, sortKey]);

  const listTotals = useMemo(() => {
    let totalOrders = 0;
    let totalApprovals = 0;
    for (const p of filteredProjects) {
      totalOrders += p.jobCount;
      totalApprovals += p.pendingOrderApprovalCount ?? 0;
    }
    return {
      projectCount: filteredProjects.length,
      totalOrders,
      totalApprovals,
    };
  }, [filteredProjects]);

  const hasNonDefaultFilters =
    statusFilter !== "all" ||
    viewFilter !== "all" ||
    sortKey !== "recent";

  /** Nested legacy route `apps.project-clad.projects.$projectId` — parent must render `<Outlet />`. */
  const isNestedProjectDetail = pathnameHasProjectsListDetailSegment(pathname);

  if (isNestedProjectDetail) {
    return <Outlet />;
  }

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link rel="stylesheet" href={PROJECT_CLAD_GLASS_FONTS_HREF} />
      <link rel="stylesheet" href={glassStylesHref} />
      <main className="project-clad-page project-clad-page--projects project-clad-page--glass">
        <GlassSteelHeader
          links={storefrontAppNav.links}
          currentPath="/apps/project-clad/projects"
          cartUrl={storefrontAppNav.cartUrl}
          searchUrl={storefrontAppNav.searchUrl}
          accountUrl={storefrontAppNav.accountUrl}
          accountInitial={navAccountInitial}
        />
        <div className="page-width project-clad-container project-clad-container--full-width">
          {/* Heading row + one toolbar (mockups F/G, Nov 2026). projects-filters.js drives
              everything in here: it finds the toolbar by `.project-clad-projects-controls-grid`,
              the counts by `.project-clad-projects-summary` / `data-pc-summary-value`, and the
              controls by their `data-pc-*` attributes. */}
          <div className="pc-ptop">
            <div className="pc-ptop__head">
              <h1 className="pc-ptop__title">Projects</h1>
              {projects.length > 0 ? (
                <p className="project-clad-projects-summary pc-ptop__stats" aria-live="polite">
                  <span className="pc-ptop__stat">
                    <b data-pc-summary-value="projects">{listTotals.projectCount}</b> projects
                  </span>
                  <span className="pc-ptop__stat">
                    <b data-pc-summary-value="orders">{listTotals.totalOrders}</b> orders
                  </span>
                  <span
                    className={`pc-ptop__stat pc-ptop__stat--approvals project-clad-projects-summary__stat--approvals${
                      listTotals.totalApprovals === 0
                        ? " project-clad-projects-summary__stat--dim"
                        : ""
                    }`}
                  >
                    <b data-pc-summary-value="approvals">{listTotals.totalApprovals}</b> pending
                    approvals
                  </span>
                </p>
              ) : null}
              <button
                type="button"
                className="pc-ptop__new"
                aria-haspopup="dialog"
                aria-controls="pc-new-project"
                data-pc-new-project-open
                data-projectclad-no-transition
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
                <span className="pc-ptop__new-label">New project</span>
                <span className="pc-ptop__new-label--short" aria-hidden="true">New</span>
              </button>
            </div>

            {/* Works without React: a plain POST to this route (intent=create-project), opened
                by the small script at the bottom of the page. Errors come back as action data
                and re-render the dialog open with the values that were typed. */}
            <dialog
              id="pc-new-project"
              className="pc-newp"
              aria-labelledby="pc-new-project-title"
              data-pc-new-project
              data-open-on-load={createProjectError ? "1" : undefined}
            >
              <form method="post" className="pc-newp__form">
                <input type="hidden" name="intent" value="create-project" />
                <div className="pc-newp__head">
                  <h2 id="pc-new-project-title" className="pc-newp__title">
                    New project
                  </h2>
                  <p className="pc-newp__sub">
                    Start an empty project, then add orders to it from the project page.
                  </p>
                </div>
                {createProjectError ? (
                  <p className="pc-newp__error" role="alert">
                    {createProjectError}
                  </p>
                ) : null}
                <label className="pc-newp__field">
                  <span className="pc-newp__label">Project name</span>
                  <input
                    name="projectName"
                    type="text"
                    required
                    maxLength={newProjectLimits.name}
                    autoComplete="off"
                    className="pc-newp__input"
                    defaultValue={createProjectValues?.projectName ?? ""}
                    data-pc-no-dirty
                  />
                </label>
                <div className="pc-newp__row">
                  <label className="pc-newp__field">
                    <span className="pc-newp__label">
                      Project # <span className="pc-newp__optional">optional</span>
                    </span>
                    <input
                      name="poNumber"
                      type="text"
                      maxLength={newProjectLimits.poNumber}
                      autoComplete="off"
                      className="pc-newp__input"
                      defaultValue={createProjectValues?.poNumber ?? ""}
                      data-pc-no-dirty
                    />
                  </label>
                  <label className="pc-newp__field">
                    <span className="pc-newp__label">
                      Company <span className="pc-newp__optional">optional</span>
                    </span>
                    <input
                      name="companyName"
                      type="text"
                      maxLength={newProjectLimits.companyName}
                      autoComplete="organization"
                      className="pc-newp__input"
                      defaultValue={createProjectValues?.companyName ?? ""}
                      data-pc-no-dirty
                    />
                  </label>
                </div>
                <div className="pc-newp__actions">
                  <button type="button" className="pc-newp__cancel" data-pc-new-project-close>
                    Cancel
                  </button>
                  <button type="submit" className="pc-newp__submit" data-pc-new-project-submit>
                    Create project
                  </button>
                </div>
              </form>
            </dialog>

            {projects.length > 0 ? (
              <div
                className="project-clad-projects-controls-grid pc-ptop__bar"
                role="region"
                aria-label="Search, filter, and sort projects"
              >
                <div className="pc-ptop__search-row">
                  <label className="pc-ptop__search">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
                      <path d="M21 21l-4.3-4.3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    <span className="project-clad-sr-only">Search projects</span>
                    <input
                      id="project-clad-projects-search"
                      type="search"
                      className="pc-ptop__search-input"
                      placeholder="Search projects"
                      /* Uncontrolled: the controls script reads this input on every
                         keystroke and filters the rows itself. */
                      defaultValue={listSearchQ}
                      autoComplete="off"
                      data-pc-search
                      /* Filtering the list in place is not work to lose — this must
                         never arm the unsaved-changes guard. */
                      data-pc-no-dirty
                    />
                  </label>
                  {/* Narrow screens: sort collapses into one button with a menu. Its options are
                      the same data-pc-sort buttons as the desktop group. */}
                  <details className="pc-ptop__sort-menu" data-pc-sort-menu>
                    <summary className="pc-ptop__sort-btn">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span className="project-clad-sr-only">Sort: </span>
                      <span data-pc-sort-current>Recent</span>
                    </summary>
                    <div className="pc-ptop__sort-pop" role="group" aria-label="Sort projects">
                      {PROJECT_SORT_OPTIONS.map((o) => (
                        <button
                          key={o.key}
                          type="button"
                          data-pc-sort={o.key}
                          className={`pc-ptop__menu-item${sortKey === o.key ? " is-active" : ""}`}
                          data-projectclad-no-transition
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </details>
                </div>

                {hasApprovalRows ? (
                  <div className="pc-ptop__seg pc-ptop__seg--pills" role="group" aria-label="Filter projects">
                    <button
                      type="button"
                      data-pc-status="all"
                      className={`pc-ptop__seg-btn${statusFilter === "all" ? " is-active" : ""}`}
                      data-projectclad-no-transition
                    >
                      All
                    </button>
                    <button
                      type="button"
                      data-pc-status="approval"
                      className={`pc-ptop__seg-btn${statusFilter === "approval" ? " is-active" : ""}`}
                      data-projectclad-no-transition
                    >
                      Approval
                      <span className="pc-ptop__badge" aria-label={`${approvalProjectCount} projects`}>
                        {approvalProjectCount}
                      </span>
                    </button>
                  </div>
                ) : null}

                {hasCompanyRows ? (
                  <div
                    className="pc-ptop__seg pc-ptop__seg--pills"
                    role="group"
                    aria-label="Filter by how you access the project"
                  >
                    {(
                      [
                        ["all", "All"],
                        ["mine", "Mine"],
                        ["company", "Company"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        data-pc-view={key}
                        className={`pc-ptop__seg-btn${viewFilter === key ? " is-active" : ""}`}
                        title={
                          key === "company"
                            ? "Projects visible because of your company tag (read-only browsing)"
                            : undefined
                        }
                        data-projectclad-no-transition
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : null}

                <span className="pc-ptop__divider" aria-hidden="true" />

                <div className="pc-ptop__seg pc-ptop__seg--sort" role="group" aria-label="Sort project list">
                  <span className="pc-ptop__seg-label" aria-hidden="true">
                    Sort
                  </span>
                  {PROJECT_SORT_OPTIONS.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      data-pc-sort={o.key}
                      className={`pc-ptop__seg-btn${sortKey === o.key ? " is-active" : ""}`}
                      data-projectclad-no-transition
                    >
                      {o.label}
                    </button>
                  ))}
                </div>

                {/* Always in the DOM so the controls script can reveal it once a filter is
                    active; the script clears the inline display to show it. */}
                <button
                  type="button"
                  className="pc-ptop__reset"
                  data-pc-reset
                  data-projectclad-no-transition
                  style={listSearchQ || hasNonDefaultFilters ? undefined : { display: "none" }}
                >
                  Reset
                </button>
              </div>
            ) : null}
          </div>
          {projects.length === 0 ? (
            <section className="project-clad-card">
              <p className="project-clad-muted">
                You have not saved any projects yet.
              </p>
            </section>
          ) : filteredProjects.length === 0 ? (
            <section className="project-clad-card">
              <p className="project-clad-muted">
                {listSearchQ ? (
                  <>
                    No projects match &ldquo;{listSearchQ}&rdquo;
                    {hasNonDefaultFilters ? " with the current filters" : ""}.
                  </>
                ) : (
                  <>No projects match the current filters.</>
                )}{" "}
                <button
                  type="button"
                  className="project-clad-hidden-link"
                  style={{ textDecoration: "underline" }}
                  data-pc-reset
                  data-projectclad-no-transition
                >
                  Reset search and filters
                </button>
                .
              </p>
            </section>
          ) : (
            <section className="pc-plist" role="table" aria-label="Projects">
              <div className="pc-plist__head" role="rowgroup">
                <div className="pc-plist__row pc-plist__row--head" role="row">
                  <span className="pc-plist__th" role="columnheader">Project</span>
                  <span className="pc-plist__th" role="columnheader">Company</span>
                  <span className="pc-plist__th" role="columnheader">Owner</span>
                  <span className="pc-plist__th" role="columnheader">Delivery</span>
                  <span className="pc-plist__th" role="columnheader">Approvals</span>
                  <span className="pc-plist__th" role="columnheader">Created</span>
                  <span className="pc-plist__th" role="columnheader">
                    <span className="project-clad-sr-only">Open</span>
                  </span>
                </div>
              </div>
              {/* `.project-clad-grid` is the container projects-filters.js sorts and hides rows in. */}
              <div className="project-clad-grid pc-plist__body" role="rowgroup">
                {filteredProjects.map((project, rowIndex) => {
                  const m = getProjectTileMetrics(project);
                  const ownsTile = project.isOwner || viewerIsAppAdmin;
                  const approval = project.approvalStatus ?? {
                    requested: false,
                    approved: false,
                  };
                  const confirming = approval.requested && !approval.approved;
                  const pending = project.pendingOrderApprovalCount ?? 0;
                  const po = (project.poNumber ?? "").trim();
                  const deliveredPct =
                    project.jobCount > 0
                      ? Math.round((m.deliveredCount / project.jobCount) * 100)
                      : 0;
                  return (
                    <div
                      key={project.id}
                      role="row"
                      className={`pc-plist__row${ownsTile ? "" : " pc-plist__row--shared"}${
                        confirming ? " pc-plist__row--confirming" : ""
                      }`}
                      /* Page 1 only on first paint, so the full list doesn't flash before
                         projects-filters.js takes over paging. */
                      style={rowIndex >= PROJECTS_PAGE_SIZE ? { display: "none" } : undefined}
                      data-pc-project-card="1"
                      data-pc-owner={ownsTile ? "1" : "0"}
                      data-pc-via-company={project.viaCompany ? "1" : "0"}
                      data-pc-pending-approvals={String(pending)}
                      data-pc-project-approval-pending={confirming ? "1" : "0"}
                      data-pc-created-at={String(new Date(project.createdAt).getTime())}
                      data-pc-last-activity-at={String(new Date(project.lastActivityAt).getTime())}
                      data-pc-name={project.name.toLowerCase()}
                      data-pc-search={projectSearchHaystack(project)}
                      data-pc-orders={String(project.jobCount)}
                    >
                      <div className="pc-plist__cell pc-plist__cell--project" role="cell">
                        {/* The name link stretches over the whole row (see CSS), so a click
                            anywhere opens the project; projects-page-nav.js keys off this class. */}
                        <a
                          href={`/apps/project-clad/project?id=${encodeURIComponent(project.id)}`}
                          className="project-clad-card-link pc-plist__name"
                        >
                          {project.name}
                        </a>
                        <span className="pc-plist__po">{po ? `#${po}` : "—"}</span>
                      </div>
                      <div className="pc-plist__cell pc-plist__cell--company" role="cell">
                        <span className="pc-plist__label" aria-hidden="true">Company</span>
                        <span className="pc-plist__text">{project.companyName || "—"}</span>
                      </div>
                      <div className="pc-plist__cell pc-plist__cell--owner" role="cell">
                        <span className="pc-plist__label" aria-hidden="true">Owner</span>
                        <span className="pc-plist__text">{project.ownerLabel || "—"}</span>
                      </div>
                      <div className="pc-plist__cell pc-plist__cell--delivery" role="cell">
                        <span
                          className="pc-plist__bar"
                          role="img"
                          aria-label={`${m.deliveredCount} of ${project.jobCount} orders delivered`}
                        >
                          <span
                            className="pc-plist__bar-fill"
                            style={{ width: `${deliveredPct}%` }}
                          />
                        </span>
                        <span className="pc-plist__count" aria-hidden="true">
                          {m.deliveredCount}/{project.jobCount}
                        </span>
                      </div>
                      <div className="pc-plist__cell pc-plist__cell--approvals" role="cell">
                        {pending > 0 ? (
                          <span className="pc-plist__pending">{pending} pending</span>
                        ) : !confirming ? (
                          <span className="pc-plist__none">None</span>
                        ) : null}
                        {confirming && hideAddToCart ? (
                          <form
                            method="get"
                            action="/apps/project-clad/api/project-actions"
                            className="pc-plist__approval-form"
                            data-projectclad-submit-approval
                            data-project-id={project.id}
                            data-intent="cancel-approval-request"
                          >
                            <input type="hidden" name="intent" value="cancel-approval-request" />
                            <input type="hidden" name="projectId" value={project.id} />
                            <button
                              type="submit"
                              className="pc-plist__chip pc-plist__chip--confirming"
                              title="Cancel the approval request"
                            >
                              Confirming
                            </button>
                            <span
                              className="pc-plist__msg"
                              data-projectclad-approval-message
                            />
                          </form>
                        ) : confirming ? (
                          <span className="pc-plist__chip pc-plist__chip--confirming">
                            Confirming
                          </span>
                        ) : hideAddToCart && approval.approved ? (
                          <span className="pc-plist__chip">Approved</span>
                        ) : null}
                      </div>
                      <div className="pc-plist__cell pc-plist__cell--created" role="cell">
                        <time dateTime={project.createdAt} className="pc-plist__date">
                          {formatProjectTileDate(project.createdAt)}
                        </time>
                      </div>
                      <div className="pc-plist__cell pc-plist__cell--go" role="cell" aria-hidden="true">
                        <span className="pc-plist__go">
                          <svg viewBox="0 0 20 20" fill="none" width="18" height="18">
                            <path
                              d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {/* Paging is client-side: every row is already in the DOM, so page changes are instant
              and search/sort keep working across the whole list. `projects-filters.js` fills
              this in (status + page buttons) and unhides it when there is more than one page. */}
          <nav className="pc-pager" aria-label="Project list pages" data-pc-pager hidden />
          <noscript>
            {/* Without the script only the first page could be reached; say so. */}
            {filteredProjects.length > PROJECTS_PAGE_SIZE ? (
              <p className="project-clad-muted pc-pager__noscript">
                Showing the first {PROJECTS_PAGE_SIZE} of {filteredProjects.length} projects.
                Turn on JavaScript to see the rest.
              </p>
            ) : null}
          </noscript>
        </div>
        <GlassSteelFooter />
      </main>
      <script dangerouslySetInnerHTML={{ __html: NEW_PROJECT_DIALOG_SCRIPT }} />
      <script src={proxyScriptSrcs.pageNav} />
      <script src={proxyScriptSrcs.filters} />
      {/*
        Unsaved-work guard — same script as the project detail page. Little on this page is
        typed into, but it supplies `pcReload`/`pcConfirmLeave` to the two scripts above so
        the card-link navigation and the post-approval reload behave the same everywhere,
        and `pcDataChangedSince`, which tells the `pageshow` handler whether a restored
        page is stale enough to be worth reloading.
        Loaded last so its submit listener runs after the per-form ajax handlers.
      */}
      <script src={proxyScriptSrcs.dirtyGuard} />
    </>
  );
}

/* Stylesheets are rendered in the component (absolute app-origin URLs), not via `links`. */
export const links: LinksFunction = () => [];
