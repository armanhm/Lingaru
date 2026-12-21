import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { CheckIcon, CloseIcon } from "../icons";
import { cx } from "../ui";
import { QUIZ_LINE, QUIZ_TILE, QUIZ_TILE_STATE, QUIZ_TITLE } from "./quizStyles";

/**
 * Match Pairs question: connect target-language words to native translations.
 * Props: pairs=[{french, english}], onAnswer(allCorrect: bool)
 */
export default function MatchPairsQuestion({ pairs, onAnswer, disabled }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isEn = user?.target_language === "en";
  const leftLabel = t(isEn ? "practice.quiz.matchPairs.english" : "practice.quiz.matchPairs.french");
  const rightLabel = t(isEn ? "practice.quiz.matchPairs.translation" : "practice.quiz.matchPairs.english");
  const subtitle = t(isEn ? "practice.quiz.matchPairs.lineEn" : "practice.quiz.matchPairs.lineFr");
  const [selectedLeft, setSelectedLeft] = useState(null);
  const [matched, setMatched] = useState({}); // { leftIdx: rightIdx }
  const [wrongFlash, setWrongFlash] = useState(null); // { left, right }

  // Shuffle the right side once
  const [rightOrder] = useState(() => {
    const indices = pairs.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return indices;
  });

  const handleLeftClick = (idx) => {
    if (disabled || matched[idx] != null) return;
    setSelectedLeft(idx);
  };

  const handleRightClick = useCallback((rightIdx) => {
    if (disabled || selectedLeft == null) return;
    const actualRightPairIdx = rightOrder[rightIdx];

    if (selectedLeft === actualRightPairIdx) {
      // Correct match
      const newMatched = { ...matched, [selectedLeft]: rightIdx };
      setMatched(newMatched);
      setSelectedLeft(null);

      // Check if all matched
      if (Object.keys(newMatched).length === pairs.length) {
        setTimeout(() => onAnswer(true), 400);
      }
    } else {
      // Wrong match, flash red briefly
      setWrongFlash({ left: selectedLeft, right: rightIdx });
      setTimeout(() => {
        setWrongFlash(null);
        setSelectedLeft(null);
      }, 600);
    }
  }, [disabled, selectedLeft, rightOrder, matched, pairs.length, onAnswer]);

  const isRightMatched = (rightIdx) =>
    Object.values(matched).includes(rightIdx);

  return (
    <div>
      <h2 className={QUIZ_TITLE}>{t("practice.quiz.matchPairs.title")}</h2>
      <p className={QUIZ_LINE}>{subtitle}</p>

      {/* Two columns that share their rows, so a pair of tiles side by side
          is one height; each column stays together for a screen reader. */}
      <div
        className="mt-6 grid grid-flow-col grid-cols-2 gap-x-2 gap-y-2 text-left sm:gap-x-3"
        style={{ gridTemplateRows: `repeat(${pairs.length + 1}, auto)` }}
      >
        {/* Left column, French */}
        <div className="contents">
          <p className="m-0 text-small font-medium text-fg-2">{leftLabel}</p>
          {pairs.map((pair, i) => {
            const isMatched = matched[i] != null;
            const isSelected = selectedLeft === i;
            const isWrong = wrongFlash?.left === i;

            return (
              <button
                key={i}
                onClick={() => handleLeftClick(i)}
                disabled={disabled || isMatched}
                aria-pressed={isSelected}
                className={cx(
                  QUIZ_TILE,
                  "gap-2 text-left",
                  isMatched
                    ? QUIZ_TILE_STATE.right
                    : isWrong
                      ? QUIZ_TILE_STATE.wrong
                      : isSelected
                        ? QUIZ_TILE_STATE.chosen
                        : QUIZ_TILE_STATE.open,
                )}
              >
                <span className="min-w-0 flex-1 break-words">{isEn ? pair.english : pair.french}</span>
                {isMatched && <CheckIcon mono size={16} className="shrink-0" />}
                {isWrong && <CloseIcon mono size={16} className="shrink-0" />}
              </button>
            );
          })}
        </div>

        {/* Right column: native/translation (shuffled) */}
        <div className="contents">
          <p className="m-0 text-small font-medium text-fg-2">{rightLabel}</p>
          {rightOrder.map((pairIdx, rightIdx) => {
            const isMatched = isRightMatched(rightIdx);
            const isWrong = wrongFlash?.right === rightIdx;

            return (
              <button
                key={rightIdx}
                onClick={() => handleRightClick(rightIdx)}
                disabled={disabled || isMatched || selectedLeft == null}
                className={cx(
                  QUIZ_TILE,
                  "gap-2 text-left",
                  isMatched ? QUIZ_TILE_STATE.right : isWrong ? QUIZ_TILE_STATE.wrong : QUIZ_TILE_STATE.open,
                )}
              >
                <span className="min-w-0 flex-1 break-words">{isEn ? pairs[pairIdx].french : pairs[pairIdx].english}</span>
                {isMatched && <CheckIcon mono size={16} className="shrink-0" />}
                {isWrong && <CloseIcon mono size={16} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
