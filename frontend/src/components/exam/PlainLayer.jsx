import { useTranslation } from "react-i18next";

/**
 * The exam's plain layer for what is not a question: the start screen,
 * loading, the end, an error and the review. Over the menu as the frame is.
 */
export function PlainLayer({ section, children }) {
  const { t } = useTranslation();
  // A section with no name (a mistyped address) shows its code.
  const name = t(`examPrep.sections.${section}.name`, { defaultValue: section });
  return (
    <div className="fixed inset-0 z-45 overflow-y-auto bg-exam-frame text-exam-ink">
      <header className="border-b border-exam-line bg-exam-pane px-4 py-3">
        <h1 lang="fr" className="mx-auto max-w-3xl text-h4 text-exam-ink">
          {t("examMode.frame.topBar", { section: name })}
        </h1>
      </header>
      <div className="px-4 py-4">
        <div className="mx-auto max-w-3xl rounded-lg border border-exam-line bg-exam-pane p-4 sm:p-6">
          {children}
        </div>
      </div>
    </div>
  );
}
