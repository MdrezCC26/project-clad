/**
 * What's new in ProjectClad, newest first. Shown on the admin Home page (app._index).
 *
 * Add an entry with every release (`shopify app deploy` / Render deploy). `version` is the
 * Shopify app version name that release creates (Partner/Dev Dashboard → Versions).
 * Write for store staff: what changed for them, not how it was built.
 */
export type ChangelogEntry = {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  /** One-line summary, shown as the heading. */
  title: string;
  /** Short plain-English points. */
  notes: string[];
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "projectclad-122",
    date: "2026-12-07",
    title: "Customer discounts carry into saved projects",
    notes: [
      "When a customer has an automatic discount in Shopify (for example a fixed % for one customer), parts saved from their cart keep the discounted price. The price is locked in when saved; later discount changes only affect new saves.",
      "Order lines show the list price struck through with the discount name. Emails and PDFs use the discounted price.",
      "The Shopify draft order created at Order now shows the list price with a matching line discount.",
      "Delivery & status → Documents now has two buttons: Packing slip, and Packing slip with prices (unit prices, line totals, delivery, HST and total). The priced one only shows for people who can see prices.",
      "New Home page in the admin with the current version and update notes.",
      "Admin Orders page: Ordered, Delivered, Complete and Started are tabs on one page. Pick an order from the dropdown (newest first) to work on one order at a time. Batch delivery moved to the storefront project page only.",
      "New Projects tab on Orders: pick a project (search by name, #, company or customer email) to edit its name, PO and company, manage its people (add, remove, make owner), download or email its CSV, move or delete its orders, or merge it into another project. This replaces the Move & merge page and the Projects section in Settings; the menu is now Home, Orders and Settings.",
      "Every order on the Orders page has a Move to another project box.",
      "Order numbers moved from Settings to the Ordered tab: each order has an Order number box to assign the next number or correct it. A duplicate number is refused and the message names the order that already has it.",
      "Settings reorganized into tabs: General (delivery fee, pricing password), Emails (grouped by orders, deliveries, approvals), Storefront (header logo, menu) and Access (storefront staff, app connection).",
      "Removed unused settings: the menu buttons (the new header doesn't use them) and the background logo watermark.",
      "Storefront project pages now show the store's favicon and a \"ProjectClad\" title in the browser tab.",
    ],
  },
  {
    version: "projectclad-121",
    date: "2026-12-07",
    title: "Calculator Edit part fix",
    notes: [
      "Edit part no longer fills every L box with the length (120). Each box gets its own saved value again.",
    ],
  },
  {
    version: "projectclad-119",
    date: "2026-12-07",
    title: "Delivery settings per order",
    notes: [
      "An order's own delivery choice, address and fee now win over the project default everywhere: emails, invoices, PDFs, the Shopify draft order and exports.",
      "Staff can set a delivery cost per delivery on each order (blank uses the shop fee, 0 is free).",
      "Order lines show the customer's own colour name (e.g. Slate Grey).",
      "Change on an order opens Delivery & status on the Plan tab with Delivery (this order) selected. Mark paid was removed: use Order status → Order complete.",
    ],
  },
  {
    version: "projectclad-118",
    date: "2026-11-30",
    title: "Glass Steel pages and cart Order now",
    notes: [
      "Storefront app pages restyled to match the Glass Steel theme.",
      "Order now button in the cart: save the cart to a project and place the order in one step.",
    ],
  },
];
