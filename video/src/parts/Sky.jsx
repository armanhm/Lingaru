import { AbsoluteFill } from "remotion";
import { colours } from "../theme.mjs";

// The app's daytime sky (SkyBackdrop.jsx): a field, a glow near the top and a soft hill.
// The app's proportions suit a wide window. A tall picture shows far more sky above the
// panel, so its sun is only a hint: light added to the blue instead of a colour laid over
// it, which turns grey. Its hill is flatter and softer, to show no edge.
const WIDE = { glow: "70%", sun: 1, blend: "normal", hill: "150%", soft: 1 };
const TALL = { glow: "36%", sun: 0.8, blend: "screen", hill: "340%", soft: 2 };

export function Sky({ tall }) {
  const shape = tall ? TALL : WIDE;
  const { field, glow, glowOpacity, ground } = colours.sky;
  return (
    <AbsoluteFill style={{ background: field, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: "-10%",
          top: "-20%",
          width: "120%",
          height: shape.glow,
          borderRadius: "50%",
          background: glow,
          opacity: glowOpacity * shape.sun,
          mixBlendMode: shape.blend,
          filter: `blur(${130 * shape.soft}px)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: "50%",
          translate: "-50%",
          bottom: "-24%",
          width: shape.hill,
          height: "48%",
          borderRadius: "50%",
          background: ground,
          filter: `blur(${70 * shape.soft}px)`,
        }}
      />
    </AbsoluteFill>
  );
}
