// The on-screen sentence, with its key words in brackets: "Il pleuv[ait]." takes the
// scene's tense, "[a sonné|passe-compose]" names its own.
export const TENSES = ["imparfait", "passe-compose"];

export function parseMarks(show, defaultTense = null) {
  const pieces = [];
  let rest = show;
  const plain = (text) => {
    if (text.includes("]")) throw new Error(`"]" closes nothing in "${show}"`);
    if (text) pieces.push({ text, tense: null });
  };
  while (rest.includes("[")) {
    const open = rest.indexOf("[");
    const close = rest.indexOf("]", open);
    plain(rest.slice(0, open));
    if (close === -1) throw new Error(`a bracket is not closed in "${show}"`);
    const mark = rest.slice(open + 1, close);
    if (mark.includes("[")) throw new Error(`a bracket is inside another in "${show}"`);
    const [text, tense = defaultTense] = mark.split("|");
    if (!text.trim()) throw new Error(`a mark is empty in "${show}"`);
    if (tense === null) throw new Error(`"[${mark}]" names no tense`);
    if (!TENSES.includes(tense)) throw new Error(`"${tense}" is not a tense: use ${TENSES.join(" or ")}`);
    pieces.push({ text, tense });
    rest = rest.slice(close + 1);
  }
  plain(rest);
  return pieces;
}

// The two options of a question with a mark on what differs, usually the verb. The words
// they share at the start and at the end stay outside it.
export function markDifference(options, tense) {
  const [a, b] = options.map((option) => option.split(" "));
  // At least one word of each is left to mark.
  const most = Math.min(a.length, b.length) - 1;
  const shared = (limit, isSame) => {
    let count = 0;
    while (count < limit && isSame(count)) count += 1;
    return count;
  };
  const start = shared(most, (i) => a[i] === b[i]);
  const end = shared(most - start, (i) => a.at(-1 - i) === b.at(-1 - i));
  return [a, b].map((words) => {
    const marked = `[${words.slice(start, words.length - end).join(" ")}|${tense}]`;
    return [...words.slice(0, start), marked, ...words.slice(words.length - end)].join(" ");
  });
}

// The same sentence without its brackets, as it is said.
export function plainText(show) {
  return parseMarks(show, TENSES[0])
    .map((piece) => piece.text)
    .join("");
}

// The same again, each mark held together by no-break spaces: a sign is never cut in two
// by the end of a line, so text must be measured this way.
export function unbrokenText(show) {
  return parseMarks(show, TENSES[0])
    .map(({ text, tense }) => (tense ? text.replaceAll(" ", "\u00a0") : text))
    .join("");
}
