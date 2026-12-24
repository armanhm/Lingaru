import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { POINT, Sign, Time } from "../parts/Time.jsx";
import { parseMarks, plainText, unbrokenText } from "../script/marks.mjs";
import { momentOf } from "../script/timeline.mjs";
import { Choice, choiceSize, columns, isWide } from "./Choice.jsx";

// The question the video answers: its two forms, each with its sign. In landscape the
// signs stand on the line of time under the forms; in portrait, right under the words.
export function Hook({ frames, scene, lines, look, room }) {
  const wide = isWide(look);
  const { panel } = look;
  const height = wide ? room.height : panel.bottom - panel.top - 2 * panel.padding;
  const said = scene.lines.join(" ").toLowerCase();
  const whenSaid = (option) => (offset) =>
    momentOf(lines, said.indexOf(plainText(option).toLowerCase()) + offset);
  const size = choiceSize(scene.options.map(unbrokenText), look, height);
  return (
    <>
      <Choice look={look} height={height}>
        {scene.options.map((option) => (
          <Big key={option} size={size}>
            <Marked show={option} startAt={whenSaid(option)} signed={!wide} />
          </Big>
        ))}
      </Choice>
      {wide && (
        <Time look={look}>
          {scene.options.map((option, i) => {
            const { left, right } = columns(look)[i];
            const tense = parseMarks(option).find((piece) => piece.tense)?.tense;
            const place = { left, right, x: left + POINT / 2 };
            const start = whenSaid(option)(0);
            return tense && <Sign key={option} until={frames} {...{ tense, look, start, ...place }} />;
          })}
        </Time>
      )}
    </>
  );
}
