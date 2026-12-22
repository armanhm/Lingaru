import { useId, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui/cx";
import { countWords, wordStatus } from "./wordCount";

const ACCENTS = [..."éèêëàâîïôùûüçœæ«»ÉÀÇ"];
// The server's DRAFT_MAX_CHARS: a longer text would not be saved.
const MAX_CHARS = 5000;

/**
 * One writing task's answer: the accent bar, the textarea (no help from the
 * browser), the word count against `wordMin` and `wordMax`, and the save
 * state (`saved`, `saving`, `retrying` or `idle`, which says nothing).
 * `label` names the textarea; `onChange` gets the new text. `readOnly` holds
 * the text as it is (no typing, no accents).
 */
export function WritingPane({ value, onChange, wordMin, wordMax, label, saveState, readOnly = false }) {
  const { t } = useTranslation();
  const countId = useId();
  const area = useRef(null);
  const caret = useRef(null);
  const count = countWords(value);
  const { kind, n } = wordStatus(count, wordMin, wordMax);

  // The caret goes after an inserted accent once the new text is in place.
  useLayoutEffect(() => {
    if (caret.current === null) return;
    area.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  const insert = (char) => {
    const { selectionStart, selectionEnd } = area.current;
    const next = value.slice(0, selectionStart) + char + value.slice(selectionEnd);
    area.current.focus();
    if (next.length > MAX_CHARS) return;
    caret.current = selectionStart + char.length;
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t("examMode.writing.accents")} className="flex flex-wrap gap-1">
        {ACCENTS.map((char) => (
          <button
            key={char}
            type="button"
            lang="fr"
            // Keeps focus and the selection in the textarea.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(char)}
            disabled={readOnly}
            className={cx(
              "min-h-11 min-w-11 rounded-md border border-exam-line bg-exam-pane text-body text-exam-ink",
              "hover:bg-exam-frame focus-visible:outline-2 focus-visible:outline-offset-2",
              "focus-visible:outline-exam-accent disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            {char}
          </button>
        ))}
      </div>
      <textarea
        ref={area}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        aria-describedby={countId}
        readOnly={readOnly}
        lang="fr"
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
        maxLength={MAX_CHARS}
        rows={12}
        className={cx(
          "w-full resize-y rounded-md border border-exam-line bg-exam-pane p-3 text-body text-exam-ink",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent",
        )}
      />
      <div className="flex flex-wrap justify-between gap-x-4 text-caption text-exam-ink-2">
        <p id={countId} className="flex flex-wrap gap-x-3">
          <span className="tabular-nums">{t("examMode.writing.words", { count })}</span>
          <span className={cx("font-medium", kind === "over" ? "text-exam-warn" : "text-exam-ink")}>
            {t(`examMode.writing.${kind}`, { count: n, n })}
          </span>
        </p>
        {saveState !== "idle" && (
          <p className={saveState === "retrying" ? "font-medium text-exam-warn" : undefined}>
            {t(`examMode.writing.${saveState}`)}
          </p>
        )}
      </div>
    </div>
  );
}
