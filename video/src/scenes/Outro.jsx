import { fitText } from "../fit.mjs";
import { Big } from "../parts/Big.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { ADDRESS, colours } from "../theme.mjs";

const NAME = "Lingaru";

// The name, over the pair the video was about. The invitation is the caption.
export function Outro({ frames, look, room }) {
  const { padding } = look.panel;
  return (
    <>
      <div style={{ position: "absolute", left: padding, top: padding - 40, width: room.width }}>
        <Big size={fitText(NAME, { ...room, height: room.height + 80, max: 320 })} style={{ lineHeight: 1.1 }}>
          {NAME}
        </Big>
        {ADDRESS && <div style={{ color: colours.quiet, fontSize: 60 }}>{ADDRESS}</div>}
      </div>
      <Time look={look}>
        <Sign until={frames} tense="imparfait" look={look} start={0} />
        <Sign until={frames} tense="passe-compose" look={look} start={30} />
      </Time>
    </>
  );
}
