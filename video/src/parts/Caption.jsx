import { useCurrentFrame } from "remotion";
import { typeset } from "../script/typography.mjs";
import { colours } from "../theme.mjs";

// What is being said, one line at a time, on the sky under the panel. A line stays until
// the next one starts.
export function Caption({ lines, look }) {
  const frame = useCurrentFrame();
  const { caption } = look;
  const line = lines.findLast(({ from }) => from <= frame);
  return (
    <div
      style={{
        position: "absolute",
        left: caption.left,
        top: caption.top,
        width: caption.right - caption.left,
        color: colours.text,
        fontSize: caption.size,
        fontWeight: 500,
        lineHeight: 1.3,
        textWrap: "balance",
        // Without kerning across the space: Onest closes it up in ". V".
        fontKerning: "none",
      }}
    >
      {typeset(line.text)}
    </div>
  );
}
