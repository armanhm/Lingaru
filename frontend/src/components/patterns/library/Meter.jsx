import { clamp01 } from "../../ui/clamp01";

/*
 * The thin bar of a card or tile: `value` is 0..1, the bar is named by the
 * element `labelledBy` points at (the card's title), so a screen reader hears
 * "Le passé composé, 45 percent". The track is a quiet line; the fill is the
 * accent, which keeps more than 3:1 on glass at every phase (the contrast
 * gate checks accent on the card, and so over glass).
 */
export function Meter({ value, labelledBy }) {
  const v = clamp01(value);
  const percent = Math.round(v * 100);
  return (
    <span
      role="progressbar"
      aria-labelledby={labelledBy}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="mt-3 block h-1.5 w-full overflow-hidden rounded-full bg-line"
    >
      <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
    </span>
  );
}
