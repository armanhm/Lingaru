import { useCurrentFrame } from "remotion";
import { arrange } from "../ideas.mjs";
import { typeset } from "../script/typography.mjs";
import { colours } from "../theme.mjs";
import { useIdeas } from "./ideas.jsx";
import { ease, fall } from "./motion.mjs";
import { Path } from "./Path.jsx";

const BAR = 48;
export const POINT = 104;
const RING = 12;
const LABEL = 60;
const FALL = 9;
const HEIGHT = 150;
// The time a sign takes to be drawn and to settle.
const DRAWN = 40;

// Where the point lands when nothing else decides it.
const MOMENT = 0.68;
const widthOf = ({ panel }) => panel.right - panel.left;

// The line the signs stand on, at the same height in every scene. For a bar and a point it
// is time, and runs through the foot of the panel from edge to edge; the other signs bring
// their own way. In a question `axis` draws it all the same, as far as time has passed, until
// it is `gone` to make room for such a sign.
export function Time({ look, axis, gone = 0, style, children }) {
  const isTime = Object.values(useIdeas()).some(({ sign }) => sign === "bar");
  const drawn = axis ?? (isTime ? 1 : 0);
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: look?.stripBottom, ...style }}>
      <div
        style={{
          position: "absolute",
          top: -4,
          width: `${drawn * 100}%`,
          height: 8,
          background: colours.axis,
          opacity: isTime ? 1 : 1 - gone,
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
function Bar({ look, colour, start, frames, label, left = look.panel.padding, right = widthOf(look) - left }) {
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
function Point({ look, colour, start, label, x = MOMENT * widthOf(look), drop = HEIGHT }) {
  const frame = useCurrentFrame();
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
const boxOf = (look) => ({ left: look.panel.padding, right: widthOf(look) - look.panel.padding });

// The sign of an idea on the line. It starts at `start`, or earlier when the scene (`until`
// frames long) would end before it has settled.
export function Sign({ idea, start, until, frames = DRAWN, ...props }) {
  const Shape = SIGNS[idea.sign];
  const times = { frames, start: Math.max(0, Math.min(start, until - 1 - frames)) };
  if (Shape) return <Shape {...props} {...times} colour={idea.colour} />;
  return <Path {...boxOf(props.look)} {...props} {...times} sign={idea.sign} colour={idea.colour} Label={Label} />;
}

// Both ideas of a video on one line. `first` is the one that is said first.
export function Pair({ first, second, starts, look, labels = false, ...props }) {
  const places = arrange([first.sign, second.sign], boxOf(look));
  const signs = [first, second].map((idea, i) => (
    <Sign
      key={idea.id}
      {...props}
      {...places[i]}
      idea={idea}
      look={look}
      start={starts[i]}
      label={labels ? idea.label : undefined}
      above={idea.sign === "imagined"}
    />
  ));
  // A point lies on its bar, what goes into a place over what comes out of it, and the road
  // that is there over the imagined one.
  const onTop = ["point", "in", "open"].includes(first.sign);
  return onTop ? signs.reverse() : signs;
}
