import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, CloseIcon } from "../icons";
import { cx } from "../ui";
import { QUIZ_CHIP, QUIZ_LINE, QUIZ_TILE_STATE, QUIZ_TITLE } from "./quizStyles";

/**
 * Spot the Error: a sentence with one wrong word. Tap the error.
 * Props: words=[{text, isError}], correctWord (string), onAnswer(correct: bool, picked: string)
 */
export default function ErrorDetectQuestion({ words, correctWord, onAnswer, disabled }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);

  const handleClick = (idx) => {
    if (disabled || selected != null) return;
    setSelected(idx);
    onAnswer(words[idx].isError, words[idx].text);
  };

  return (
    <div>
      <h2 className={QUIZ_TITLE}>{t("practice.quiz.errorDetect.title")}</h2>
      <p className={QUIZ_LINE}>{t("practice.quiz.errorDetect.line")}</p>

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {words.map((w, i) => {
          const isSelected = selected === i;
          const showResult = selected != null;
          let state = QUIZ_TILE_STATE.open;

          if (showResult) {
            if (w.isError && isSelected) {
              state = QUIZ_TILE_STATE.right;
            } else if (w.isError && !isSelected) {
              state = cx(QUIZ_TILE_STATE.missed, "underline decoration-wavy");
            } else if (!w.isError && isSelected) {
              state = QUIZ_TILE_STATE.wrong;
            } else {
              state = QUIZ_TILE_STATE.rest;
            }
          }

          return (
            <button
              key={i}
              onClick={() => handleClick(i)}
              disabled={disabled || selected != null}
              className={cx(QUIZ_CHIP, state)}
            >
              {showResult && w.isError && isSelected && <CheckIcon mono size={16} className="shrink-0" />}
              {showResult && !w.isError && isSelected && <CloseIcon mono size={16} className="shrink-0" />}
              {w.text}
            </button>
          );
        })}
      </div>

      {selected != null && (
        <div className="mt-4">
          {words[selected]?.isError ? (
            <p className="m-0 text-small break-words text-fg">
              {t("practice.quiz.errorDetect.right")} <strong className="font-semibold text-ok">{correctWord}</strong>
            </p>
          ) : (
            <p className="m-0 text-small break-words text-fg">
              {t("practice.quiz.errorDetect.mistake")}{" "}
              <strong className="font-semibold text-err underline decoration-wavy">
                {words.find((w) => w.isError)?.text}
              </strong>
              , {t("practice.quiz.errorDetect.shouldBe")} <strong className="font-semibold text-ok">{correctWord}</strong>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
