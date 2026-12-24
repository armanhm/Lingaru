import { AbsoluteFill } from "remotion";
import { colours } from "../theme.mjs";

// The app's daytime sky (SkyBackdrop.jsx): a field, a glow near the top and a soft hill.
// The app's proportions suit a wide window; a tall picture gets a lower glow and a flatter,
// softer hill, so neither shows an edge.
const WIDE = { glow: "70%", hill: "150%", soft: 1 };
const TALL = { glow: "52%", hill: "340%", soft: 2 };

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
          opacity: glowOpacity,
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
