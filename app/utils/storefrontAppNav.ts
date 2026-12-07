/**
 * Storefront-style nav for app-proxy pages: same relative URLs as the Shopify storefront
 * (e.g. /, /cart, /search, /account). Shared module (not .server) so admin settings UI can import it.
 */

import type { StorefrontAppNavLink } from "../types/storefrontAppNav";
import { filterShapeLinksFromNav } from "./shapeFeature";
export type { StorefrontAppNavLink };
export type ShopSettingsNavSlice = {
  navButton1Label: string | null;
  navButton1Url: string | null;
  navButton2Label: string | null;
  navButton2Url: string | null;
  navButton3Label: string | null;
  navButton3Url: string | null;
  storefrontNavLinksJson: string | null;
};

/** Example for admin placeholder — Canadian Cladding storefront paths (same host as app proxy). */
export const STOREFRONT_APP_NAV_JSON_PLACEHOLDER = `[
  { "label": "Steel Products", "url": "/collections/all" },
  { "label": "My Projects", "url": "/apps/project-clad/projects" },
  { "label": "Vedrex Aluminum Products", "url": "/pages/contact?view=vedrex" }
]`;

function parseNavLinkArray(
  v: unknown,
  allowChildren: boolean,
): StorefrontAppNavLink[] {
  if (!Array.isArray(v)) return [];
  const out: StorefrontAppNavLink[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const label = String((item as { label?: unknown }).label ?? "").trim();
    const url = String((item as { url?: unknown }).url ?? "").trim();
    if (!label || !url) continue;
    const children = allowChildren
      ? parseNavLinkArray((item as { links?: unknown }).links, false)
      : [];
    out.push(children.length > 0 ? { label, url, links: children } : { label, url });
  }
  return out;
}

/**
 * Array of `{ label, url }`. A top-level item may carry `links: [{ label, url }, …]`, rendered as
 * a dropdown in the Glass Steel header (mirrors the theme menu's nested links).
 */
export function parseStorefrontNavLinksJson(
  raw: string | null | undefined,
): StorefrontAppNavLink[] | null {
  if (!raw?.trim()) return null;
  try {
    const out = parseNavLinkArray(JSON.parse(raw) as unknown, true);
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

/**
 * When no JSON override: the store's theme menu labels and order (updated 2026-12-04). Product links point at the store's
 * home page because their real destinations differ per store — the live store sets them through
 * the menu JSON (Admin → Settings). My Projects uses nav button 1's URL when set.
 */
export function defaultStorefrontAppNavLinks(
  settings: ShopSettingsNavSlice,
): StorefrontAppNavLink[] {
  const projectsUrl =
    settings.navButton1Url?.trim() || "/apps/project-clad/projects";

  return [
    { label: "Steel Products", url: "/" },
    { label: "My Projects", url: projectsUrl },
    { label: "Vedrex Aluminum Products", url: "/" },
  ];
}

export function getStorefrontAppNav(settings: ShopSettingsNavSlice | null): {
  links: StorefrontAppNavLink[];
  cartUrl: string;
  searchUrl: string;
  accountUrl: string;
} {
  const slice: ShopSettingsNavSlice = settings ?? {
    navButton1Label: null,
    navButton1Url: null,
    navButton2Label: null,
    navButton2Url: null,
    navButton3Label: null,
    navButton3Url: null,
    storefrontNavLinksJson: null,
  };
  const parsed = parseStorefrontNavLinksJson(slice.storefrontNavLinksJson);
  const links = filterShapeLinksFromNav(
    parsed ?? defaultStorefrontAppNavLinks(slice),
  ).filter(
    (link) =>
      link.label.trim().toUpperCase() !== "CUSTOM" &&
      !/\/pages\/custompart(\/|$)/i.test(link.url.trim()),
  );
  const cartUrl = slice.navButton3Url?.trim() || "/cart";
  return {
    links,
    cartUrl,
    searchUrl: "/search",
    accountUrl: "/account",
  };
}
