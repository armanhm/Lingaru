import { useLayoutEffect, useRef, useState } from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { bigSize, SWAP_GAP } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { ease, glide } from "../parts/motion.mjs";
import { Small } from "../parts/Small.jsx";
import { Sign, Time } from "../parts/Time.jsx";
import { parseMarks } from "../script/marks.mjs";
import { typeset } from "../script/typography.mjs";

// The words go on their way a little before the second sentence is said. They are gone before
// it appears, so the two are never read on top of each other.
const EARLY = 12;
const WAY = 24;
const NEXT = 13;
const GONE = 0.7;

const boxOf = ({ offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height }) => ({ x, y, width, height });

// A sentence whose marked words are `slot`: `name` them to find where they are.
function Sentence({ show, idea, size, slot, style, slotStyle }) {
  return (
    <Big size={size} style={style}>
      {parseMarks(show, idea.id).map(({ text, idea: marked }, i) =>
        marked ? (
          <span key={i} ref={slot} style={{ display: "inline-block", whiteSpace: "nowrap", color: idea.colour, ...slotStyle }}>
            {typeset(text)}
          </span>
        ) : (
          <span key={i}>{typeset(text)}</span>
        ),
      )}
    </Big>
  );
}

// A group of words gives way to a small one: it leaves its sentence, and arrives in the next
// one as the word that stands for it.
export function Swap({ frames, scene, lines, look, room }) {
  const frame = useCurrentFrame();
  const idea = useIdeas()[scene.idea];
  const { padding } = look.panel;
  const size = bigSize(scene, look);
  const [group, word] = [useRef(null), useRef(null)];
  const [boxes, setBoxes] = useState(null);
  useLayoutEffect(() => setBoxes([boxOf(group.current), boxOf(word.current)]), [scene, size]);

  const leaves = lines[1].from - EARLY;
  const way = glide(frame, leaves, WAY);
  const [from, to] = boxes ?? [];
  const between = (a, b) => a + way * (b - a);
  const middle = ({ x, width }) => x + width / 2;
  // The groups' letters have room above and below them in their box.
  const inset = 0.12 * size;
  return (
    <>
      <div style={{ position: "absolute", left: padding, top: padding - 28, width: room.width }}>
        <Sentence show={scene.from} idea={idea} size={size} slot={group} slotStyle={{ opacity: way > 0 ? 0.4 : 1 }} />
        <Sentence
          show={scene.to}
          idea={idea}
          size={size}
          slot={word}
          style={{ marginTop: SWAP_GAP, opacity: ease(frame, leaves + NEXT, 8) }}
        />
        <Small lang="en" from={leaves + NEXT}>{scene.translation}</Small>
        {boxes && way > 0 && (
          <>
            <svg width={1} height={1} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
              <Way
                from={[middle(from), from.y + from.height - inset]}
                to={[middle(to), to.y + inset]}
                drawn={way}
                colour={idea.colour}
              />
            </svg>
            {way < GONE && (
              <div
                style={{
                  position: "absolute",
                  left: between(middle(from), middle(to)),
                  top: between(from.y, to.y),
                  color: idea.colour,
                  fontSize: size,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  letterSpacing: "-0.02em",
                  whiteSpace: "nowrap",
                  opacity: interpolate(way, [0, GONE], [1, 0]),
                  transform: `translateX(-50%) scale(${between(1, 0.4)})`,
                }}
              >
                {typeset(parseMarks(scene.from, idea.id).find((piece) => piece.idea).text)}
              </div>
            )}
          </>
        )}
      </div>
      <Time look={look}>
        <Sign until={frames} idea={idea} look={look} start={leaves} label={idea.label} />
      </Time>
    </>
  );
}

// The way the words went: a trail like those of the signs, thicker towards where it arrives.
const STEPS = 40;
const cubic = (a, b, c, d, t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;

function Way({ from: [x1, y1], to: [x2, y2], drawn, colour }) {
  const bend = 0.75 * (y2 - y1);
  const at = (t) => [cubic(x1, x1, x2, x2, t), cubic(y1, y1 + bend, y2 - bend, y2, t)];
  const [near, far] = [[], []];
  for (let i = 0; i <= STEPS; i += 1) {
    const t = drawn * (i / STEPS);
    const [x, y] = at(t);
    const [[ax, ay], [bx, by]] = [at(t - 0.01), at(t + 0.01)];
    const length = Math.hypot(bx - ax, by - ay);
    const half = 2 + 9 * t;
    const [nx, ny] = [(-(by - ay) / length) * half, ((bx - ax) / length) * half];
    near.push(`${x + nx} ${y + ny}`);
    far.unshift(`${x - nx} ${y - ny}`);
  }
  return <path d={`M ${[...near, ...far].join(" L ")} Z`} fill={colour} opacity={0.42} />;
}
