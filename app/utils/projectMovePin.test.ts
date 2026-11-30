import assert from "node:assert/strict";
import test from "node:test";
import { deliveryPinForMove } from "./projectMovePin";

const addr = (street: string) => ({
  shipAddress1: street,
  shipCity: "Ottawa",
  shipProvince: "ON",
  shipPostal: "K1A 0A1",
  shipCountry: "Canada",
});
const noAddr = {
  shipAddress1: null,
  shipCity: null,
  shipProvince: null,
  shipPostal: null,
  shipCountry: null,
};
const deliveryProject = (street: string) => ({ receiveMode: "delivery", ...addr(street) });
const pickupProject = { receiveMode: "pickup", ...noAddr };
const inheritJob = { deliveryMode: "inherit", fulfillmentMethod: null, ...noAddr };

test("inherit order moving between delivery projects keeps the old address", () => {
  const pin = deliveryPinForMove(inheritJob, deliveryProject("1 Old St"), deliveryProject("9 New Ave"));
  assert.ok(pin);
  assert.equal(pin.deliveryMode, "delivery");
  assert.equal(pin.shipAddress1, "1 Old St");
  assert.equal(pin.shipCity, "Ottawa");
});

test("inherit pickup order moving to a delivery project stays pickup", () => {
  const pin = deliveryPinForMove(inheritJob, pickupProject, deliveryProject("9 New Ave"));
  assert.ok(pin);
  assert.equal(pin.deliveryMode, "pickup");
  assert.equal(pin.shipAddress1, null);
});

test("inherit delivery order moving to a pickup project keeps delivering to the old address", () => {
  const pin = deliveryPinForMove(inheritJob, deliveryProject("1 Old St"), pickupProject);
  assert.ok(pin);
  assert.equal(pin.deliveryMode, "delivery");
  assert.equal(pin.shipAddress1, "1 Old St");
});

test("no change when both projects resolve the same way", () => {
  assert.equal(deliveryPinForMove(inheritJob, pickupProject, pickupProject), null);
  assert.equal(
    deliveryPinForMove(inheritJob, deliveryProject("1 Old St"), deliveryProject("1 Old St")),
    null,
  );
});

test("orders with their own address or explicit pickup are left alone", () => {
  const ownAddress = { deliveryMode: "delivery", fulfillmentMethod: "delivery", ...addr("5 Job Rd") };
  assert.equal(
    deliveryPinForMove(ownAddress, deliveryProject("1 Old St"), deliveryProject("9 New Ave")),
    null,
  );
  const pickup = { deliveryMode: "pickup", fulfillmentMethod: "pickup", ...noAddr };
  assert.equal(deliveryPinForMove(pickup, deliveryProject("1 Old St"), pickupProject), null);
});

test("delivery-mode order without its own address keeps the old project's address", () => {
  const job = { deliveryMode: "delivery", fulfillmentMethod: "delivery", ...noAddr };
  const pin = deliveryPinForMove(job, deliveryProject("1 Old St"), deliveryProject("9 New Ave"));
  assert.ok(pin);
  assert.equal(pin.shipAddress1, "1 Old St");
});
