// Where things go inside the panel and how much room each text has. The scenes draw with
// these numbers and the check measures with them, so the two cannot disagree.
import { countLines, fitText, labelWidth } from "./fit.mjs";
import { arrange, isLabelAbove, labelAt, labelEnd, MOMENT } from "./ideas.mjs";
import { markDifference, parseMarks, plainText, unbrokenText } from "./script/marks.mjs";
import { OWN_CAPTION, SHAPES } from "./theme.mjs";

// Room to keep free above the line of time for a point and its label.
const ABOVE = 150;

const isTall = (type) => OWN_CAPTION.includes(type);
export const panelHeight = (type, { top, bottom, bottomTall }) => (isTall(type) ? bottomTall : bottom) - top;

// A shape as a scene of this type sees it.
export function lookOf(type, { strip, ...shape }) {
  return { ...shape, stripBottom: isTall(type) ? strip.tall : strip.short };
}

// The width of the panel, and the part of it that signs may take.
export const widthOf = ({ panel }) => panel.right - panel.left;
export const boxOf = (look) => ({ left: look.panel.padding, right: widthOf(look) - look.panel.padding });

// The room for text: inside the padding and above the line of time.
export const roomOf = (type, { panel, stripBottom }) => ({
  width: panel.right - panel.left - 2 * panel.padding,
  height: panelHeight(type, panel) - panel.padding - stripBottom - ABOVE,
});

export const isWide = (look) => look.width > look.height;

// Two forms to choose from. The room "ou" takes: between the columns in landscape, between
// the lines in portrait.
export const GAP = 160;
export const OR = 64;
export const OR_ROOM = { above: 30, line: 1.2 * OR, below: 12 };
const orHeight = OR_ROOM.above + OR_ROOM.line + OR_ROOM.below;

// Where each column of a landscape choice starts and ends, from the panel's left edge.
export function columns({ panel }) {
  const { padding } = panel;
  const width = (panel.right - panel.left - 2 * padding - GAP) / 2;
  return [padding, padding + width + GAP].map((left) => ({ left, right: left + width }));
}

// The room each form has, when the choice may take `height`.
function choiceRoom(look, height) {
  const [{ left, right }] = columns(look);
  const { panel } = look;
  return isWide(look)
    ? { width: right - left, height, max: 140 }
    : { width: panel.right - panel.left - 2 * panel.padding, height: (height - orHeight) / 2, max: 150 };
}

// The word the voice says between the two forms of a hook; null when there is none.
const JOINERS = ["ou", "et"];
export function joinerOf({ lines, options }) {
  const said = lines.join(" ").toLowerCase();
  const before = said.slice(0, said.indexOf(plainText(options[1]).toLowerCase())).trimEnd();
  const word = before.split(" ").at(-1);
  return JOINERS.includes(word) ? word : null;
}

// In a portrait hook a bar and a point have their own stretch of time beside the last words of
// their form. The words take this part of the width at most.
export const WORDS = 0.56;
export const hookHeight = ({ panel }) => panel.bottom - panel.top - 2 * panel.padding;

// The other signs need the whole width, so they stand under their form, in this height.
export const UNDER = { height: 204, line: 140, scale: 0.8 };
export const isTime = (ideas) => Object.values(ideas).some(({ sign }) => sign === "bar");

// The option cut before its first mark: "Le téléphone " and "[a sonné|passe-compose]". An
// elided word stays with the word it belongs to: "Si " and "j'[avais|imparfait]".
export const cutOption = (option) => {
  const at = option.lastIndexOf(" ", option.indexOf("[")) + 1;
  return [option.slice(0, at), option.slice(at)];
};

// The context of a question: smaller than the two forms, on one line above them.
export const CONTEXT = 68;
export const CONTEXT_ROOM = 1.25 * CONTEXT + 12;
export const contextFits = (scene, look) =>
  countLines(scene.context, roomOf(scene.type, look).width, CONTEXT) === 1;

// A translation or a note under a big sentence.
export const SMALL = 60;
const smallRoom = (text, width) => Math.max(2 * SMALL, 4 + 1.3 * SMALL * countLines(text, width, SMALL));

// Between the two sentences of a swap: the way the words go from one to the other.
export const SWAP_GAP = 76;

// A mistake has no line of time, so its panel is free from top to bottom: what is wrong,
// what is right, each under its heading.
export const HEADING_ROOM = 1.2 * SMALL + 10;
export const MISTAKE_GAP = 40;
export const mistakeHalf = ({ panel }) => (panelHeight("mistake", panel) - 2 * panel.padding) / 2;

// What is shown for each spoken line, with its marks. A note is said but is not part of it.
export function sentencesOf({ lines, show }) {
  const sentences = [];
  let rest = show;
  for (const line of lines) {
    // The shortest start of the marked text that says the whole line; never inside a mark.
    let end = 0;
    let said = 0;
    for (const { source, text } of piecesOf(rest)) {
      const wanted = line.length - said;
      end += text.length > wanted && source === text ? wanted : source.length;
      said += text.length;
      if (said >= line.length) break;
    }
    if (end > 0) sentences.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  return sentences;
}

// The marked text cut at its brackets; `text` is what a piece reads.
const piecesOf = (show) =>
  show
    .split(/(?=\[)|(?<=\])/)
    .filter(Boolean)
    .map((source) => ({ source, text: plainText(source) }));

// The texts a scene draws big, as they are drawn, each with its room.
export function bigTexts(scene, look, ideas) {
  const room = roomOf(scene.type, look);
  switch (scene.type) {
    case "hook": {
      if (isWide(look)) {
        return scene.options.map((option) => ({ text: unbrokenText(option), ...choiceRoom(look, room.height) }));
      }
      const form = choiceRoom(look, hookHeight(look));
      if (!isTime(ideas)) {
        return scene.options.map((option) => ({
          text: unbrokenText(option),
          ...form,
          height: form.height - UNDER.height,
        }));
      }
      const line = { ...form, height: form.height / 2 };
      return scene.options.flatMap((option) => {
        const [before, after] = cutOption(option);
        return [
          { text: plainText(before).trim(), ...line },
          { text: unbrokenText(after), ...line, width: form.width * WORDS },
        ];
      });
    }
    case "rule":
      return [{ text: ideas[scene.idea].label, ...room, max: 240 }];
    case "example":
      return [
        {
          text: unbrokenText(scene.show),
          width: room.width,
          height: room.height - smallRoom(scene.translation, room.width),
          max: 184,
        },
      ];
    case "both": {
      const height = room.height - (scene.note ? smallRoom(scene.note, room.width) : 0);
      return [{ text: sentencesOf(scene).map(unbrokenText).join("\n"), width: room.width, height, max: 168 }];
    }
    case "swap": {
      const height = room.height - smallRoom(scene.translation, room.width) - SWAP_GAP;
      return [{ text: [scene.from, scene.to].map(unbrokenText).join("\n"), width: room.width, height, max: 150 }];
    }
    case "mistake": {
      const height = mistakeHalf(look) - MISTAKE_GAP - HEADING_ROOM;
      return [scene.wrong, scene.right].map((text) => ({ text: unbrokenText(text), width: room.width, height, max: 190 }));
    }
    case "question": {
      const height = room.height - (scene.context ? CONTEXT_ROOM : 0);
      return markDifference(scene.options, scene.answerIdea).map((option) => ({
        text: unbrokenText(option),
        ...choiceRoom(look, height),
      }));
    }
    default:
      return [];
  }
}

// One size for all of them, the biggest that suits the longest.
export const bigSize = (scene, look, ideas) =>
  Math.min(...bigTexts(scene, look, ideas).map(({ text, ...room }) => fitText(text, room)));

export const looksOf = (type) => Object.values(SHAPES).map((shape) => lookOf(type, shape));

// The names beside the signs of a scene, and whether each has room for its one line.
export const LABEL = 60;
const LABEL_GAP = 24;
const NAMED = ["example", "swap", "question"];

export function labelsOf(scene, look, ideas) {
  const box = boxOf(look);
  const isBoth = scene.type === "both";
  if (!isBoth && !NAMED.includes(scene.type)) return [];
  const ids = isBoth
    ? [...new Set(parseMarks(scene.show).flatMap(({ idea }) => idea ?? []))]
    : [scene.idea ?? scene.answerIdea];
  const shown = ids.map((id) => ideas[id]);
  const places = isBoth ? arrange(shown.map(({ sign }) => sign), box) : [box];
  const labels = shown.map(({ label, sign }, i) => {
    const width = labelWidth(label, LABEL);
    const isAbove = isBoth && isLabelAbove(sign);
    const from = sign === "point" ? MOMENT * widthOf(look) - width / 2 : labelAt(sign, places[i].left);
    return { text: label, isAbove, from, to: from + width, end: Math.min(box.right, labelEnd(sign, places[i], isAbove)) };
  });
  return labels.map(({ text, isAbove, from, to, end }) => {
    const next = labels.find((other) => other.isAbove === isAbove && other.from > from);
    const most = Math.min(end, next ? next.from - LABEL_GAP : Infinity);
    return { text, fits: from >= box.left && to <= most };
  });
}
