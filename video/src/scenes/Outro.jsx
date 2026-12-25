import { fitText } from "../fit.mjs";
import { PAIRS } from "../ideas.mjs";
import { Big } from "../parts/Big.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { Pair, Time } from "../parts/Time.jsx";
import { ADDRESS, colours } from "../theme.mjs";

const NAME = "Lingaru";

// The name, over the pair the video was about. The invitation is the caption.
export function Outro({ frames, look, room }) {
  const { padding } = look.panel;
  const ideas = Object.values(useIdeas());
  const [first, second] = PAIRS.flatMap(({ signs }) => signs).flatMap((sign) => ideas.filter((idea) => idea.sign === sign));
  return (
    <>
      <div style={{ position: "absolute", left: padding, top: padding - 40, width: room.width }}>
        <Big size={fitText(NAME, { ...room, height: room.height + 80, max: 320 })} style={{ lineHeight: 1.1 }}>
          {NAME}
        </Big>
        {ADDRESS && <div style={{ color: colours.quiet, fontSize: 60 }}>{ADDRESS}</div>}
      </div>
      <Time look={look}>
        <Pair first={first} second={second} starts={[0, 30]} until={frames} look={look} />
      </Time>
    </>
  );
}
