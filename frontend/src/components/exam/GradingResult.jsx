/* eslint-disable react-refresh/only-export-components */
import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../lib/text";
import { Expandable } from "../patterns";
import { StruckAnswer } from "../patterns/StruckAnswer";

// The five criteria of a grade, by section, as the grader names them.
export const CRITERIA = {
  EE: ["grammar", "vocabulary", "coherence", "task", "spelling"],
  EO: ["fluency", "vocabulary", "grammar", "task", "coherence"],
};

// A grade from the server: the score, the five criteria, the feedback, the
// corrections and the corrected text (writing), what was heard (speaking).
// `feedbackLang="fr"` shows the grader's French feedback (the English one when
// there is none); `scoreNote` is a line under the score.
export function GradingResult({ grading, criteria, transcription, feedbackLang = "en", scoreNote = null }) {
  const { t } = useTranslation();
  const errors = Array.isArray(grading.errors) ? grading.errors : [];
  const feedback =
    feedbackLang === "fr" && grading.feedback_fr
      ? { lang: "fr", text: grading.feedback_fr }
      : { lang: "en", text: grading.feedback_en };
  return (
    <div className="mt-6 border-t border-(--glass-edge) pt-6 text-left">
      <p className="m-0 text-center">
        <span className="block text-small text-fg-2">{t("examPrep.exercise.scoreLabel")}</span>
        <span className="text-h1 font-semibold tabular-nums text-fg">
          {t("examPrep.exercise.score", { score: grading.score ?? 0, max: grading.max_score || 20 })}
        </span>
        {scoreNote && <span className="mt-1 block text-small text-fg-2">{scoreNote}</span>}
      </p>
      <dl className="m-0 mt-4 grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3">
        {criteria.map((key) => (
          <div key={key} className="h-full rounded-lg border border-(--glass-edge) px-2 py-2 text-center">
            <dt className="text-small break-words text-fg-2">{t(`examPrep.exercise.criteria.${key}`)}</dt>
            <dd className="m-0 text-body font-semibold tabular-nums text-fg">
              {grading[`${key}_score`] ?? t("examPrep.exercise.notScored")}
            </dd>
          </div>
        ))}
      </dl>
      {transcription && (
        <Block title={t("examPrep.exercise.heard")}>
          <p lang="fr" className="m-0 text-body break-words text-fg">
            {transcription}
          </p>
        </Block>
      )}
      {feedback.text && (
        <Block title={t("examPrep.exercise.feedback")}>
          <p lang={feedback.lang} className="m-0 text-body text-fg">
            {frenchSpaces(feedback.text, feedback.lang)}
          </p>
        </Block>
      )}
      {grading.pronunciation_notes && (
        <Block title={t("examPrep.exercise.pronunciation")}>
          <p lang="en" className="m-0 text-body text-fg">
            {grading.pronunciation_notes}
          </p>
        </Block>
      )}
      {grading.grammar_notes && (
        <Block title={t("examPrep.exercise.grammarNotes")}>
          <p lang="en" className="m-0 text-body text-fg">
            {grading.grammar_notes}
          </p>
        </Block>
      )}
      {errors.length > 0 && (
        <Block title={t("examPrep.exercise.corrections")}>
          <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
            {errors.map((err, i) => (
              <li key={i}>
                <StruckAnswer
                  wrong={err.original}
                  right={err.corrected}
                  wrongLabel={t("exercise.feedback.given")}
                  rightLabel={t("exercise.feedback.expected")}
                  lang="fr"
                  className="m-0 text-body break-words"
                />
                {err.explanation && <p className="m-0 mt-0.5 text-small text-fg-2">{err.explanation}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}
      {grading.corrected_text && (
        <Block title={t("examPrep.exercise.correctedText")}>
          <Expandable maxHeight="8rem" moreLabel={t("examPrep.exercise.showCorrected")}>
            <p lang="fr" className="m-0 text-body whitespace-pre-line break-words text-fg">
              {frenchSpaces(grading.corrected_text, "fr")}
            </p>
          </Expandable>
        </Block>
      )}
    </div>
  );
}

function Block({ title, children }) {
  return (
    <div className="mt-5">
      <h3 className="m-0 mb-1 text-small font-semibold text-fg-2">{title}</h3>
      {children}
    </div>
  );
}
