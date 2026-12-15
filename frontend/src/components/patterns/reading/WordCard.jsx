import { useId } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { READING_FOCUS } from "./styles";

/*
 * The small glass card a marked word opens (MarkedText): the word, its
 * meaning, and a slot for one action (`action`: { label, onClick }), such as
 * "Look it up". It is a non-modal dialog named by the word. It is built of
 * spans, so MarkedText can place it right after its word, inside the
 * paragraph, and Tab goes from the card on to the rest of the text.
 * `lang` is the word's language and `meaningLang` the meaning's; the action
 * speaks the interface's language. Other props (an id, a ref, a style, a
 * class, handlers) go to the card.
 */
export function WordCard({ word, meaning, action, lang, meaningLang, className, ref, ...rest }) {
  const { i18n } = useTranslation();
  const wordId = useId();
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
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className={cx(
            "-mx-1 mt-1.5 inline-flex min-h-11 items-center rounded-full px-1 font-semibold text-accent-strong",
            "underline-offset-4 hover:underline",
            READING_FOCUS,
            "focus-visible:ring-offset-0",
          )}
        >
          {action.label}
        </button>
      )}
    </span>
  );
}

export default WordCard;
