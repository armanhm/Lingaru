import { useTranslation } from "react-i18next";

/*
 * The skills dial: one spoke per skill, the learner's level as a filled shape
 * and the target as a dashed one. Drawn with the theme's tokens only, so it
 * reads by day and at night. It is a picture: the figures are in the labels.
 */

const SIZE = 360;
const C = SIZE / 2;
const RADIUS = 130;
const RINGS = [25, 50, 75, 100];

const polar = (angleDeg, r) => {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};
const outline = (pts) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ") + " Z";

export default function CompassDial({ skills }) {
  const { t } = useTranslation();
  const n = skills.length;
  const at = (key) => (s, i) => polar((i * 360) / n, (s[key] / 100) * RADIUS);
  return (
    <svg
      role="img"
      aria-label={t("progress.overview.dial")}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="mx-auto block aspect-square w-full max-w-[360px]"
    >
      {RINGS.map((p) => (
        <circle key={p} cx={C} cy={C} r={(p / 100) * RADIUS} fill="none" className="stroke-line-soft" />
      ))}
      {skills.map((s, i) => {
        const [x, y] = polar((i * 360) / n, RADIUS);
        return <line key={s.key} x1={C} y1={C} x2={x} y2={y} className="stroke-line-soft" />;
      })}
      <path d={outline(skills.map(at("target")))} fill="none" strokeWidth="1.5" strokeDasharray="4 4" className="stroke-fg-3" />
      <path d={outline(skills.map(at("value")))} strokeWidth="2" className="fill-accent/20 stroke-accent" />
      {skills.map((s, i) => {
        const [px, py] = at("value")(s, i);
        const [x, y] = polar((i * 360) / n, RADIUS + 28);
        return (
          <g key={s.key}>
            <circle cx={px} cy={py} r="4" className="fill-sheet stroke-accent" strokeWidth="2" />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="middle" className="fill-fg" style={{ fontSize: 12 }}>
              {t(`progress.overview.skills.${s.key}`)}
            </text>
            <text x={x} y={y + 13} textAnchor="middle" dominantBaseline="middle" className="fill-fg-3" style={{ fontSize: 10 }}>
              {s.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
