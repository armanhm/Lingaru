import { GLASS_FOCUS, cx } from "../../components/ui";
import { StarterGlyph } from "./icons";

/*
 * A thread with no message yet (moved from Assistant.jsx): the scene or the
 * mode in a glass card, then a few starters to fill the composer with. The
 * line over the starters sits straight on the sky (on-sky text).
 */
export function EmptyThread({ eyebrow, text, startersLabel, starters, onPick }) {
  return (
    <div className="space-y-6 animate-fade-in-up motion-reduce:animate-none">
      <div className="glass rounded-panel p-5 text-center">
        <p className="mb-1 text-eyebrow font-semibold uppercase tracking-[0.14em] text-fg-2">{eyebrow}</p>
        <p className="mx-auto max-w-[60ch] text-body leading-relaxed text-fg">{text}</p>
      </div>

      <StarterList label={startersLabel} starters={starters} onPick={onPick} />
    </div>
  );
}

/*
 * The starters alone, under their line (on-sky text): glass buttons that
 * each hand their text to `onPick`. The Assistant fills its composer with
 * one; an agent's run sends it at once.
 */
export function StarterList({ label, starters, onPick }) {
  return (
    <div>
      <p className="mb-3 text-center text-caption font-semibold text-fg">{label}</p>
      <div className="grid grid-cols-1 gap-2.5 sm:auto-rows-fr sm:grid-cols-2">
        {starters.map((starter, i) => (
          <button
            type="button"
            key={i}
            onClick={() => onPick(starter)}
            className={cx(
              "glass flex items-start gap-2 rounded-2xl px-4 py-3 text-left text-small leading-snug text-fg",
              "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
              GLASS_FOCUS,
            )}
          >
            <StarterGlyph className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
            <span>{starter}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
