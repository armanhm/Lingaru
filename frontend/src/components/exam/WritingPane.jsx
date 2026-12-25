import { useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { insertPhrase } from "../training/insertPhrase";
import { cx } from "../ui/cx";
import { countWords, wordStatus } from "./wordCount";

const ACCENTS = [..."éèêëàâîïôùûüçœæ«»ÉÀÇ"];
// The server's DRAFT_MAX_CHARS: a longer text would not be saved.
const MAX_CHARS = 5000;

/**
 * One writing task's answer: the accent bar, the textarea (no help from the
 * browser), the word count against `wordMin` and `wordMax`, and the save
 * state (`saved`, `saving`, `retrying` or `idle`, which says nothing), in a
 * status kept in place so each change is read out.
 *
 * The accent bar is a toolbar: one tab stop, the arrows (and Home, End) move
 * along it, and an accent goes in at the textarea's caret, which then has focus.
 * `label` names the textarea; `onChange` gets the new text. `readOnly` holds
 * the text as it is (no typing, no accents).
 *
 * `ref` (training only) gives `insert(phrase)`: the phrase goes in at the caret,
 * or at the end of a text the learner has not been in yet, and the textarea has
 * focus. It answers false, and changes nothing, when the text would be too long.
 */
export function WritingPane({ value, onChange, wordMin, wordMax, label, saveState, readOnly = false, ref }) {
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

  // Whether the learner has been in the text: until then its caret is nowhere.
  const visited = useRef(false);
  useImperativeHandle(ref, () => ({
    insert: (phrase) => {
      if (readOnly) return true;
      const next = insertPhrase(value, visited.current ? area.current.selectionEnd : value.length, phrase);
      if (next.text.length > MAX_CHARS) return false;
      caret.current = next.caret;
      onChange(next.text);
      area.current.focus();
      return true;
    },
  }));

  const insert = (char) => {
    const { selectionStart, selectionEnd } = area.current;
    const next = value.slice(0, selectionStart) + char + value.slice(selectionEnd);
    area.current.focus();
    if (next.length > MAX_CHARS) return;
    const at = selectionStart + char.length;
    // The same text (a letter over itself): no new value, no effect to place
    // the caret, so it is placed here.
    if (next === value) {
      area.current.setSelectionRange(at, at);
      return;
    }
    caret.current = at;
    onChange(next);
  };

  // The accent that holds the bar's one tab stop.
  const [stop, setStop] = useState(0);
  const accentRefs = useRef([]);
  const moveTo = (i) => {
    const to = (i + ACCENTS.length) % ACCENTS.length;
    setStop(to);
    accentRefs.current[to]?.focus();
  };
  const onBarKey = (event) => {
    const moves = { ArrowRight: stop + 1, ArrowLeft: stop - 1, Home: 0, End: ACCENTS.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    moveTo(moves[event.key]);
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        role="toolbar"
        aria-label={t("examMode.writing.accents")}
        onKeyDown={onBarKey}
        className="flex flex-wrap gap-1"
      >
        {ACCENTS.map((char, i) => (
          <button
            key={char}
            ref={(el) => {
              accentRefs.current[i] = el;
            }}
            type="button"
            lang="fr"
            tabIndex={i === stop ? 0 : -1}
            // Keeps focus and the selection in the textarea.
            onMouseDown={(event) => event.preventDefault()}
            onFocus={() => setStop(i)}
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
        onFocus={() => {
          visited.current = true;
        }}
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
        <p role="status" className={saveState === "retrying" ? "font-medium text-exam-warn" : undefined}>
          {saveState === "idle" ? "" : t(`examMode.writing.${saveState}`)}
        </p>
      </div>
    </div>
  );
}
