import type { LoaderFunctionArgs } from "react-router";

import { getProjectCladGlassStyles } from "../utils/projectCladGlassStyles.server";

/**
 * Glass Steel stylesheet for migrated storefront pages. Same caching contract as
 * `project-clad-proxy[.]css.tsx`: the href carries a content hash, so the response is immutable.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { css, hash } = getProjectCladGlassStyles();
  const etag = `W/"${hash}"`;

  const headers = new Headers({
    "Content-Type": "text/css; charset=utf-8",
    "Cache-Control": "public, max-age=31536000, immutable",
    ETag: etag,
    "Access-Control-Allow-Origin": "*",
    Vary: "Accept-Encoding",
  });

  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }

  headers.set("Content-Length", String(Buffer.byteLength(css, "utf8")));
  return new Response(css, { status: 200, headers });
};
