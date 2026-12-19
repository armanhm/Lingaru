/*
 * The sentence a tapped word was read in, to keep with it as its example.
 *
 * sentenceAround(text, start, end, max) gives the sentence of `text` that
 * holds the word at [start, end): from just after the previous ".", "!",
 * "?", "…" or line break to the next one (its marks kept), trimmed. When
 * that sentence is longer than `max` characters (a long or unpunctuated
 * text), it gives a `max`-character window of it around the word instead,
 * so the result is never longer than `max` and always holds the whole word.
 */

const END = /[.!?…\n]/;
const MARK = /[.!?…]/;
const SPACE = /\s/;

export function sentenceAround(text, start, end, max = 300) {
  const source = text || "";
  let from = Math.max(0, Math.min(start, source.length));
  let to = Math.max(from, Math.min(end, source.length));

  while (from > 0 && !END.test(source[from - 1])) from--;
  while (to < source.length && !END.test(source[to])) to++;
  while (to < source.length && MARK.test(source[to])) to++;
  while (from < start && SPACE.test(source[from])) from++;
  while (to > end && SPACE.test(source[to - 1])) to--;

  if (to - from <= max) return source.slice(from, to);

  // A window of `max` characters inside the sentence, the word in its middle.
  const wordEnd = Math.min(end, start + max);
  const room = max - (wordEnd - start);
  let left = Math.max(from, start - Math.floor(room / 2));
  const right = Math.min(to, left + max);
  left = Math.max(from, right - max);
  return source.slice(left, right).trim();
}

export default sentenceAround;
