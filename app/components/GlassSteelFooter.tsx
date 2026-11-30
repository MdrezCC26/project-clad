import { GLASS_STEEL_LOGO_URL } from "./GlassSteelHeader";

/**
 * Storefront footer for Glass Steel pages — a copy of the theme's `layout/theme.liquid` footer
 * block (gunmetal surface, ice wash, logo + brand statement, then © / policies / Powered by
 * Shopify). The theme's right-hand search panel is intentionally left out.
 *
 * Styles: app/styles/project-clad-glass.css (".pc-gs-footer" section).
 */

/** Theme locale `footer_brand.statement`. */
const BRAND_STATEMENT =
  "High-quality steel building materials, manufactured for builders and homeowners across Ottawa and the area.";

/** Shopify's standard policy URLs (the theme lists whichever policies the shop has published). */
const POLICY_LINKS = [
  { label: "Privacy policy", url: "/policies/privacy-policy" },
  { label: "Refund policy", url: "/policies/refund-policy" },
  { label: "Terms of service", url: "/policies/terms-of-service" },
  { label: "Contact information", url: "/policies/contact-information" },
] as const;

export function GlassSteelFooter({ shopName = "Canadian Cladding" }: { shopName?: string }) {
  const year = new Date().getFullYear();
  return (
    <footer className="pc-gs-footer">
      <div className="pc-gs-footer__inner">
        <div className="pc-gs-footer__brand">
          <a href="/" className="pc-gs-footer__logo">
            <img
              src={`${GLASS_STEEL_LOGO_URL}?width=400`}
              srcSet={`${GLASS_STEEL_LOGO_URL}?width=400 400w, ${GLASS_STEEL_LOGO_URL}?width=800 800w`}
              sizes="300px"
              alt={shopName}
              height={52}
              loading="lazy"
              decoding="async"
              className="pc-gs-footer__logo-img"
            />
          </a>
          <p className="pc-gs-footer__statement">{BRAND_STATEMENT}</p>
        </div>

        <div className="pc-gs-footer__sub">
          <p className="pc-gs-footer__copy">
            &copy; {year} {shopName}
          </p>
          <nav aria-label="Policies">
            <ul className="pc-gs-footer__policies">
              {POLICY_LINKS.map((p) => (
                <li key={p.url}>
                  <a href={p.url} className="pc-gs-footer__link">
                    {p.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <p className="pc-gs-footer__copy">
            <a
              href="https://www.shopify.com?utm_campaign=poweredby&utm_medium=shopify&utm_source=onlinestore"
              className="pc-gs-footer__link"
              target="_blank"
              rel="nofollow noopener noreferrer"
            >
              Powered by Shopify
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
