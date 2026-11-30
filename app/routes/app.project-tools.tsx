import { useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation, useSearchParams } from "react-router";

import { authenticate } from "../shopify.server";
import {
  listJobsForAdmin,
  listProjectsForAdmin,
  mergeProjects,
  moveJobsToProject,
  ProjectMoveError,
} from "../utils/projectMoveMerge.server";

/**
 * Admin → "Move & merge": move orders between projects, or merge one project into another.
 * Shopify staff only (embedded admin auth). See utils/projectMoveMerge.server.ts for what moves.
 */

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const from = url.searchParams.get("from") || "";
  const [projects, fromJobs] = await Promise.all([
    listProjectsForAdmin(session.shop),
    from ? listJobsForAdmin(session.shop, from) : Promise.resolve(null),
  ]);
  return { projects, from, fromJobs };
};

type ActionResult = { ok: true; message: string } | { ok: false; error: string };

export const action = async ({ request }: ActionFunctionArgs): Promise<ActionResult> => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  try {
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
    console.error("[project-tools]", e);
    return { ok: false, error: "Something went wrong — nothing was changed." };
  }
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_review: "Pending review",
  ready_to_order: "Ready to order",
  ordered: "Ordered",
  delivered: "Delivered",
  paid: "Paid",
};

type ProjectOption = {
  id: string;
  name: string;
  poNumber: string | null;
  companyName: string | null;
  orderCount: number;
};

function projectLabel(p: ProjectOption): string {
  const bits = [p.name];
  if (p.poNumber?.trim()) bits.push(`#${p.poNumber.trim()}`);
  if (p.companyName?.trim()) bits.push(p.companyName.trim());
  return `${bits.join(" · ")} (${p.orderCount} ${p.orderCount === 1 ? "order" : "orders"})`;
}

const fieldStyle = { display: "grid", gap: 4, maxWidth: 520 } as const;
const selectStyle = { padding: "6px 8px", minHeight: 32, width: "100%" } as const;

function ProjectSelect(props: {
  name: string;
  label: string;
  projects: ProjectOption[];
  value: string;
  onChange: (id: string) => void;
  excludeId?: string;
}) {
  return (
    <label style={fieldStyle}>
      <span style={{ fontWeight: 600 }}>{props.label}</span>
      <select
        name={props.name}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        style={selectStyle}
        required
      >
        <option value="">Choose a project…</option>
        {props.projects
          .filter((p) => p.id !== props.excludeId)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {projectLabel(p)}
            </option>
          ))}
      </select>
    </label>
  );
}

export default function ProjectToolsPage() {
  const { projects, from, fromJobs } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [, setSearchParams] = useSearchParams();
  const busy = navigation.state !== "idle";

  /* Narrow both pickers on a long project list. */
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) =>
      [p.name, p.poNumber ?? "", p.companyName ?? ""].join(" ").toLowerCase().includes(q),
    );
  }, [projects, filter]);
  /* Keep the current selections visible even when the filter would hide them. */
  const withSelected = (ids: string[]) => {
    const extra = projects.filter((p) => ids.includes(p.id) && !shown.some((s) => s.id === p.id));
    return [...extra, ...shown];
  };

  const [moveTo, setMoveTo] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [mergeFrom, setMergeFrom] = useState("");
  const [mergeInto, setMergeInto] = useState("");

  /* After a successful move or merge the lists are reloaded; drop selections that no longer
     point anywhere (moved orders, a deleted project). */
  useEffect(() => {
    if (!result?.ok) return;
    setPicked([]);
    setMoveTo("");
    setMergeFrom("");
    setMergeInto("");
    if (from && !projects.some((p) => p.id === from)) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("from");
        return next;
      });
    }
    // Run once per action result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const fromProject = projects.find((p) => p.id === from);
  const mergeFromProject = projects.find((p) => p.id === mergeFrom);
  const mergeIntoProject = projects.find((p) => p.id === mergeInto);

  const chooseFrom = (id: string) => {
    setPicked([]);
    setMoveTo("");
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id) next.set("from", id);
      else next.delete("from");
      return next;
    });
  };

  return (
    <s-page heading="Move & merge projects">
      {result ? (
        <s-banner tone={result.ok ? "success" : "critical"}>
          {result.ok ? result.message : result.error}
        </s-banner>
      ) : null}

      <s-section heading="Find projects">
        <label style={fieldStyle}>
          <span>Filter the project lists below by name, # or company</span>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="e.g. Kanata or 4471"
            style={selectStyle}
          />
        </label>
      </s-section>

      <s-section heading="Move orders to another project">
        <s-paragraph>
          Any order can move, whatever its status. It keeps its order number, lines, Shopify order,
          delivery phases, approvals and history. Orders that use their project&apos;s delivery
          address keep the old address.
        </s-paragraph>
        <s-stack direction="block" gap="base">
          <ProjectSelect
            name="from"
            label="Move from"
            projects={withSelected([from])}
            value={from}
            onChange={chooseFrom}
          />

          {from && fromJobs === null ? (
            <s-banner tone="warning">That project no longer exists.</s-banner>
          ) : null}

          {from && fromJobs && fromJobs.length === 0 ? (
            <s-paragraph>“{fromProject?.name}” has no orders.</s-paragraph>
          ) : null}

          {from && fromJobs && fromJobs.length > 0 ? (
            <Form
              method="post"
              onSubmit={(e) => {
                const to = projects.find((p) => p.id === moveTo);
                if (
                  !window.confirm(
                    `Move ${picked.length} ${picked.length === 1 ? "order" : "orders"} from “${fromProject?.name}” to “${to?.name}”?`,
                  )
                ) {
                  e.preventDefault();
                }
              }}
            >
              <input type="hidden" name="intent" value="move-orders" />
              <input type="hidden" name="fromProjectId" value={from} />
              <s-stack direction="block" gap="base">
                <fieldset style={{ border: "1px solid rgba(0,0,0,0.12)", borderRadius: 8, padding: 12 }}>
                  <legend style={{ fontWeight: 600, padding: "0 4px" }}>
                    Orders in “{fromProject?.name}”
                  </legend>
                  <label style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                    <input
                      type="checkbox"
                      checked={picked.length === fromJobs.length}
                      onChange={(e) => setPicked(e.target.checked ? fromJobs.map((j) => j.id) : [])}
                    />
                    <span>Select all ({fromJobs.length})</span>
                  </label>
                  <div style={{ display: "grid", gap: 6 }}>
                    {fromJobs.map((j) => (
                      <label key={j.id} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                        <input
                          type="checkbox"
                          name="jobId"
                          value={j.id}
                          checked={picked.includes(j.id)}
                          onChange={(e) =>
                            setPicked((cur) =>
                              e.target.checked ? [...cur, j.id] : cur.filter((id) => id !== j.id),
                            )
                          }
                        />
                        <span>
                          <strong>{j.name}</strong>
                          {j.orderNumber ? ` · #${j.orderNumber}` : ""}
                          {j.purchaseOrderNumber ? ` · PO ${j.purchaseOrderNumber}` : ""}
                          {` · ${STATUS_LABEL[j.status] ?? j.status} · ${j.lineCount} ${j.lineCount === 1 ? "line" : "lines"} · ${new Date(j.createdAt).toLocaleDateString()}`}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <ProjectSelect
                  name="toProjectId"
                  label="Move to"
                  projects={withSelected([moveTo])}
                  value={moveTo}
                  onChange={setMoveTo}
                  excludeId={from}
                />

                <div>
                  <button type="submit" disabled={busy || picked.length === 0 || !moveTo}>
                    {busy
                      ? "Working…"
                      : `Move ${picked.length || ""} ${picked.length === 1 ? "order" : "orders"}`.replace("  ", " ")}
                  </button>
                </div>
              </s-stack>
            </Form>
          ) : null}
        </s-stack>
      </s-section>

      <s-section heading="Merge two projects">
        <s-paragraph>
          Everything in the first project moves into the second: orders, comments, activity
          history and people (anyone on the first project gets access to the second). The second
          project keeps its own name, #, company and address. The first project is then{" "}
          <strong>deleted</strong>; this can&apos;t be undone.
        </s-paragraph>
        <Form
          method="post"
          onSubmit={(e) => {
            if (
              !window.confirm(
                `Merge “${mergeFromProject?.name}” into “${mergeIntoProject?.name}” and delete “${mergeFromProject?.name}”?`,
              )
            ) {
              e.preventDefault();
            }
          }}
        >
          <input type="hidden" name="intent" value="merge-projects" />
          <s-stack direction="block" gap="base">
            <ProjectSelect
              name="fromProjectId"
              label="Merge this project (it will be deleted)"
              projects={withSelected([mergeFrom])}
              value={mergeFrom}
              onChange={setMergeFrom}
              excludeId={mergeInto}
            />
            <ProjectSelect
              name="toProjectId"
              label="Into this project (it stays)"
              projects={withSelected([mergeInto])}
              value={mergeInto}
              onChange={setMergeInto}
              excludeId={mergeFrom}
            />
            {mergeFromProject && mergeIntoProject ? (
              <label style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <input type="checkbox" name="confirm" value="yes" required />
                <span>
                  Move {mergeFromProject.orderCount}{" "}
                  {mergeFromProject.orderCount === 1 ? "order" : "orders"} from “{mergeFromProject.name}”
                  into “{mergeIntoProject.name}” and delete “{mergeFromProject.name}”.
                </span>
              </label>
            ) : null}
            <div>
              <button type="submit" disabled={busy || !mergeFrom || !mergeInto}>
                {busy ? "Working…" : "Merge projects"}
              </button>
            </div>
          </s-stack>
        </Form>
      </s-section>
    </s-page>
  );
}
