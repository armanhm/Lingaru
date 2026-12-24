import { useCurrentFrame } from "remotion";
import { parseMarks } from "../script/marks.mjs";
import { typeset } from "../script/typography.mjs";
import { tenses } from "../theme.mjs";
import { ease } from "./motion.mjs";

function Mark({ text, tense, start, underlined }) {
  const { colour, sign } = tenses[tense];
  const drawn = ease(useCurrentFrame(), start, 14);
  return (
    <span style={{ position: "relative", whiteSpace: "nowrap", color: colour }}>
      {typeset(text)}
      {underlined && sign === "bar" && (
        <span
          style={{
            position: "absolute",
            left: 0,
            bottom: "-0.05em",
            width: `${drawn * 100}%`,
            height: "0.085em",
            borderRadius: 999,
            background: colour,
          }}
        />
      )}
    </span>
  );
}

// A sentence with its key words in the colour of their tense. The words in the imparfait
// are underlined with its bar. The passé composé gets no sign here: a small point under a
// letter reads as an accent, so its point is only ever drawn big, on the line of time.
// `startAt` gives the frame at which an underline starts, from the place of its word in the
// sentence.
export function Marked({ show, tense, startAt, underlined = true }) {
  let offset = 0;
  return parseMarks(show, tense).map((piece) => {
    const at = offset;
    offset += piece.text.length;
    return piece.tense ? (
      <Mark key={at} {...piece} start={startAt(at)} underlined={underlined} />
    ) : (
      <span key={at}>{typeset(piece.text)}</span>
    );
  });
}
