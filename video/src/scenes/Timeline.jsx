import { bigSize } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { parseMarks } from "../script/marks.mjs";
import { momentOf } from "../script/timeline.mjs";
import { tenses } from "../theme.mjs";

// The frame at which the first words of a tense are said.
function whenSaid(scene, lines, tense) {
  let offset = 0;
  for (const piece of parseMarks(scene.show)) {
    if (piece.tense === tense) return momentOf(lines, offset);
    offset += piece.text.length;
  }
  return 0;
}

// Both tenses in one sentence: the point lands on the bar.
export function Timeline({ frames, scene, lines, look, room }) {
  const { padding } = look.panel;
  return (
    <>
      <Big
        size={bigSize(scene, look)}
        style={{ position: "absolute", left: padding, top: padding - 28, width: room.width }}
      >
        <Marked show={scene.show} startAt={(offset) => momentOf(lines, offset)} />
      </Big>
      <Time look={look}>
        <Sign
          until={frames}
          tense="imparfait"
          look={look}
          start={whenSaid(scene, lines, "imparfait")}
          label={tenses.imparfait.name}
        />
        <Sign
          until={frames}
          tense="passe-compose"
          look={look}
          start={whenSaid(scene, lines, "passe-compose")}
          label={tenses["passe-compose"].name}
        />
      </Time>
    </>
  );
}
