import { colours } from "../theme.mjs";

const { fill, alpha } = colours.panel;
const background = `${fill}${Math.round(alpha * 255).toString(16)}`;

// The one light sheet of the video. It stays from the first scene to the last; only its
// foot moves, to leave room for a caption.
export function Panel({ box, height, children }) {
  return (
    <div
      style={{
        position: "absolute",
        left: box.left,
        top: box.top,
        width: box.right - box.left,
        height,
        borderRadius: box.radius,
        background,
        overflow: "hidden",
        boxShadow: `inset 0 0 0 2px ${colours.panelEdge}, 0 16px 56px -16px rgba(10, 20, 50, 0.18)`,
      }}
    >
      {children}
    </div>
  );
}
