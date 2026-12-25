import { useId } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { REVIEW_LINK, useStartReview } from "../../../hooks/useStartReview";
import { CARDS_FOR_A_DAY } from "../../../lib/todaySummary";
import { Card } from "./Card";

/*
 * What is due for review: the flashcards, with about how long they take (a
 * pile too large for one day says instead that a few are enough), and under
 * them the practice points that are due (or a review left open).
 */
const CARDS_A_MINUTE = 5;

export function FlashcardsCard({ due = 0, review }) {
  const { t } = useTranslation();
  const titleId = useId();
  const navigate = useNavigate();
  const { start, pending, message } = useStartReview();
  const points = review?.due ?? 0;
  const openId = review?.open_review_id;
  return (
    <Card labelledBy={titleId} card="flashcards">
      <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">{t("today.dash.cards.title")}</h2>
      <p className="m-0 mt-1.5 text-h4 text-fg">
        {due > 0 ? t("today.dash.cards.due", { count: due }) : t("today.dash.cards.none")}
      </p>
      <p className="m-0 mt-1 text-small text-fg-2">
        {due > CARDS_FOR_A_DAY
          ? t("today.dash.cards.few")
          : due > 0
            ? t("today.dash.cards.minutes", { count: Math.ceil(due / CARDS_A_MINUTE) })
            : t("today.dash.cards.noneText")}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-x-5 pt-2">
        {due > 0 && <Link to="/practice/srs" className={REVIEW_LINK}>{t("today.dash.cards.open")}</Link>}
        {(openId || points > 0) && (
          <button
            type="button"
            className={REVIEW_LINK}
            aria-disabled={pending || undefined}
            onClick={() => (openId ? navigate(`/today/review?id=${openId}`) : start("due"))}
          >
            {openId ? t("today.dash.cards.continue") : t("today.dash.cards.points", { count: points })}
          </button>
        )}
      </div>
      <p role="status" className="m-0 text-small text-fg-2">{message ? t(message) : ""}</p>
    </Card>
  );
}

export default FlashcardsCard;
