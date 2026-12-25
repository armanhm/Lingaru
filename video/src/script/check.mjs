import { readFileSync } from "node:fs";
import { countLines, fits } from "../fit.mjs";
import { bigTexts, contextFits, looksOf } from "../layout.mjs";
import { MIN_TEXT, OWN_CAPTION, SHAPES } from "../theme.mjs";
import { parseMarks, plainText, TENSES } from "./marks.mjs";

const GRAMMAR = new URL("../../../data/grammar_booster_fr.json", import.meta.url);
const lessons = new Set(
  JSON.parse(readFileSync(GRAMMAR, "utf8")).categories.flatMap(({ topics }) => topics.map(({ slug }) => slug)),
);

// Each kind of field: [is it right?, what it must be, may it be left out?].
const isText = (value) => typeof value === "string" && value.trim() !== "";
const TEXT = [isText, "a text that is not empty"];
const OPTIONAL_TEXT = [...TEXT, true];
const LINES = [
  (value) => Array.isArray(value) && value.length > 0 && value.every(isText),
  "a list of texts that are not empty",
];
const OPTIONS = [(value) => LINES[0](value) && value.length === 2, "a list of two texts"];
const TENSE = [(value) => TENSES.includes(value), TENSES.map((tense) => `"${tense}"`).join(" or ")];
const ANSWER = [(value) => value === 0 || value === 1, "0 or 1"];
const SECONDS = [(value) => typeof value === "number" && value > 0 && value <= 10, "a number of seconds, up to 10"];
const SCENES = [(value) => Array.isArray(value) && value.length > 0, "a list of scenes"];

const TOP = { slug: TEXT, title: TEXT, level: TEXT, lesson: TEXT, scenes: SCENES };
const SCENE_TYPES = {
  hook: { options: OPTIONS },
  rule: { tense: TENSE },
  example: { tense: TENSE, show: TEXT, translation: TEXT },
  timeline: { show: TEXT },
  question: {
    context: OPTIONAL_TEXT,
    options: OPTIONS,
    answer: ANSWER,
    answerTense: TENSE,
    think: SECONDS,
    answerLines: LINES,
  },
  outro: {},
};

// Figure dash to horizontal bar, the minus sign, and hyphens that do not join two words.
const DASH = /[\u2012-\u2015\u2212]|--|(^|\s)-(\s|$)/;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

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
      const text = [value].flat().join(" ");
      if (DASH.test(text)) errors.push(`"${field}" has a dash: use a comma, a colon or two sentences`);
      if (EMOJI.test(text)) errors.push(`"${field}" has an emoji`);
      if (/ines$/.test(field) && /[[\]|]/.test(text)) errors.push(`"${field}" has a bracket: marks go in "show"`);
    }
  }
  return errors;
}

// The marks of a text shown on screen; an error goes to `errors`.
function readMarks(errors, field, text, tense) {
  try {
    const marked = new Set(parseMarks(text, tense).flatMap((piece) => piece.tense ?? []));
    return { said: plainText(text), marked };
  } catch (error) {
    errors.push(`"${field}": ${error.message}`);
    return null;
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

function sceneErrors(scene) {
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
  if (scene.show) {
    const read = readMarks(errors, "show", scene.show, scene.tense);
    if (read && read.said !== spoken) errors.push(`"show" reads "${read.said}" but the voice says "${spoken}"`);
    if (read?.marked.size === 0) errors.push('"show" marks no word: put the key words in brackets');
    else if (read && type === "timeline" && read.marked.size < TENSES.length) {
      errors.push('"show" must mark both tenses');
    }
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
    const said = scene.options.map((option) => {
      if (type !== "hook") return option;
      const read = readMarks(errors, "options", option);
      if (read?.marked.size === 0) errors.push(`option "${option}" marks no word: put the key words in brackets`);
      return read?.said;
    });
    for (const option of said) {
      if (option && !says(spoken, option)) {
        errors.push(`option "${option}" is not in what the voice says`);
      }
    }
    if (said[0] && said[0] === said[1]) errors.push("the two options are the same");
  }
  if (scene.answerLines) {
    const right = scene.options[scene.answer];
    const wrong = scene.options[1 - scene.answer];
    const answer = scene.answerLines.join(" ");
    // One option may contain the other, so the right one is taken out first.
    const rest = answer.replace(wordsIn(right), "\n");
    if (rest === answer) errors.push(`"answerLines" must say "${right}", the right option`);
    else if (says(rest, wrong)) errors.push(`"answerLines" says "${wrong}", the wrong option`);
  }
  if (errors.length > 0) return errors;

  // What is left to know: whether it all fits in both shapes.
  const looks = looksOf(type);
  if (scene.context && !looks.every((look) => contextFits(scene, look))) {
    errors.push('"context" is too long: it has one line');
  }
  const tooLong = looks.flatMap((look) => bigTexts(scene, look).filter(({ text, ...room }) => !fits(text, room)));
  for (const text of new Set(tooLong.map((big) => big.text.replaceAll("\u00a0", " ")))) {
    errors.push(`"${text}" does not fit, even at ${MIN_TEXT} px: make it shorter`);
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
  const scenes = Array.isArray(script.scenes) ? script.scenes : [];
  return [
    ...errors.map((error) => `${name}: ${error}`),
    ...scenes.flatMap((scene, i) =>
      sceneErrors(scene).map((error) => `${name}, scene ${i + 1} (${scene?.type ?? "no type"}): ${error}`),
    ),
  ];
}
