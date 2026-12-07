import assert from "node:assert/strict";
import test from "node:test";
import { resolveJobDelivery, shipToLines } from "./jobDelivery";
import { deliveryFeePerDrop, totalDeliveryFeesFromPhases } from "./jobDeliveryPhases";

const projectDelivery = {
  receiveMode: "delivery",
  shipAddress1: "16 Rue Kennedy",
  shipCity: "Val De Monts",
  shipProvince: "QC",
  shipPostal: "J8N1K9",
  shipCountry: "Canada",
};

const orderAddress = {
  shipAddress1: "8 Bd de Lucerne",
  shipCity: "Gatineau",
  shipProvince: "QC",
  shipPostal: "J9H3S2",
  shipCountry: "Canada",
};

test("order's own delivery address wins over the project's", () => {
  const r = resolveJobDelivery(
    { deliveryMode: "delivery", ...orderAddress },
    projectDelivery,
    15,
  );
  assert.equal(r.method, "delivery");
  assert.equal(r.usesJobAddress, true);
  assert.equal(r.ship?.shipAddress1, "8 Bd de Lucerne");
  assert.deepEqual(shipToLines(r.ship), [
    "8 Bd de Lucerne",
    "Gatineau, QC, J9H3S2",
    "Canada",
  ]);
  assert.equal(r.fee, 15);
});

test("inherit follows the project, including later project changes", () => {
  const r = resolveJobDelivery({ deliveryMode: "inherit" }, projectDelivery, 15);
  assert.equal(r.method, "delivery");
  assert.equal(r.ship?.shipAddress1, "16 Rue Kennedy");
  assert.equal(r.fee, 15);

  const pickupProject = { ...projectDelivery, receiveMode: "pickup" };
  assert.equal(resolveJobDelivery({ deliveryMode: "inherit" }, pickupProject, 15).method, "pickup");
});

test("order set to pickup ignores a delivery project", () => {
  const r = resolveJobDelivery({ deliveryMode: "pickup" }, projectDelivery, 15);
  assert.equal(r.method, "pickup");
  assert.equal(r.fee, 0);
  assert.equal(r.ship, null);
});

test("legacy orders with only fulfillmentMethod=delivery still charge and ship", () => {
  const r = resolveJobDelivery(
    { deliveryMode: "inherit", fulfillmentMethod: "delivery" },
    { ...projectDelivery, receiveMode: "pickup" },
    15,
  );
  assert.equal(r.method, "delivery");
  assert.equal(r.fee, 15);
});

test("staff fee override replaces the shop fee, including $0", () => {
  const custom = resolveJobDelivery(
    { deliveryMode: "delivery", deliveryFeeOverride: "42.5", ...orderAddress },
    projectDelivery,
    15,
  );
  assert.equal(custom.fee, 42.5);
  assert.equal(custom.feeIsOverride, true);

  const free = resolveJobDelivery(
    { deliveryMode: "inherit", deliveryFeeOverride: 0 },
    projectDelivery,
    15,
  );
  assert.equal(free.fee, 0);
  assert.equal(free.feeIsOverride, true);
  assert.equal(deliveryFeePerDrop(free), 0);
});

test("delivery fees total one per-drop fee per confirmed drop", () => {
  const r = resolveJobDelivery(
    { deliveryMode: "delivery", deliveryFeeOverride: 40, ...orderAddress },
    projectDelivery,
    15,
  );
  const phases = [
    { hasPhoto: true, deliveryFeeAmount: 0 },
    { hasPhoto: true, deliveryFeeAmount: 15 },
    { hasPhoto: false, deliveryFeeAmount: 15 },
  ] as Parameters<typeof totalDeliveryFeesFromPhases>[0];
  assert.equal(totalDeliveryFeesFromPhases(phases, r), 80);
});
