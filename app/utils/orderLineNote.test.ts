import assert from "node:assert/strict";
import test from "node:test";

import {
  collectOrderLineNotes,
  orderLineNoteEditText,
  withOrderLineNote,
} from "./orderLineNote";

test("adds a Note property when the line has none", () => {
  const out = withOrderLineNote([{ name: "Gauge", value: "16" }], "Bend away from wall");
  assert.deepEqual(out, [
    { name: "Gauge", value: "16" },
    { name: "Note", value: "Bend away from wall" },
  ]);
});

test("rewrites an existing note in place and keeps its name", () => {
  const out = withOrderLineNote(
    [
      { name: "Additional Details", value: "old" },
      { name: "Length", value: "120" },
    ],
    "new text",
  );
  assert.deepEqual(out, [
    { name: "Additional Details", value: "new text" },
    { name: "Length", value: "120" },
  ]);
});

test("removes the note when the text is empty", () => {
  const out = withOrderLineNote(
    [
      { name: "Note", value: "old" },
      { name: "Gauge", value: "16" },
    ],
    "   ",
  );
  assert.deepEqual(out, [{ name: "Gauge", value: "16" }]);
});

test("updates the note inside the calculator payload, which is what displays", () => {
  const props = [
    {
      name: "__ooCalcPayload",
      value: JSON.stringify({ L1: "12", "Additional Details": "old" }),
    },
    { name: "Additional Details", value: "old" },
  ];
  const out = withOrderLineNote(props, "fresh note");
  assert.deepEqual(JSON.parse(out[0].value), { L1: "12", "Additional Details": "fresh note" });
  assert.deepEqual(out[1], { name: "Additional Details", value: "fresh note" });
  assert.equal(orderLineNoteEditText(out), "fresh note");
});

test("round-trips paragraphs through the edit text", () => {
  const text = "First paragraph\nstill first\n\nSecond paragraph";
  const out = withOrderLineNote([], text);
  assert.deepEqual(collectOrderLineNotes(out)[0].paragraphs, [
    "First paragraph\nstill first",
    "Second paragraph",
  ]);
  assert.equal(orderLineNoteEditText(out), text);
});
