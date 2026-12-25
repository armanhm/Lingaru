import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTween } from "../../../hooks/useTween";
import { rem, useWidth } from "../../../hooks/useWidth";
import { compassLayout } from "../../../lib/compassLayout";
import { lastShown, remember } from "../../../lib/lastShown";
import { GLASS_FOCUS, cx } from "../../ui";
import { Card } from "./Card";

/*
 * The compass: the share of right answers in practice for five skills, over
 * the last 30 days (for writing and speaking the average mark). There is no
 * target on it: the answers come from exercises of different levels. A skill
 * without enough answers is "to discover"; with fewer than three known skills
 * there are single rays, not a shape.
 *
 * The drawing is hidden from screen readers: every skill beside it is a link
 * to practise it, with its value and on how many answers it rests. `opening`
 * opens the compass once, after the path is drawn.
 */
const PRACTISE = {
  listening: "/practice/dictation",
  reading: "/exam-prep/CE",
  writing: "/exam-prep/EE",
  speaking: "/exam-prep/EO",
  structures: "/grammar",
};
const RESTS_ON = { writing: "texts", speaking: "recordings" };

const FALLBACK_WIDTH = 360;
const LABEL_HEIGHT = 58;
// A label beside the circle needs this much room; without it, it stands in
// the corner above, and the circle can be larger.
const SIDE_ROOM = 96;
const LOWER_ROOM = 116;

function geometry(width) {
  const beside = width >= 400;
  const radius = Math.round(beside ? Math.min(104, width / 2 - 12 - SIDE_ROOM) : Math.min(100, Math.max(64, width * 0.3)));
  const cy = LABEL_HEIGHT + radius + 4;
  return { radius, beside, cx: width / 2, cy, height: cy + radius * 0.809 + 16 + LABEL_HEIGHT };
}

// Where a skill's label stands: over the top spoke, beside the upper two,
// under the lower two.
function labelPlace(spoke, { radius, beside, cx: centre, cy }, width) {
  if (spoke.skill === "listening") return { left: centre, top: 0, textAlign: "center", transform: "translateX(-50%)" };
  const right = spoke.x > 0;
  const lower = spoke.y > 0;
  // How far from the middle the label begins; null: at the edge of the card.
  const from = lower ? radius * 0.36 : beside ? radius + 12 : null;
  const top = lower ? cy + radius * 0.809 + 16 : beside ? cy + spoke.y - 26 : cy - radius - 28;
  // At the edge of a narrow card the long name is held inside it.
  if (lower && right && width - centre - from < LOWER_ROOM) return { top, right: 0, width: LOWER_ROOM, textAlign: "left" };
  if (from === null) return right ? { top, right: 0, textAlign: "right" } : { top, left: 0, textAlign: "left" };
  return right ? { top, left: centre + from, textAlign: "left" } : { top, right: width - centre + from, textAlign: "right" };
}

const css = (place) => Object.fromEntries(Object.entries(place).map(([k, v]) => [k, typeof v === "number" ? rem(v) : v]));

export function Compass({ skills, opening = false }) {
  const { t } = useTranslation();
  const titleId = useId();
  const box = useRef(null);
  const width = useWidth(box, FALLBACK_WIDTH);
  const [near, setNear] = useState(null);

  const values = skills.map((s) => s.value ?? 0);
  const [from] = useState(() => (opening ? values.map(() => 0) : lastShown("compass")));
  const shown = useTween(values, { from, delay: opening ? 900 : 200, duration: 600 });
  const key = values.join(" ");
  useEffect(() => remember("compass", key.split(" ").map(Number)), [key]);

  const known = skills.filter((s) => s.value != null).length;
  const place = geometry(width);
  const { spokes, shape, rays } = compassLayout(
    skills.map((s, i) => (s.value == null ? s : { ...s, value: shown[i] })),
    { radius: place.radius },
  );

  return (
    <Card labelledBy={titleId} card="compass">
      <h2 id={titleId} className="m-0 text-h4 text-fg">{t("today.dash.compass.title")}</h2>
      <p className="m-0 mt-0.5 text-small text-fg-2">{t(`today.dash.compass.${known ? "note" : "empty"}`)}</p>
      <div ref={box} className="relative mx-auto mt-4 w-full max-w-[30rem]" style={{ height: rem(place.height) }}>
        {width > 0 && (
          <svg
            aria-hidden="true"
            focusable="false"
            className="compass-drawing pointer-events-none absolute left-0 top-0 overflow-visible"
            style={{ width: rem(width), height: rem(place.height) }}
            viewBox={`${-place.cx} ${-place.cy} ${width} ${place.height}`}
          >
            <circle className="compass-plate" r={place.radius} />
            {spokes.map((s) => (
              <line key={s.skill} className={s.known ? "compass-spoke" : "compass-spoke-open"} x2={s.x} y2={s.y} />
            ))}
            {shape && <polygon className="compass-shape" points={shape.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} />}
            {rays.map((s) => <line key={s.skill} className="compass-ray" x2={s.point.x} y2={s.point.y} />)}
            {!shape && <circle className="compass-pin" r={3} />}
            {spokes.filter((s) => s.known).map((s) => (
              <circle key={s.skill} className="compass-point" cx={s.point.x} cy={s.point.y} r={near === s.skill ? 7.5 : 5} />
            ))}
          </svg>
        )}
        {width > 0 && (
          <ul role="list" aria-labelledby={titleId} className="m-0 list-none p-0">
            {spokes.map((s) => {
              const skill = skills.find((given) => given.skill === s.skill);
              return (
                <li key={s.skill} className="absolute whitespace-nowrap" style={css(labelPlace(s, place, width))}>
                  <Link
                    to={PRACTISE[s.skill]}
                    onPointerEnter={() => setNear(s.skill)}
                    onPointerLeave={() => setNear(null)}
                    onFocus={() => setNear(s.skill)}
                    onBlur={() => setNear(null)}
                    className={cx("group inline-block rounded-sm no-underline", GLASS_FOCUS)}
                  >
                    <span className="block text-small font-medium text-fg-2 underline-offset-4 group-hover:text-fg group-hover:underline">
                      {t(`today.dash.skill.${s.skill}`)}
                    </span>{" "}
                    <Value skill={skill} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Value({ skill }) {
  const { t } = useTranslation();
  if (skill.value == null) {
    return (
      <span className="block text-caption text-fg-3">
        {skill.answers > 0
          ? t("today.dash.compass.soFar", { count: skill.answers, needed: skill.needed })
          : t("today.dash.compass.discover")}
      </span>
    );
  }
  return (
    <>
      <span className="block text-h4 leading-tight tabular-nums text-fg">{Math.round(skill.value * 100)}%</span>{" "}
      <span className="block text-caption text-fg-3">
        {t(`today.dash.compass.${RESTS_ON[skill.skill] ?? "answers"}`, { count: skill.answers })}
      </span>
    </>
  );
}

export default Compass;
