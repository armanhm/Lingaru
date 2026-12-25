import { readFileSync } from "node:fs";
import { countLines, fits } from "../fit.mjs";
import { ideasOf, PAIRS, pairOf } from "../ideas.mjs";
import { bigTexts, contextFits, joinerOf, labelsOf, looksOf } from "../layout.mjs";
import { MIN_TEXT, OWN_CAPTION, SHAPES } from "../theme.mjs";
import { parseMarks, plainText } from "./marks.mjs";

const GRAMMAR = new URL("../../../data/grammar_booster_fr.json", import.meta.url);
const lessons = new Set(
  JSON.parse(readFileSync(GRAMMAR, "utf8")).categories.flatMap(({ topics }) => topics.map(({ slug }) => slug)),
);

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// Each kind of field: [is it right?, what it must be, may it be left out?].
const isText = (value) => typeof value === "string" && value.trim() !== "";
const TEXT = [isText, "a text that is not empty"];
const OPTIONAL_TEXT = [...TEXT, true];
const LINES = [
  (value) => Array.isArray(value) && value.length > 0 && value.every(isText),
  "a list of texts that are not empty",
];
const OPTIONS = [(value) => LINES[0](value) && value.length === 2, "a list of two texts"];
const IDEAS = [
  (value) =>
    Array.isArray(value) && value.length === 2 && value.every((idea) => isObject(idea) && ["id", "label", "sign"].every((field) => isText(idea[field]))),
  "two ideas, each with an id, a label and a sign",
];
const ANSWER = [(value) => value === 0 || value === 1, "0 or 1"];
const SECONDS = [(value) => typeof value === "number" && value > 0 && value <= 10, "a number of seconds, up to 10"];
const SCENES = [(value) => Array.isArray(value) && value.length > 0, "a list of scenes"];

const TOP = { slug: TEXT, title: TEXT, level: TEXT, lesson: TEXT, ideas: IDEAS, scenes: SCENES };
// "idea" is checked with the ideas of the video.
const IDEA = TEXT;
const SCENE_TYPES = {
  hook: { options: OPTIONS },
  rule: { idea: IDEA },
  example: { idea: IDEA, show: TEXT, translation: TEXT },
  swap: { idea: IDEA, from: TEXT, to: TEXT, translation: TEXT },
  both: { show: TEXT, note: OPTIONAL_TEXT },
  mistake: { idea: IDEA, wrong: TEXT, right: TEXT },
  question: {
    context: OPTIONAL_TEXT,
    options: OPTIONS,
    answer: ANSWER,
    answerIdea: IDEA,
    mark: OPTIONAL_TEXT,
    think: SECONDS,
    answerLines: LINES,
  },
  outro: {},
};

// Figure dash to horizontal bar, the minus sign, and hyphens that do not join two words.
const DASH = /[\u2012-\u2015\u2212]|--|(^|\s)-(\s|$)/;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;

function fieldErrors(object, fields) {
  const errors = [];
  for (const field of Object.keys(object)) {
    if (!Object.hasOwn(fields, field)) errors.push(`unknown field "${field}"`);
  }
  for (const [field, [isRight, expected, optional]] of Object.entries(fields)) {
    const value = object[field];
    if (value === undefined) {
      if (!optional) errors.push(`"${field}" is missing`);
    } else if (!isRight(value)) errors.push(`"${field}" must be ${expected}`);
    else if (field !== "scenes") {
      const text = [value].flat().map((part) => part.label ?? part).join("\n");
      if (DASH.test(text)) errors.push(`"${field}" has a dash: use a comma, a colon or two sentences`);
      if (EMOJI.test(text)) errors.push(`"${field}" has an emoji`);
      if (/ines$/.test(field) && /[[\]|]/.test(text)) errors.push(`"${field}" has a bracket: marks go in "show"`);
      if (/ines$/.test(field) && /[«»“”"]/.test(text)) errors.push(`"${field}" has quotation marks: the voice cannot say them`);
    }
  }
  return errors;
}

// The marks of a text shown on screen; an error goes to `errors`.
function readMarks(errors, ideas, field, text, idea) {
  try {
    const marks = parseMarks(text, idea).flatMap((piece) => piece.idea ?? []);
    const unknown = marks.find((mark) => !Object.hasOwn(ideas, mark));
    if (unknown !== undefined) throw new Error(`"${unknown}" is not an idea of this video: use ${namesOf(ideas)}`);
    return { said: plainText(text), marks };
  } catch (error) {
    errors.push(`"${field}": ${error.message}`);
    return null;
  }
}

const namesOf = (ideas) =>
  Object.keys(ideas)
    .map((id) => `"${id}"`)
    .join(" or ");

const NOT_MARKED = "marks no word: put the key words in brackets";

// What the picture of a scene reads, when its own words are the caption; undefined after an
// error.
const PICTURES = {
  example(errors, scene, read) {
    const show = read("show", scene.show, scene.idea);
    if (show?.marks.length === 0) errors.push(`"show" ${NOT_MARKED}`);
    return show?.said;
  },
  both(errors, scene, read) {
    const show = read("show", scene.show);
    if (show && new Set(show.marks).size < 2) errors.push('"show" must mark both ideas');
    return show && [show.said, scene.note];
  },
  swap(errors, scene, read) {
    if (scene.lines.length !== 2) errors.push('"lines" must be two: before and after');
    const sentences = ["from", "to"].map((field) => {
      const sentence = read(field, scene[field], scene.idea);
      if (sentence && sentence.marks.length !== 1) errors.push(`"${field}" must mark one group of words`);
      return sentence?.said;
    });
    if (errors.length > 0) return undefined;
    const other = sentences.findIndex((said, i) => said !== scene.lines[i]);
    if (other !== -1) {
      errors.push(`"${["from", "to"][other]}" reads "${sentences[other]}" but the voice says "${scene.lines[other]}"`);
    } else if (!isSameAround(scene.from, scene.to, scene.idea)) {
      errors.push('"from" and "to" must be the same outside their marks');
    }
    return undefined;
  },
};

// Whether two sentences have the same words around their marks. "j'" counts as "je", "n'" as
// "ne": what comes after them has changed.
function isSameAround(from, to, idea) {
  const [a, b] = [from, to].map((show) =>
    parseMarks(show, idea)
      .map((piece) => (piece.idea ? " " : piece.text))
      .join("")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+'?|[^\s\p{L}\p{N}]/gu) ?? [],
  );
  const isElided = (short, full) => short.endsWith("'") && ["e", "a", "i"].some((end) => short.slice(0, -1) + end === full);
  return a.length === b.length && a.every((word, i) => word === b[i] || isElided(word, b[i]) || isElided(b[i], word));
}

// The wrong sentence is only ever said after "On ne dit pas", and has no mark to admire.
function mistakeErrors(errors, scene, read) {
  const right = read("right", scene.right, scene.idea);
  if (/[[\]|]/.test(scene.wrong)) errors.push('"wrong" has a mark: only the right sentence has one');
  if (!right || errors.length > 0) return;
  if (right.marks.length === 0) errors.push(`"right" ${NOT_MARKED}`);
  if (right.said === scene.wrong) errors.push('"wrong" and "right" are the same');
  // Line by line, because the second line brings the tick.
  const lines = [`On ne dit pas : ${scene.wrong}.`, `On dit : ${right.said}.`];
  if (scene.lines.length !== 2 || lines.some((line, i) => line !== scene.lines[i])) {
    errors.push(`"lines" must be "${lines[0]}" and "${lines[1]}"`);
  }
}

// These words in a text, whole: "Il mange" is not in "Il mangeait".
const wordsIn = (words) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${words.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
const says = (text, words) => wordsIn(words).test(text);

// A caption with more lines than its shape has room for would run into the part of the
// picture that the social apps cover.
const fitsCaption = (line) =>
  Object.values(SHAPES).every(
    ({ caption }) => countLines(line, caption.right - caption.left, caption.size) <= caption.lines,
  );

function sceneErrors(scene, ideas) {
  if (!isObject(scene)) return ["must be an object with a type"];
  const { type, ...content } = scene;
  if (!Object.hasOwn(SCENE_TYPES, type)) {
    return [`unknown type: use ${Object.keys(SCENE_TYPES).join(", ")}`];
  }
  const errors = fieldErrors(content, { lines: LINES, ...SCENE_TYPES[type] });
  if (errors.length > 0) return errors;

  if (!OWN_CAPTION.includes(type)) {
    for (const line of [...scene.lines, ...(scene.answerLines ?? [])]) {
      if (!fitsCaption(line)) errors.push(`"${line}" is too long for a caption: split it into two lines`);
    }
  }
  const spoken = scene.lines.join(" ");
  const read = (field, text, idea) => readMarks(errors, ideas, field, text, idea);
  for (const field of ["idea", "answerIdea"]) {
    if (scene[field] && !Object.hasOwn(ideas, scene[field])) errors.push(`"${field}" must be ${namesOf(ideas)}`);
  }
  if (errors.length > 0) return errors;
  if (type === "mistake") mistakeErrors(errors, scene, read);
  if (type === "rule") {
    const { label } = ideas[scene.idea];
    // Its words, without a sign such as "+".
    const words = label.split(" ").filter((word) => /\p{L}/u.test(word));
    if (!words.every((word) => says(spoken, word))) {
      errors.push(`the voice must say "${label}", the name on the screen`);
    }
  }
  if (Object.hasOwn(PICTURES, type)) {
    const picture = [PICTURES[type](errors, scene, read)].flat().filter(Boolean).join(" ");
    if (picture && picture !== spoken) errors.push(`the picture reads "${picture}" but the voice says "${spoken}"`);
  }
  if (scene.context) {
    const words = scene.context.replace(/(\u2026|\.{3})$/, "").trim();
    if (!words) errors.push('"context" has no words');
    else if (!says(spoken, words)) {
      errors.push(`"context" reads "${words}" but the voice does not say it`);
    }
  }
  if (scene.options) {
    // A hook marks its two forms; a question must not give its answer away.
    const hooks = type === "hook" ? scene.options.map((option) => read("options", option)) : null;
    hooks?.forEach((hook, i) => {
      if (hook?.marks.length === 0) errors.push(`option "${scene.options[i]}" ${NOT_MARKED}`);
    });
    if (hooks && errors.length === 0) {
      const [a, b] = hooks.map(({ marks }) => new Set(marks));
      if (a.size > 1 || b.size > 1 || !a.isDisjointFrom(b)) errors.push("the two options must mark one idea each");
    }
    const said = hooks ? hooks.map((hook) => hook?.said) : scene.options;
    for (const option of said) {
      if (option && !says(spoken, option)) {
        errors.push(`option "${option}" is not in what the voice says`);
      }
    }
    if (said[0] && said[0] === said[1]) errors.push("the two options are the same");
    if (hooks && errors.length === 0 && !joinerOf(scene)) errors.push('the voice must join the two options with "ou" or "et"');
  }
  if (scene.mark) {
    const right = scene.options[scene.answer];
    if (right.split(scene.mark).length !== 2 || !says(right, scene.mark)) {
      errors.push(`"mark" must be words of "${right}", the right option, said there once`);
    }
  }
  if (scene.answerLines && errors.length === 0) {
    const right = scene.options[scene.answer];
    const wrong = scene.options[1 - scene.answer];
    const answer = scene.answerLines.join(" ");
    // One option may contain the other: the shorter one is looked for without the longer.
    const without = (text, words) => text.replace(wordsIn(words), "\n");
    const rightSaid = says(says(right, wrong) ? answer : without(answer, wrong), right);
    const wrongSaid = says(says(wrong, right) ? answer : without(answer, right), wrong);
    if (!rightSaid) errors.push(`"answerLines" must say "${right}", the right option`);
    else if (wrongSaid) errors.push(`"answerLines" says "${wrong}", the wrong option`);
  }
  if (errors.length > 0) return errors;

  // What is left to know: whether it all fits in both shapes.
  const looks = looksOf(type);
  if (scene.context && !looks.every((look) => contextFits(scene, look))) {
    errors.push('"context" is too long: it has one line');
  }
  const tooLong = looks.flatMap((look) => bigTexts(scene, look, ideas).filter(({ text, ...room }) => !fits(text, room)));
  for (const text of new Set(tooLong.map((big) => big.text.replaceAll("\u00a0", " ")))) {
    errors.push(`"${text}" does not fit, even at ${MIN_TEXT} px: make it shorter`);
  }
  const names = looks.flatMap((look) => labelsOf(scene, look, ideas).filter((label) => !label.fits));
  for (const name of new Set(names.map(({ text }) => text))) {
    errors.push(`the name "${name}" has no room beside its sign: make it shorter`);
  }
  return errors;
}

// Every error in a script, each naming the file and the scene. Empty when it is right.
export function checkScript(script, name) {
  if (!isObject(script)) return [`${name}: must be an object with scenes`];
  const errors = fieldErrors(script, TOP);
  if (isText(script.slug) && script.slug !== name) {
    errors.push(`slug "${script.slug}" must equal the file name "${name}"`);
  }
  if (isText(script.lesson) && !lessons.has(script.lesson)) {
    errors.push(`lesson "${script.lesson}" is not in data/grammar_booster_fr.json`);
  }
  if (errors.some((error) => error.startsWith('"ideas"'))) return errors.map((error) => `${name}: ${error}`);
  const [first, second] = script.ideas;
  if (first.id === second.id || first.label === second.label) errors.push('"ideas" must be two different ideas');
  if (!pairOf(first.sign, second.sign)) {
    errors.push(`"ideas" need a pair of signs: ${PAIRS.map(({ signs }) => signs.join(" and ")).join(", ")}`);
  }
  // Scenes are only read with ideas that are right.
  if (errors.some((error) => error.startsWith('"ideas"'))) return errors.map((error) => `${name}: ${error}`);
  const ideas = ideasOf(script.ideas);
  const scenes = Array.isArray(script.scenes) ? script.scenes : [];
  return [
    ...errors.map((error) => `${name}: ${error}`),
    ...scenes.flatMap((scene, i) =>
      sceneErrors(scene, ideas).map((error) => `${name}, scene ${i + 1} (${scene?.type ?? "no type"}): ${error}`),
    ),
  ];
}
