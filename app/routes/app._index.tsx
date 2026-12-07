import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { CHANGELOG } from "../changelog";

/** Admin Home: opening the app lands here (current version, what's new, quick links). */
/** "Earlier updates" lists at most this many releases below the latest one. */
const EARLIER_UPDATES_LIMIT = 5;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return { entries: CHANGELOG.slice(0, 1 + EARLIER_UPDATES_LIMIT) };
};

function formatDate(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? ymd
    : d.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
}

const QUICK_LINKS = [
  { href: "/app/orders?tab=ordered", label: "Ordered" },
  { href: "/app/orders?tab=delivered", label: "Delivered" },
  { href: "/app/orders?tab=complete", label: "Complete" },
  { href: "/app/orders?tab=started", label: "Started" },
  { href: "/app/orders?tab=projects", label: "Projects" },
  { href: "/app/settings", label: "Settings" },
];

export default function Home() {
  const { entries } = useLoaderData<typeof loader>();
  const [latest, ...earlier] = entries;

  return (
    <s-page heading="ProjectClad">
      {latest ? (
        <s-section heading="What's new">
          <s-stack direction="block" gap="base">
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-badge tone="success">{latest.version}</s-badge>
              <s-text color="subdued">{formatDate(latest.date)}</s-text>
            </s-stack>
            <s-heading>{latest.title}</s-heading>
            <s-unordered-list>
              {latest.notes.map((note) => (
                <s-list-item key={note}>{note}</s-list-item>
              ))}
            </s-unordered-list>
          </s-stack>
        </s-section>
      ) : null}

      {earlier.length ? (
        <s-section heading="Earlier updates">
          <s-stack direction="block" gap="base">
            {earlier.map((entry) => (
              <s-stack key={entry.version} direction="block" gap="small-200">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-badge>{entry.version}</s-badge>
                  <s-text color="subdued">{formatDate(entry.date)}</s-text>
                </s-stack>
                <s-text type="strong">{entry.title}</s-text>
                <s-unordered-list>
                  {entry.notes.map((note) => (
                    <s-list-item key={note}>{note}</s-list-item>
                  ))}
                </s-unordered-list>
              </s-stack>
            ))}
          </s-stack>
        </s-section>
      ) : null}

      <s-section heading="Go to">
        <s-stack direction="inline" gap="base">
          {QUICK_LINKS.map((link) => (
            <s-button key={link.href} href={link.href}>
              {link.label}
            </s-button>
          ))}
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
