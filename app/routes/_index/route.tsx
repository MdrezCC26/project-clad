import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

import styles from "./styles.module.css";

/**
 * The app's root URL. Shopify opens the app with `?shop=…`, which goes straight to the admin
 * (Home). Without it (opened directly, or the admin reloaded mid-deploy) show a plain
 * ProjectClad page instead of the template's login form.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return null;
};

export default function App() {
  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>ProjectClad</h1>
        <p className={styles.text}>
          Projects, orders and deliveries for Canadian Cladding.
        </p>
        <p className={styles.hint}>
          Open ProjectClad from your Shopify admin under <strong>Apps</strong>. If you
          came from the admin and see this page, the app was probably updating.{" "}
          <a
            className={styles.link}
            href="https://admin.shopify.com"
            target="_top"
            rel="noreferrer"
          >
            Go to Shopify admin
          </a>{" "}
          and open ProjectClad again.
        </p>
      </div>
    </div>
  );
}
