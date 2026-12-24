import { useCurrentFrame } from "remotion";
import { typeset } from "../script/typography.mjs";
import { colours, tenses } from "../theme.mjs";
import { ease, fall } from "./motion.mjs";

const BAR = 48;
export const POINT = 104;
const RING = 12;
const LABEL = 60;
const FALL = 9;
const HEIGHT = 150;
// The time a sign takes to be drawn and to settle.
const DRAWN = 40;
// Room to keep free above the line of time for a point and its label.
export const ABOVE = 150;

// Where the point lands when nothing else decides it.
const MOMENT = 0.68;
const widthOf = ({ panel }) => panel.right - panel.left;

// Time runs through the foot of the panel, from edge to edge. The bar and the point are
// drawn on it, at the same height in every scene.
export function Time({ look, axis = 1, style, children }) {
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: look?.stripBottom, ...style }}>
      <div
        style={{
          position: "absolute",
          top: -4,
          width: `${axis * 100}%`,
          height: 8,
          background: colours.axis,
        }}
      />
      {children}
    </div>
  );
}

function Label({ colour, start, style, children }) {
  const shown = ease(useCurrentFrame(), start, 10);
  return (
    <div
      style={{
        position: "absolute",
        bottom: POINT / 2 + 26,
        color: colour,
        fontSize: LABEL,
        fontWeight: 600,
        lineHeight: 1.1,
        whiteSpace: "nowrap",
        opacity: shown,
        ...style,
      }}
    >
      {typeset(children)}
    </div>
  );
}

// What was going on: a bar that grows for as long as it lasts.
function Bar({ look, start, frames, label, left = look.panel.padding, right = widthOf(look) - left }) {
  const { colour } = tenses.imparfait;
  const drawn = ease(useCurrentFrame(), start, frames);
  if (drawn === 0) return null;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left,
          top: -BAR / 2,
          width: BAR + drawn * (right - left - BAR),
          height: BAR,
          borderRadius: BAR,
          background: colour,
        }}
      />
      {label && (
        <Label colour={colour} start={start} style={{ left }}>
          {label}
        </Label>
      )}
    </>
  );
}

// What happened: a point that lands at one moment.
function Point({ look, start, label, x = MOMENT * widthOf(look), drop = HEIGHT }) {
  const frame = useCurrentFrame();
  const { colour } = tenses["passe-compose"];
  const landed = start + FALL;
  const ring = ease(frame, landed, 16);
  const disc = {
    position: "absolute",
    left: x - POINT / 2,
    top: -POINT / 2,
    width: POINT,
    height: POINT,
    borderRadius: "50%",
  };
  if (frame < start) return null;
  return (
    <>
      <div
        style={{
          ...disc,
          border: `6px solid ${colour}`,
          opacity: frame < landed ? 0 : 0.5 * (1 - ring),
          transform: `scale(${1 + ring})`,
        }}
      />
      <div
        style={{
          ...disc,
          background: colour,
          boxShadow: `0 0 0 ${RING}px ${colours.panel.fill}`,
          transform: `translateY(${-drop * (1 - fall(frame, start, FALL))}px)`,
        }}
      />
      {label && (
        <Label colour={colour} start={landed} style={{ left: x, transform: "translateX(-50%)" }}>
          {label}
        </Label>
      )}
    </>
  );
}

const SIGNS = { bar: Bar, point: Point };

// The sign of a tense on the line of time. It starts at `start`, or earlier when the scene
// (`until` frames long) would end before it has settled.
export function Sign({ tense, start, until, frames = DRAWN, ...props }) {
  const Shape = SIGNS[tenses[tense].sign];
  return <Shape {...props} frames={frames} start={Math.max(0, Math.min(start, until - 1 - frames))} />;
}
