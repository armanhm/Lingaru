import { useCurrentFrame } from "remotion";
import { typeset } from "../script/typography.mjs";
import { colours } from "../theme.mjs";

// What is being said, one line at a time, on the sky under the panel. A line stays until
// the next one starts.
export function Caption({ lines, look }) {
  const frame = useCurrentFrame();
  const { panel, caption } = look;
  const line = lines.findLast(({ from }) => from <= frame);
  return (
    <div
      style={{
        position: "absolute",
        left: panel.left + panel.padding,
        top: caption.top,
        width: panel.right - panel.left - 2 * panel.padding,
        color: colours.text,
        fontSize: caption.size,
        fontWeight: 500,
        lineHeight: 1.3,
        textWrap: "pretty",
      }}
    >
      {typeset(line.text)}
    </div>
  );
}
