// Where things go inside the panel and how much room each text has. The scenes draw with
// these numbers and the check measures with them, so the two cannot disagree.
import { countLines, fitText } from "./fit.mjs";
import { markDifference, plainText, unbrokenText } from "./script/marks.mjs";
import { OWN_CAPTION, SHAPES, tenses } from "./theme.mjs";

// Room to keep free above the line of time for a point and its label.
const ABOVE = 150;

const isTall = (type) => OWN_CAPTION.includes(type);
export const panelHeight = (type, { top, bottom, bottomTall }) => (isTall(type) ? bottomTall : bottom) - top;

// A shape as a scene of this type sees it.
export function lookOf(type, { strip, ...shape }) {
  return { ...shape, stripBottom: isTall(type) ? strip.tall : strip.short };
}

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

// In a portrait hook each form has its own stretch of time beside its last words. The words
// take this part of the width at most.
export const WORDS = 0.56;
export const hookHeight = ({ panel }) => panel.bottom - panel.top - 2 * panel.padding;

// The option cut before its first mark: "Le téléphone " and "[a sonné|passe-compose]".
export const cutOption = (option) => {
  const at = Math.max(0, option.indexOf("["));
  return [option.slice(0, at), option.slice(at)];
};

// The context of a question: smaller than the two forms, on one line above them.
export const CONTEXT = 68;
export const CONTEXT_ROOM = 1.25 * CONTEXT + 12;
export const contextFits = (scene, look) =>
  countLines(scene.context, roomOf(scene.type, look).width, CONTEXT) === 1;

export const TRANSLATION = 60;
const translationRoom = (text, width) =>
  Math.max(2 * TRANSLATION, 4 + 1.3 * TRANSLATION * countLines(text, width, TRANSLATION));

// The texts a scene draws big, as they are drawn, each with its room.
export function bigTexts(scene, look) {
  const room = roomOf(scene.type, look);
  switch (scene.type) {
    case "hook": {
      if (isWide(look)) {
        return scene.options.map((option) => ({ text: unbrokenText(option), ...choiceRoom(look, room.height) }));
      }
      const form = choiceRoom(look, hookHeight(look));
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
      return [{ text: tenses[scene.tense].name, ...room, max: 240 }];
    case "example":
      return [
        {
          text: unbrokenText(scene.show),
          width: room.width,
          height: room.height - translationRoom(scene.translation, room.width),
          max: 184,
        },
      ];
    case "timeline":
      return [{ text: unbrokenText(scene.show), ...room, max: 168 }];
    case "question": {
      const height = room.height - (scene.context ? CONTEXT_ROOM : 0);
      return markDifference(scene.options, scene.answerTense).map((option) => ({
        text: unbrokenText(option),
        ...choiceRoom(look, height),
      }));
    }
    default:
      return [];
  }
}

// One size for all of them, the biggest that suits the longest.
export const bigSize = (scene, look) => Math.min(...bigTexts(scene, look).map(({ text, ...room }) => fitText(text, room)));

export const looksOf = (type) => Object.values(SHAPES).map((shape) => lookOf(type, shape));
