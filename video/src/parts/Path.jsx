import { useCurrentFrame } from "remotion";
import { aheadOf, aroundOf, endOf, labelAt, PLACE, roadOf, START } from "../ideas.mjs";
import { colours } from "../theme.mjs";
import { ease } from "./motion.mjs";

// The alphabet of the path signs: a disc moves or acts, a ring is a place, a square is a
// thing, dashes are not there. A trail grows thicker towards where it goes, so a still picture has a direction.
const DISC = 46;
const RING = 14;
const ROAD = 26;
const RISE = 104;
const THIN = 8;

const Trail = ({ from, to, colour, size }) => (
  <path d={`M ${from} -3 L ${to} ${-size} L ${to} ${size} L ${from} 3 Z`} fill={colour} opacity={0.42} />
);
const Place = ({ x, r }) => (
  <circle cx={x} cy={0} r={r - RING / 2} fill="none" stroke={colours.quiet} strokeWidth={RING} />
);

const Thing = ({ x, k, size = DISC, ...props }) => (
  <rect x={x} y={-size * k} width={2 * size * k} height={2 * size * k} rx={14 * k} {...props} />
);
// An upright mark: a small word in between, or another moment.
const Mark = ({ x, k, size = 68 }) => (
  <line x1={x} y1={-size * k} x2={x} y2={size * k} stroke={colours.quiet} strokeWidth={RING * k} strokeLinecap="round" />
);

// Three pieces of a thing, one after the other.
const THREE = [0, 1, 2];
const STEP = 118;
// An empty outline of a thing, or of the one who acts, is drawn in dashes.
const dashes = (k) => `${20 * k} ${13 * k}`;
const oneByOne = (p, i) => Math.min(1, Math.max(0, 3 * p - i));

// Each sign between `l` and `r`, drawn as far as `p` (0 to 1), `k` times its size.
const DRAWINGS = {
  // Something comes out of a place.
  out({ l, r, p, k, colour }) {
    const place = l + PLACE * k;
    const x = place + p * (r - DISC * k - place);
    return (
      <>
        <Trail from={place} to={x} colour={colour} size={DISC * k * 0.62} />
        <Place x={place} r={PLACE * k} />
        <circle cx={x} cy={0} r={DISC * k} fill={colour} />
      </>
    );
  },
  // Something goes to a place and is in it.
  in({ l, r, p, k, colour }) {
    const place = r - PLACE * k;
    const from = l + DISC * k;
    const x = from + p * (place - from);
    return (
      <>
        <Place x={place} r={PLACE * k} />
        <Trail from={l} to={x} colour={colour} size={DISC * k * 0.62} />
        <circle cx={x} cy={0} r={DISC * k} fill={colour} />
      </>
    );
  },
  // The one who acts is itself what moves: it leaves its outline behind.
  move({ l, r, p, k, colour }) {
    const from = l + DISC * k;
    const x = from + p * (r - DISC * k - from);
    return (
      <>
        <circle cx={from} cy={0} r={DISC * k - 4} fill="none" stroke={colour} strokeWidth={8} />
        <Trail from={from} to={x} colour={colour} size={DISC * k * 0.62} />
        <circle cx={x} cy={0} r={DISC * k} fill={colour} />
      </>
    );
  },
  // The one who acts stays; what it does reaches a thing, which gives a little.
  act({ l, r, p, k, colour }) {
    const from = l + DISC * k;
    const side = 2 * DISC * k;
    const nudge = 26 * k;
    const reach = Math.min(1, p / 0.8);
    const edge = r - side - nudge;
    const moved = nudge * Math.max(0, (p - 0.8) / 0.2);
    return (
      <>
        <Trail from={from} to={from + reach * (edge - from) + moved} colour={colour} size={DISC * k * 0.62} />
        <circle cx={from} cy={0} r={DISC * k} fill={colour} />
        <Thing x={edge + moved} k={k} fill={colours.quiet} />
      </>
    );
  },
  // The same way, but a small word stands in between, and it goes through it.
  via({ l, r, p, k, colour }) {
    const from = l + DISC * k;
    const edge = r - 2 * DISC * k;
    return (
      <>
        <Trail from={from} to={from + p * (edge - from)} colour={colour} size={DISC * k * 0.62} />
        <circle cx={from} cy={0} r={DISC * k} fill={colour} />
        <Thing x={edge} k={k} fill={colours.quiet} />
        <Mark x={(from + DISC * k + edge) / 2} k={k} />
      </>
    );
  },
  // The other side of `act`: the thing that someone else acts on.
  acted({ l, r, p, k, colour }) {
    const from = l + DISC * k;
    const edge = r - 2 * DISC * k;
    return (
      <>
        <Trail from={from} to={from + p * (edge - from)} colour={colour} size={DISC * k * 0.62} />
        <circle cx={from} cy={0} r={DISC * k} fill={colours.quiet} />
        <Thing x={edge} k={k} fill={colour} />
      </>
    );
  },
  // The thing comes first and passes something on to what follows, which is filled.
  before({ l, r, p, k, colour }) {
    const side = 2 * DISC * k;
    const x = r - DISC * k;
    const reach = Math.min(1, p / 0.8);
    return (
      <>
        <Trail from={l + side} to={l + side + reach * (r - side - l - side)} colour={colour} size={DISC * k * 0.62} />
        <Thing x={l} k={k} fill={colour} />
        <circle cx={x} cy={0} r={DISC * k - 4} fill={colours.panel.fill} stroke={colour} strokeWidth={8} />
        <circle cx={x} cy={0} r={DISC * k * Math.max(0, (p - 0.8) / 0.2)} fill={colour} />
      </>
    );
  },
  // The thing only comes afterwards: nothing is passed on, and what came first stays empty.
  after({ l, r, p, k, colour }) {
    return (
      <>
        <circle cx={l + DISC * k} cy={0} r={DISC * k - 4} fill="none" stroke={colour} strokeWidth={8} />
        <Thing x={r - 2 * DISC * k} k={k} fill={colours.quiet} opacity={p} />
      </>
    );
  },
  // Some of a thing.
  some({ l, p, k, colour }) {
    return THREE.map((i) => <Thing key={i} x={l + i * STEP * k} k={k} fill={colour} opacity={oneByOne(p, i)} />);
  },
  // None of it: only its empty places.
  none({ l, p, k, colour }) {
    const line = 8 * k;
    return THREE.map((i) => (
      <g key={i} transform={`translate(${line / 2} 0)`} opacity={oneByOne(p, i)}>
        <Thing
          x={l + i * STEP * k}
          k={k}
          size={DISC - 4}
          fill="none"
          stroke={colour}
          strokeWidth={line}
          strokeDasharray={dashes(k)}
        />
      </g>
    ));
  },
  // A road that is there, and leads somewhere.
  open({ l, r, p, k, colour }) {
    const { from, fork, end, disc } = roadOf(l, r, k);
    const x = from + p * (end - from);
    return (
      <>
        <line x1={fork} y1={0} x2={Math.max(fork, x)} y2={0} stroke={colour} strokeWidth={ROAD * k} />
        <Trunk from={from} to={Math.min(fork, x)} k={k} />
        <circle cx={end} cy={0} r={disc * ease(p, 0.75, 0.25)} fill={colour} />
      </>
    );
  },
  // A road that is only imagined: it leaves the other one, and what it leads to is empty.
  imagined({ l, r, p, k, colour, id }) {
    const { from, fork, end, disc } = roadOf(l, r, k);
    const top = -RISE * k;
    const bend = (part) => fork + part * (end - fork);
    return (
      <>
        <clipPath id={id}>
          <rect x={l - 40} y={top - 200} width={40 + p * (r - l)} height={400 - top} />
        </clipPath>
        <g clipPath={`url(#${id})`} fill="none" stroke={colour}>
          <path
            d={`M ${fork} 0 C ${bend(0.22)} ${top / 2} ${bend(0.45)} ${top} ${end - disc} ${top}`}
            strokeWidth={ROAD * k}
            strokeDasharray={`${34 * k} ${22 * k}`}
            strokeDashoffset={-14 * k}
          />
          <circle cx={end} cy={top} r={disc - 6 * k} strokeWidth={12 * k} />
        </g>
        <Trunk from={from} to={Math.min(fork, from + p * (end - from))} k={k} />
      </>
    );
  },
  // On a line of time, what had happened before another moment, and what happened after it.
  earlier: ({ l, r, ...box }) => <Around {...box} {...{ l, r }} mark={aroundOf(l, r).mark} x={aroundOf(l, r).earlier} />,
  next: ({ l, r, ...box }) => <Around {...box} {...{ l, r }} mark={aroundOf(l, r).mark} x={aroundOf(l, r).next} />,
  // On a line of time that starts at a mark for now, what comes soon and what comes later.
  soon: ({ l, r, ...box }) => <Around {...box} {...{ l, r }} mark={aheadOf(l, r).now} x={aheadOf(l, r).soon} />,
  later: ({ l, r, ...box }) => <Around {...box} {...{ l, r }} mark={aheadOf(l, r).now} x={aheadOf(l, r).later} />,
  // A small word goes to its place before a wide one, or after it.
  ahead: ({ l, p, k, colour }) => (
    <>
      <Word x={l + 2 * DISC * k + SPACE * k} k={k} />
      <Thing x={l - (1 - p) * SLIDE * k} k={k} fill={colour} opacity={p} />
    </>
  ),
  behind: ({ l, p, k, colour }) => (
    <>
      <Word x={l} k={k} />
      <Thing x={l + (WORD + SPACE + (1 - p) * SLIDE) * k} k={k} fill={colour} opacity={p} />
    </>
  ),
  // One thing among others of its kind.
  chosen({ l, p, k, colour }) {
    return THREE.map((i) =>
      i === 1 ? (
        <Thing key={i} x={l + STEP * k} k={k} fill={colour} opacity={p} />
      ) : (
        <Thing key={i} x={l + i * STEP * k + 4 * k} k={k} size={DISC - 4} fill="none" stroke={colours.quiet} strokeWidth={8 * k} />
      ),
    );
  },
  // Something that is there, but has no name: only its outline.
  nameless: ({ l, p, k, colour }) => (
    <Thing x={l + 6 * k} k={k} size={DISC - 6} fill="none" stroke={colour} strokeWidth={12 * k} opacity={p} />
  ),
  // The same as `act`, but nobody says who acts: only an empty place.
  anyone({ l, r, p, k, colour }) {
    const from = l + DISC * k;
    const edge = r - 2 * DISC * k;
    const start = from + DISC * k;
    return (
      <>
        <Trail from={start} to={start + p * (edge - start)} colour={colour} size={DISC * k * 0.62} />
        <circle cx={from} cy={0} r={(DISC - 4) * k} fill="none" stroke={colour} strokeWidth={8 * k} strokeDasharray={dashes(k)} />
        <Thing x={edge} k={k} fill={colours.quiet} />
      </>
    );
  },
  // What is done stops at an upright mark, and the thing behind it is not there. The mark is
  // low, because the label may be longer than the way up to it.
  blocked({ l, r, p, k, colour }) {
    const from = l + DISC * k;
    const edge = r - 2 * DISC * k;
    const wall = (from + DISC * k + edge) / 2;
    return (
      <>
        <Trail from={from} to={from + p * (wall - (RING / 2) * k - from)} colour={colour} size={DISC * k * 0.62} />
        <circle cx={from} cy={0} r={DISC * k} fill={colour} />
        <Mark x={wall} k={k} size={DISC} />
        <Thing
          x={edge + 4 * k}
          k={k}
          size={DISC - 4}
          fill="none"
          stroke={colours.quiet}
          strokeWidth={8 * k}
          strokeDasharray={dashes(k)}
        />
      </>
    );
  },
};

// The wide word, the space after a word, and how far the small one comes from.
const WORD = 230;
const SPACE = 20;
const SLIDE = 90;
const Word = ({ x, k }) => (
  <rect x={x} y={-DISC * k} width={WORD * k} height={2 * DISC * k} rx={14 * k} fill={colours.quiet} />
);

// A point that lands before or after a moment, the `mark`. When two of them share the line, the one on
// top is `bare`: the other has drawn the line and the moment. The mark is as high as a point,
// so it stays clear of the labels.
function Around({ l, r, p, k, colour, mark, x, bare }) {
  return (
    <>
      {!bare && (
        <>
          <line x1={l} y1={0} x2={r} y2={0} stroke={colours.quiet} strokeWidth={THIN} />
          <Mark x={mark} k={k} size={DISC} />
        </>
      )}
      <circle cx={x} cy={(p - 1) * RISE * k} r={DISC * k} fill={colour} />
    </>
  );
}

// The part both roads share.
const Trunk = ({ from, to, k }) => (
  <>
    <line x1={from} y1={0} x2={to} y2={0} stroke={colours.quiet} strokeWidth={ROAD * k} strokeLinecap="round" />
    <circle cx={from} cy={0} r={START * k} fill={colours.quiet} />
  </>
);

// A label stands under its sign, or `above` it.
export function Path({ sign, colour, start, frames, left, right, scale = 1, label, Label, above, bare }) {
  const frame = useCurrentFrame();
  const box = { l: left, r: endOf({ left, right }, scale), k: scale, bare };
  if (frame < start) return null;
  const shown = ease(frame, start, 8);
  return (
    <>
      <svg width={1} height={1} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", opacity: shown }}>
        {DRAWINGS[sign]({ ...box, p: ease(frame, start, frames), colour, id: `${sign}-${left}-${start}` })}
      </svg>
      {label && (
        <Label
          colour={colour}
          start={start}
          style={{ left: labelAt(sign, { left, right }, scale), ...(!above && { bottom: undefined, top: DISC + 12 }) }}
        >
          {label}
        </Label>
      )}
    </>
  );
}
