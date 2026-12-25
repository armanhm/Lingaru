import { useCurrentFrame } from "remotion";
import { SMALL } from "../layout.mjs";
import { typeset } from "../script/typography.mjs";
import { colours } from "../theme.mjs";
import { ease } from "./motion.mjs";

// A line under a big sentence: its meaning in English, or a note when it is said.
export function Small({ lang, from = 0, style, children }) {
  const shown = from === 0 ? 1 : ease(useCurrentFrame(), from, 10);
  return (
    <div
      lang={lang}
      style={{ marginTop: 32, textWrap: "balance", color: colours.quiet, fontSize: SMALL, lineHeight: 1.3, opacity: shown, ...style }}
    >
      {lang ? children : typeset(children)}
    </div>
  );
}
