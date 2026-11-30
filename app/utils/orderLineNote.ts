/**
 * Free-text notes on an order line (an upload part's Note, a calculator's
 * Additional Details). The project page shows them in full under the line tile.
 */
import {
  collectOrderLineSpecMap,
  isWrappingOrderLineNote,
  normalizeOrderSpecKey,
  type OrderLineProperty,
} from "./orderLineSpecs";

export type OrderLineNoteText = {
  key: string;
  paragraphs: string[];
};

/** Blank lines separate paragraphs; single line breaks stay inside one. */
export function splitOrderLineNoteParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

export function collectOrderLineNotes(
  properties: OrderLineProperty[] | null | undefined,
): OrderLineNoteText[] {
  if (!properties?.length) return [];
  const { map } = collectOrderLineSpecMap(properties);
  const notes: OrderLineNoteText[] = [];
  for (const [key, value] of map) {
    if (!isWrappingOrderLineNote(key)) continue;
    // An empty property is stored under its own name, which is not a note.
    if (normalizeOrderSpecKey(value) === key) continue;
    const paragraphs = splitOrderLineNoteParagraphs(value);
    if (paragraphs.length) notes.push({ key, paragraphs });
  }
  return notes;
}

/** The note as one editable text (paragraphs separated by a blank line). */
export function orderLineNoteEditText(
  properties: OrderLineProperty[] | null | undefined,
): string {
  return collectOrderLineNotes(properties)
    .map((note) => note.paragraphs.join("\n\n"))
    .join("\n\n");
}

const CALC_PAYLOAD_PROPERTY = "__ooCalcPayload";

/**
 * Line properties with the note set to `text` (empty removes it). A calculator line can carry
 * its note in two places — a plain property and a key inside the `__ooCalcPayload` JSON, which
 * wins when the line is displayed — so both are rewritten. With no note anywhere yet, a plain
 * `Note` property is added. Every other property is left exactly as it was.
 */
export function withOrderLineNote(
  properties: OrderLineProperty[] | null | undefined,
  text: string,
): OrderLineProperty[] {
  const next = text.replace(/\r\n?/g, "\n").trim();
  let placed = false;
  const out: OrderLineProperty[] = [];

  for (const property of properties ?? []) {
    if (property.name === CALC_PAYLOAD_PROPERTY && property.value) {
      try {
        const parsed = JSON.parse(property.value) as Record<string, unknown>;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          let touched = false;
          for (const key of Object.keys(parsed)) {
            if (!isWrappingOrderLineNote(normalizeOrderSpecKey(key))) continue;
            touched = true;
            if (next) parsed[key] = next;
            else delete parsed[key];
          }
          if (touched) {
            placed = placed || Boolean(next);
            out.push({ ...property, value: JSON.stringify(parsed) });
            continue;
          }
        }
      } catch {
        /* not JSON: keep as is */
      }
      out.push(property);
      continue;
    }
    if (isWrappingOrderLineNote(property.name)) {
      if (next && !out.some((p) => isWrappingOrderLineNote(p.name))) {
        out.push({ ...property, value: next });
        placed = true;
      }
      continue;
    }
    out.push(property);
  }

  if (next && !placed) out.push({ name: "Note", value: next });
  return out;
}
