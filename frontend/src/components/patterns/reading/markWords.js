/*
 * Which words of a reading text the page knows the meaning of.
 *
 * markWords(text, items) cuts `text` into segments:
 *   { type: "text", value }                     plain text
 *   { type: "word", value, meaning, index }     a word or phrase from `items`
 * where `value` is the text exactly as written in `text` and `index` is the
 * item's place in `items`. Joining every segment's value gives `text` back,
 * character for character.
 *
 * - Matching ignores case and is on whole words: a letter, a digit or an
 *   accent mark just before or after the match means it is part of a longer
 *   word, so it does not count. An apostrophe ends a word ("idée" is found in
 *   "l'idée"), and the straight and curly apostrophes match each other.
 * - An item of several words matches as a phrase, on one line: its spaces
 *   match any run of spaces or tabs, never a line break.
 * - Longest items first, so a phrase wins over a word inside it; then each
 *   item marks only its first occurrence that no longer item took.
 * - Text and items are compared in Unicode NFC, so "café" written with a
 *   combining accent matches "café" written with "é". The segments are
 *   still cut from `text` as given, whatever its form.
 * - Each text is marked once (two items with the same text, in any case,
 *   mark one place, the first item's). An item with no text, or a text that
 *   does not occur, marks nothing.
 */

const WORD_CHAR = "[\\p{L}\\p{M}\\p{N}]";
const APOSTROPHES = /['’]/g;
const SPACES = /\s+/g;

function pattern(itemText) {
  const escaped = itemText.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const body = escaped.replace(APOSTROPHES, "['’]").replace(SPACES, "[^\\S\\r\\n]+");
  return new RegExp(`(?<!${WORD_CHAR})${body}(?!${WORD_CHAR})`, "giu");
}

// `text` in NFC, and for each NFC index the index in `text` it came from.
// Each letter with its accent marks is normalised on its own, so a match,
// which never starts or ends beside an accent mark, starts and ends on such a
// group's edge, where the two texts line up.
function normalised(text) {
  let nfc = "";
  const from = [];
  for (const group of text.match(/\P{M}\p{M}*|\p{M}+/gu) || []) {
    const start = from.length === 0 ? 0 : from.at(-1).end;
    const piece = group.normalize("NFC");
    for (let i = 0; i < piece.length; i++) from.push({ at: start, end: start + group.length });
    nfc += piece;
  }
  const origin = (i) => (i < from.length ? from[i].at : text.length);
  return { nfc, origin };
}

const overlaps = (taken, start, end) => taken.some((t) => start < t.end && t.start < end);

export function markWords(text, items = []) {
  const source = text || "";
  const seen = new Set();
  const candidates = [];
  (items || []).forEach((item, index) => {
    const itemText = (item?.text || "").normalize("NFC").trim();
    if (!itemText) return;
    const key = itemText.replace(APOSTROPHES, "'").replace(SPACES, " ").toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ itemText, meaning: item.meaning || "", index });
  });
  // Longest first; equal lengths keep the items' own order.
  candidates.sort((a, b) => b.itemText.length - a.itemText.length || a.index - b.index);

  const { nfc, origin } = normalised(source);
  const taken = [];
  for (const { itemText, meaning, index } of candidates) {
    for (const match of nfc.matchAll(pattern(itemText))) {
      const start = origin(match.index);
      const end = origin(match.index + match[0].length);
      if (end > start && !overlaps(taken, start, end)) {
        taken.push({ start, end, meaning, index });
        break;
      }
    }
  }
  taken.sort((a, b) => a.start - b.start);

  const segments = [];
  let at = 0;
  for (const { start, end, meaning, index } of taken) {
    if (start > at) segments.push({ type: "text", value: source.slice(at, start) });
    segments.push({ type: "word", value: source.slice(start, end), meaning, index });
    at = end;
  }
  if (at < source.length) segments.push({ type: "text", value: source.slice(at) });
  return segments;
}

export default markWords;
