import { useState, useEffect, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomVocabulary } from "../../../api/content";
import InlineRoundWidget from "../InlineRoundWidget";
import { buildSpeedQuestions } from "../../../lib/games";

/**
 * Inline Speed Round (single question variant): show a French word and a
 * proposed English translation. User taps True or False.
 *
 * The full-page version chains 12 questions with a global timer; inline
 * we do exactly one so it fits in chat.
 */

const WRONG_RATIO = 0.5;   // 50% of inline rounds present a mismatched translation

export default function SpeedRoundInline() {
  const { t } = useTranslation();
  const [question, setQuestion] = useState(null);   // { french, shownTranslation, isCorrect, real }
  const [picked, setPicked] = useState(null);       // 'yes' | 'no' | null
  const [loading, setLoading] = useState(true);

  const fetchRound = useCallback(() => getRandomVocabulary(4, { singleWord: true })
    .then(({ data }) => {
      const list = Array.isArray(data) ? data : data?.results || [];
      if (list.length < 2) {
        setQuestion(null);
        return;
      }
      const [q] = buildSpeedQuestions(list, 1, { wrongRatio: WRONG_RATIO });
      setQuestion({
        french: q.french,
        shownTranslation: q.shown,
        isCorrect: q.isCorrect,
        real: q.english,
      });
    })
    .catch(() => setQuestion(null))
    .finally(() => setLoading(false)), []);

  useEffect(() => { fetchRound(); }, [fetchRound]);

  const nextRound = () => {
    setLoading(true);
    setPicked(null);
    fetchRound();
  };

  const pick = (choice) => {
    if (picked) return;
    setPicked(choice);
  };

  // After the user picks, did they get it right?
  const correct = picked
    ? (picked === "yes" && question.isCorrect) || (picked === "no" && !question.isCorrect)
    : null;

  return (
    <InlineRoundWidget
      title={t("miniGames.names.speedRound")}
      loading={loading}
      empty={!question && !loading}
      emptyMessage={t("chat.rounds.speed.empty")}
      score={picked ? { correct: correct ? 1 : 0, total: 1 } : null}
      onAgain={picked ? nextRound : null}
      fullSessionTo="/mini-games/speed-round"
    >
      {question && (
        <div className="space-y-4">
          <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-surface-500 dark:text-surface-400 text-center">
            {t("miniGames.speedRound.prompt")}
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <span lang="fr" className="px-3 py-1.5 rounded-lg bg-surface-100 dark:bg-surface-800 text-[16px] font-bold text-surface-900 dark:text-surface-50">
              {question.french}
            </span>
            <span className="text-surface-500 dark:text-surface-400">=</span>
            <span lang="en" className={`px-3 py-1.5 rounded-lg text-[16px] font-bold ${
              picked
                ? question.isCorrect
                  ? "bg-success-100 dark:bg-success-900/40 text-success-800 dark:text-success-200"
                  : "bg-danger-100 dark:bg-danger-900/40 text-danger-800 dark:text-danger-200"
                : "bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-50"
            }`}>
              {question.shownTranslation}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => pick("yes")}
              disabled={!!picked}
              className={`py-2.5 rounded-xl border-2 text-[14px] font-extrabold transition-all active:scale-95 focus-ring ${
                !picked
                  ? "border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-50 hover:border-success-400"
                  : picked === "yes"
                  ? (correct ? "border-success-500 bg-success-50 dark:bg-success-900/30 text-success-700 dark:text-success-300" : "border-danger-500 bg-danger-50 dark:bg-danger-900/30 text-danger-700 dark:text-danger-300")
                  : "border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 opacity-50"
              }`}
            >
              {t("miniGames.speedRound.true")}
            </button>
            <button
              type="button"
              onClick={() => pick("no")}
              disabled={!!picked}
              className={`py-2.5 rounded-xl border-2 text-[14px] font-extrabold transition-all active:scale-95 focus-ring ${
                !picked
                  ? "border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-50 hover:border-danger-400"
                  : picked === "no"
                  ? (correct ? "border-success-500 bg-success-50 dark:bg-success-900/30 text-success-700 dark:text-success-300" : "border-danger-500 bg-danger-50 dark:bg-danger-900/30 text-danger-700 dark:text-danger-300")
                  : "border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 opacity-50"
              }`}
            >
              {t("miniGames.speedRound.false")}
            </button>
          </div>

          {picked && !correct && (
            <p className="text-[12px] text-center font-semibold text-danger-700 dark:text-danger-300">
              <Trans
                i18nKey="chat.rounds.speed.itMeant"
                values={{ french: question.french, english: question.real }}
                components={{ fr: <span lang="fr" className="font-bold" />, en: <span lang="en" className="font-bold" /> }}
              />
            </p>
          )}
          {picked && correct && (
            <p className="text-[12px] text-center font-semibold text-success-700 dark:text-success-300">
              {t("chat.rounds.right")}
            </p>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
