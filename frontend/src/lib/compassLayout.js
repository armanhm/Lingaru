/*
 * The compass: five skills around a circle, each value as far out as the share
 * of right answers. From three known skills the points make a shape, through
 * the known ones only; with fewer, single rays, so two answers never look like
 * a profile. Coordinates are from the centre, y down, as in SVG.
 */
export const COMPASS_ORDER = ["listening", "reading", "structures", "writing", "speaking"];
const SHAPE_FROM = 3;

export function compassLayout(skills, { radius }) {
  const bySkill = new Map(skills.map((s) => [s.skill, s]));
  const spokes = COMPASS_ORDER.filter((skill) => bySkill.has(skill)).map((skill, i) => {
    const angle = (i / COMPASS_ORDER.length) * 2 * Math.PI;
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
    const { value, answers, needed } = bySkill.get(skill);
    const known = value != null;
    return {
      skill,
      value,
      answers,
      needed,
      known,
      x: dx * radius,
      y: dy * radius,
      point: known ? { x: dx * radius * value, y: dy * radius * value } : null,
    };
  });
  const known = spokes.filter((s) => s.known);
  const shape = known.length >= SHAPE_FROM ? known.map((s) => s.point) : null;
  return { spokes, shape, rays: shape ? [] : known };
}
