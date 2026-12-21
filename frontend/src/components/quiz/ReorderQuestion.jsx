import { useState, useCallback, useId } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { EXERCISE_ACTION } from "../patterns/exercise";
import { QUIZ_CHIP, QUIZ_LINE, QUIZ_TILE_STATE, QUIZ_TITLE } from "./quizStyles";

/**
 * Sentence Builder: scrambled words, tap to reorder into a correct sentence.
 * Props: words=[string], correctSentence (string), onAnswer(correct: bool)
 */
export default function ReorderQuestion({ words: initialWords, correctSentence, onAnswer, disabled }) {
  const { t } = useTranslation();
  const answerId = useId();
  const wordsId = useId();
  const [available, setAvailable] = useState(() => {
    // Shuffle
    const arr = initialWords.map((w, i) => ({ text: w, id: i }));
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  });
  const [placed, setPlaced] = useState([]);

  const handleWordClick = useCallback((wordObj) => {
    if (disabled) return;
    setAvailable((a) => a.filter((w) => w.id !== wordObj.id));
    setPlaced((p) => [...p, wordObj]);
  }, [disabled]);

  const handlePlacedClick = useCallback((wordObj) => {
    if (disabled) return;
    setPlaced((p) => p.filter((w) => w.id !== wordObj.id));
    setAvailable((a) => [...a, wordObj]);
  }, [disabled]);

  const handleCheck = () => {
    const sentence = placed.map((w) => w.text).join(" ");
    // Normalize for comparison: lowercase, trim extra spaces
    const normalize = (s) => s.toLowerCase().replace(/\s+/g, " ").trim().replace(/[.,!?;:]+$/, "");
    const correct = normalize(sentence) === normalize(correctSentence);
    onAnswer(correct ? sentence : null);
  };

  const handleClear = () => {
    setAvailable((a) => [...a, ...placed]);
    setPlaced([]);
  };

  const allPlaced = available.length === 0;

  return (
    <div>
      <h2 className={QUIZ_TITLE}>{t("practice.quiz.reorder.title")}</h2>
      <p className={QUIZ_LINE}>{t("practice.quiz.reorder.line")}</p>

      {/* Answer area */}
      <p id={answerId} className="sr-only">{t("practice.quiz.reorder.answer")}</p>
      <div
        role="group"
        aria-labelledby={answerId}
        className="mt-6 flex min-h-16 flex-wrap items-center justify-center gap-2 rounded-lg border border-dashed border-(--glass-edge) p-3"
      >
        {placed.length === 0 ? (
          <span className="text-small text-fg-2">{t("practice.quiz.reorder.empty")}</span>
        ) : (
          placed.map((w) => (
            <button
              key={w.id}
              onClick={() => handlePlacedClick(w)}
              disabled={disabled}
              className={cx(QUIZ_CHIP, QUIZ_TILE_STATE.chosen)}
            >
              {w.text}
            </button>
          ))
        )}
      </div>

      {/* Available words */}
      <p id={wordsId} className="sr-only">{t("practice.quiz.reorder.words")}</p>
      <div role="group" aria-labelledby={wordsId} className="mt-4 flex flex-wrap justify-center gap-2">
        {available.map((w) => (
          <button
            key={w.id}
            onClick={() => handleWordClick(w)}
            disabled={disabled}
            className={cx(QUIZ_CHIP, QUIZ_TILE_STATE.open)}
          >
            {w.text}
          </button>
        ))}
      </div>

      {/* Actions */}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={handleClear}
          disabled={disabled || placed.length === 0}
          className={cx(EXERCISE_ACTION.secondary, "disabled:cursor-not-allowed disabled:opacity-50")}
        >
          {t("practice.quiz.reorder.clear")}
        </button>
        <button
          type="button"
          onClick={handleCheck}
          disabled={disabled || !allPlaced}
          className={cx(EXERCISE_ACTION.primary, "disabled:cursor-not-allowed disabled:opacity-50")}
        >
          {t("practice.quiz.reorder.check")}
        </button>
      </div>
    </div>
  );
}
