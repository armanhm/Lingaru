import { bigSize } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { Small } from "../parts/Small.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { momentOf } from "../script/timeline.mjs";

// A sentence with its key words marked, its meaning in English, and the sign of its idea.
export function Example({ frames, scene, lines, look, room }) {
  const { padding } = look.panel;
  const idea = useIdeas()[scene.idea];
  const startAt = (offset) => momentOf(lines, offset);
  return (
    <>
      <div style={{ position: "absolute", left: padding, top: padding - 28, width: room.width }}>
        <Big size={bigSize(scene, look)}>
          <Marked show={scene.show} idea={scene.idea} startAt={startAt} />
        </Big>
        <Small lang="en">{scene.translation}</Small>
      </div>
      <Time look={look}>
        <Sign until={frames} idea={idea} look={look} start={8} label={idea.label} />
      </Time>
    </>
  );
}
