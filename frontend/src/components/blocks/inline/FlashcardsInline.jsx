import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { getFlashcards } from "../../../api/progress";
import { useAuth } from "../../../contexts/AuthContext";
import { useFlashcardOutbox } from "../../../hooks/useFlashcardOutbox";
import { answerCard, newRound } from "../../../lib/flashcardRound";
import InlineRoundWidget from "../InlineRoundWidget";

/**
 * Today's flashcards in the chat: the same day, order and three ratings as
 * /practice/srs, one card at a time. A card marked "again" comes back at the
 * end. Answers go through the outbox, so the next card shows at once and an
 * answer without a connection is kept and sent later.
 */

const RATINGS = [
  { rating: "again", color: "border-danger-500 text-danger-700 dark:text-danger-300 hover:bg-danger-50 dark:hover:bg-danger-900/20" },
  { rating: "hard", color: "border-warn-500 text-warn-700 dark:text-warn-300 hover:bg-warn-50 dark:hover:bg-warn-900/20" },
  { rating: "good", color: "border-success-500 text-success-700 dark:text-success-300 hover:bg-success-50 dark:hover:bg-success-900/20" },
];

export default function FlashcardsInline() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { outbox } = useFlashcardOutbox();
  const isEn = user?.target_language === "en";
  const [round, setRound] = useState(null);   // null until the cards are here
  const [doneToday, setDoneToday] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    let live = true;
    outbox
      .flush()
      .then(() => getFlashcards())
      .then(({ data }) => {
        if (!live) return;
        setDoneToday(data.plan.done > 0);
        setRound(newRound(data.cards, data.plan, outbox.waitingCards()));
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [outbox]);

  const card = round?.items[round.pos]?.card;
  const front = card && (isEn ? card.english : card.french);
  const back = card && (isEn ? card.french : card.english);

  const rate = (rating) => {
    outbox.add({ cardId: card.id, rating });
    setRound((now) => answerCard(now, rating));
    setDoneToday(true);
    setRevealed(false);
  };

  let nothing = doneToday ? t("practice.srs.doneTitle") : t("practice.srs.emptyTitle");
  if (failed) nothing = t("practice.srs.loadError");

  return (
    <InlineRoundWidget
      title={t("practice.srs.title")}
      loading={!round && !failed}
      empty={!card}
      emptyMessage={nothing}
      // No score on flashcards (it's a review loop, not a quiz)
      onAgain={null}
      fullSessionTo="/practice/srs"
    >
      {card && (
        <div className="space-y-3">
          <div className="text-center space-y-1">
            <p lang={isEn ? "en" : "fr"} className="text-[24px] font-extrabold text-surface-900 dark:text-surface-50">
              {front}
            </p>
            {card.pronunciation && !isEn && (
              <p className="text-[12px] font-mono text-surface-500 dark:text-surface-400">
                /{card.pronunciation}/
              </p>
            )}
          </div>

          {!revealed ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="px-4 py-2 rounded-lg text-[13px] font-bold mode-grad-bg text-white shadow-xs active:scale-95 transition-all focus-ring"
              >
                {t("practice.srs.reveal")}
              </button>
            </div>
          ) : (
            <>
              <div className="text-center space-y-1.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50/60 dark:bg-surface-900/40 py-3 px-3">
                {/* A word saved with itself as its meaning has none to show. */}
                {back && back !== front ? (
                  <p lang={isEn ? "fr" : "en"} className="text-[16px] font-bold text-surface-900 dark:text-surface-50">
                    {back}
                  </p>
                ) : !card.example_sentence && (
                  <p className="text-[12px] text-surface-500 dark:text-surface-400">{t("practice.srs.rateHint")}</p>
                )}
                {card.example_sentence && (
                  <p lang={isEn ? "en" : "fr"} className="text-[12px] italic text-surface-600 dark:text-surface-400">
                    {card.example_sentence}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {RATINGS.map(({ rating, color }) => (
                  <button
                    key={rating}
                    type="button"
                    onClick={() => rate(rating)}
                    className={`min-h-11 py-2 px-1 rounded-lg border-2 text-[12px] font-bold bg-white dark:bg-surface-800 transition-all active:scale-95 focus-ring ${color}`}
                  >
                    {t(`practice.srs.${rating}`)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
