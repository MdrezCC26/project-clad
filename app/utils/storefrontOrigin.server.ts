/**
 * Origin to redirect an app-proxy request back to: the storefront domain the customer is actually
 * on (taken from the Referer, e.g. canadiancladding.ca rather than the .myshopify.com host), or
 * `https://{shop}` when that can't be determined. Ignores the app's own host and localhost.
 *
 * Same logic as the private helper in apps.project-clad.project.tsx.
 */
export function getStorefrontOriginForAppProxyRedirect(
  request: Request,
  shop: string,
): string {
  let appHost = "";
  try {
    const appUrl = process.env.SHOPIFY_APP_URL;
    if (appUrl) appHost = new URL(appUrl).host;
  } catch {
    // ignore
  }

  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      const ref = new URL(referer);
      const h = ref.host;
      const isLocal =
        h === "localhost" || h.startsWith("127.0.0.1") || h.endsWith(".localhost");
      if (h && h !== appHost && !isLocal) {
        return `${ref.protocol}//${h}`;
      }
    } catch {
      // ignore
    }
  }

  return `https://${shop}`;
}
