import { fitText } from "../fit.mjs";
import { Big } from "../parts/Big.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { tenses } from "../theme.mjs";

// One tense: its name, and its sign on the line of time. The sentence is the caption.
export function Rule({ frames, scene, look, room }) {
  const { name, colour } = tenses[scene.tense];
  const { padding } = look.panel;
  return (
    <>
      <Big
        size={fitText(name, { ...room, max: 240 })}
        colour={colour}
        style={{ position: "absolute", left: padding, top: padding - 24, width: room.width, lineHeight: 1.1 }}
      >
        {name}
      </Big>
      <Time look={look}>
        <Sign until={frames} tense={scene.tense} look={look} start={12} frames={60} />
      </Time>
    </>
  );
}
