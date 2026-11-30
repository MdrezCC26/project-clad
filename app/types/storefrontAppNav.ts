export type StorefrontAppNavLink = {
  label: string;
  url: string;
  /** Dropdown items under this link (Glass Steel header). One level deep. */
  links?: StorefrontAppNavLink[];
};
