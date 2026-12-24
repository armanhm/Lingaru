import { fitText } from "../fit.mjs";
import { colours } from "../theme.mjs";

// The room "ou" takes: between the columns in landscape, between the lines in portrait.
const GAP = 160;
const OR = 176;
export const isWide = (look) => look.width > look.height;

// Where each column of a landscape choice starts and ends, from the panel's left edge.
export function columns({ panel }) {
  const { padding } = panel;
  const width = (panel.right - panel.left - 2 * padding - GAP) / 2;
  return [padding, padding + width + GAP].map((left) => ({ left, right: left + width }));
}

// One size for both forms, the biggest that suits the longer one.
export function choiceSize(options, look, height) {
  const [{ left, right }] = columns(look);
  const { panel } = look;
  const box = isWide(look)
    ? { width: right - left, height, max: 140 }
    : { width: panel.right - panel.left - 2 * panel.padding, height: (height - OR) / 2, max: 150 };
  return Math.min(...options.map((option) => fitText(option, box)));
}

// Two forms to choose from: side by side in landscape, one over the other in portrait.
// They fill the top `height` of the panel's inside.
export function Choice({ look, height, children }) {
  const wide = isWide(look);
  const { padding } = look.panel;
  const [first, second] = children;
  return (
    <div
      style={{
        position: "absolute",
        left: padding,
        right: padding,
        top: padding,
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
          fontSize: 64,
          lineHeight: 1.2,
          padding: wide ? 0 : "40px 0 16px",
          textAlign: wide ? "center" : "left",
        }}
      >
        ou
      </div>
      {second}
    </div>
  );
}
