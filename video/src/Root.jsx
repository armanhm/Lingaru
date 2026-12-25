import "./parts/font.mjs";
import { Composition } from "remotion";
import { buildTimeline, FPS } from "./script/timeline.mjs";
import { Sheet, sheetMetadata } from "./Sheet.jsx";
import { SHAPES } from "./theme.mjs";
import { Video } from "./Video.jsx";

const files = require.context("../scripts", false, /\.json$/);
const scripts = files.keys().map((key) => files(key));

const videoMetadata = ({ props }) => ({
  durationInFrames: buildTimeline(props.script, props.voice).frames,
});

// Two videos per script, and one overview of its stills per shape.
export function Root() {
  return scripts.flatMap((script) =>
    Object.values(SHAPES).flatMap(({ name, width, height }) => [
      <Composition
        key={`${script.slug}-${name}`}
        id={`${script.slug}-${name}`}
        component={Video}
        defaultProps={{ script, voice: null, shape: name }}
        calculateMetadata={videoMetadata}
        width={width}
        height={height}
        fps={FPS}
      />,
      <Composition
        key={`${script.slug}-sheet-${name}`}
        id={`${script.slug}-sheet-${name}`}
        component={Sheet}
        defaultProps={{ script, voice: null, shape: name }}
        calculateMetadata={sheetMetadata}
        fps={FPS}
      />,
    ]),
  );
}
