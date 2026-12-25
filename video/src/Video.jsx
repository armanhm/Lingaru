import { useMemo } from "react";
import { AbsoluteFill, Html5Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { lookOf, panelHeight, roomOf } from "./layout.mjs";
import { ideasOf } from "./ideas.mjs";
import { Caption } from "./parts/Caption.jsx";
import { Ideas } from "./parts/ideas.jsx";
import { ease, steady } from "./parts/motion.mjs";
import { Panel } from "./parts/Panel.jsx";
import { Sky } from "./parts/Sky.jsx";
import { Both } from "./scenes/Both.jsx";
import { Example } from "./scenes/Example.jsx";
import { Hook } from "./scenes/Hook.jsx";
import { Mistake } from "./scenes/Mistake.jsx";
import { Outro } from "./scenes/Outro.jsx";
import { Question } from "./scenes/Question.jsx";
import { Rule } from "./scenes/Rule.jsx";
import { Swap } from "./scenes/Swap.jsx";
import { buildTimeline } from "./script/timeline.mjs";
import { FONT, OWN_CAPTION, SHAPES } from "./theme.mjs";

const SCENES = {
  hook: Hook,
  rule: Rule,
  example: Example,
  swap: Swap,
  both: Both,
  mistake: Mistake,
  question: Question,
  outro: Outro,
};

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
  const ideas = useMemo(() => ideasOf(script.ideas), [script]);
  const current = scenes.findLast(({ from }) => from <= frame);
  const look = lookOf(current.type, SHAPES[shape]);
  const box = look.panel;
  const before = scenes[Math.max(0, current.index - 1)];
  const height = interpolate(
    ease(frame, current.from, 14),
    [0, 1],
    [panelHeight(before.type, box), panelHeight(current.type, box)],
  );

  const Scene = SCENES[current.type];
  const time = { from: current.from, durationInFrames: current.frames };
  return (
    <Ideas.Provider value={ideas}>
      <AbsoluteFill style={{ fontFamily: `"${FONT}"` }}>
        <Voice scenes={scenes} />
        <Sky tall={look.height > look.width} />
        <Panel box={box} height={height}>
          <Sequence key={current.index} {...time} layout="none">
            <Appear first={current.index === 0}>
              <Scene {...current} look={look} room={roomOf(current.type, look)} />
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
    </Ideas.Provider>
  );
}
