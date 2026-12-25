const SPACE = /\s$/;
// After these, a word follows with no space.
const OPEN = /['’(]$/;
// These follow a word with no space.
const CLOSE = /^[.,)…]/;

/**
 * `value` with `phrase` put in at `at`, spaced from its neighbours, and where
 * the caret then goes: { text, caret }, ready for the next word. Nothing the
 * learner wrote is replaced.
 */
export function insertPhrase(value, at, phrase) {
  const before = value.slice(0, at);
  const after = value.slice(at);
  const lead = before === "" || SPACE.test(before) || OPEN.test(before) ? "" : " ";
  const tail = CLOSE.test(after) ? "" : " ";
  const put = lead + phrase + tail;
  return { text: before + put + after, caret: before.length + put.length };
}
