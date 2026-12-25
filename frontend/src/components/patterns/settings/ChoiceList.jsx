import { useId } from "react";
import { cx } from "../../ui";

/*
 * A choice whose options each need a word of their own (what a number of new
 * words means for the day): native radios as rows, the option's name on the
 * left and its note beside it, under each other on a narrow screen. It is a
 * block of its own in a SettingsGroup, with its label and hint above; a
 * choice that explains itself is a Segmented. `options` is
 * `[{ value, label, note }]`.
 */
export function ChoiceList({ label, hint, options, value, onChange }) {
  const id = useId();
  return (
    <div className="py-3.5">
      <p id={`${id}-label`} className="m-0 text-body text-fg">{label}</p>
      {hint && <p id={`${id}-hint`} className="m-0 mt-0.5 text-small text-fg-2">{hint}</p>}
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-3 flex flex-col gap-1 rounded-panel border border-line p-1"
      >
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label
              key={option.value}
              className={cx(
                "flex min-h-11 cursor-pointer items-center gap-x-3 rounded-[calc(var(--radius-panel)-0.25rem)] px-4 py-2 text-small",
                "transition-colors duration-150 ease-out motion-reduce:transition-none",
                "has-focus-visible:ring-2 has-focus-visible:ring-accent",
                checked ? "bg-card text-fg shadow-sm" : "text-fg-2 hover:text-fg",
              )}
            >
              <input
                type="radio"
                name={id}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                aria-labelledby={`${id}-${option.value}`}
                aria-describedby={`${id}-${option.value}-note`}
                className="size-4 shrink-0 accent-accent focus:outline-hidden dark:scheme-dark"
              />
              <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
                <span id={`${id}-${option.value}`} className={cx(checked && "font-semibold")}>{option.label}</span>
                <span id={`${id}-${option.value}-note`}>{option.note}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export default ChoiceList;
