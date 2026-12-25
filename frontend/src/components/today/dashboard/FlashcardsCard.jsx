import { useId } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { REVIEW_LINK, useStartReview } from "../../../hooks/useStartReview";
import { cardsLeftText } from "../../../lib/flashcardRound";
import { Card } from "./Card";

/*
 * The flashcards left today, as the server's plan of the day counts them
 * (`cards`: reviews, new, done, finished), with about how long they take, and
 * under them the practice points that are due (or a review left open). A
 * finished day is "Done for today", without a push to go on. A day that never
 * had a card says nothing about cards: the card is then about the practice
 * points alone (without these either, the board leaves it out: hasFlashcards).
 */
const CARDS_A_MINUTE = 5;

export function FlashcardsCard({ cards, review }) {
  const { t } = useTranslation();
  const titleId = useId();
  const navigate = useNavigate();
  const { start, pending, message } = useStartReview();
  const points = review?.due ?? 0;
  const openId = review?.open_review_id;
  const left = cards.reviews + cards.new;
  const pointsOnly = left === 0 && cards.done === 0;

  let headline = t("practice.srs.doneTitle");
  let detail = t("practice.srs.today", { count: cards.done });
  if (pointsOnly) {
    headline = points > 0 ? t("practice.srs.reviewsLeft", { count: points }) : null;
    detail = null;
  } else if (left > 0) {
    headline = cardsLeftText(t, { reviews: cards.reviews, fresh: cards.new });
    detail = t("today.dash.cards.minutes", { count: Math.ceil(left / CARDS_A_MINUTE) });
  }
  return (
    <Card labelledBy={titleId} card="flashcards">
      <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
        {t(pointsOnly ? "today.dash.cards.pointsTitle" : "today.dash.cards.title")}
      </h2>
      {headline && <p className="m-0 mt-1.5 text-h4 text-fg">{headline}</p>}
      {detail && <p className="m-0 mt-1 text-small text-fg-2">{detail}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-x-5 pt-2">
        {left > 0 && <Link to="/practice/srs" className={REVIEW_LINK}>{t("today.dash.cards.open")}</Link>}
        {(openId || points > 0) && (
          <button
            type="button"
            className={REVIEW_LINK}
            aria-disabled={pending || undefined}
            onClick={() => (openId ? navigate(`/today/review?id=${openId}`) : start("due"))}
          >
            {t(`today.dash.cards.${openId ? "continue" : pointsOnly ? "pointsOpen" : "points"}`, { count: points })}
          </button>
        )}
      </div>
      <p role="status" className="m-0 text-small text-fg-2">{message ? t(message) : ""}</p>
    </Card>
  );
}

export default FlashcardsCard;
