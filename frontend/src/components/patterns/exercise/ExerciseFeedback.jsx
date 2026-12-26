import { useEffect, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
import { SuccessIcon } from "../../icons";
import { accentFixes } from "../../../lib/text";
import { cx } from "../../ui";
import { Spelling } from "../Spelling";
import { StruckAnswer } from "../StruckAnswer";

// How long the announcement stays in the live region: long enough to be
// heard, then cleared so browse mode does not read it a second time.
const CLEAR_AFTER_MS = 1500;

/*
 * The result of an answer, in the exercise card under the answer area.
 * Right (`correct`): "Right" and the answer in the success colour. Wrong:
 * "Not quite", the learner's answer (`given`) struck through and the right
 * one (`expected`) beside it (the StruckAnswer that chat's Correction uses
 * too). Then an optional short `why`. `lang` is the answers' language,
 * `whyLang` (optional) the one of `why`.
 * `noAnswer` (optional): the learner gave nothing (the time ran out, a
 * skip), so there is nothing to strike: "No answer" is said in words, in
 * the interface's language, and the right one follows. Without it the
 * result is as above.
 * `mostly` (optional, with `correct`): accepted, but for its accents (given
 * "hopital", expected "hôpital"). "Mostly right" and the right word in the
 * warning colour (amber, never the error red), then a line naming the
 * letters to mind and what was written. It counts as right: the page
 * records it as right. Without it a right answer is as above.
 *
 * `spelling` (optional, with `correct`): right, and this is how it is spelt
 * (a grammar answer typed without its accents). One calm line takes the place
 * of the verdict and the answer: "Good. With the accents: reçois."
 *
 * `repeat` (optional): the question had its answer already, in another tab say, so
 * `given` and the verdict are the first answer's. One calm line says so.
 *
 * The verdict is a word, never only a colour. The whole result is announced
 * once, politely: a live region is filled after it mounts (one that mounts
 * with its text is often silent) and cleared again. A page keys it by the
 * question (key={question.id}), so each answer is a new result, announced
 * anew even when two in a row are right.
 */
export function ExerciseFeedback({ correct, given, expected, why, lang, whyLang, noAnswer = false, mostly = false, spelling, repeat = false }) {
  const { t } = useTranslation();
  const live = useRef(null);
  const spelt = correct && spelling ? spelling : null;
  const almost = correct && mostly && !spelt;
  let verdict = correct ? t("exercise.feedback.right") : t("exercise.feedback.wrong");
  if (almost) verdict = t("exercise.feedback.mostly");
  const none = !correct && noAnswer;
  let answer;
  if (correct) answer = expected ?? given;
  else if (none) answer = t("exercise.feedback.saidNone", { expected });
  else answer = t("exercise.feedback.said", { given, expected });
  // Mostly right: the letters whose accent to mind (each named once, the
  // plural by places), and what was written.
  let note = null;
  if (almost) {
    const fixes = accentFixes(given ?? "", expected ?? "");
    note = fixes.length
      ? { key: "exercise.feedback.accent", values: { count: fixes.length, letters: [...new Set(fixes)].join(", "), given } }
      : { key: "exercise.feedback.accentAny", values: { given } };
  }
  // The note as plain words for the live region: no markup, no last full stop.
  const noteText = note ? t(note.key, note.values).replace(/<\/?w>/g, "").replace(/\.$/, "") : null;
  const speltText = spelt
    ? t("exercise.feedback.spelling", { spelling: spelt }).replace(/<\/?w>/g, "").replace(/\.$/, "")
    : null;
  const repeatText = repeat ? t("exercise.feedback.repeat") : null;
  const said = [...(spelt ? [speltText] : [verdict, answer, noteText]), repeatText?.replace(/\.$/, ""), why]
    .filter(Boolean)
    .join(". ");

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
    <div
      data-exercise-feedback={almost ? "mostly" : correct ? "right" : "wrong"}
      className="mt-6 border-t border-(--glass-edge) pt-6"
    >
      <p ref={live} role="status" aria-live="polite" className="sr-only" />
      {spelt ? (
        <p className="m-0 inline-flex max-w-full items-start gap-1.5 text-body text-fg-2">
          <span className="mt-0.5 shrink-0 text-ok">
            <SuccessIcon mono size={18} />
          </span>
          <span className="min-w-0 break-words">
            <Spelling spelling={spelt} lang={lang} />
          </span>
        </p>
      ) : (
        <p
          className={cx(
            "m-0 text-small font-semibold",
            correct ? "inline-flex items-center gap-1.5" : "text-fg",
            correct && (almost ? "text-warn" : "text-ok"),
          )}
        >
          {correct && <SuccessIcon mono size={18} />}
          {verdict}
        </p>
      )}
      {correct && !spelt && (
        <p lang={lang} className={cx("m-0 mt-2 text-h3 font-semibold break-words", almost ? "text-warn" : "text-ok")}>
          {expected ?? given}
        </p>
      )}
      {note && (
        <p className="m-0 mx-auto mt-2 max-w-md text-body text-fg-2">
          <Trans
            i18nKey={note.key}
            count={note.values.count}
            values={note.values}
            components={{ w: <span lang={lang} className="font-semibold text-fg" /> }}
          />
        </p>
      )}
      {none && (
        <>
          <p className="m-0 mt-2 text-body text-fg-2">{t("exercise.feedback.noAnswer")}</p>
          <p className="m-0 mt-1 text-h3 font-semibold break-words text-ok">
            <span className="sr-only">{t("exercise.feedback.expected")} </span>
            <span lang={lang}>{expected}</span>
          </p>
        </>
      )}
      {!correct && !none && (
        <StruckAnswer
          wrong={given}
          right={expected}
          wrongLabel={t("exercise.feedback.given")}
          rightLabel={t("exercise.feedback.expected")}
          lang={lang}
          className="m-0 mt-2 justify-center text-h3 break-words"
        />
      )}
      {repeatText && <p className="m-0 mx-auto mt-3 max-w-md text-body text-fg-2">{repeatText}</p>}
      {why && <p lang={whyLang} className="m-0 mx-auto mt-3 max-w-md text-body text-fg-2">{why}</p>}
    </div>
  );
}

export default ExerciseFeedback;
