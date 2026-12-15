import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { PlusIcon } from "../../icons";
import { SETTINGS_FOCUS } from "./styles";

const BUTTON = cx(
  "glass-control inline-flex size-11 shrink-0 items-center justify-center text-fg",
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--sheet-fill)",
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent",
  SETTINGS_FOCUS,
);

/*
 * A number moved by `step` between `min` and `max` (cards per session, rounds
 * per game). `label` names the group and both buttons ("More: Rounds"). At a
 * limit the button stays focusable and does nothing, so focus is never lost
 * under the keyboard; the value is announced as it changes.
 */
export function Stepper({ value, min, max, step = 1, onChange, label }) {
  const { t } = useTranslation();
  const atMin = value <= min;
  const atMax = value >= max;
  return (
    <div role="group" aria-label={label} className="inline-flex items-center gap-2">
      <button
        type="button"
        aria-label={t("settingsLayout.less", { label })}
        aria-disabled={atMin || undefined}
        onClick={() => !atMin && onChange(Math.max(min, value - step))}
        className={BUTTON}
      >
        {/* The pen line of PlusIcon, without the upright. */}
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M5.5 12h13" />
        </svg>
      </button>
      <output aria-live="polite" className="w-10 text-center text-body font-semibold tabular-nums text-fg">
        {value}
      </output>
      <button
        type="button"
        aria-label={t("settingsLayout.more", { label })}
        aria-disabled={atMax || undefined}
        onClick={() => !atMax && onChange(Math.min(max, value + step))}
        className={BUTTON}
      >
        <PlusIcon mono size={18} />
      </button>
    </div>
  );
}

export default Stepper;
