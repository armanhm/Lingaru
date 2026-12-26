import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../lib/text";
import { cx } from "../ui/cx";

const LETTERS = ["A", "B", "C", "D"];
const MAX_OPTIONS = LETTERS.length;

const typesText = (el) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/**
 * One question's answers (`label` is the question's text, the group's name; `name` the radios' own) as a radio group of A to D buttons. Keys A to D (any
 * case) pick while focus is in the group; with `pageKeys` they also pick from
 * anywhere on the page. `pageKeys` is for screens with one question only: with
 * several groups on a screen, a page-level key would pick in all of them. A
 * text field never loses its letters. Arrow keys move and pick, as native
 * radios do. Enter is left to the page (which validates): on an option it does
 * nothing here, so one press never both picks and validates.
 */
export function AnswerChoices({ name, label, options, value, onChange, disabled = false, pageKeys = false }) {
  const { t } = useTranslation();
  const groupRef = useRef(null);
  const shown = options.slice(0, MAX_OPTIONS);
  if (options.length > MAX_OPTIONS) {
    // Only the count: never the question's text.
    console.warn(`AnswerChoices: ${options.length} options, showing the first ${MAX_OPTIONS}`);
  }

  const pickLetter = (event) => {
    if (disabled || event.ctrlKey || event.metaKey || event.altKey || typesText(event.target)) return false;
    const index = LETTERS.indexOf(event.key.toUpperCase());
    if (event.key.length !== 1 || index < 0 || index >= shown.length) return false;
    onChange(shown[index]);
    return true;
  };

  useEffect(() => {
    if (!pageKeys) return undefined;
    const onKey = (event) => {
      // Focus inside the group is the group's own handler's business.
      if (groupRef.current?.contains(event.target)) return;
      // A dialog over the page (the quit confirmation) owns the keys.
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      pickLetter(event);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // pickLetter closes over the props; re-subscribing each render is cheap.
  });

  const onKeyDown = (event, index) => {
    if (event.key === "Enter") {
      // The page validates on Enter; the button must not also click.
      event.preventDefault();
      return;
    }
    if (pickLetter(event)) {
      event.preventDefault();
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step || disabled) return;
    event.preventDefault();
    const next = (index + step + shown.length) % shown.length;
    groupRef.current?.querySelectorAll('[role="radio"]')[next]?.focus();
    onChange(shown[next]);
  };

  // One tab stop: the chosen option, or the first when none is chosen.
  const chosen = shown.indexOf(value);
  const stop = chosen >= 0 ? chosen : 0;

  return (
    <div ref={groupRef} role="radiogroup" aria-label={label ?? name} className="flex flex-col gap-2">
      {shown.map((option, i) => {
        const on = i === chosen;
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            tabIndex={i === stop ? 0 : -1}
            onClick={() => onChange(option)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cx(
              "flex min-h-11 w-full items-start gap-3 rounded-md border px-3 py-2 text-left text-body text-exam-ink",
              "motion-safe:transition-colors motion-safe:duration-150",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent",
              "disabled:cursor-not-allowed disabled:opacity-60",
              on ? "border-exam-accent bg-exam-pick" : "border-exam-line bg-exam-pane hover:bg-exam-frame",
            )}
          >
            <span
              aria-hidden="true"
              className={cx(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-small font-semibold",
                on ? "border-exam-accent bg-exam-accent text-white" : "border-exam-line text-exam-ink-2",
              )}
            >
              {LETTERS[i]}
            </span>
            <span className="min-w-0 flex-1">
              <span className="sr-only">{t("examMode.answers.option", { letter: LETTERS[i] })}. </span>
              {frenchSpaces(option, "fr")}
            </span>
          </button>
        );
      })}
    </div>
  );
}
