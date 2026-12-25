import { useCurrentFrame } from "remotion";
import { PLACE } from "../ideas.mjs";
import { colours } from "../theme.mjs";
import { ease } from "./motion.mjs";

// The alphabet of the path signs: a disc moves or acts, a ring is a place, a square is a
// thing. A trail grows thicker towards where it goes, so a still picture has a direction.
const DISC = 46;
const RING = 14;
const ROAD = 26;
const RISE = 104;
const START = 20;
const LONGEST = 900;

const Trail = ({ from, to, colour, size }) => (
  <path d={`M ${from} -3 L ${to} ${-size} L ${to} ${size} L ${from} 3 Z`} fill={colour} opacity={0.42} />
);
const Place = ({ x, r }) => (
  <circle cx={x} cy={0} r={r - RING / 2} fill="none" stroke={colours.quiet} strokeWidth={RING} />
);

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
        <rect x={edge + moved} y={-side / 2} width={side} height={side} rx={14 * k} fill={colours.quiet} />
      </>
    );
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
};

// Both roads start as one, up to the fork.
const FORK = 0.36;
const roadOf = (l, r, k) => ({ from: l + START * k, fork: l + FORK * (r - l), end: r - 42 * k, disc: 42 * k });
const Trunk = ({ from, to, k }) => (
  <>
    <line x1={from} y1={0} x2={to} y2={0} stroke={colours.quiet} strokeWidth={ROAD * k} strokeLinecap="round" />
    <circle cx={from} cy={0} r={START * k} fill={colours.quiet} />
  </>
);

// A label stands under its sign, away from the sentence, and clear of the ring. Only the
// imagined road has it above, when the other road takes the place below.
const labelAt = { out: ({ l, k }) => l + 2 * PLACE * k + 24 };

export function Path({ sign, colour, start, frames, left, right, scale = 1, label, Label, above }) {
  const frame = useCurrentFrame();
  const box = { l: left, r: Math.min(right, left + LONGEST * scale), k: scale };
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
          style={{ left: (labelAt[sign] ?? (({ l }) => l))(box), ...(!above && { bottom: undefined, top: DISC + 12 }) }}
        >
          {label}
        </Label>
      )}
    </>
  );
}
