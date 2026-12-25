import { useCurrentFrame } from "remotion";
import { bigSize, CONTEXT, CONTEXT_ROOM } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { Marked } from "../parts/Marked.jsx";
import { ease, steady } from "../parts/motion.mjs";
import { Sign, Time } from "../parts/Time.jsx";
import { markDifference, unbrokenText } from "../script/marks.mjs";
import { FPS } from "../script/timeline.mjs";
import { typeset } from "../script/typography.mjs";
import { colours } from "../theme.mjs";
import { Choice } from "./Choice.jsx";

// A question to the viewer. While they think, time passes along its line; then the other
// form fades and the right one gets its sign.
export function Question({ frames, scene, answerFrom, look, room }) {
  const frame = useCurrentFrame();
  const idea = useIdeas()[scene.answerIdea];
  const faded = 1 - 0.72 * ease(frame, answerFrom, 16);
  const think = scene.think * FPS;
  // Time has passed a moment before the answer, so the wait has a visible end.
  const passed = steady(frame, answerFrom - think, think - 8);
  const { padding } = look.panel;
  const above = scene.context ? CONTEXT_ROOM : 0;
  const size = bigSize(scene, look);
  return (
    <>
      {scene.context && (
        <div
          style={{
            position: "absolute",
            left: padding,
            top: padding - 12,
            width: room.width,
            color: colours.text,
            fontSize: CONTEXT,
            fontWeight: 500,
            lineHeight: 1.25,
          }}
        >
          {typeset(scene.context)}
        </div>
      )}
      <Choice look={look} top={padding + above} height={room.height - above}>
        {markDifference(scene.options, scene.answerIdea).map((option, i) => {
          const right = i === scene.answer;
          return (
            <Big key={option} size={size} style={{ opacity: right ? 1 : faded }}>
              {right && frame >= answerFrom ? (
                <Marked show={option} startAt={() => answerFrom} />
              ) : (
                typeset(unbrokenText(option))
              )}
            </Big>
          );
        })}
      </Choice>
      <Time look={look} axis={passed} gone={ease(frame, answerFrom, 12)}>
        <Sign until={frames} idea={idea} look={look} start={answerFrom} label={idea.label} />
      </Time>
    </>
  );
}
