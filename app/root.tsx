import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from "react-router";

const STOREFRONT_PREFIX = "/apps/project-clad";

/** Storefront (app proxy) pages: use the store's own favicon. Admin pages: nothing to load. */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(STOREFRONT_PREFIX)) return { favicon: null };
  const shop = url.searchParams.get("shop");
  if (!shop) return { favicon: null };
  const { getStoreFaviconPath } = await import("./utils/storeFavicon.server");
  return { favicon: await getStoreFaviconPath(shop) };
};

/* Default tab title; a route can export its own meta to override it. */
export const meta: MetaFunction = () => [{ title: "ProjectClad" }];

export default function App() {
  const data = useRouteLoaderData<typeof loader>("root");
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        {data?.favicon ? <link rel="icon" type="image/png" href={data.favicon} /> : null}
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
