import { useMemo } from "react";
import { AbsoluteFill, Html5Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Caption } from "./parts/Caption.jsx";
import { ease, steady } from "./parts/motion.mjs";
import { Panel } from "./parts/Panel.jsx";
import { Sky } from "./parts/Sky.jsx";
import { ABOVE } from "./parts/Time.jsx";
import { Example } from "./scenes/Example.jsx";
import { Hook } from "./scenes/Hook.jsx";
import { Outro } from "./scenes/Outro.jsx";
import { Question } from "./scenes/Question.jsx";
import { Rule } from "./scenes/Rule.jsx";
import { Timeline } from "./scenes/Timeline.jsx";
import { buildTimeline } from "./script/timeline.mjs";
import { FONT, OWN_CAPTION, SHAPES } from "./theme.mjs";

const SCENES = { hook: Hook, rule: Rule, example: Example, timeline: Timeline, question: Question, outro: Outro };

const isTall = (type) => OWN_CAPTION.includes(type);
const panelHeight = (type, { top, bottom, bottomTall }) => (isTall(type) ? bottomTall : bottom) - top;

// The first scene is there from the first frame, which is what a feed shows.
function Appear({ first, children }) {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{ opacity: first ? 1 : steady(frame, 0, 8) }}>{children}</AbsoluteFill>;
}

// Each recording at its time. The stills are made without a voice.
function Voice({ scenes }) {
  return scenes.flatMap((scene) =>
    scene.lines
      .filter(({ file }) => file)
      .map(({ from, frames, file }) => (
        <Sequence key={scene.from + from} from={scene.from + from} durationInFrames={frames} layout="none">
          <Html5Audio src={staticFile(file)} />
        </Sequence>
      )),
  );
}

export function Video({ script, voice, shape }) {
  const frame = useCurrentFrame();
  const { scenes } = useMemo(() => buildTimeline(script, voice), [script, voice]);
  const current = scenes.findLast(({ from }) => from <= frame);
  const { strip, ...shaped } = SHAPES[shape];
  const look = { ...shaped, stripBottom: isTall(current.type) ? strip.tall : strip.short };
  const box = look.panel;
  const before = scenes[Math.max(0, current.index - 1)];
  const height = interpolate(
    ease(frame, current.from, 14),
    [0, 1],
    [panelHeight(before.type, box), panelHeight(current.type, box)],
  );

  const Scene = SCENES[current.type];
  const time = { from: current.from, durationInFrames: current.frames };
  // The room for text: inside the padding and above the line of time.
  const room = {
    width: box.right - box.left - 2 * box.padding,
    height: panelHeight(current.type, box) - box.padding - look.stripBottom - ABOVE,
  };
  return (
    <AbsoluteFill style={{ fontFamily: `"${FONT}"` }}>
      <Voice scenes={scenes} />
      <Sky tall={look.height > look.width} />
      <Panel box={box} height={height}>
        <Sequence key={current.index} {...time} layout="none">
          <Appear first={current.index === 0}>
            <Scene {...current} look={look} room={room} />
          </Appear>
        </Sequence>
      </Panel>
      {!OWN_CAPTION.includes(current.type) && (
        <Sequence key={`caption-${current.index}`} {...time} layout="none">
          <Appear first={current.index === 0}>
            <Caption lines={current.lines} look={look} />
          </Appear>
        </Sequence>
      )}
    </AbsoluteFill>
  );
}
