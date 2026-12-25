import { bigSize, columns, cutOption, hookHeight, isTime, isWide, joinerOf, UNDER, WORDS } from "../layout.mjs";
import { Big } from "../parts/Big.jsx";
import { useIdeas } from "../parts/ideas.jsx";
import { Marked } from "../parts/Marked.jsx";
import { POINT, Sign, Time } from "../parts/Time.jsx";
import { parseMarks, plainText } from "../script/marks.mjs";
import { momentOf } from "../script/timeline.mjs";
import { Choice } from "./Choice.jsx";

const ideaOf = (ideas, option) => ideas[parseMarks(option).find((piece) => piece.idea).idea];

// The question the video answers: its two forms, each with its sign. In landscape the
// signs stand on one line of time under the forms.
function Wide({ scene, whenSaid, frames, look, room }) {
  const ideas = useIdeas();
  const size = bigSize(scene, look);
  return (
    <>
      <Choice look={look} joiner={joinerOf(scene)} height={room.height}>
        {scene.options.map((option) => (
          <Big key={option} size={size}>
            <Marked show={option} startAt={whenSaid(option)} underlined={false} />
          </Big>
        ))}
      </Choice>
      <Time look={look}>
        {scene.options.map((option, i) => {
          const { left, right } = columns(look)[i];
          const idea = ideaOf(ideas, option);
          const place = { left, right, x: left + POINT / 2 };
          const start = whenSaid(option)(0);
          return <Sign key={option} until={frames} {...{ idea, look, start, ...place }} />;
        })}
      </Time>
    </>
  );
}

// In portrait each form has its sign under it, as wide as the text may be.
function Under({ scene, whenSaid, frames, look, room }) {
  const ideas = useIdeas();
  const size = bigSize(scene, look, ideas);
  return (
    <Choice look={look} joiner={joinerOf(scene)} height={hookHeight(look)}>
      {scene.options.map((option) => (
        <div key={option}>
          <Big size={size}>
            <Marked show={option} startAt={whenSaid(option)} underlined={false} />
          </Big>
          <div style={{ position: "relative", height: UNDER.height }}>
            <Time style={{ top: UNDER.line }}>
              <Sign
                until={frames}
                idea={ideaOf(ideas, option)}
                look={look}
                start={whenSaid(option)(0)}
                left={0}
                right={room.width}
                scale={UNDER.scale}
              />
            </Time>
          </div>
        </div>
      ))}
    </Choice>
  );
}

// A bar and a point have their own stretch of time beside its last words, up to the edge of
// the panel, after a space.
const SPACE = 40;

function Tall({ scene, whenSaid, frames, look, room }) {
  const { panel } = look;
  const ideas = useIdeas();
  const size = bigSize(scene, look, ideas);
  const left = room.width * WORDS + SPACE;
  const right = room.width - left;
  return (
    <Choice look={look} joiner={joinerOf(scene)} height={hookHeight(look)}>
      {scene.options.map((option) => {
        const [before, after] = cutOption(option);
        const said = whenSaid(option);
        return (
          <Big key={option} size={size}>
            {before && <div>{plainText(before)}</div>}
            <div style={{ position: "relative" }}>
              <div style={{ width: room.width * WORDS }}>
                <Marked show={after} startAt={(offset) => said(before.length + offset)} />
              </div>
              <Time style={{ left, right: -panel.padding, bottom: "50%" }}>
                <Sign
                  until={frames}
                  idea={ideaOf(ideas, option)}
                  look={look}
                  start={said(0)}
                  left={0}
                  right={right}
                  x={right / 2}
                  drop={60}
                />
              </Time>
            </div>
          </Big>
        );
      })}
    </Choice>
  );
}

export function Hook(props) {
  const { scene, lines, look } = props;
  const ideas = useIdeas();
  const said = scene.lines.join(" ").toLowerCase();
  const whenSaid = (option) => (offset) =>
    momentOf(lines, said.indexOf(plainText(option).toLowerCase()) + offset);
  const Shape = isWide(look) ? Wide : isTime(ideas) ? Tall : Under;
  return <Shape {...props} whenSaid={whenSaid} />;
}
