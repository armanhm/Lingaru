import { useCurrentFrame } from "remotion";
import { parseMarks, plainText } from "../script/marks.mjs";
import { typeset } from "../script/typography.mjs";
import { useIdeas } from "./ideas.jsx";
import { ease } from "./motion.mjs";

// How the words of an idea are underlined: like its sign, whole or in dashes. A point has
// no underline: a small one under a letter reads as an accent, so it is only ever drawn big,
// on the line of time.
const NO_LINE = ["point"];
const DASHED = ["imagined", "none", "anyone"];

function Mark({ children, idea, start, underlined }) {
  const { colour, sign } = useIdeas()[idea];
  const drawn = ease(useCurrentFrame(), start, 14);
  return (
    <span style={{ position: "relative", whiteSpace: "nowrap", color: colour }}>
      {children}
      {underlined && !NO_LINE.includes(sign) && (
        <span
          style={{
            position: "absolute",
            left: 0,
            bottom: "-0.05em",
            width: `${drawn * 100}%`,
            height: "0.085em",
            borderRadius: 999,
            background: DASHED.includes(sign)
              ? `repeating-linear-gradient(90deg, ${colour} 0 0.2em, transparent 0.2em 0.32em)`
              : colour,
          }}
        />
      )}
    </span>
  );
}

// A sentence with its key words in the colour of their idea, underlined. `startAt` gives the
// frame at which an underline starts, from the place of its word in the sentence.
export function Marked({ show, idea, startAt, underlined = true }) {
  // Typeset as a whole, letter for letter, so a small word also stays with a marked one.
  const words = typeset(plainText(show));
  let offset = 0;
  return parseMarks(show, idea).map((piece) => {
    const at = offset;
    offset += piece.text.length;
    const text = words.slice(at, offset);
    return piece.idea ? (
      <Mark key={at} idea={piece.idea} start={startAt(at)} underlined={underlined}>
        {text}
      </Mark>
    ) : (
      <span key={at}>{text}</span>
    );
  });
}
