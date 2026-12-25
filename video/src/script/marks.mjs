// The on-screen sentence, with its key words in brackets: "Il pleuv[ait]." takes the
// scene's idea, "[a sonné|passe-compose]" names its own.
export function parseMarks(show, defaultIdea = null) {
  const pieces = [];
  let rest = show;
  const plain = (text) => {
    if (text.includes("]")) throw new Error(`"]" closes nothing in "${show}"`);
    if (text) pieces.push({ text, idea: null });
  };
  while (rest.includes("[")) {
    const open = rest.indexOf("[");
    const close = rest.indexOf("]", open);
    plain(rest.slice(0, open));
    if (close === -1) throw new Error(`a bracket is not closed in "${show}"`);
    const mark = rest.slice(open + 1, close);
    if (mark.includes("[")) throw new Error(`a bracket is inside another in "${show}"`);
    const [text, idea = defaultIdea] = mark.split("|");
    if (!text.trim()) throw new Error(`a mark is empty in "${show}"`);
    if (idea === null) throw new Error(`"[${mark}]" names no idea`);
    pieces.push({ text, idea });
    rest = rest.slice(close + 1);
  }
  plain(rest);
  return pieces;
}

// Words, each with the space after it; an elided word ("j'") is a word of its own.
const wordsOf = (text) => text.split(/(?<=[ '])/);

// The two options of a question with a mark on what differs, usually the verb. The words
// they share at the start and at the end stay outside it.
export function markDifference(options, idea) {
  const [a, b] = options.map(wordsOf);
  // At least one word of each is left to mark.
  const most = Math.min(a.length, b.length) - 1;
  const shared = (limit, isSame) => {
    let count = 0;
    while (count < limit && isSame(count)) count += 1;
    return count;
  };
  const start = shared(most, (i) => a[i].trim() === b[i].trim());
  const end = shared(most - start, (i) => a.at(-1 - i) === b.at(-1 - i));
  return [a, b].map((words) => {
    const marked = words.slice(start, words.length - end).join("");
    const after = words.slice(words.length - end).join("");
    // The space after the marked words stays outside the mark; an elided word has none.
    const space = after && marked.slice(marked.trimEnd().length);
    return `${words.slice(0, start).join("")}[${marked.trimEnd()}|${idea}]${space}${after}`;
  });
}

// The two options of a question as they are drawn. `mark` names the words of the right one
// that the rule is about, when that is less than what differs.
export function markOptions({ options, answer, answerIdea, mark }) {
  const marked = markDifference(options, answerIdea);
  if (mark) marked[answer] = options[answer].split(mark).join(`[${mark}|${answerIdea}]`);
  return marked;
}

// The same sentence without its brackets, as it is said.
export function plainText(show) {
  return parseMarks(show, "")
    .map((piece) => piece.text)
    .join("");
}

// The same again, each mark held together by no-break spaces: a sign is never cut in two
// by the end of a line, so text must be measured this way.
export function unbrokenText(show) {
  return parseMarks(show, "")
    .map(({ text, idea }) => (idea === null ? text : text.replaceAll(" ", "\u00a0")))
    .join("");
}
