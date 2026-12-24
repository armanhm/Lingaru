import { useCurrentFrame } from "remotion";
import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { ease, steady } from "../parts/motion.mjs";
import { Sign, Time } from "../parts/Time.jsx";
import { FPS } from "../script/timeline.mjs";
import { typeset } from "../script/typography.mjs";
import { tenses } from "../theme.mjs";
import { Choice, choiceSize } from "./Choice.jsx";

// What differs between the two options, from the first word that is not the same.
function sameStart([a, b]) {
  const [left, right] = [a.split(" "), b.split(" ")];
  const same = left.findIndex((word, i) => word !== right[i]);
  return left.slice(0, same).map((word) => `${word} `).join("");
}

// A question to the viewer. While they think, time passes along its line; then the other
// form fades and the right one gets its sign.
export function Question({ frames, scene, answerFrom, look, room }) {
  const frame = useCurrentFrame();
  const faded = 1 - 0.72 * ease(frame, answerFrom, 16);
  const think = scene.think * FPS;
  // Time has passed a moment before the answer, so the wait has a visible end.
  const passed = steady(frame, answerFrom - think, think - 8);
  const size = choiceSize(scene.options, look, room.height);
  const start = sameStart(scene.options);
  return (
    <>
      <Choice look={look} height={room.height}>
        {scene.options.map((option, i) => {
          const right = i === scene.answer;
          return (
            <Big key={option} size={size} style={{ opacity: right ? 1 : faded }}>
              {right && frame >= answerFrom ? (
                <Marked
                  show={`${start}[${option.slice(start.length)}|${scene.answerTense}]`}
                  startAt={() => answerFrom}
                />
              ) : (
                typeset(option)
              )}
            </Big>
          );
        })}
      </Choice>
      <Time look={look} axis={passed}>
        <Sign
          until={frames}
          tense={scene.answerTense}
          look={look}
          start={answerFrom}
          label={tenses[scene.answerTense].name}
        />
      </Time>
    </>
  );
}
