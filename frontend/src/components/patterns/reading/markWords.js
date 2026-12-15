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

const overlaps = (taken, start, end) => taken.some((t) => start < t.end && t.start < end);

export function markWords(text, items = []) {
  const source = text || "";
  const seen = new Set();
  const candidates = [];
  (items || []).forEach((item, index) => {
    const itemText = (item?.text || "").trim();
    if (!itemText) return;
    const key = itemText.replace(APOSTROPHES, "'").replace(SPACES, " ").toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ itemText, meaning: item.meaning || "", index });
  });
  // Longest first; equal lengths keep the items' own order.
  candidates.sort((a, b) => b.itemText.length - a.itemText.length || a.index - b.index);

  const taken = [];
  for (const { itemText, meaning, index } of candidates) {
    for (const match of source.matchAll(pattern(itemText))) {
      const start = match.index;
      const end = start + match[0].length;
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
