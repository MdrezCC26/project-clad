import type { StorefrontAppNavLink } from "../types/storefrontAppNav";

/**
 * Storefront header for Glass Steel pages — a copy of the theme's `layout/theme.liquid` header
 * (floating glass tile, logo, left-aligned main menu, search / account / cart) so moving between
 * theme pages and Project Clad pages doesn't shift or restyle the bar.
 *
 * Works without React hydration: the mobile drawer, touch dropdowns and live cart count are
 * driven by GLASS_STEEL_HEADER_SCRIPT, rendered once after the header.
 *
 * Styles: app/styles/project-clad-glass.css (".pc-gs-header" section).
 */

/** Same file the theme's logo block uses (images['Canadian_Cladding_Logo.png']). Absolute on the
 *  live store's CDN: a relative /cdn/shop/files/ path breaks on dev/staging stores that don't have
 *  the file uploaded. */
export const GLASS_STEEL_LOGO_URL =
  "https://canadiancladding.ca/cdn/shop/files/Canadian_Cladding_Logo.png";

const iconProps = {
  xmlns: "http://www.w3.org/2000/svg",
  fill: "none",
  "aria-hidden": true,
  focusable: false,
} as const;

function IconMenu() {
  return (
    <svg {...iconProps} viewBox="0 0 14 14" className="pc-gs-icon">
      <path d="M1 3.5H13M1 10.5H13" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg {...iconProps} viewBox="0 0 24 24" className="pc-gs-icon">
      <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function IconSearch() {
  return (
    <svg {...iconProps} viewBox="0 0 20 20" className="pc-gs-icon">
      <circle cx="9" cy="9" r="4.75" stroke="currentColor" strokeWidth="1.5" />
      <path d="m12.5 12.5 3.25 3.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function IconAccount() {
  return (
    <svg {...iconProps} viewBox="0 0 20 20" className="pc-gs-icon">
      <circle cx="10" cy="7" r="3.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3.75 16.5c.9-2.6 3.3-4.25 6.25-4.25s5.35 1.65 6.25 4.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function IconCart() {
  return (
    <svg {...iconProps} viewBox="0 0 20 20" className="pc-gs-icon">
      <path
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
        d="M3.392 6.875h13.216v8.016c0 .567-.224 1.112-.624 1.513-.4.402-.941.627-1.506.627H5.522a2.13 2.13 0 0 1-1.506-.627 2.15 2.15 0 0 1-.624-1.513zM8.818 2.969h2.333c.618 0 1.211.247 1.649.686a2.35 2.35 0 0 1 .683 1.658v1.562H6.486V5.313c0-.622.246-1.218.683-1.658a2.33 2.33 0 0 1 1.65-.686"
      />
    </svg>
  );
}

function IconChevronDown() {
  return (
    <svg {...iconProps} viewBox="0 0 24 24" className="pc-gs-chevron">
      <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Path-prefix match so /apps/project-clad/project?id=… still marks "Projects" current. */
function isCurrent(url: string, currentPath: string): boolean {
  let path: string;
  try {
    path = new URL(url, "https://shop.invalid").pathname.replace(/\/+$/, "");
  } catch {
    return false;
  }
  if (!path || path === "/") return false;
  const cur = currentPath.replace(/\/+$/, "");
  if (cur === path || cur.startsWith(`${path}/`)) return true;
  /* Projects list and a single project live at sibling paths. */
  return (
    /\/apps\/project-clad\/projects$/.test(path) &&
    /\/apps\/project-clad\/(project|projects|share)(\/|$)/.test(cur)
  );
}

export function GlassSteelHeader({
  links,
  currentPath,
  cartUrl = "/cart",
  searchUrl = "/search",
  accountUrl = "/account",
  accountInitial = null,
  logoAlt = "Canadian Cladding",
}: {
  links: StorefrontAppNavLink[];
  /** Storefront path of this page (e.g. "/apps/project-clad/projects") for aria-current. */
  currentPath: string;
  cartUrl?: string;
  searchUrl?: string;
  accountUrl?: string;
  accountInitial?: string | null;
  logoAlt?: string;
}) {
  const initial = accountInitial?.trim().charAt(0).toUpperCase() || "";

  return (
    <>
      <div className="pc-gs-header" data-pc-gs-header>
        <div className="pc-gs-header__bar">
          <div className="pc-gs-header__start">
            <button
              type="button"
              className="pc-gs-header__icon-btn pc-gs-header__menu-btn"
              aria-label="Menu"
              aria-controls="pc-gs-mobile-nav"
              aria-haspopup="dialog"
              data-pc-gs-drawer-open
            >
              <IconMenu />
            </button>
            <a href="/" className="pc-gs-header__logo">
              <img
                src={`${GLASS_STEEL_LOGO_URL}?width=400`}
                srcSet={`${GLASS_STEEL_LOGO_URL}?width=200 200w, ${GLASS_STEEL_LOGO_URL}?width=400 400w`}
                sizes="200px"
                alt={logoAlt}
                height={40}
                loading="eager"
                className="pc-gs-header__logo-img"
              />
            </a>
          </div>

          {links.length > 0 ? (
            <nav className="pc-gs-nav" aria-label="Main navigation">
              <ul className="pc-gs-nav__list">
                {links.map((link, i) => {
                  const current = isCurrent(link.url, currentPath);
                  const children = link.links ?? [];
                  if (children.length === 0) {
                    return (
                      <li key={`${link.url}-${i}`} className="pc-gs-nav__item">
                        <a
                          href={link.url}
                          className="pc-gs-nav__link"
                          aria-current={current ? "page" : undefined}
                        >
                          {link.label}
                        </a>
                      </li>
                    );
                  }
                  const panelId = `pc-gs-nav-panel-${i}`;
                  return (
                    <li
                      key={`${link.url}-${i}`}
                      className="pc-gs-nav__item pc-gs-nav__item--dropdown"
                      data-pc-gs-dropdown
                    >
                      <a
                        href={link.url}
                        className="pc-gs-nav__link"
                        aria-current={current ? "page" : undefined}
                      >
                        {link.label}
                      </a>
                      <button
                        type="button"
                        className="pc-gs-nav__disclosure"
                        aria-controls={panelId}
                        aria-expanded="false"
                        data-pc-gs-dropdown-toggle
                      >
                        <span className="pc-gs-sr-only">Show {link.label} submenu</span>
                        <IconChevronDown />
                      </button>
                      <div className="pc-gs-nav__dropdown" id={panelId}>
                        <ul className="pc-gs-nav__dropdown-inner">
                          {children.map((child, j) => (
                            <li key={`${child.url}-${j}`}>
                              <a
                                href={child.url}
                                className="pc-gs-nav__dropdown-link"
                                aria-current={
                                  isCurrent(child.url, currentPath) ? "page" : undefined
                                }
                              >
                                {child.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}

          <div className="pc-gs-header__end">
            <a href={searchUrl} className="pc-gs-header__icon-btn" aria-label="Search">
              <IconSearch />
            </a>
            <a
              href={accountUrl}
              className="pc-gs-header__icon-btn pc-gs-header__account"
              aria-label="Account"
            >
              {initial ? (
                <span className="pc-gs-header__avatar" aria-hidden="true">
                  {initial}
                </span>
              ) : (
                <IconAccount />
              )}
            </a>
            <a
              href={cartUrl}
              className="pc-gs-header__icon-btn pc-gs-header__cart"
              aria-label="Cart"
              data-pc-gs-cart
            >
              <span className="pc-gs-header__cart-icon">
                <IconCart />
                <span className="pc-gs-header__cart-badge" data-pc-gs-cart-count hidden />
              </span>
            </a>
          </div>
        </div>
      </div>

      {/* Mobile menu: left drawer, same links (children as expandable groups). */}
      <dialog
        id="pc-gs-mobile-nav"
        className="pc-gs-drawer"
        aria-label="Menu"
        data-pc-gs-drawer
      >
        <div className="pc-gs-drawer__panel">
          <div className="pc-gs-drawer__head">
            <button
              type="button"
              className="pc-gs-header__icon-btn"
              aria-label="Close"
              data-pc-gs-drawer-close
            >
              <IconClose />
            </button>
          </div>
          <nav aria-label="Mobile navigation">
            <ul className="pc-gs-drawer__list">
              {links.map((link, i) => {
                const children = link.links ?? [];
                const current = isCurrent(link.url, currentPath);
                return (
                  <li key={`${link.url}-${i}`}>
                    {children.length === 0 ? (
                      <a
                        href={link.url}
                        className="pc-gs-drawer__link"
                        aria-current={current ? "page" : undefined}
                      >
                        {link.label}
                      </a>
                    ) : (
                      <details className="pc-gs-drawer__group">
                        <summary className="pc-gs-drawer__link">
                          <span>{link.label}</span>
                          <IconChevronDown />
                        </summary>
                        <ul className="pc-gs-drawer__sublist">
                          <li>
                            <a href={link.url} className="pc-gs-drawer__sublink">
                              All {link.label}
                            </a>
                          </li>
                          {children.map((child, j) => (
                            <li key={`${child.url}-${j}`}>
                              <a
                                href={child.url}
                                className="pc-gs-drawer__sublink"
                                aria-current={
                                  isCurrent(child.url, currentPath) ? "page" : undefined
                                }
                              >
                                {child.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </dialog>

      <script dangerouslySetInnerHTML={{ __html: GLASS_STEEL_HEADER_SCRIPT }} />
    </>
  );
}

/**
 * Plain-JS behaviour for the header. Idempotent (guards on a window flag) so a hydrated React
 * re-render or a second header can't double-bind.
 */
export const GLASS_STEEL_HEADER_SCRIPT = `
(function () {
  if (window.__pcGsHeader) return;
  window.__pcGsHeader = true;

  /* Mobile drawer */
  var drawer = document.querySelector('[data-pc-gs-drawer]');
  function openDrawer() {
    if (!drawer) return;
    if (typeof drawer.showModal === 'function') drawer.showModal();
    else drawer.setAttribute('open', '');
    document.documentElement.classList.add('pc-gs-scroll-lock');
  }
  function closeDrawer() {
    if (!drawer) return;
    if (typeof drawer.close === 'function') drawer.close();
    else drawer.removeAttribute('open');
  }
  if (drawer) {
    drawer.addEventListener('close', function () {
      document.documentElement.classList.remove('pc-gs-scroll-lock');
    });
    /* Click on the backdrop (outside the panel) closes. */
    drawer.addEventListener('click', function (e) {
      if (e.target === drawer) closeDrawer();
    });
  }

  /* Desktop dropdowns: hover opens via CSS; the chevron button toggles for touch/keyboard. */
  function closeDropdowns(except) {
    document.querySelectorAll('[data-pc-gs-dropdown][data-open]').forEach(function (el) {
      if (el === except) return;
      el.removeAttribute('data-open');
      var b = el.querySelector('[data-pc-gs-dropdown-toggle]');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-pc-gs-drawer-open]')) { e.preventDefault(); openDrawer(); return; }
    if (t.closest('[data-pc-gs-drawer-close]')) { e.preventDefault(); closeDrawer(); return; }
    if (drawer && drawer.contains(t) && t.closest('a[href]')) { closeDrawer(); return; }
    var toggle = t.closest('[data-pc-gs-dropdown-toggle]');
    if (toggle) {
      e.preventDefault();
      var item = toggle.closest('[data-pc-gs-dropdown]');
      var open = item && !item.hasAttribute('data-open');
      closeDropdowns(item);
      if (item) {
        if (open) item.setAttribute('data-open', '');
        else item.removeAttribute('data-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      return;
    }
    if (!t.closest('[data-pc-gs-dropdown]')) closeDropdowns(null);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var openItem = document.querySelector('[data-pc-gs-dropdown][data-open]');
    if (openItem) {
      closeDropdowns(null);
      var b = openItem.querySelector('[data-pc-gs-dropdown-toggle]');
      if (b) b.focus();
    }
  });

  /* Live cart count (the page is served from the shop origin, so /cart.js is same-origin). */
  function syncCart() {
    var badge = document.querySelector('[data-pc-gs-cart-count]');
    var link = document.querySelector('[data-pc-gs-cart]');
    if (!badge || !window.fetch) return;
    fetch('/cart.js', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || typeof data.item_count !== 'number') return;
        var n = Math.max(0, data.item_count);
        if (n > 0) {
          badge.textContent = n > 99 ? '99+' : String(n);
          badge.hidden = false;
        } else {
          badge.textContent = '';
          badge.hidden = true;
        }
        if (link) link.setAttribute('aria-label', n > 0 ? 'Cart, ' + n + (n === 1 ? ' item' : ' items') : 'Cart');
      })
      .catch(function () {});
  }
  syncCart();
  window.addEventListener('pageshow', function (e) { if (e.persisted) syncCart(); });
})();
`.trim();
