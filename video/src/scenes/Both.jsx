import { bigSize, sentencesOf } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { Marked } from "../parts/Marked.jsx";
import { Small } from "../parts/Small.jsx";
import { Pair, Time } from "../parts/Time.jsx";
import { parseMarks, plainText } from "../script/marks.mjs";
import { momentOf } from "../script/timeline.mjs";

// The two ideas in the order they are said, each with the frame of its first words.
function inOrder(show, lines, ideas) {
  const starts = new Map();
  let offset = 0;
  for (const { text, idea } of parseMarks(show)) {
    if (idea && !starts.has(idea)) starts.set(idea, momentOf(lines, offset));
    offset += text.length;
  }
  return [...starts].map(([id, start]) => ({ idea: ideas[id], start }));
}

// Both ideas in one sentence or in two, each on a line of its own, and their two signs in one drawing.
export function Both({ frames, scene, lines, look, room }) {
  const { padding } = look.panel;
  const [first, second] = inOrder(scene.show, lines, useIdeas());
  const size = bigSize(scene, look);
  let said = 0;
  const sentences = sentencesOf(scene).map((show) => {
    const start = said;
    said += plainText(show).length + 1;
    return { show, start };
  });
  return (
    <>
      <div style={{ position: "absolute", left: padding, top: padding - 28, width: room.width }}>
        {sentences.map(({ show, start }) => (
          <Big key={start} size={size}>
            <Marked show={show} startAt={(offset) => momentOf(lines, start + offset)} />
          </Big>
        ))}
        {scene.note && <Small from={lines.at(-1).from}>{scene.note}</Small>}
      </div>
      <Time look={look}>
        <Pair
          first={first.idea}
          second={second.idea}
          starts={[first.start, second.start]}
          until={frames}
          look={look}
          labels
        />
      </Time>
    </>
  );
}
