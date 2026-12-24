import { useCurrentFrame } from "remotion";
import { parseMarks } from "../script/marks.mjs";
import { typeset } from "../script/typography.mjs";
import { tenses } from "../theme.mjs";
import { ease } from "./motion.mjs";

const SIGNS = {
  bar: (drawn) => ({ left: 0, width: `${drawn * 100}%`, height: "0.085em", bottom: "-0.05em" }),
  point: (drawn) => ({
    left: "50%",
    width: "0.17em",
    height: "0.17em",
    bottom: "-0.13em",
    transform: `translateX(-50%) scale(${drawn})`,
  }),
};

function Mark({ text, tense, start, signed }) {
  const { colour, sign } = tenses[tense];
  const drawn = ease(useCurrentFrame(), start, 14);
  return (
    <span style={{ position: "relative", whiteSpace: "nowrap", color: colour }}>
      {typeset(text)}
      {signed && (
        <span style={{ position: "absolute", borderRadius: 999, background: colour, ...SIGNS[sign](drawn) }} />
      )}
    </span>
  );
}

// A sentence with its key words in the colour of their tense, each over the sign of that
// tense. `startAt` gives the frame at which the sign of a mark is drawn, from the place of
// the mark in the sentence. Without `signed`, only the colour shows, for a scene that draws
// the sign itself on the line of time.
export function Marked({ show, tense, startAt, signed = true }) {
  let offset = 0;
  return parseMarks(show, tense).map((piece) => {
    const at = offset;
    offset += piece.text.length;
    return piece.tense ? (
      <Mark key={at} {...piece} start={startAt(at)} signed={signed} />
    ) : (
      <span key={at}>{typeset(piece.text)}</span>
    );
  });
}
