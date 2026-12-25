import { LINE_HEIGHT, TRACKING } from "../fit.mjs";
import { colours } from "../theme.mjs";

// The big words of a scene.
export function Big({ size, colour = colours.text, children, style }) {
  return (
    <div
      style={{
        color: colour,
        fontSize: size,
        fontWeight: 600,
        lineHeight: LINE_HEIGHT,
        letterSpacing: `${TRACKING}em`,
        textWrap: "balance",
        ...style,
      }}
    >
      {children}
    </div>
  );
}
