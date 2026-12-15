import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { useExerciseKeys } from "./useExerciseKeys";

// The colour of each tone: semantic text colours that pass on glass over
// every sky (the contrast gate checks them on `card`, which covers glass).
const TONES = {
  again: "text-err",
  hard: "text-warn",
  good: "text-accent",
  easy: "text-ok",
  neutral: "text-fg",
};

export const MAX_ANSWERS = 4;

/*
 * The answers of an exercise: up to four big round glass buttons under the
 * card, each `{ key, label, tone, onChoose }`, tone one of again, hard, good,
 * easy or neutral. Keys 1 to n choose them, and one quiet line says so;
 * `keysHint` replaces that line when the page has more to say (arrows,
 * swiping). `label` names the group for screen readers. `disabled` holds
 * them while an answer is on its way.
 */
export function AnswerButtons({ options, label, keysHint, disabled = false }) {
  const { t } = useTranslation();
  const bindings = useMemo(() => {
    if (disabled) return {};
    return Object.fromEntries(options.map((option, i) => [String(i + 1), () => option.onChoose()]));
  }, [options, disabled]);
  useExerciseKeys({ bindings });

  if (options.length > MAX_ANSWERS) {
    throw new Error(`AnswerButtons takes at most four options, got ${options.length}.`);
  }

  return (
    <div className="mt-6 flex flex-col items-center gap-3">
      <div role="group" aria-label={label} className="flex flex-wrap justify-center gap-2 sm:gap-3">
        {options.map(({ key, label: text, tone = "neutral", onChoose }) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={onChoose}
            className={cx(
              "glass min-h-12 min-w-20 cursor-pointer rounded-full px-4 text-body font-semibold sm:min-w-24 sm:px-7",
              TONES[tone] ?? TONES.neutral,
              "transition-[background-color,transform] duration-150 ease-out hover:bg-(--sheet-fill) active:scale-95",
              "motion-reduce:transition-none motion-reduce:active:scale-100",
              "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
              "disabled:cursor-default disabled:opacity-60",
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
