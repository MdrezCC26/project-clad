import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { resolvePublicAppOrigin } from "./publicAppOrigin";

/**
 * Glass Steel stylesheet for storefront (app proxy) pages that have been moved off the legacy
 * `project-clad-proxy.css`. A page loads this file *instead of* the legacy bundle, never on top
 * of it — layering the two is what let old neumorphic rules keep winning.
 *
 * Served from the app origin by `routes/project-clad-glass[.]css.tsx` with a content-hash `?v=`
 * so it can be cached immutably. Fonts come from Google Fonts (CORS-enabled), so nothing needs
 * inlining here.
 */
export const PROJECT_CLAD_GLASS_STYLES_PATHNAME = "/project-clad-glass.css";

const GLASS_CSS_PATH = path.join(
  process.cwd(),
  "app",
  "styles",
  "project-clad-glass.css",
);

/** Archivo 700 (headings) + Radio Canada Big (body), matching the Glass Steel theme settings. */
/* Font stylesheet URL lives in ./projectCladGlassFonts (components import it client-side). */
export { PROJECT_CLAD_GLASS_FONTS_HREF } from "./projectCladGlassFonts";

export type ProjectCladGlassStyles = { css: string; hash: string };

let cached: (ProjectCladGlassStyles & { stamp: string }) | null = null;

function sourceStamp(): string {
  try {
    const stat = fs.statSync(GLASS_CSS_PATH);
    return `${stat.size}:${stat.mtimeMs}`;
  } catch {
    return "missing";
  }
}

export function getProjectCladGlassStyles(): ProjectCladGlassStyles {
  const stamp = sourceStamp();
  if (cached && cached.stamp === stamp) {
    return { css: cached.css, hash: cached.hash };
  }
  const css = fs.readFileSync(GLASS_CSS_PATH, "utf8");
  const hash = crypto.createHash("sha256").update(css).digest("hex").slice(0, 16);
  cached = { css, hash, stamp };
  return { css, hash };
}

/** Absolute URL on the app origin (the page itself is served from the shop's origin). */
export function projectCladGlassStylesHref(request: Request): string {
  const { hash } = getProjectCladGlassStyles();
  let origin = resolvePublicAppOrigin();
  if (!origin) {
    try {
      origin = new URL(request.url).origin;
    } catch {
      origin = "";
    }
  }
  return `${origin}${PROJECT_CLAD_GLASS_STYLES_PATHNAME}?v=${hash}`;
}
