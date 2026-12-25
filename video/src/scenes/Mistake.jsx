import { useCurrentFrame } from "remotion";
import { bigSize, HEADING_ROOM, mistakeHalf, SMALL } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { ease } from "../parts/motion.mjs";
import { typeset } from "../script/typography.mjs";
import { colours } from "../theme.mjs";

const CROSS = "M -13 -13 L 13 13 M 13 -13 L -13 13";
const TICK = "M -15 1 L -4 12 L 16 -11";

// "On ne dit pas" with a cross, "On dit" with a tick.
function Heading({ colour, sign, children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 22, height: HEADING_ROOM, color: colour }}>
      <svg width={60} height={60} viewBox="-30 -30 60 60" fill="none" stroke={colour} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
        <circle r={26} strokeWidth={6} />
        <path d={sign} />
      </svg>
      <span style={{ fontSize: SMALL, fontWeight: 600, lineHeight: 1.2 }}>{children}</span>
    </div>
  );
}

// A common mistake and what to say instead. The wrong sentence is struck through, pale and
// under "On ne dit pas" from its first frame to its last, so no picture of it can be taken
// for a model. Only the right one is dark and marked.
export function Mistake({ scene, lines, look, room }) {
  const { padding } = look.panel;
  const size = bigSize(scene, look);
  const right = lines[1].from;
  const shown = ease(useCurrentFrame(), right, 10);
  const place = { position: "absolute", left: padding, width: room.width };
  return (
    <>
      <div style={{ ...place, top: padding }}>
        <Heading colour={colours.quiet} sign={CROSS}>
          On ne dit pas
        </Heading>
        <Big size={size} colour={colours.quiet} style={{ textDecoration: "line-through", textDecorationThickness: "0.08em", opacity: 0.62 }}>
          {typeset(scene.wrong)}
        </Big>
      </div>
      <div style={{ ...place, top: padding + mistakeHalf(look), opacity: shown }}>
        <Heading colour={colours.text} sign={TICK}>
          On dit
        </Heading>
        <Big size={size}>
          <Marked show={scene.right} idea={scene.idea} startAt={() => right + 12} />
        </Big>
      </div>
    </>
  );
}
