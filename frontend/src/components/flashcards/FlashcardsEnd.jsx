import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { SuccessIcon } from "../icons";
import { ExerciseCard, EXERCISE_ACTION } from "../patterns/exercise";
import { CARD_SCROLL } from "./ratings";
import { whenText } from "../../lib/nextReview";

// "2026-12-25" as that day here, not as midnight in Greenwich.
function localDay(day) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

/*
 * The last screen of the flashcards, in the exercise card.
 *
 *   counts     of the round just played (lib/flashcardRound.js), all zero
 *              when the page opened on a day with nothing left
 *   plan       the server's plan of the day, null until it is known (or
 *              while there is no connection): its lines join when it comes
 *   unsent     answers still wait on this device, so the plan is not true yet
 *   onMore     asks for a few cards beyond the day
 *   onGoOn     asks for cards that joined the day meanwhile
 *
 * Three cases: done for today; a round done while the day has more (another
 * device, a changed setting); and nothing to do, which is not "done". Going
 * on is an offer beside the way back, never a push. No number is ever larger
 * than the day's work: waiting reviews are said without one.
 */
export function FlashcardsEnd({ counts, plan: known, unsent, onMore, onGoOn, backTo }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const plan = unsent ? null : known;
  const played = counts.total > 0;
  const nothing = !played && plan?.finished && plan.done === 0;
  const open = plan ? !plan.finished : false;

  let title = t("practice.srs.doneTitle");
  if (nothing) title = t("practice.srs.emptyTitle");
  else if (open) title = t("practice.srs.roundTitle");

  let round = null;
  if (played) {
    round = counts.again > 0
      ? t("practice.srs.someKnown", { count: counts.total, known: counts.known, again: counts.again })
      : t("practice.srs.allKnown", { count: counts.total });
  }

  const lines = [];
  if (plan) {
    if (!played && plan.done > 0) lines.push(t("practice.srs.today", { count: plan.done }));
    if (played && plan.done > counts.total) lines.push(t("practice.srs.sum", { count: plan.done }));
    if (open) lines.push(t("practice.srs.leftToday"));
    if (plan.next_day) {
      const when = whenText(t, i18n.resolvedLanguage || i18n.language, localDay(plan.next_day));
      lines.push(t("practice.srs.nextCards", { when }));
    }
    if (plan.waiting > 0 && !open) lines.push(t("practice.srs.spread"));
    if (nothing && !plan.next_day && !plan.more) lines.push(t("practice.srs.noCards"));
  }

  return (
    <ExerciseCard labelledBy={titleId} className={CARD_SCROLL}>
      {!nothing && <SuccessIcon size={36} mono className="mx-auto text-ok" />}
      <h2 id={titleId} className={nothing ? "m-0 text-h2 text-fg" : "m-0 mt-3 text-h2 text-fg"}>
        {title}
      </h2>
      {round && <p className="m-0 mt-3 text-body text-balance text-fg">{round}</p>}
      {/* Filled when the plan comes, so it is read out then. */}
      <div role="status" className="mx-auto mt-1 max-w-md">
        {lines.map((line) => (
          <p key={line} className="m-0 mt-1 text-body text-balance text-fg-2">{line}</p>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {plan?.more && (
          <button type="button" onClick={onMore} className={EXERCISE_ACTION.secondary}>
            {t(nothing ? "practice.srs.learnMore" : "practice.srs.more")}
          </button>
        )}
        {nothing && !plan.more && (
          <Link to="/practice/quiz/random" className={EXERCISE_ACTION.secondary}>{t("practice.srs.takeQuiz")}</Link>
        )}
        {open && (
          <button type="button" onClick={onGoOn} className={EXERCISE_ACTION.secondary}>
            {t("practice.srs.goOn")}
          </button>
        )}
        <Link to={backTo} className={EXERCISE_ACTION.primary}>{t("common.backToPractice")}</Link>
      </div>
    </ExerciseCard>
  );
}

export default FlashcardsEnd;
