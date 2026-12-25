import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { countWords } from "../exam/wordCount";
import { SECONDARY } from "../exam/buttons";
import { GLASS_FOCUS, cx } from "../ui";

/**
 * One version of the learner's text, to read in full and to copy: its name, its
 * number of words and the text (`line`, optional, says why it is there). With `onKeep`, "Garder ce texte" goes on with it.
 * The buttons' names end with the version's, so two side by side differ.
 */
export function TextVersion({ title, line, text, onKeep, as: Heading = "h3" }) {
  const { t } = useTranslation();
  const id = useId();
  const [copy, setCopy] = useState(null); // copied | copyFailed

  const onCopy = async () => {
    setCopy(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopy("copied");
    } catch {
      setCopy("copyFailed");
    }
  };

  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col rounded-md border border-exam-line bg-exam-pane p-4 text-exam-ink">
      <Heading id={id} className="m-0 text-h4 text-exam-ink">
        {title}
      </Heading>
      {line && <p className="m-0 mt-2 max-w-prose text-body">{line}</p>}
      <p className="m-0 mt-1 text-small text-exam-ink-2">{t("examMode.writing.words", { count: countWords(text) })}</p>
      <p lang="fr" className="m-0 mt-3 whitespace-pre-wrap break-words text-body">
        {text}
      </p>
      <div className="mt-auto flex flex-wrap gap-3 pt-4">
        {onKeep && (
          <button type="button" onClick={onKeep} id={`${id}-keep`} aria-labelledby={`${id}-keep ${id}`} className={SECONDARY}>
            {t("examTraining.versions.keep")}
          </button>
        )}
        <button
          type="button"
          onClick={onCopy}
          id={`${id}-copy`}
          aria-labelledby={`${id}-copy ${id}`}
          className={cx("min-h-11 cursor-pointer rounded-sm px-1 text-body text-accent underline underline-offset-4", GLASS_FOCUS)}
        >
          {t("examTraining.versions.copy")}
        </button>
      </div>
      <p role="status" className="m-0 text-small text-exam-ink-2">
        {copy && t(`examTraining.versions.${copy}`)}
      </p>
    </section>
  );
}
