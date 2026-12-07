import { unauthenticated } from "../shopify.server";

/**
 * The store's own favicon (Online Store → Themes → Customize → Theme settings → Favicon), for the
 * app's storefront pages (/apps/project-clad/...). Those pages are full HTML documents served by
 * the app, so they don't get the theme's <head>; without this the browser tab shows a blank globe.
 *
 * Read from the live theme's config/settings_data.json ("favicon": "shopify://shop_images/x.png")
 * and turned into the store's CDN path, which works on any store domain. Cached per shop.
 */

const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map<string, { path: string | null; at: number }>();

const QUERY = `#graphql
  query ProjectCladThemeFavicon {
    themes(first: 1, roles: [MAIN]) {
      nodes {
        files(filenames: ["config/settings_data.json"], first: 1) {
          nodes {
            body {
              ... on OnlineStoreThemeFileBodyText {
                content
              }
            }
          }
        }
      }
    }
  }
`;

/** settings_data.json may start with a /* … *\/ comment block. */
function parseSettingsJson(raw: string): unknown {
  return JSON.parse(raw.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ""));
}

/** "shopify://shop_images/leafweb.png" → "/cdn/shop/files/leafweb.png?…" (32×32). */
export function faviconPathFromSetting(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = value.match(/^shopify:\/\/shop_images\/(.+)$/);
  if (!m) return null;
  return `/cdn/shop/files/${encodeURI(m[1])}?crop=center&height=32&width=32`;
}

export async function getStoreFaviconPath(shop: string): Promise<string | null> {
  const key = shop.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.path;

  let path: string | null = null;
  try {
    const { admin } = await unauthenticated.admin(key);
    const res = await admin.graphql(QUERY);
    const json = (await res.json()) as {
      data?: {
        themes?: {
          nodes?: Array<{ files?: { nodes?: Array<{ body?: { content?: string } }> } }>;
        };
      };
    };
    const content = json.data?.themes?.nodes?.[0]?.files?.nodes?.[0]?.body?.content;
    if (content) {
      const settings = parseSettingsJson(content) as { current?: unknown };
      const current = settings.current;
      /* `current` is usually the settings object, but can be the name of a preset. */
      const values =
        typeof current === "string"
          ? (settings as { presets?: Record<string, Record<string, unknown>> }).presets?.[current]
          : (current as Record<string, unknown> | undefined);
      path = faviconPathFromSetting(values?.favicon);
    }
  } catch (error) {
    console.warn("[storeFavicon] couldn't read the theme favicon", shop, error);
  }
  cache.set(key, { path, at: Date.now() });
  return path;
}
