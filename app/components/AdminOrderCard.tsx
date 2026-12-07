import { useFetcher } from "react-router";
import type { AdminOrderQueueJobRow } from "../utils/adminOrderQueue.server";
import { formatShopDisplayDateTime } from "../utils/preferredDeliveryFormat";

type ActionData =
  | { ok: true; message?: string }
  | { ok: false; error: string };

/** "12 Main St, Ottawa · Dave Renaud (613) 555-0134" */
function deliveryContextLine(job: AdminOrderQueueJobRow): string {
  const where =
    job.deliveryMethod === "pickup"
      ? "In store pickup"
      : job.deliveryAddressLine || "No delivery address";
  const who = [job.siteContactName, job.siteContactPhone].filter(Boolean).join(" ");
  return who ? `${where} · ${who}` : where;
}

const fieldRow: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 12,
  alignItems: "center",
};

/**
 * One ordered/delivered order in the admin Orders page: details, status change and delivery
 * recording. Posts to the existing /app/work-orders actions.
 */
export function AdminOrderCard({
  job,
  shop,
}: {
  job: AdminOrderQueueJobRow;
  shop: string;
}) {
  const statusFetcher = useFetcher<ActionData>();
  const photoFetcher = useFetcher<ActionData>();
  const busy = statusFetcher.state !== "idle" || photoFetcher.state !== "idle";
  const projectUrl = `https://${shop}/apps/project-clad/project?id=${encodeURIComponent(job.projectId)}&job=${encodeURIComponent(job.id)}`;
  const statusLabel = job.orderLifecycleStatus === "ordered" ? "Ordered" : "Delivered";

  const messages = [statusFetcher.data, photoFetcher.data].filter(
    (d): d is ActionData => Boolean(d),
  );

  return (
    <s-stack direction="block" gap="base">
      {messages.map((m, i) =>
        m.ok === false ? (
          <s-banner key={i} tone="critical">
            {m.error}
          </s-banner>
        ) : m.message ? (
          <s-banner key={i} tone="success">
            {m.message}
          </s-banner>
        ) : null,
      )}

      <s-section heading="Order">
        <s-stack direction="block" gap="small-200">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-heading>
              {job.orderNumber != null ? `#${job.orderNumber} · ` : ""}
              {job.projectName} — {job.name}
            </s-heading>
            <s-badge tone={job.orderLifecycleStatus === "ordered" ? "info" : "success"}>
              {statusLabel}
            </s-badge>
          </s-stack>
          {job.companyName ? <s-text>{job.companyName}</s-text> : null}
          <s-text color="subdued">{deliveryContextLine(job)}</s-text>
          <s-text color="subdued">
            Placed {formatShopDisplayDateTime(job.createdAt)} · {job.deliveredPercent}% delivered
            {job.confirmedPhaseCount > 0
              ? ` · ${job.confirmedPhaseCount} deliver${job.confirmedPhaseCount === 1 ? "y" : "ies"} confirmed`
              : ""}
            {job.orderName ? ` · Shopify ${job.orderName}` : ""}
          </s-text>
          <s-link href={projectUrl} target="_blank">
            Open project on the storefront
          </s-link>
        </s-stack>
      </s-section>

      <s-section heading="Status">
        <statusFetcher.Form method="post" action="/app/work-orders" style={fieldRow}>
          <input type="hidden" name="intent" value="update-order-lifecycle" />
          <input type="hidden" name="jobId" value={job.id} />
          <label style={fieldRow}>
            <span>Order status</span>
            <select
              name="status"
              defaultValue={job.orderLifecycleStatus}
              disabled={Boolean(job.paidAt) || busy}
              key={job.id + job.orderLifecycleStatus}
            >
              <option value="ordered">Ordered</option>
              <option value="delivered">Delivered</option>
              <option value="paid">Order complete</option>
            </select>
          </label>
          <button type="submit" disabled={Boolean(job.paidAt) || busy}>
            {statusFetcher.state !== "idle" ? "Saving…" : "Apply"}
          </button>
        </statusFetcher.Form>
      </s-section>

      {!job.paidAt && job.hasPhasedDelivery && job.openPhaseId ? (
        <s-section heading={`Delivery ${job.openPhaseSequence ?? "?"}: mark what arrived`}>
          <photoFetcher.Form
            method="post"
            action="/app/work-orders"
            encType="multipart/form-data"
            key={job.id + (job.openPhaseId ?? "")}
          >
            <input type="hidden" name="intent" value="upload-phase-fulfillment-photo" />
            <input type="hidden" name="jobId" value={job.id} />
            <input type="hidden" name="phaseId" value={job.openPhaseId} />
            {job.deliveryInputs.length === 0 ? (
              <s-paragraph>No remaining quantity on this drop. Reload the page.</s-paragraph>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 12 }}>
                <thead>
                  <tr style={{ textAlign: "left" }}>
                    <th style={{ padding: "6px 8px 6px 0" }}>Line</th>
                    <th style={{ padding: "6px 8px", textAlign: "center" }}>Ordered</th>
                    <th style={{ padding: "6px 8px", textAlign: "center" }}>Remaining</th>
                    <th style={{ padding: "6px 0", textAlign: "center" }}>This delivery</th>
                  </tr>
                </thead>
                <tbody>
                  {job.deliveryInputs.map((line) => (
                    <tr key={line.jobItemId} style={{ borderTop: "1px solid rgba(0,0,0,0.08)" }}>
                      <td style={{ padding: "6px 8px 6px 0" }}>{line.displayName}</td>
                      <td style={{ padding: "6px 8px", textAlign: "center" }}>
                        {line.orderedQuantity}
                      </td>
                      <td style={{ padding: "6px 8px", textAlign: "center" }}>{line.remaining}</td>
                      <td style={{ padding: "6px 0", textAlign: "center" }}>
                        <input
                          type="number"
                          name={`qty_${line.jobItemId}`}
                          min={0}
                          max={line.remaining}
                          step={1}
                          defaultValue={line.remaining}
                          disabled={busy}
                          style={{ width: "5rem", textAlign: "center" }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={fieldRow}>
              <label style={fieldRow}>
                <span>Fulfillment photo</span>
                <input
                  type="file"
                  name="photo"
                  accept="image/jpeg,image/png,image/webp"
                  required
                  disabled={busy}
                />
              </label>
              <button type="submit" disabled={busy || job.deliveryInputs.length === 0}>
                {photoFetcher.state !== "idle" ? "Confirming…" : "Confirm delivery"}
              </button>
            </div>
          </photoFetcher.Form>
        </s-section>
      ) : null}

      {!job.paidAt && job.hasPhasedDelivery && !job.openPhaseId && job.deliveredPercent >= 100 ? (
        <s-section heading="Delivery">
          <s-paragraph>
            All items delivered. Set the status to Order complete when invoicing is done.
          </s-paragraph>
        </s-section>
      ) : null}

      {!job.paidAt && !job.hasPhasedDelivery ? (
        <s-section heading="Delivery photo">
          <photoFetcher.Form
            method="post"
            action="/app/work-orders"
            encType="multipart/form-data"
            style={fieldRow}
            key={job.id}
          >
            <input type="hidden" name="intent" value="upload-fulfillment-photo" />
            <input type="hidden" name="jobId" value={job.id} />
            <label style={fieldRow}>
              <span>{job.hasFulfillmentPhoto ? "Replace photo" : "Photo"}</span>
              <input
                type="file"
                name="photo"
                accept="image/jpeg,image/png,image/webp"
                required
                disabled={busy}
              />
            </label>
            <button type="submit" disabled={busy}>
              {job.hasFulfillmentPhoto ? "Replace photo" : "Upload photo"}
            </button>
          </photoFetcher.Form>
        </s-section>
      ) : null}
    </s-stack>
  );
}
