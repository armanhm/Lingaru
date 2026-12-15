import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SuccessIcon } from "../../icons";
import { StruckAnswer } from "../StruckAnswer";

// How long the announcement stays in the live region: long enough to be
// heard, then cleared so browse mode does not read it a second time.
const CLEAR_AFTER_MS = 1500;

/*
 * The result of an answer, in the exercise card under the answer area.
 * Right (`correct`): "Right" and the answer in the success colour. Wrong:
 * "Not quite", the learner's answer (`given`) struck through and the right
 * one (`expected`) beside it (the StruckAnswer that chat's Correction uses
 * too). Then an optional short `why`. `lang` is the answers' language.
 *
 * The verdict is a word, never only a colour. The whole result is announced
 * once, politely: a live region is filled after it mounts (one that mounts
 * with its text is often silent) and cleared again. A page keys it by the
 * question (key={question.id}), so each answer is a new result, announced
 * anew even when two in a row are right.
 */
export function ExerciseFeedback({ correct, given, expected, why, lang }) {
  const { t } = useTranslation();
  const live = useRef(null);
  const verdict = correct ? t("exercise.feedback.right") : t("exercise.feedback.wrong");
  const answer = correct
    ? expected ?? given
    : t("exercise.feedback.said", { given, expected });
  const said = [verdict, answer, why].filter(Boolean).join(". ");

  useEffect(() => {
    const node = live.current;
    if (!node) return undefined;
    node.textContent = said;
    const timer = setTimeout(() => {
      node.textContent = "";
    }, CLEAR_AFTER_MS);
    return () => clearTimeout(timer);
  }, [said]);

  return (
    <div data-exercise-feedback={correct ? "right" : "wrong"} className="mt-6 border-t border-(--glass-edge) pt-6">
      <p ref={live} role="status" aria-live="polite" className="sr-only" />
      <p
        className={
          correct
            ? "m-0 inline-flex items-center gap-1.5 text-small font-semibold text-ok"
            : "m-0 text-small font-semibold text-fg"
        }
      >
        {correct && <SuccessIcon mono size={18} />}
        {verdict}
      </p>
      {correct ? (
        <p lang={lang} className="m-0 mt-2 text-h3 font-semibold break-words text-ok">
          {expected ?? given}
        </p>
      ) : (
        <StruckAnswer
          wrong={given}
          right={expected}
          wrongLabel={t("exercise.feedback.given")}
          rightLabel={t("exercise.feedback.expected")}
          lang={lang}
          className="m-0 mt-2 justify-center text-h3 break-words"
        />
      )}
      {why && <p className="m-0 mx-auto mt-3 max-w-md text-body text-fg-2">{why}</p>}
    </div>
  );
}

export default ExerciseFeedback;
