import { GAP, isWide, OR, OR_ROOM } from "../layout.mjs";
import { colours } from "../theme.mjs";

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
