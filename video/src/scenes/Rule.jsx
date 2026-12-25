import { bigSize } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { typeset } from "../script/typography.mjs";

// One idea: its name, and its sign, bigger than anywhere else. The sentence is the caption.
export function Rule({ frames, scene, look, room }) {
  const ideas = useIdeas();
  const idea = ideas[scene.idea];
  const { padding } = look.panel;
  return (
    <>
      <Big
        size={bigSize(scene, look, ideas)}
        colour={idea.colour}
        style={{ position: "absolute", left: padding, top: padding - 24, width: room.width, lineHeight: 1.1 }}
      >
        {typeset(idea.label)}
      </Big>
      <Time look={look}>
        <Sign until={frames} idea={idea} look={look} start={12} frames={60} scale={1.5} />
      </Time>
    </>
  );
}
