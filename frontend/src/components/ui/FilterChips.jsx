import { cx } from "./cx";

const OFFSET = {
  canvas: "focus-visible:ring-offset-canvas",
  sheet: "focus-visible:ring-offset-sheet",
  newsprint: "focus-visible:ring-offset-[var(--newsprint)]",
  sky: "focus-visible:ring-offset-canvas",
};

const FOCUS = "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

/**
 * A group of toggle buttons that filter a list. One is pressed at a time
 * (aria-pressed); give `value` an array to let several be pressed. `options` is
 * [{ key, label, lang?, meta?, name? }]: `meta` is a quiet count after the label
 * ("2/4"), `name` the chip's full accessible name when the count needs words
 * ("Les temps, 2 of 4 mastered"); it must start with the label.
 * - variant "chips": rounded pills, the pressed one tinted.
 * - variant "tabs": plain text with an underline, for the newspaper.
 * `surface` is what the group lies on: it sets the focus ring's offset colour.
 * On "sky" (straight on the sky, no glass under it) the chips are glass with
 * fg text, the pressed one solid accent: both pass over every sky, where the
 * tinted chip's accent text would not.
 * `busy` aria-disables every chip (still focusable) while a request is out.
 * `wrap` false keeps the chips on one line (for a row that scrolls sideways).
 * Nothing animates.
 */
export function FilterChips({ label, options, value, onChange, surface = "canvas", busy = false, variant = "chips", wrap = true, className }) {
  const tabs = variant === "tabs";
  return (
    <div role="group" aria-label={label} className={cx("flex", wrap ? "flex-wrap" : "flex-nowrap", tabs ? "gap-x-1" : "gap-2", className)}>
      {options.map((o) => {
        const selected = Array.isArray(value) ? value.includes(o.key) : o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={selected}
            aria-disabled={busy || undefined}
            lang={o.lang}
            aria-label={o.name}
            onClick={() => {
              if (!busy) onChange(o.key);
            }}
            className={cx(
              "min-h-11 cursor-pointer text-body",
              FOCUS,
              OFFSET[surface],
              tabs
                ? cx(
                    "rounded-sm border-b-2 px-2.5",
                    selected ? "border-fg font-medium text-fg" : "border-transparent text-fg-2 hover:text-fg",
                  )
                : cx(
                    "inline-flex min-w-11 items-center justify-center rounded-full border px-4 font-medium",
                    surface === "sky"
                      ? selected
                        ? "border-accent bg-accent text-on-accent"
                        : "glass text-fg hover:bg-(--sheet-fill)"
                      : selected
                        ? "border-accent bg-accent/10 text-accent-strong"
                        : "glass-control text-fg-2 hover:text-fg",
                  ),
            )}
          >
            {o.label}
            {o.meta != null && <span className="ml-1.5 font-normal tabular-nums">{o.meta}</span>}
          </button>
        );
      })}
    </div>
  );
}
