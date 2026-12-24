import { fitText } from "../fit.mjs";
import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { unbrokenText } from "../script/marks.mjs";
import { momentOf } from "../script/timeline.mjs";
import { colours, tenses } from "../theme.mjs";

const TRANSLATION = 60;

// A sentence with its key words marked, its meaning in English, and its place in time.
export function Example({ frames, scene, lines, look, room }) {
  const { padding } = look.panel;
  const startAt = (offset) => momentOf(lines, offset);
  const size = fitText(unbrokenText(scene.show), {
    width: room.width,
    height: room.height - 2 * TRANSLATION,
    max: 184,
  });
  return (
    <>
      <div style={{ position: "absolute", left: padding, top: padding - 28, width: room.width }}>
        <Big size={size}>
          <Marked show={scene.show} tense={scene.tense} startAt={startAt} />
        </Big>
        <div lang="en" style={{ marginTop: 32, color: colours.quiet, fontSize: TRANSLATION, lineHeight: 1.3 }}>
          {scene.translation}
        </div>
      </div>
      <Time look={look}>
        <Sign until={frames} tense={scene.tense} look={look} start={8} label={tenses[scene.tense].name} />
      </Time>
    </>
  );
}
