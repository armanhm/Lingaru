import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../lib/text";
import { cx } from "../ui/cx";

// Consecutive review rows of one exercise, with that exercise's document.
function groupRows(review, documents) {
  const docs = new Map((documents ?? []).map((d) => [d.exercise_id, d]));
  const groups = [];
  review.forEach((row, i) => {
    const last = groups[groups.length - 1];
    const item = { row, number: i + 1 };
    if (last && last.exerciseId === row.exercise_id) last.items.push(item);
    else groups.push({ exerciseId: row.exercise_id, doc: docs.get(row.exercise_id), items: [item] });
  });
  return groups;
}

const SUMMARY =
  "cursor-pointer rounded-sm text-small font-medium text-exam-accent " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent";

/**
 * The result of an exam session: the score, how the clock ran (with the
 * timer and how many pauses, or without; a result from before the clock has
 * no such line), the percentage, the estimated level (an estimate, said so)
 * and the time used, then every question with
 * the learner's answer, the right one and the explanation, grouped by
 * document. Right, wrong and unanswered are words, never colour alone. Each
 * document's text (the recording's transcript in listening; the text and its
 * translation in reading) sits closed under its questions. The rows are the
 * server's review, which can be shorter than max_score (a deleted exercise):
 * the score is the server's, and the list is only what it sent.
 */
export function ExamReview({ result }) {
  const { t, i18n } = useTranslation();
  const review = result.review ?? [];
  const groups = groupRows(review, result.documents);
  const percent = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
    result.percentage ?? 0,
  );
  const used = Math.max(0, Math.round(result.time_used_seconds ?? 0));

  return (
    <div className="text-exam-ink">
      <h2 className="text-h3 text-exam-ink">{t("examMode.review.title")}</h2>
      <div className="mt-3 grid gap-1 text-body">
        <p className="text-h4 font-semibold">
          {t("examMode.review.score", { score: result.score ?? 0, max: result.max_score ?? 0 })}
        </p>
        {typeof result.timed === "boolean" && (
          <p>
            {result.timed
              ? t("examMode.review.timed", { count: result.pause_count ?? 0 })
              : t("examMode.review.untimed")}
          </p>
        )}
        <p>{t("examMode.review.percentage", { value: percent })}</p>
        {result.cefr_estimate && <p>{t("examMode.review.level", { level: result.cefr_estimate })}</p>}
        <p className="text-exam-ink-2">
          {t("examMode.review.timeUsed", { minutes: Math.floor(used / 60), seconds: used % 60 })}
        </p>
      </div>

      {groups.length > 0 && (
        <h2 className="mt-8 text-h4 text-exam-ink">{t("examMode.review.questions")}</h2>
      )}
      {groups.map(({ exerciseId, doc, items }) => (
        <section key={`${exerciseId}-${items[0].number}`} className="mt-4 border-t border-exam-line pt-4">
          {doc?.title && (
            <h3 lang="fr" className="text-body font-semibold text-exam-ink">
              {frenchSpaces(doc.title, "fr")}
            </h3>
          )}
          <ol className="mt-2 grid gap-4">
            {items.map(({ row, number }) => (
              <ReviewRow key={number} row={row} number={number} />
            ))}
          </ol>
          {doc?.text_fr && <DocumentText doc={doc} />}
        </section>
      ))}
    </div>
  );
}

function ReviewRow({ row, number }) {
  const { t } = useTranslation();
  const answered = Boolean(row.user_answer);
  const verdict = row.is_correct ? "right" : answered ? "wrong" : "unanswered";
  return (
    <li className="rounded-md border border-exam-line p-3">
      <p className="flex flex-wrap items-center gap-2 text-small text-exam-ink-2">
        <span>{t("examMode.review.question", { number })}</span>
        <span
          className={cx(
            "rounded-sm border px-1.5 font-semibold",
            verdict === "right" && "border-exam-accent text-exam-accent",
            verdict === "wrong" && "border-exam-bad text-exam-bad",
            verdict === "unanswered" && "border-exam-line text-exam-ink-2",
          )}
        >
          {t(`examMode.review.${verdict}`)}
        </span>
      </p>
      <p lang="fr" className="mt-1 text-body font-medium text-exam-ink">
        {frenchSpaces(row.prompt, "fr")}
      </p>
      <p className="mt-2 text-body">
        {t("examMode.review.yourAnswer", {
          answer: answered ? frenchSpaces(row.user_answer, "fr") : t("examMode.review.none"),
        })}
      </p>
      <p className="text-body font-semibold">{t("examMode.review.rightAnswer", { answer: frenchSpaces(row.correct_answer, "fr") })}</p>
      {row.explanation && <p className="mt-2 text-small text-exam-ink-2">{row.explanation}</p>}
    </li>
  );
}

function DocumentText({ doc }) {
  const { t } = useTranslation();
  const listening = doc.section === "CO";
  return (
    <details className="mt-3 rounded-md border border-exam-line px-3 py-2">
      <summary className={SUMMARY}>{t(listening ? "examMode.review.transcript" : "examMode.review.text")}</summary>
      <p lang="fr" className="mt-2 whitespace-pre-line text-body text-exam-ink">
        {frenchSpaces(doc.text_fr, "fr")}
      </p>
      {doc.text_en && (
        <>
          <p className="mt-3 text-small font-semibold text-exam-ink-2">{t("examMode.review.translation")}</p>
          <p lang="en" className="mt-1 whitespace-pre-line text-body text-exam-ink-2">
            {doc.text_en}
          </p>
        </>
      )}
    </details>
  );
}
