import { fitText } from "../fit.mjs";
import { colours } from "../theme.mjs";

// The room "ou" takes: between the columns in landscape, between the lines in portrait.
const GAP = 160;
const OR = 64;
const OR_ROOM = { above: 30, line: 1.2 * OR, below: 12 };
const orHeight = OR_ROOM.above + OR_ROOM.line + OR_ROOM.below;

export const isWide = (look) => look.width > look.height;

// Where each column of a landscape choice starts and ends, from the panel's left edge.
export function columns({ panel }) {
  const { padding } = panel;
  const width = (panel.right - panel.left - 2 * padding - GAP) / 2;
  return [padding, padding + width + GAP].map((left) => ({ left, right: left + width }));
}

// The room each form has, when the choice may take `height`.
export function choiceRoom(look, height) {
  const [{ left, right }] = columns(look);
  const { panel } = look;
  return isWide(look)
    ? { width: right - left, height, max: 140 }
    : { width: panel.right - panel.left - 2 * panel.padding, height: (height - orHeight) / 2, max: 150 };
}

// One size for both forms, the biggest that suits the longer one.
export const choiceSize = (options, room) => Math.min(...options.map((option) => fitText(option, room)));

// Two forms to choose from: side by side in landscape, one over the other in portrait.
export function Choice({ look, top = look.panel.padding, height, children }) {
  const wide = isWide(look);
  const { padding } = look.panel;
  const [first, second] = children;
  return (
    <div
      style={{
        position: "absolute",
        left: padding,
        right: padding,
        top,
        height,
        display: "grid",
        gridTemplateColumns: wide ? `minmax(0, 1fr) ${GAP}px minmax(0, 1fr)` : "minmax(0, 1fr)",
        alignContent: "center",
        alignItems: "center",
      }}
    >
      {first}
      <div
        style={{
          color: colours.quiet,
          fontSize: OR,
          lineHeight: 1.2,
          padding: wide ? 0 : `${OR_ROOM.above}px 0 ${OR_ROOM.below}px`,
          textAlign: wide ? "center" : "left",
        }}
      >
        ou
      </div>
      {second}
    </div>
  );
}
