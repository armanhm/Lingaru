import { fitText } from "../fit.mjs";
import { Big } from "../parts/Big.jsx";
import { Marked } from "../parts/Marked.jsx";
import { POINT, Sign, Time } from "../parts/Time.jsx";
import { parseMarks, plainText, unbrokenText } from "../script/marks.mjs";
import { momentOf } from "../script/timeline.mjs";
import { Choice, choiceRoom, choiceSize, columns, isWide } from "./Choice.jsx";

const tenseOf = (option) => parseMarks(option).find((piece) => piece.tense)?.tense;

// The option cut before its first mark: "Le téléphone " and "[a sonné|passe-compose]".
const cut = (option) => {
  const at = Math.max(0, option.indexOf("["));
  return [option.slice(0, at), option.slice(at)];
};

// The question the video answers: its two forms, each with its sign. In landscape the
// signs stand on one line of time under the forms.
function Wide({ scene, whenSaid, frames, look, room }) {
  const size = choiceSize(scene.options.map(unbrokenText), choiceRoom(look, room.height));
  return (
    <>
      <Choice look={look} height={room.height}>
        {scene.options.map((option) => (
          <Big key={option} size={size}>
            <Marked show={option} startAt={whenSaid(option)} underlined={false} />
          </Big>
        ))}
      </Choice>
      <Time look={look}>
        {scene.options.map((option, i) => {
          const { left, right } = columns(look)[i];
          const tense = tenseOf(option);
          const place = { left, right, x: left + POINT / 2 };
          const start = whenSaid(option)(0);
          return tense && <Sign key={option} until={frames} {...{ tense, look, start, ...place }} />;
        })}
      </Time>
    </>
  );
}

// In portrait each form has its own stretch of time beside its last words, up to the edge of
// the panel. The words take this part of the width at most, then a space.
const WORDS = 0.56;
const SPACE = 40;

function Tall({ scene, whenSaid, frames, look }) {
  const { panel } = look;
  const height = panel.bottom - panel.top - 2 * panel.padding;
  const room = choiceRoom(look, height);
  const line = { ...room, height: room.height / 2 };
  const size = Math.min(
    ...scene.options.flatMap((option) => {
      const [before, after] = cut(option);
      return [
        fitText(plainText(before).trim(), line),
        fitText(unbrokenText(after), { ...line, width: room.width * WORDS }),
      ];
    }),
  );
  const left = room.width * WORDS + SPACE;
  const right = room.width - left;
  return (
    <Choice look={look} height={height}>
      {scene.options.map((option) => {
        const [before, after] = cut(option);
        const said = whenSaid(option);
        const tense = tenseOf(option);
        return (
          <Big key={option} size={size}>
            {before && <div>{plainText(before)}</div>}
            <div style={{ position: "relative" }}>
              <Marked show={after} startAt={(offset) => said(before.length + offset)} />
              {tense && (
                <Time style={{ left, right: -panel.padding, bottom: "50%" }}>
                  <Sign
                    until={frames}
                    tense={tense}
                    look={look}
                    start={said(0)}
                    left={0}
                    right={right}
                    x={right / 2}
                    drop={60}
                  />
                </Time>
              )}
            </div>
          </Big>
        );
      })}
    </Choice>
  );
}

export function Hook(props) {
  const { scene, lines, look } = props;
  const said = scene.lines.join(" ").toLowerCase();
  const whenSaid = (option) => (offset) =>
    momentOf(lines, said.indexOf(plainText(option).toLowerCase()) + offset);
  const Shape = isWide(look) ? Wide : Tall;
  return <Shape {...props} whenSaid={whenSaid} />;
}
