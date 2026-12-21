import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, CloseIcon } from "../icons";
import { cx } from "../ui";
import { QUIZ_LINE, QUIZ_TILE, QUIZ_TILE_STATE, QUIZ_TITLE } from "./quizStyles";

/**
 * Odd One Out: 4 words shown, one doesn't belong.
 * Props: words=[{text, isOdd}], category (hint), onAnswer(correct: bool, picked: string)
 */
export default function OddOneOutQuestion({ words, category, onAnswer, disabled }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);

  const handleSelect = (idx) => {
    if (disabled || selected != null) return;
    setSelected(idx);
    onAnswer(words[idx].isOdd, words[idx].text);
  };

  return (
    <div>
      <h2 className={QUIZ_TITLE}>{t("practice.quiz.oddOneOut.title")}</h2>
      <p className={QUIZ_LINE}>
        {category ? t("practice.quiz.oddOneOut.lineCategory") : t("practice.quiz.oddOneOut.line")}
      </p>

      <div className="mt-6 grid grid-cols-2 gap-2 sm:gap-3">
        {words.map((w, i) => {
          const isSelected = selected === i;
          const showResult = selected != null;
          let state = QUIZ_TILE_STATE.open;

          if (showResult) {
            if (w.isOdd && isSelected) {
              state = QUIZ_TILE_STATE.right;
            } else if (w.isOdd && !isSelected) {
              state = QUIZ_TILE_STATE.missed;
            } else if (!w.isOdd && isSelected) {
              state = QUIZ_TILE_STATE.wrong;
            } else {
              state = QUIZ_TILE_STATE.rest;
            }
          }

          return (
            <button
              key={i}
              onClick={() => handleSelect(i)}
              disabled={disabled || selected != null}
              className={cx(QUIZ_TILE, "flex-col justify-center gap-1 text-center", state)}
            >
              <span className="inline-flex max-w-full items-center gap-1.5">
                {showResult && w.isOdd && isSelected && <CheckIcon mono size={16} className="shrink-0" />}
                {showResult && !w.isOdd && isSelected && <CloseIcon mono size={16} className="shrink-0" />}
                <span className="min-w-0 break-words">{w.text}</span>
              </span>
              {showResult && w.isOdd && (
                <span className="text-small font-medium">
                  {isSelected ? t("practice.quiz.oddOneOut.right") : t("practice.quiz.oddOneOut.wasOdd")}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {selected != null && category && (
        <p className="m-0 mt-4 text-small break-words text-fg-2">
          {t("practice.quiz.oddOneOut.others")} <span className="font-medium text-fg">{category}</span>
        </p>
      )}
    </div>
  );
}
