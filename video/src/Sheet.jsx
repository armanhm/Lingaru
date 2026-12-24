import { AbsoluteFill, Freeze } from "remotion";
import { stillFrames } from "./script/stills.mjs";
import { buildTimeline } from "./script/timeline.mjs";
import { colours, SHAPES } from "./theme.mjs";
import { Video } from "./Video.jsx";

const GAP = 40;
const LAYOUT = {
  "16x9": { columns: 3, scale: 5 / 12 },
  "9x16": { columns: 5, scale: 5 / 12 },
};

function measure({ script, voice, shape }) {
  const stills = stillFrames(buildTimeline(script, voice));
  const { columns, scale } = LAYOUT[shape];
  const width = SHAPES[shape].width * scale;
  const height = SHAPES[shape].height * scale;
  return { stills, columns, scale, width, height };
}

export const sheetMetadata = ({ props }) => {
  const { stills, columns, width, height } = measure(props);
  return {
    // As long as the video: Remotion keeps a frozen frame inside the composition's length.
    durationInFrames: buildTimeline(props.script, props.voice).frames,
    width: GAP + columns * (width + GAP),
    height: GAP + Math.ceil(stills.length / columns) * (height + GAP),
  };
};

// Every still of a video in one picture, drawn by the video itself.
export function Sheet(props) {
  const { stills, columns, scale, width, height } = measure(props);
  return (
    <AbsoluteFill style={{ background: colours.canvas }}>
      {stills.map(({ name, frame }, i) => (
        <div
          key={name}
          style={{
            position: "absolute",
            left: GAP + (i % columns) * (width + GAP),
            top: GAP + Math.floor(i / columns) * (height + GAP),
            width,
            height,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              position: "relative",
              width: SHAPES[props.shape].width,
              height: SHAPES[props.shape].height,
              transform: `scale(${scale})`,
              transformOrigin: "0 0",
            }}
          >
            <Freeze frame={frame}>
              <Video {...props} />
            </Freeze>
          </div>
        </div>
      ))}
    </AbsoluteFill>
  );
}
