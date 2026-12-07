import { useEffect, useMemo, useState } from "react";
import { useFetcher } from "react-router";
import { ToolScope } from "./AdminToolStyles";

/**
 * Admin Orders → Projects tab (pick one project; details, people, orders, move, merge, CSV) and
 * the per-order "Move to another project" box. Everything posts to the /app/project-tools action.
 */

export type AdminProjectOption = {
  id: string;
  name: string;
  poNumber: string | null;
  companyName: string | null;
  orderCount: number;
};

export type AdminProjectDetail = {
  id: string;
  name: string;
  poNumber: string | null;
  companyName: string | null;
  createdAt: string;
  jobs: Array<{
    id: string;
    name: string;
    orderNumber: number | null;
    purchaseOrderNumber: string | null;
    status: string;
    createdAt: string;
    lineCount: number;
    shopifyOrderName: string | null;
    locked: boolean;
  }>;
};

export type AdminProjectPerson = {
  customerId: string;
  role: "owner" | "edit" | "view";
  email: string | null;
  name: string | null;
};

type ActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

const ACTION = "/app/project-tools";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_review: "Pending review",
  ready_to_order: "Ready to order",
  ordered: "Ordered",
  delivered: "Delivered",
  paid: "Order complete",
};

/** Which Orders tab shows an order with this status. */
function tabForStatus(status: string): string {
  if (status === "ordered" || status === "delivered") return status;
  if (status === "paid") return "complete";
  return "started";
}

export function projectLabel(p: AdminProjectOption): string {
  const bits = [p.name];
  if (p.poNumber?.trim()) bits.push(`#${p.poNumber.trim()}`);
  if (p.companyName?.trim()) bits.push(p.companyName.trim());
  return `${bits.join(" · ")} (${p.orderCount} ${p.orderCount === 1 ? "order" : "orders"})`;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

function ProjectSelect(props: {
  name?: string;
  label: string;
  projects: AdminProjectOption[];
  value: string;
  onChange: (id: string) => void;
  excludeId?: string;
  placeholder?: string;
}) {
  return (
    <label className="pc-at-field">
      <span>{props.label}</span>
      <select
        name={props.name}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="pc-at-input"
      >
        <option value="">{props.placeholder ?? "Choose a project…"}</option>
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

function ResultBanner({ data }: { data: ActionResult | undefined }) {
  if (!data) return null;
  return (
    <s-banner tone={data.ok ? "success" : "critical"}>
      {data.ok ? data.message : data.error}
    </s-banner>
  );
}

/** One order: move it to another project (any status). */
export function AdminMoveOrderBox({
  jobId,
  jobName,
  projectId,
  projectName,
  projects,
}: {
  jobId: string;
  jobName: string;
  projectId: string;
  projectName: string;
  projects: AdminProjectOption[];
}) {
  const fetcher = useFetcher<ActionResult>();
  const [moveTo, setMoveTo] = useState("");
  const busy = fetcher.state !== "idle";
  const target = projects.find((p) => p.id === moveTo);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setMoveTo("");
  }, [fetcher.state, fetcher.data]);

  return (
    <ToolScope>
      <s-section heading="Move to another project">
        <s-stack direction="block" gap="base">
          <ResultBanner data={fetcher.data} />
          <s-paragraph>
            The order keeps its order number, lines, Shopify order, deliveries
            and history. If it uses its project&apos;s delivery address, it
            keeps the old address.
          </s-paragraph>
          <fetcher.Form
            method="post"
            action={ACTION}
            onSubmit={(e) => {
              if (
                !window.confirm(
                  `Move “${jobName}” from “${projectName}” to “${target?.name}”?`,
                )
              ) {
                e.preventDefault();
              }
            }}
          >
            <input type="hidden" name="intent" value="move-orders" />
            <input type="hidden" name="fromProjectId" value={projectId} />
            <input type="hidden" name="jobId" value={jobId} />
            <div className="pc-at-row">
              <ProjectSelect
                name="toProjectId"
                label="Move to"
                projects={projects}
                value={moveTo}
                onChange={setMoveTo}
                excludeId={projectId}
              />
              <button
                className="pc-at-primary"
                type="submit"
                disabled={busy || !moveTo}
              >
                {busy ? "Moving…" : "Move order"}
              </button>
            </div>
          </fetcher.Form>
        </s-stack>
      </s-section>
    </ToolScope>
  );
}

/** One order: assign the next order number, or correct it by hand (rarely needed). */
export function AdminOrderNumberBox({
  jobId,
  orderNumber,
}: {
  jobId: string;
  orderNumber: number | null;
}) {
  const assignFetcher = useFetcher<ActionResult>();
  const setFetcher = useFetcher<ActionResult>();
  const busy = assignFetcher.state !== "idle" || setFetcher.state !== "idle";

  return (
    <ToolScope>
      <s-section heading="Order number">
        <s-stack direction="block" gap="base">
          <ResultBanner data={assignFetcher.data} />
          <ResultBanner data={setFetcher.data} />
          <s-paragraph>
            Current number:{" "}
            <strong>
              {orderNumber != null ? `#${orderNumber}` : "none assigned"}
            </strong>
            .
            {orderNumber == null
              ? " Use Assign next number to give it the next number in sequence."
              : " Only change it to correct a mistake; it must be unique and at least 1100."}
          </s-paragraph>
          <div className="pc-at-row">
            {orderNumber == null ? (
              <button
                type="button"
                className="pc-at-primary"
                disabled={busy}
                onClick={() =>
                  assignFetcher.submit(
                    { intent: "assign-order-number", jobId },
                    { method: "post", action: ACTION },
                  )
                }
              >
                {assignFetcher.state !== "idle"
                  ? "Assigning…"
                  : "Assign next number"}
              </button>
            ) : null}
            <setFetcher.Form
              method="post"
              action={ACTION}
              className="pc-at-row"
              onSubmit={(e) => {
                const n = new FormData(e.currentTarget).get("orderNumber");
                if (
                  orderNumber != null &&
                  !window.confirm(
                    `Change this order's number from #${orderNumber} to #${n}?`,
                  )
                ) {
                  e.preventDefault();
                }
              }}
            >
              <input type="hidden" name="intent" value="set-order-number" />
              <input type="hidden" name="jobId" value={jobId} />
              <label className="pc-at-field" style={{ flex: "0 0 180px" }}>
                <span>Set number (1100 or more)</span>
                <input
                  className="pc-at-input"
                  name="orderNumber"
                  type="number"
                  min={1100}
                  step={1}
                  required
                  placeholder="e.g. 1150"
                />
              </label>
              <button type="submit" disabled={busy}>
                {setFetcher.state !== "idle" ? "Saving…" : "Save number"}
              </button>
            </setFetcher.Form>
          </div>
        </s-stack>
      </s-section>
    </ToolScope>
  );
}

/* ---------------------------------------------------------------- Projects tab */

function DetailsSection({
  project,
  shop,
  emailConfigured,
}: {
  project: AdminProjectDetail;
  shop: string;
  emailConfigured: boolean;
}) {
  const saveFetcher = useFetcher<ActionResult>();
  const emailFetcher = useFetcher<ActionResult>();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const downloadCsv = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const res = await fetch(
        `/app/export-projects?shop=${encodeURIComponent(shop)}&projectId=${encodeURIComponent(project.id)}`,
      );
      if (!res.ok) throw new Error("Couldn't download the CSV.");
      const url = window.URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `${project.name.replace(/[^\w\- ]+/g, "").trim() || "project"}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setDownloadError(
        e instanceof Error ? e.message : "Couldn't download the CSV.",
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <s-section heading="Project details">
      <s-stack direction="block" gap="base">
        <ResultBanner data={saveFetcher.data} />
        <saveFetcher.Form method="post" action={ACTION}>
          <input type="hidden" name="intent" value="update-project" />
          <input type="hidden" name="projectId" value={project.id} />
          <div className="pc-at-row">
            <label className="pc-at-field" style={{ flex: "2 1 220px" }}>
              <span>Project name</span>
              <input
                name="name"
                defaultValue={project.name}
                required
                className="pc-at-input"
              />
            </label>
            <label className="pc-at-field" style={{ flex: "1 1 120px" }}>
              <span>PO number</span>
              <input
                name="poNumber"
                defaultValue={project.poNumber ?? ""}
                className="pc-at-input"
              />
            </label>
            <label className="pc-at-field" style={{ flex: "2 1 200px" }}>
              <span>Company name</span>
              <input
                name="companyName"
                defaultValue={project.companyName ?? ""}
                className="pc-at-input"
              />
            </label>
            <button
              className="pc-at-primary"
              type="submit"
              disabled={saveFetcher.state !== "idle"}
            >
              {saveFetcher.state !== "idle" ? "Saving…" : "Save"}
            </button>
          </div>
        </saveFetcher.Form>

        <s-divider />

        <s-heading>Project CSV</s-heading>
        <ResultBanner data={emailFetcher.data} />
        {downloadError ? (
          <s-banner tone="critical">{downloadError}</s-banner>
        ) : null}
        <div className="pc-at-row">
          <button type="button" onClick={downloadCsv} disabled={downloading}>
            {downloading ? "Downloading…" : "Download CSV"}
          </button>
          <emailFetcher.Form
            method="post"
            action={ACTION}
            className="pc-at-row"
            style={{ flex: "1 1 420px" }}
          >
            <input type="hidden" name="intent" value="email-csv" />
            <input type="hidden" name="projectId" value={project.id} />
            <label className="pc-at-field">
              <span>Email CSV to</span>
              <input
                name="toEmail"
                type="email"
                required
                placeholder="email@example.com"
                disabled={!emailConfigured}
                className="pc-at-input"
              />
            </label>
            <button
              className="pc-at-primary"
              type="submit"
              disabled={!emailConfigured || emailFetcher.state !== "idle"}
            >
              {emailFetcher.state !== "idle" ? "Sending…" : "Email CSV"}
            </button>
          </emailFetcher.Form>
        </div>
        {!emailConfigured ? (
          <s-text color="subdued">
            Email CSV needs SMTP_USER, SMTP_PASSWORD and SMTP_HOST set on the
            server.
          </s-text>
        ) : null}
      </s-stack>
    </s-section>
  );
}

function PeopleSection({
  projectId,
  people,
  peopleError,
}: {
  projectId: string;
  people: AdminProjectPerson[];
  peopleError: string | null;
}) {
  const removeFetcher = useFetcher<ActionResult>();
  const addFetcher = useFetcher<ActionResult>();
  /* Clear the add form after a successful add by remounting it. */
  const addFormKey =
    addFetcher.state === "idle" && addFetcher.data?.ok
      ? addFetcher.data.message
      : "";

  const roleLabel = (r: AdminProjectPerson["role"]) =>
    r === "owner" ? "Owner" : r === "edit" ? "Can edit" : "View only";

  return (
    <s-section heading="People">
      <s-stack direction="block" gap="base">
        <ResultBanner data={removeFetcher.data} />
        <ResultBanner data={addFetcher.data} />
        {peopleError ? <s-banner tone="warning">{peopleError}</s-banner> : null}
        <div className="pc-at-list">
          {people.map((p) => (
            <div key={p.customerId}>
              <span className="pc-at-grow">
                <strong>
                  {p.name || p.email || `Customer ${p.customerId}`}
                </strong>
                {p.name && p.email ? ` · ${p.email}` : ""}
              </span>
              <s-badge tone={p.role === "owner" ? "info" : "neutral"}>
                {roleLabel(p.role)}
              </s-badge>
              {p.role !== "owner" ? (
                <>
                  <button
                    type="button"
                    className="pc-at-small"
                    disabled={removeFetcher.state !== "idle"}
                    onClick={() => {
                      const who = p.name || p.email || "this person";
                      if (
                        !window.confirm(
                          `Make ${who} the owner of this project? The current owner stays on the project and can still edit.`,
                        )
                      ) {
                        return;
                      }
                      removeFetcher.submit(
                        {
                          intent: "make-owner",
                          projectId,
                          memberCustomerId: p.customerId,
                          memberLabel: who,
                        },
                        { method: "post", action: ACTION },
                      );
                    }}
                  >
                    Make owner
                  </button>

                  <button
                    type="button"
                    className="pc-at-danger pc-at-small"
                    disabled={removeFetcher.state !== "idle"}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Remove ${p.email || p.name || "this person"} from the project?`,
                        )
                      ) {
                        return;
                      }
                      removeFetcher.submit(
                        {
                          intent: "remove-member",
                          projectId,
                          memberCustomerId: p.customerId,
                        },
                        { method: "post", action: ACTION },
                      );
                    }}
                  >
                    Remove
                  </button>
                </>
              ) : null}
            </div>
          ))}
        </div>

        <addFetcher.Form method="post" action={ACTION} key={addFormKey}>
          <input type="hidden" name="intent" value="add-member" />
          <input type="hidden" name="projectId" value={projectId} />
          <div className="pc-at-row">
            <label className="pc-at-field">
              <span>Add a person (customer email)</span>
              <input
                name="email"
                type="email"
                required
                placeholder="email@example.com"
                className="pc-at-input"
              />
            </label>
            <label className="pc-at-field" style={{ flex: "0 0 150px" }}>
              <span>Access</span>
              <select name="role" defaultValue="edit" className="pc-at-input">
                <option value="edit">Can edit</option>
                <option value="view">View only</option>
              </select>
            </label>
            <button
              className="pc-at-primary"
              type="submit"
              disabled={addFetcher.state !== "idle"}
            >
              {addFetcher.state !== "idle" ? "Adding…" : "Add"}
            </button>
          </div>
        </addFetcher.Form>
      </s-stack>
    </s-section>
  );
}

function OrdersSection({
  project,
  projects,
}: {
  project: AdminProjectDetail;
  projects: AdminProjectOption[];
}) {
  const moveFetcher = useFetcher<ActionResult>();
  const deleteFetcher = useFetcher<ActionResult>();
  const [picked, setPicked] = useState<string[]>([]);
  const [moveTo, setMoveTo] = useState("");
  const jobs = project.jobs;
  const busy = moveFetcher.state !== "idle" || deleteFetcher.state !== "idle";

  useEffect(() => {
    if (moveFetcher.state === "idle" && moveFetcher.data?.ok) {
      setPicked([]);
      setMoveTo("");
    }
  }, [moveFetcher.state, moveFetcher.data]);

  /* Drop ticks for orders that are gone (deleted or moved). */
  useEffect(() => {
    setPicked((cur) => cur.filter((id) => jobs.some((j) => j.id === id)));
  }, [jobs]);

  const target = projects.find((p) => p.id === moveTo);

  return (
    <s-section heading={`Orders (${jobs.length})`}>
      <s-stack direction="block" gap="base">
        <ResultBanner data={moveFetcher.data} />
        <ResultBanner data={deleteFetcher.data} />
        {jobs.length === 0 ? (
          <s-paragraph>This project has no orders.</s-paragraph>
        ) : (
          <moveFetcher.Form
            method="post"
            action={ACTION}
            onSubmit={(e) => {
              if (
                !window.confirm(
                  `Move ${plural(picked.length, "order")} from “${project.name}” to “${target?.name}”?`,
                )
              ) {
                e.preventDefault();
              }
            }}
          >
            <input type="hidden" name="intent" value="move-orders" />
            <input type="hidden" name="fromProjectId" value={project.id} />
            <s-stack direction="block" gap="base">
              <label className="pc-at-check">
                <input
                  type="checkbox"
                  checked={picked.length === jobs.length}
                  onChange={(e) =>
                    setPicked(e.target.checked ? jobs.map((j) => j.id) : [])
                  }
                />
                <span>Select all</span>
              </label>
              <div className="pc-at-list">
                {jobs.map((j) => (
                  <div key={j.id}>
                    <label className="pc-at-check pc-at-grow">
                      <input
                        type="checkbox"
                        name="jobId"
                        value={j.id}
                        checked={picked.includes(j.id)}
                        onChange={(e) =>
                          setPicked((cur) =>
                            e.target.checked
                              ? [...cur, j.id]
                              : cur.filter((id) => id !== j.id),
                          )
                        }
                      />
                      <span>
                        {j.orderNumber != null ? (
                          <strong>#{j.orderNumber} · </strong>
                        ) : null}
                        <strong>{j.name}</strong>
                        {j.purchaseOrderNumber
                          ? ` · PO ${j.purchaseOrderNumber}`
                          : ""}
                        {` · ${plural(j.lineCount, "line")} · ${j.createdAt.slice(0, 10)}`}
                        {j.shopifyOrderName
                          ? ` · Shopify ${j.shopifyOrderName}`
                          : ""}
                      </span>
                    </label>
                    <s-badge tone={j.status === "paid" ? "success" : "neutral"}>
                      {STATUS_LABEL[j.status] ?? j.status}
                    </s-badge>
                    <s-link
                      href={`/app/orders?tab=${tabForStatus(j.status)}&job=${encodeURIComponent(j.id)}`}
                    >
                      Open
                    </s-link>
                    <button
                      type="button"
                      className="pc-at-danger pc-at-small"
                      disabled={busy || j.locked}
                      title={
                        j.locked
                          ? "Placed or locked orders can't be deleted."
                          : undefined
                      }
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Delete order “${j.name}”? This can't be undone.`,
                          )
                        )
                          return;
                        deleteFetcher.submit(
                          {
                            intent: "delete-order",
                            projectId: project.id,
                            jobId: j.id,
                          },
                          { method: "post", action: ACTION },
                        );
                      }}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>

              <div className="pc-at-row">
                <ProjectSelect
                  name="toProjectId"
                  label="Move selected orders to"
                  projects={projects}
                  value={moveTo}
                  onChange={setMoveTo}
                  excludeId={project.id}
                />
                <button
                  className="pc-at-primary"
                  type="submit"
                  disabled={busy || picked.length === 0 || !moveTo}
                >
                  {moveFetcher.state !== "idle"
                    ? "Moving…"
                    : picked.length
                      ? `Move ${plural(picked.length, "order")}`
                      : "Move orders"}
                </button>
              </div>
              <s-text color="subdued">
                Any order can move, whatever its status. Placed or locked orders
                can&apos;t be deleted.
              </s-text>
            </s-stack>
          </moveFetcher.Form>
        )}
      </s-stack>
    </s-section>
  );
}

function MergeSection({
  project,
  projects,
  onMerged,
}: {
  project: AdminProjectDetail;
  projects: AdminProjectOption[];
  onMerged: (intoId: string) => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [into, setInto] = useState("");
  const target = projects.find((p) => p.id === into);

  /* The merged project is deleted: switch to the one it went into. */
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok && into) onMerged(into);
    // Only react to a finished merge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  return (
    <s-section heading="Merge into another project">
      <s-stack direction="block" gap="base">
        <ResultBanner data={fetcher.data} />
        <s-paragraph>
          Everything in “{project.name}” moves into the project you choose:
          orders, comments, activity history and people. The other project keeps
          its own name, #, company and address. “{project.name}” is then{" "}
          <strong>deleted</strong>; this can&apos;t be undone.
        </s-paragraph>
        <fetcher.Form
          method="post"
          action={ACTION}
          onSubmit={(e) => {
            if (
              !window.confirm(
                `Merge “${project.name}” into “${target?.name}” and delete “${project.name}”?`,
              )
            ) {
              e.preventDefault();
            }
          }}
        >
          <input type="hidden" name="intent" value="merge-projects" />
          <input type="hidden" name="fromProjectId" value={project.id} />
          <s-stack direction="block" gap="base">
            <ProjectSelect
              name="toProjectId"
              label="Merge into (this project stays)"
              projects={projects}
              value={into}
              onChange={setInto}
              excludeId={project.id}
            />
            {target ? (
              <label className="pc-at-check">
                <input type="checkbox" name="confirm" value="yes" required />
                <span>
                  Move {plural(project.jobs.length, "order")} from “
                  {project.name}” into “{target.name}” and delete “
                  {project.name}”.
                </span>
              </label>
            ) : null}
            <div>
              <button
                className="pc-at-danger"
                type="submit"
                disabled={fetcher.state !== "idle" || !into}
              >
                {fetcher.state !== "idle" ? "Merging…" : "Merge projects"}
              </button>
            </div>
          </s-stack>
        </fetcher.Form>
      </s-stack>
    </s-section>
  );
}

/** Projects tab: pick one project, then manage it. */
export function AdminProjectTools({
  shop,
  projects,
  searchText,
  project,
  people,
  peopleError,
  emailConfigured,
  onChooseProject,
}: {
  shop: string;
  projects: AdminProjectOption[];
  /** Extra text to match per project id (owner and member emails). */
  searchText: Record<string, string>;
  project: AdminProjectDetail | null;
  people: AdminProjectPerson[];
  peopleError: string | null;
  emailConfigured: boolean;
  onChooseProject: (id: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) =>
      [p.name, p.poNumber ?? "", p.companyName ?? "", searchText[p.id] ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [projects, filter, searchText]);
  /* Keep the chosen project in the list even when the search would hide it. */
  const pickerList =
    project && !shown.some((p) => p.id === project.id)
      ? [...projects.filter((p) => p.id === project.id), ...shown]
      : shown;

  return (
    <ToolScope>
      <s-section heading="Project">
        <div className="pc-at-row">
          <label className="pc-at-field" style={{ flex: "1 1 220px" }}>
            <span>Search</span>
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Name, #, company or customer email"
              className="pc-at-input"
            />
          </label>
          <div style={{ flex: "3 1 360px", display: "grid" }}>
            <ProjectSelect
              label={`Project (${filter.trim() ? `${shown.length} of ${projects.length}` : projects.length}, newest first)`}
              projects={pickerList}
              value={project?.id ?? ""}
              onChange={(id) => {
                if (id) onChooseProject(id);
              }}
            />
          </div>
        </div>
      </s-section>

      {project ? (
        <div key={project.id} className="pc-at-stack">
          <DetailsSection
            project={project}
            shop={shop}
            emailConfigured={emailConfigured}
          />
          <PeopleSection
            projectId={project.id}
            people={people}
            peopleError={peopleError}
          />
          <OrdersSection project={project} projects={projects} />
          <MergeSection
            project={project}
            projects={projects}
            onMerged={onChooseProject}
          />
        </div>
      ) : (
        <s-section>
          <s-paragraph>
            {projects.length ? "Choose a project above." : "No projects yet."}
          </s-paragraph>
        </s-section>
      )}
    </ToolScope>
  );
}
