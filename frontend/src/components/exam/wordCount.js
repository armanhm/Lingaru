// The server's word rule (backend/apps/exam_prep/writing.py, count_words): a
// run of non-space characters holding at least one letter or digit. The space
// set is Python's, which differs a little from JavaScript's \s.
// eslint-disable-next-line no-control-regex
const RUN = /[^\t-\r\u001c- \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function countWords(text) {
  return (text.match(RUN) ?? []).filter((run) => LETTER_OR_DIGIT.test(run)).length;
}

/** Where a count stands against a task's range; `n` is the words missing or extra. */
export function wordStatus(count, min, max) {
  if (count < min) return { kind: "under", n: min - count };
  if (count > max) return { kind: "over", n: count - max };
  return { kind: "within", n: 0 };
}
