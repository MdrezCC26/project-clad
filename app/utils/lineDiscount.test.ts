import assert from "node:assert/strict";
import test from "node:test";
import {
  DISCOUNT_PROPERTY,
  LIST_PRICE_PROPERTY,
  readSavedLineDiscount,
  withoutSavedLineDiscount,
} from "./lineDiscount";

const props = [
  { name: "L1", value: "2" },
  { name: LIST_PRICE_PROPERTY, value: "32.19" },
  { name: DISCOUNT_PROPERTY, value: "Tester Product" },
];

test("reads the saved discount against the discounted unit price", () => {
  assert.deepEqual(readSavedLineDiscount(props, "27.37"), {
    listUnitPrice: 32.19,
    perUnitAmount: 4.82,
    title: "Tester Product",
  });
});

test("no discount note, or a price at/above list (staff override), means no discount", () => {
  assert.equal(readSavedLineDiscount([{ name: "L1", value: "2" }], "27.37"), null);
  assert.equal(readSavedLineDiscount(props, "32.19"), null);
  assert.equal(readSavedLineDiscount(props, "40"), null);
  assert.equal(readSavedLineDiscount(null, "27.37"), null);
});

test("untitled discount still reads, and the note can be removed", () => {
  const untitled = props.filter((p) => p.name !== DISCOUNT_PROPERTY);
  assert.equal(readSavedLineDiscount(untitled, 27.37)?.title, "Discount");
  assert.deepEqual(withoutSavedLineDiscount(props), [{ name: "L1", value: "2" }]);
});
