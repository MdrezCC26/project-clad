import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { authenticate } from "../shopify.server";

/** Old page: orders now live on /app/orders (tabs + one order at a time). */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  const url = new URL(request.url);
  url.searchParams.set("tab", "delivered");
  return redirect(`/app/orders?${url.searchParams.toString()}`);
};
