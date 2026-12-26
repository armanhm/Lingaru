import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { useExerciseKeys } from "./useExerciseKeys";
import { MAX_ANSWERS } from "./styles";

// The colour of each tone: semantic text colours that pass on glass over
// every sky (the contrast gate checks them on `card`, which covers glass).
const TONES = {
  again: "text-err",
  hard: "text-warn",
  good: "text-accent",
  easy: "text-ok",
  neutral: "text-fg",
};

/*
 * The answers of an exercise: up to four big round glass buttons under the
 * card, each `{ key, label, tone, onChoose }`, tone one of again, hard, good,
 * easy or neutral, and optionally `lang`, the label's language when it is
 * not the interface's. Keys 1 to n choose them, and one quiet line says so;
 * `keysHint` replaces that line when the page has more to say (arrows,
 * swiping). `label` names the group for screen readers. `disabled` holds
 * them while an answer is on its way (the buttons are disabled, so focus
 * leaves them). `busy` (optional) holds them too but keeps focus, for a
 * button that had it (an answer on its way, a result showing in a fast
 * game): the buttons stay enabled and in the tab order, carry aria-disabled
 * and ignore clicks and their digit keys. Each choice calls `onChoose()`
 * with no argument, from a click or a key alike.
 *
 * More than four is a mistake in the page, not the learner's: they are all
 * drawn (the row wraps) and keyed, and development builds say so once in the
 * console, so a learner's page never breaks over it.
 */
export function AnswerButtons({ options, label, keysHint, disabled = false, busy = false }) {
  const { t } = useTranslation();
  const bindings = disabled || busy
    ? {}
    : Object.fromEntries(options.map((option, i) => [String(i + 1), () => option.onChoose()]));
  useExerciseKeys({ bindings });

  const tooMany = options.length > MAX_ANSWERS;
  useEffect(() => {
    if (tooMany && import.meta.env.DEV) {
      console.error(`AnswerButtons: at most ${MAX_ANSWERS} options, got more. Split the choices or use another layout.`);
    }
  }, [tooMany]);

  return (
    <div className="mt-6 flex flex-col items-center gap-3">
      <div role="group" aria-label={label} className="flex flex-wrap justify-center gap-2 sm:gap-3">
        {options.map(({ key, label: text, lang, tone = "neutral", onChoose }) => (
          <button
            key={key}
            type="button"
            lang={lang}
            disabled={disabled}
            aria-disabled={busy && !disabled ? "true" : undefined}
            onClick={() => {
              if (!busy) onChoose();
            }}
            className={cx(
              "glass min-h-12 min-w-20 cursor-pointer rounded-full px-4 text-body font-semibold sm:min-w-24 sm:px-7",
              TONES[tone] ?? TONES.neutral,
              "transition-[background-color,transform] duration-150 ease-out hover:bg-(--control-hover) active:scale-95",
              "motion-reduce:transition-none motion-reduce:active:scale-100",
              "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
              "disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60",
            )}
          >
            {text}
          </button>
        ))}
      </div>
      <p className="m-0 text-center text-small text-fg">
        {keysHint ?? t("exercise.keys", { count: options.length })}
      </p>
    </div>
  );
}

export default AnswerButtons;
