import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  Form,
  useActionData,
  useLoaderData,
  useSearchParams,
} from "react-router";
import { ToolScope } from "../components/AdminToolStyles";
import { authenticate, sessionStorage } from "../shopify.server";
import prisma from "../db.server";
import { hashPassword } from "../utils/passwords.server";
import { extractNumericCustomerIdsFromText } from "../utils/customerTags.server";
import { listMediaImages } from "../utils/adminMedia.server";
import {
  DEFAULT_EMAIL_NOTIFICATION_PREFS,
  EMAIL_NOTIFICATION_KINDS,
  financeMutedFromSendAllowList,
  parseEmailNotificationSettingsJson,
  serializeEmailNotificationSettings,
  type EmailNotificationPrefs,
} from "../utils/emailNotificationPrefs";
import { listConfiguredFinanceEmails } from "../utils/financeEmailRecipients.server";
import {
  parseStorefrontNavLinksJson,
  STOREFRONT_APP_NAV_JSON_PLACEHOLDER,
} from "../utils/storefrontAppNav";
import {
  DEFAULT_SHOP_DELIVERY_FEE,
  parseDeliveryFeeFromForm,
} from "../utils/shopDeliveryFee";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const settings = await prisma.shopSettings.findUnique({
    where: { shop: session.shop },
  });
  const sessions = await sessionStorage.findSessionsByShop(session.shop);
  const offlineSession = sessions.find((stored) => !stored.isOnline);

  let mediaImages: Array<{ id: string; url: string; alt: string | null }> = [];
  let mediaError: string | null = null;
  try {
    mediaImages = await listMediaImages(session.shop);
  } catch (err) {
    mediaError =
      err instanceof Error ? err.message : "Could not load media library.";
  }

  const emailNotificationSettings = parseEmailNotificationSettingsJson(
    settings?.emailNotificationPrefsJson,
  );
  const financeRecipients = listConfiguredFinanceEmails();
  const financeMutedEmails = emailNotificationSettings.financeMutedEmails;
  const emailNotificationPrefs = emailNotificationSettings.prefs;

  return {
    emailNotificationPrefs,
    financeRecipients,
    financeMutedEmails,
    hasPricingPassword: Boolean(settings?.pricingPasswordHash),
    hasLogo: Boolean(settings?.logoDataUrl),
    mediaImages,
    mediaError,
    storefrontNavLinksJson: settings?.storefrontNavLinksJson ?? "",
    grantedScopes: offlineSession?.scope || "",
    appAdminCustomerIds: settings?.appAdminCustomerIds ?? "",
    globalStaffEmails: settings?.globalStaffEmails ?? "",
    deliveryFeeAmount:
      settings?.deliveryFeeAmount != null
        ? Number(settings.deliveryFeeAmount)
        : DEFAULT_SHOP_DELIVERY_FEE,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");
  const password = String(formData.get("pricingPassword") || "").trim();

  if (intent === "reset-sessions") {
    await prisma.session.deleteMany({ where: { shop: session.shop } });
    return { ok: true, sessionsCleared: true };
  }

  if (intent === "save-logo-from-media") {
    const mediaUrl = String(formData.get("logoMediaUrl") || "").trim();
    if (!mediaUrl) {
      return { logoError: "Please select an image from the media library." };
    }
    try {
      const res = await fetch(mediaUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch image: ${res.status}`);
      }
      const contentType = res.headers.get("content-type") || "image/png";
      const allowedTypes = [
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
      ];
      const mime = contentType.split(";")[0].trim().toLowerCase();
      if (!mime.startsWith("image/")) {
        return { logoError: "Selected file is not an image." };
      }
      const safeMime = allowedTypes.includes(mime) ? mime : "image/png";
      const arrayBuffer = await res.arrayBuffer();
      const base64 = Buffer.from(arrayBuffer).toString("base64");
      if (base64.length > 2800000) {
        return { logoError: "Image is too large. Max 2 MB recommended." };
      }
      const dataUrl = `data:${safeMime};base64,${base64}`;
      await prisma.shopSettings.upsert({
        where: { shop: session.shop },
        update: { logoDataUrl: dataUrl },
        create: { shop: session.shop, logoDataUrl: dataUrl },
      });
      return { ok: true, logoSaved: true };
    } catch (err) {
      console.error("Logo from media error:", err);
      const msg = err instanceof Error ? err.message : "Unknown error";
      return { logoError: `Failed to use image: ${msg}` };
    }
  }

  if (intent === "save-logo") {
    try {
      const file = formData.get("logo");
      const isFile = file instanceof File;
      if (!isFile || file.size === 0) {
        return {
          logoError: "Please select an image file (PNG, JPEG, GIF, or WebP).",
        };
      }
      if (file.size > 2 * 1024 * 1024) {
        return { logoError: "Image must be under 2 MB." };
      }
      const allowedTypes = [
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
      ];
      if (!allowedTypes.includes(file.type)) {
        return {
          logoError: "Please select an image file (PNG, JPEG, GIF, or WebP).",
        };
      }
      const bytes = await file.arrayBuffer();
      const base64 = Buffer.from(bytes).toString("base64");
      const dataUrl = `data:${file.type};base64,${base64}`;
      await prisma.shopSettings.upsert({
        where: { shop: session.shop },
        update: { logoDataUrl: dataUrl },
        create: { shop: session.shop, logoDataUrl: dataUrl },
      });
      return { ok: true, logoSaved: true };
    } catch (err) {
      console.error("Logo upload error:", err);
      const msg = err instanceof Error ? err.message : "Unknown error";
      return { logoError: `Upload failed: ${msg}. Please try again.` };
    }
  }

  if (intent === "remove-logo") {
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      update: { logoDataUrl: null },
      create: { shop: session.shop },
    });
    return { ok: true, logoRemoved: true };
  }

  if (intent === "save-storefront-nav-json") {
    const raw = String(formData.get("storefrontNavLinksJson") || "").trim();
    if (raw) {
      const parsed = parseStorefrontNavLinksJson(raw);
      if (!parsed) {
        return {
          storefrontNavJsonError:
            "Invalid JSON. Use an array of objects with label and url strings.",
        };
      }
    }
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      update: { storefrontNavLinksJson: raw || null },
      create: { shop: session.shop, storefrontNavLinksJson: raw || null },
    });
    return { ok: true, storefrontNavSaved: true };
  }

  if (intent === "save-email-notification-prefs") {
    const prefs: EmailNotificationPrefs = {
      ...DEFAULT_EMAIL_NOTIFICATION_PREFS,
    };
    for (const k of EMAIL_NOTIFICATION_KINDS) {
      prefs[k] = formData.get(`notify_${k}`) === "on";
    }
    const configured = listConfiguredFinanceEmails();
    const sendAllowList = formData
      .getAll("finance_send")
      .map((v) => String(v).trim())
      .filter(Boolean);
    const financeMutedEmails = financeMutedFromSendAllowList({
      configured,
      sendAllowList,
    });
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      update: {
        emailNotificationPrefsJson: serializeEmailNotificationSettings({
          prefs,
          financeMutedEmails,
        }),
      },
      create: {
        shop: session.shop,
        emailNotificationPrefsJson: serializeEmailNotificationSettings({
          prefs,
          financeMutedEmails,
        }),
      },
    });
    return { ok: true, emailNotificationPrefsSaved: true };
  }

  if (intent === "save-delivery-fee") {
    const { deliveryFeeToDecimal } =
      await import("../utils/shopDeliveryFee.server");
    const parsed = parseDeliveryFeeFromForm(
      String(formData.get("deliveryFeeAmount") || ""),
    );
    if (parsed == null) {
      return { deliveryFeeError: "Enter a valid delivery fee (0 or greater)." };
    }
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      update: { deliveryFeeAmount: deliveryFeeToDecimal(parsed) },
      create: {
        shop: session.shop,
        deliveryFeeAmount: deliveryFeeToDecimal(parsed),
      },
    });
    return { ok: true, deliveryFeeSaved: true };
  }

  if (intent === "save-app-admin-ids") {
    const raw = String(formData.get("appAdminCustomerIds") || "").trim();
    const emailsRaw = String(formData.get("globalStaffEmails") || "").trim();
    const extracted = extractNumericCustomerIdsFromText(raw);
    const ids = extracted.length ? extracted.join(", ") : raw || null;
    const globalStaffEmails = emailsRaw || null;
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      update: { appAdminCustomerIds: ids, globalStaffEmails },
      create: {
        shop: session.shop,
        appAdminCustomerIds: ids,
        globalStaffEmails,
      },
    });
    return { ok: true, appAdminIdsSaved: true };
  }

  if (intent === "clear" || !password) {
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      update: { pricingPasswordHash: null, pricingPasswordSalt: null },
      create: { shop: session.shop },
    });

    return { ok: true, cleared: true };
  }

  const { hash, salt } = hashPassword(password);

  await prisma.shopSettings.upsert({
    where: { shop: session.shop },
    update: { pricingPasswordHash: hash, pricingPasswordSalt: salt },
    create: {
      shop: session.shop,
      pricingPasswordHash: hash,
      pricingPasswordSalt: salt,
    },
  });

  return { ok: true, cleared: false };
};

type NotificationGroup = {
  heading: string;
  items: Array<{
    key: keyof EmailNotificationPrefs;
    title: string;
    hint: string;
  }>;
};

/* Grouped by when the email goes out. Every kind in EMAIL_NOTIFICATION_KINDS must appear once. */
const EMAIL_NOTIFICATION_GROUPS: NotificationGroup[] = [
  {
    heading: "Orders",
    items: [
      {
        key: "cartSave",
        title: "Cart saved to a project",
        hint: "To the project owner and notify list when parts are saved from the cart.",
      },
      {
        key: "orderPlacedCustomer",
        title: "Order placed: customer",
        hint: "Thank-you email to the customer (the owner when staff places the order for them).",
      },
      {
        key: "orderPlacedShop",
        title: "Order placed: shop copy",
        hint: "Operations copy, sent to PROJECTCLAD_SHOP_ORDER_NOTIFY_EMAIL.",
      },
    ],
  },
  {
    heading: "Deliveries",
    items: [
      {
        key: "fulfillmentOwner",
        title: "Delivered: customer",
        hint: "To the owner (and the person who placed the order, if not staff) after the delivery photo.",
      },
      {
        key: "fulfillmentFinance",
        title: "Delivered: finance",
        hint: "Invoice copy with order totals, to the finance recipients below.",
      },
    ],
  },
  {
    heading: "Approvals",
    items: [
      {
        key: "approvalRequest",
        title: "Submitted for review",
        hint: "To approvers when someone asks for a review.",
      },
      {
        key: "approvalApproved",
        title: "Order approved",
        hint: "To project members.",
      },
      {
        key: "approvalRejected",
        title: "Order rejected",
        hint: "To project members.",
      },
    ],
  },
  {
    heading: "Other",
    items: [
      {
        key: "projectStatus",
        title: "Project status updates",
        hint: "Reorder, edit order, delivery settings, move/copy. High volume, so off by default.",
      },
      {
        key: "projectDeleteBackup",
        title: "Project deleted: backup CSV",
        hint: "Automatic export when a customer deletes a project.",
      },
    ],
  },
];

const TABS = [
  { id: "general", label: "General" },
  { id: "emails", label: "Emails" },
  { id: "storefront", label: "Storefront" },
  { id: "access", label: "Access" },
] as const;
type TabId = (typeof TABS)[number]["id"];

type ActionData = Record<string, unknown> | undefined;

function Notice({
  ok,
  error,
}: {
  ok?: string | false | null;
  error?: string | false | null;
}) {
  if (error) return <s-banner tone="critical">{error}</s-banner>;
  if (ok) return <s-banner tone="success">{ok}</s-banner>;
  return null;
}

type MediaImage = { id: string; url: string; alt: string | null };

function MediaPicker({
  title,
  images,
  intent,
  field,
  onClose,
}: {
  title: string;
  images: MediaImage[];
  intent: string;
  field: string;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
    >
      <div
        style={{
          width: "min(980px, 100%)",
          maxHeight: "85vh",
          overflow: "auto",
          background: "#fff",
          borderRadius: 12,
          padding: 16,
          display: "grid",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <strong>{title}</strong>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <Form method="post" onSubmit={onClose}>
          <input type="hidden" name="intent" value={intent} />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))",
              gap: 8,
            }}
          >
            {images.map((img) => (
              <button
                key={img.id}
                type="submit"
                name={field}
                value={img.url}
                title="Use this image"
                style={{
                  height: "auto",
                  padding: 0,
                  overflow: "hidden",
                  background: "transparent",
                }}
              >
                <img
                  src={img.url}
                  alt={img.alt || "Media"}
                  style={{
                    width: "100%",
                    height: 110,
                    objectFit: "cover",
                    display: "block",
                  }}
                />
              </button>
            ))}
          </div>
        </Form>
      </div>
    </div>
  );
}

/** Storefront logo / background logo: upload, pick from Files, or remove. */
function LogoSetting(props: {
  heading: string;
  description: string;
  isSet: boolean;
  setLabel: string;
  maxLabel: string;
  uploadIntent: string;
  fileField: string;
  mediaIntent: string;
  mediaField: string;
  removeIntent: string;
  mediaImages: MediaImage[];
  mediaError: string | null;
  ok: string | null;
  error: string | null;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <s-section heading={props.heading}>
      <s-stack direction="block" gap="base">
        <Notice ok={props.ok} error={props.error} />
        <s-paragraph>{props.description}</s-paragraph>
        <div className="pc-at-row" style={{ alignItems: "center" }}>
          <s-badge tone={props.isSet ? "success" : "neutral"}>
            {props.isSet ? props.setLabel : "Not set"}
          </s-badge>
          {props.isSet ? (
            <Form
              method="post"
              onSubmit={(e) => {
                if (
                  !window.confirm(`Remove the ${props.heading.toLowerCase()}?`)
                )
                  e.preventDefault();
              }}
            >
              <input type="hidden" name="intent" value={props.removeIntent} />
              <button type="submit" className="pc-at-danger pc-at-small">
                Remove
              </button>
            </Form>
          ) : null}
        </div>
        <div className="pc-at-row" style={{ alignItems: "center" }}>
          {props.mediaImages.length > 0 ? (
            <button type="button" onClick={() => setPicking(true)}>
              Choose from Files
            </button>
          ) : null}
          <Form
            method="post"
            encType="multipart/form-data"
            className="pc-at-row"
            style={{ alignItems: "center" }}
          >
            <input type="hidden" name="intent" value={props.uploadIntent} />
            <input
              name={props.fileField}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              required
            />
            <button type="submit" className="pc-at-primary">
              Upload
            </button>
          </Form>
        </div>
        <span className="pc-at-muted">
          {props.maxLabel}. PNG, JPEG, GIF or WebP.
          {props.mediaError
            ? ` Files library unavailable: ${props.mediaError}`
            : ""}
        </span>
        {picking && props.mediaImages.length > 0 ? (
          <MediaPicker
            title={`Choose the ${props.heading.toLowerCase()}`}
            images={props.mediaImages}
            intent={props.mediaIntent}
            field={props.mediaField}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </s-stack>
    </s-section>
  );
}

export default function Settings() {
  const {
    emailNotificationPrefs,
    financeRecipients,
    financeMutedEmails,
    hasPricingPassword,
    hasLogo,
    mediaImages,
    mediaError,
    storefrontNavLinksJson,
    grantedScopes,
    appAdminCustomerIds,
    globalStaffEmails,
    deliveryFeeAmount,
  } = useLoaderData<typeof loader>();
  const ad = useActionData<typeof action>() as ActionData;
  const has = (key: string) => Boolean(ad && key in ad && ad[key]);
  const text = (key: string) =>
    ad && typeof ad[key] === "string" ? (ad[key] as string) : null;

  const [searchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const tab: TabId = TABS.some((t) => t.id === rawTab)
    ? (rawTab as TabId)
    : "general";

  return (
    <s-page heading="Settings">
      <s-section>
        <s-stack direction="inline" gap="small-200">
          {TABS.map((t) => (
            <s-button
              key={t.id}
              variant={t.id === tab ? "primary" : "secondary"}
              href={`/app/settings?tab=${t.id}`}
            >
              {t.label}
            </s-button>
          ))}
        </s-stack>
      </s-section>

      <ToolScope>
        {tab === "general" ? (
          <>
            <s-section heading="Delivery fee">
              <s-stack direction="block" gap="base">
                <Notice
                  ok={has("deliveryFeeSaved") && "Delivery fee saved."}
                  error={text("deliveryFeeError")}
                />
                <s-paragraph>
                  Flat fee (CAD) for each delivery on the storefront. Pickups
                  are free. If it&apos;s never been set, $
                  {DEFAULT_SHOP_DELIVERY_FEE.toFixed(2)} is used. A different
                  fee can still be set on a single order.
                </s-paragraph>
                <Form method="post" className="pc-at-row">
                  <input
                    type="hidden"
                    name="intent"
                    value="save-delivery-fee"
                  />
                  <label className="pc-at-field" style={{ flex: "0 0 180px" }}>
                    <span>Fee per delivery ($)</span>
                    <input
                      className="pc-at-input"
                      type="number"
                      name="deliveryFeeAmount"
                      min={0}
                      step={0.01}
                      required
                      defaultValue={deliveryFeeAmount.toFixed(2)}
                    />
                  </label>
                  <button type="submit" className="pc-at-primary">
                    Save
                  </button>
                </Form>
              </s-stack>
            </s-section>

            <s-section heading="Pricing password">
              <s-stack direction="block" gap="base">
                <Notice
                  ok={
                    ad && "cleared" in ad
                      ? ad.cleared
                        ? "Pricing password removed. Prices are now visible without a password."
                        : "Pricing password saved."
                      : null
                  }
                />
                <s-paragraph>
                  Customers enter this password to see prices on their projects.
                </s-paragraph>
                <div className="pc-at-row" style={{ alignItems: "center" }}>
                  <s-badge tone={hasPricingPassword ? "success" : "neutral"}>
                    {hasPricingPassword
                      ? "Password set"
                      : "No password: prices are visible"}
                  </s-badge>
                </div>
                <div className="pc-at-row">
                  <Form method="post" className="pc-at-row">
                    <label
                      className="pc-at-field"
                      style={{ flex: "0 0 260px" }}
                    >
                      <span>
                        {hasPricingPassword ? "New password" : "Password"}
                      </span>
                      <input
                        className="pc-at-input"
                        name="pricingPassword"
                        type="password"
                        required
                        autoComplete="new-password"
                      />
                    </label>
                    <button
                      type="submit"
                      name="intent"
                      value="save"
                      className="pc-at-primary"
                    >
                      Save password
                    </button>
                  </Form>
                  {hasPricingPassword ? (
                    <Form
                      method="post"
                      onSubmit={(e) => {
                        if (
                          !window.confirm(
                            "Remove the pricing password? Prices will be visible to everyone.",
                          )
                        ) {
                          e.preventDefault();
                        }
                      }}
                    >
                      <button
                        type="submit"
                        name="intent"
                        value="clear"
                        className="pc-at-danger"
                      >
                        Remove password
                      </button>
                    </Form>
                  ) : null}
                </div>
              </s-stack>
            </s-section>
          </>
        ) : null}

        {tab === "emails" ? (
          <s-section heading="Automatic emails">
            <Form method="post">
              <input
                type="hidden"
                name="intent"
                value="save-email-notification-prefs"
              />
              <s-stack direction="block" gap="base">
                <Notice
                  ok={
                    has("emailNotificationPrefsSaved") &&
                    "Email settings saved."
                  }
                />
                <s-paragraph>
                  Untick an email to stop sending it. The action itself still
                  happens (for example, a review can still be submitted).
                  Emailing a project CSV from Orders → Projects isn&apos;t
                  affected.
                </s-paragraph>
                {EMAIL_NOTIFICATION_GROUPS.map((group) => (
                  <div key={group.heading} className="pc-at-card">
                    <p className="pc-at-subhead" style={{ marginBottom: 10 }}>
                      {group.heading}
                    </p>
                    <div className="pc-at-checks">
                      {group.items.map((item) => (
                        <label key={item.key} aria-label={item.title}>
                          <input
                            type="checkbox"
                            name={`notify_${item.key}`}
                            defaultChecked={emailNotificationPrefs[item.key]}
                          />
                          <span>
                            <strong>{item.title}</strong>
                            <small>{item.hint}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                    {group.heading === "Deliveries" ? (
                      <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
                        <p className="pc-at-subhead">Finance recipients</p>
                        <span className="pc-at-muted">
                          Untick an address to stop sending it finance emails.
                          The list comes from PROJECTCLAD_FINANCE_EMAIL on the
                          server.
                        </span>
                        {financeRecipients.length === 0 ? (
                          <span className="pc-at-muted">
                            No finance recipients configured.
                          </span>
                        ) : (
                          <div className="pc-at-checks">
                            {financeRecipients.map((email) => {
                              const muted = financeMutedEmails.includes(
                                email.trim().toLowerCase(),
                              );
                              return (
                                <label key={email}>
                                  <input
                                    type="checkbox"
                                    name="finance_send"
                                    value={email}
                                    defaultChecked={!muted}
                                  />
                                  <span>
                                    {email}
                                    {muted ? (
                                      <small>
                                        Currently not receiving finance emails
                                      </small>
                                    ) : null}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                ))}
                <div>
                  <button type="submit" className="pc-at-primary">
                    Save email settings
                  </button>
                </div>
              </s-stack>
            </Form>
          </s-section>
        ) : null}

        {tab === "storefront" ? (
          <>
            <LogoSetting
              heading="Header logo"
              description="Shown at the top of the Projects and project pages."
              isSet={hasLogo}
              setLabel="Logo set"
              maxLabel="Up to 2 MB"
              uploadIntent="save-logo"
              fileField="logo"
              mediaIntent="save-logo-from-media"
              mediaField="logoMediaUrl"
              removeIntent="remove-logo"
              mediaImages={mediaImages}
              mediaError={mediaError}
              ok={
                has("logoSaved")
                  ? "Header logo saved."
                  : has("logoRemoved")
                    ? "Header logo removed."
                    : null
              }
              error={text("logoError")}
            />

            <s-section heading="Storefront menu">
              <Form method="post">
                <input
                  type="hidden"
                  name="intent"
                  value="save-storefront-nav-json"
                />
                <s-stack direction="block" gap="base">
                  <Notice
                    ok={has("storefrontNavSaved") && "Menu saved."}
                    error={text("storefrontNavJsonError")}
                  />
                  <s-paragraph>
                    Optional. Paste a JSON list of links to match the theme
                    header exactly; it replaces the default menu. Search,
                    account and cart always stay. Leave empty to use the
                    default.
                  </s-paragraph>
                  <details open={Boolean(storefrontNavLinksJson.trim())}>
                    <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                      {storefrontNavLinksJson.trim()
                        ? "Edit menu JSON"
                        : "Show menu JSON"}
                    </summary>
                    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                      <span className="pc-at-muted">
                        Each item has a label and url. Add{" "}
                        <code>{'"links": [{ "label": …, "url": … }]'}</code> to
                        an item for a dropdown.
                      </span>
                      <textarea
                        className="pc-at-input pc-at-mono"
                        name="storefrontNavLinksJson"
                        rows={10}
                        defaultValue={storefrontNavLinksJson}
                        placeholder={STOREFRONT_APP_NAV_JSON_PLACEHOLDER}
                      />
                      <div>
                        <button type="submit" className="pc-at-primary">
                          Save menu
                        </button>
                      </div>
                    </div>
                  </details>
                </s-stack>
              </Form>
            </s-section>
          </>
        ) : null}

        {tab === "access" ? (
          <>
            <s-section heading="Storefront staff">
              <Form method="post">
                <input type="hidden" name="intent" value="save-app-admin-ids" />
                <s-stack direction="block" gap="base">
                  <Notice ok={has("appAdminIdsSaved") && "Staff saved."} />
                  <s-paragraph>
                    Staff see every project on the storefront and can edit all
                    of them. Add their customer email or customer ID (you can
                    paste the customer&apos;s admin link). If both lists are
                    empty, customers tagged <code>admin</code> or{" "}
                    <code>staff</code> count as staff.
                  </s-paragraph>
                  <div className="pc-at-row" style={{ alignItems: "stretch" }}>
                    <label
                      className="pc-at-field"
                      style={{ flex: "1 1 280px" }}
                    >
                      <span>Staff emails (one per line)</span>
                      <textarea
                        className="pc-at-input pc-at-mono"
                        name="globalStaffEmails"
                        rows={4}
                        defaultValue={globalStaffEmails}
                        placeholder="ops@example.com"
                      />
                    </label>
                    <label
                      className="pc-at-field"
                      style={{ flex: "1 1 280px" }}
                    >
                      <span>Staff customer IDs</span>
                      <textarea
                        className="pc-at-input pc-at-mono"
                        name="appAdminCustomerIds"
                        rows={4}
                        defaultValue={appAdminCustomerIds}
                        placeholder="7012345678901, 7123456789012"
                      />
                    </label>
                  </div>
                  <div>
                    <button type="submit" className="pc-at-primary">
                      Save staff
                    </button>
                  </div>
                </s-stack>
              </Form>
            </s-section>

            <s-section heading="App connection">
              <s-stack direction="block" gap="base">
                <Notice
                  ok={
                    has("sessionsCleared") &&
                    "Sessions cleared. Reopen the app to reconnect."
                  }
                />
                <s-paragraph>
                  Only needed when Shopify asks you to reauthorize, or customer
                  details stop loading. Resetting signs the app out; reopen it
                  to reconnect.
                </s-paragraph>
                <span className="pc-at-muted">
                  Permissions:{" "}
                  {grantedScopes
                    ? grantedScopes.split(",").join(", ")
                    : "not connected yet"}
                </span>
                <Form
                  method="post"
                  onSubmit={(e) => {
                    if (
                      !window.confirm(
                        "Reset the app's sessions? You'll need to reopen the app.",
                      )
                    ) {
                      e.preventDefault();
                    }
                  }}
                >
                  <button
                    type="submit"
                    name="intent"
                    value="reset-sessions"
                    className="pc-at-danger"
                  >
                    Reset app sessions
                  </button>
                </Form>
              </s-stack>
            </s-section>
          </>
        ) : null}
      </ToolScope>
    </s-page>
  );
}
