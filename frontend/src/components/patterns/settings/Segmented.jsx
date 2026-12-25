import { useId } from "react";
import { cx } from "../../ui";

/*
 * A short choice of two to four (the menu's place, a difficulty, a language): native
 * radios drawn as one pill track, so the arrow keys and screen readers work
 * as for any radio group. `options` is `[{ value, label, lang? }]` (`lang` for
 * a label in another language, such as "Français"); `label` names the
 * group; `disabled` holds it while a change saves. On a phone the track takes
 * the row's width and pills that do not fit side by side stack, each as wide
 * as the track.
 */
export function Segmented({ options, value, onChange, label, disabled = false }) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex w-full flex-wrap gap-1 rounded-3xl border border-line p-1 sm:inline-flex sm:w-auto"
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <label
            key={option.value}
            lang={option.lang}
            className={cx(
              "inline-flex min-h-10 flex-auto items-center justify-center rounded-full px-3.5 text-small",
              "transition-colors duration-150 ease-out motion-reduce:transition-none",
              "has-focus-visible:ring-2 has-focus-visible:ring-accent has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-canvas",
              checked ? "bg-card font-semibold text-fg shadow-sm" : "text-fg-2 hover:text-fg",
              disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}

export default Segmented;
