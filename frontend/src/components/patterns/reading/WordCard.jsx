import { useId } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon } from "../../icons";
import { cx } from "../../ui";
import { READING_FOCUS } from "./styles";

/*
 * The small glass card a marked word opens (MarkedText): the word, its
 * meaning, and its actions, such as "Look it up". It is a non-modal dialog
 * named by the word. It is built of spans, so MarkedText can place it right
 * after its word, inside the paragraph, and Tab goes from the card on to the
 * rest of the text. `lang` is the word's language and `meaningLang` the
 * meaning's; the actions speak the interface's language. Other props (an
 * id, a ref, a style, a class, handlers) go to the card.
 *
 * `action` ({ label, onClick }) is one action. `actions` is a list of them,
 * shown instead when given, each with an optional `state` and `note`:
 *   "ready" (the default) and "error": a button that works;
 *   "busy": aria-busy and aria-disabled, a click does nothing;
 *   "done": aria-disabled (not disabled, so focus stays on it), a check
 *     before its label, a click does nothing.
 * The buttons sit in one wrapping row; the notes (a failure, say) are one
 * quiet line under it, in a polite status.
 */

const ACTION =
  "inline-flex min-h-11 items-center gap-1 rounded-full px-1 font-semibold underline-offset-4 " +
  READING_FOCUS +
  " focus-visible:ring-offset-0";

function ActionButton({ label, onClick, state = "ready" }) {
  const busy = state === "busy";
  const done = state === "done";
  const inert = busy || done;
  return (
    <button
      type="button"
      aria-disabled={inert || undefined}
      aria-busy={busy || undefined}
      onClick={inert ? undefined : onClick}
      className={cx(ACTION, done ? "cursor-default text-fg-2" : "text-accent-strong", busy ? "cursor-progress" : !done && "hover:underline")}
    >
      {done && <CheckIcon mono size={16} className="shrink-0" />}
      {label}
    </button>
  );
}

export function WordCard({ word, meaning, action, actions, lang, meaningLang, className, ref, ...rest }) {
  const { i18n } = useTranslation();
  const wordId = useId();
  const list = actions || (action ? [action] : []);
  const note = (actions || []).map((item) => item.note).filter(Boolean).join(" ");
  return (
    <span
      ref={ref}
      role="dialog"
      aria-labelledby={wordId}
      tabIndex={-1}
      lang={i18n.resolvedLanguage || i18n.language}
      className={cx(
        "glass block w-max min-w-40 max-w-[min(16rem,100%)] rounded-panel px-4 py-3 text-left text-small leading-[1.45] text-fg",
        "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
        className,
      )}
      {...rest}
    >
      <span id={wordId} lang={lang} className="block text-h4 text-fg [overflow-wrap:anywhere]">
        {word}
      </span>
      {meaning && (
        <span lang={meaningLang} className="mt-0.5 block text-fg-2 [overflow-wrap:anywhere]">
          {meaning}
        </span>
      )}
      {list.length > 0 && (
        <span className="-mx-1 mt-1.5 flex flex-wrap gap-x-3">
          {list.map((item, i) => (
            <ActionButton key={i} label={item.label} onClick={item.onClick} state={item.state} />
          ))}
        </span>
      )}
      {actions && (
        <span role="status" aria-live="polite" className={cx("block text-fg-2", note && "mt-1")}>
          {note}
        </span>
      )}
    </span>
  );
}

export default WordCard;
