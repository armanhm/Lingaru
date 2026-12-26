import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../lib/text";
import { cx } from "../ui/cx";

/**
 * A writing task to read: its number (the heading, `headingRef` and `headingId`
 * reach it), the instructions and, for task 3, the two documents.
 */
export function WritingTask({ task, headingId, headingRef, className }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby={headingId} className={cx("min-w-0", className)}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-h4 text-exam-ink focus:outline-hidden">
        {t("examMode.writing.task", { n: task.task_number })}
      </h2>
      <p lang="fr" className="mt-3 whitespace-pre-line break-words text-body text-exam-ink">
        {frenchSpaces(task.prompt_fr, "fr")}
      </p>
      {task.documents?.length > 0 && (
        <div className="mt-6 grid gap-4">
          {task.documents.map((doc, i) => (
            <article key={i} className="rounded-md border border-exam-line p-3">
              <h3 lang="fr" className="text-small font-semibold text-exam-ink">
                {frenchSpaces(doc.title, "fr")}
              </h3>
              <p lang="fr" className="mt-1 whitespace-pre-line break-words text-body text-exam-ink">
                {frenchSpaces(doc.text, "fr")}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
