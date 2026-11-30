import assert from "node:assert/strict";
import test from "node:test";

import { computeProjectTotals, formatCad, projectStatusBucketKey } from "./projectTotals";

test("status mapping", () => {
  assert.equal(projectStatusBucketKey("draft"), "quoted");
  assert.equal(projectStatusBucketKey("pending_review"), "quoted");
  assert.equal(projectStatusBucketKey("ready_to_order"), "quoted");
  assert.equal(projectStatusBucketKey("ordered"), "ordered");
  assert.equal(projectStatusBucketKey("delivered"), "delivered");
  assert.equal(projectStatusBucketKey("paid"), "delivered");
  assert.equal(projectStatusBucketKey("something_else"), null);
});

test("totals count placed orders only; quotes are listed but not added", () => {
  const totals = computeProjectTotals([
    { orderLifecycleStatus: "draft", subtotal: 108.87, deliveryFee: 0 },
    { orderLifecycleStatus: "ordered", subtotal: 100, deliveryFee: 25 },
    { orderLifecycleStatus: "paid", subtotal: 38.27, deliveryFee: 0 },
  ]);
  assert.deepEqual(
    totals.buckets.map((b) => [b.label, b.count, b.subtotal]),
    [
      ["Quoted", 1, 108.87],
      ["Ordered", 1, 100],
      ["Delivered", 1, 38.27],
    ],
  );
  assert.equal(totals.placedCount, 2);
  assert.equal(totals.subtotal, 138.27);
  assert.equal(totals.delivery, 25);
  // Per order: (100 + 25) × 13% = 16.25, 38.27 × 13% = 4.98 (rounded) → 21.23
  assert.equal(totals.tax, 21.23);
  assert.equal(totals.total, 184.5);
});

test("tax matches the sum of per-order taxes, cent for cent", () => {
  const jobs = [
    { orderLifecycleStatus: "ordered", subtotal: 0.05, deliveryFee: 0 },
    { orderLifecycleStatus: "ordered", subtotal: 0.05, deliveryFee: 0 },
  ];
  // Each order rounds 0.0065 → 0.01; a single project-level rounding would give 0.01, not 0.02.
  assert.equal(computeProjectTotals(jobs).tax, 0.02);
});

test("empty buckets are left out and an empty project totals zero", () => {
  const totals = computeProjectTotals([]);
  assert.deepEqual(totals.buckets, []);
  assert.equal(totals.total, 0);
});

test("formatCad uses thousands separators and two decimals", () => {
  assert.equal(formatCad(1234.5), "$1,234.50");
  assert.equal(formatCad("94.2"), "$94.20");
  assert.equal(formatCad(null), "$0.00");
});
