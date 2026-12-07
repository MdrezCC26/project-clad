/**
 * Maps storefront / line-item colour strings to a display label + swatch hex.
 * Safe for client bundles (no server-only imports).
 */

export type ColourCatalogueLine = {
  display: string;
  hex: string;
};

/** Normalize for loose matching (case, spacing, leading SKU codes). */
function colourKeyVariants(raw: string): string[] {
  const t = raw.trim();
  if (!t) return [];
  const lower = t.toLowerCase().replace(/\s+/g, " ");
  const out = new Set<string>();
  out.add(lower);
  /* "0000 - Galvanized" → "galvanized" */
  const stripLeadingCode = lower.replace(/^[\d\s]+-\s*/i, "").trim();
  if (stripLeadingCode) out.add(stripLeadingCode);
  const dash = lower.split(/\s*-\s*/);
  if (dash.length > 1) {
    const tail = dash[dash.length - 1]?.trim();
    if (tail) out.add(tail);
  }
  return [...out];
}

function matchesAny(haystack: string, needles: string[]): boolean {
  return needles.some((n) => n && haystack.includes(n));
}

/** Swatch families: first match wins, so more specific names come before broader ones. */
const COLOUR_FAMILIES: Array<{ needles: string[]; hex: string }> = [
  { needles: ["galvanized", "galv", "0000"], hex: "#b4bcc4" },
  { needles: ["slate"], hex: "#5b6770" },
  { needles: ["charcoal", "graphite"], hex: "#3d4551" },
  { needles: ["black"], hex: "#1a1a1a" },
  { needles: ["white"], hex: "#f2f2f2" },
  { needles: ["brown", "espresso", "bronze"], hex: "#5c4033" },
  { needles: ["red", "brick"], hex: "#9b2e2e" },
  { needles: ["green"], hex: "#2d4a3a" },
  { needles: ["blue", "navy"], hex: "#1e3a5f" },
  { needles: ["beige", "tan", "sand"], hex: "#c9b8a0" },
  { needles: ["cream", "ivory", "almond"], hex: "#ebe4d6" },
];

/**
 * The customer's own colour name, minus a leading numeric code ("0000 — GALVANIZED" →
 * "Galvanized"). All-caps names are title-cased; anything else is kept as written.
 */
function colourDisplayName(raw: string): string {
  const t = raw.trim().replace(/\s+/g, " ");
  const name = t.replace(/^\d[\d\s]*[-–—]\s*/, "").trim() || t;
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/**
 * Returns the colour exactly as the customer picked it (`display`) plus a swatch colour from its
 * family when the name is recognised; otherwise `null` so callers can fall back to a plain chip.
 * The family only picks the swatch: it must never replace the name, or "Slate Grey" would read
 * as "Charcoal".
 */
export function resolveColourCatalogueLine(raw: string): ColourCatalogueLine | null {
  const keys = colourKeyVariants(raw);
  if (keys.length === 0) return null;

  for (const family of COLOUR_FAMILIES) {
    if (keys.some((k) => matchesAny(k, family.needles))) {
      return { display: colourDisplayName(raw), hex: family.hex };
    }
  }

  return null;
}
