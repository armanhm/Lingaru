import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAnsweredFocus } from "../../hooks/useAnsweredFocus";
import { dropDraft, keepDraft, readDraft } from "../../lib/sessionDrafts";
import { frenchSpaces } from "../../lib/text";
import { CheckIcon } from "../icons";
import { Spelling } from "../patterns/Spelling";
import { Button, Input, SheetLine, cx } from "../ui";
import FeedbackToggle from "./FeedbackToggle";

/*
 * One question of today's session. Unanswered: the prompt and its controls
 * (buttons for an mcq and for true or false, an input and a Check button for
 * a short answer). Answered: what the learner gave (a tick when right; struck
 * through in `err` with the right answer beside it in `ok` when wrong) and
 * the explanation beneath (under the trap's title for a trap question). A
 * right grammar answer that missed its accents (`answer.spelling`) also shows
 * the right spelling in one calm line.
 * `onAnswer(item, value)` returns a promise; an answered question also offers
 * "Not useful" (`onNotUseful(item, value)`, flag in `notUseful`); a true
 * or false answer is a boolean, and a blank short answer is never sent. A
 * half-typed short answer is kept in memory by `sessionId` and item
 * (lib/sessionDrafts) until it is sent, so leaving the page does not lose it.
 *
 * `justAnswered` marks an answer given on this visit: the red pen draws the
 * tick or strikes the wrong answer through, and the explanation unfolds. An
 * answer stored before the page opened is simply shown. `className` and
 * `style` go to the list item (the page staggers the questions in), and so
 * does `hidden` (a page that shows a part of its questions keeps the others
 * mounted, hidden, so a half-typed answer is kept).
 * `after(promptId)`, when given, renders under the question (the follow-up
 * panel), told the id of the prompt it is about.
 */

function useShown() {
  const { t } = useTranslation();
  return (item, value) => {
    if (item.kind === "true_false") return value ? t("today.true") : t("today.false");
    return String(value ?? "");
  };
}

// The check icon's drawing, as a stroke the pen can draw in (pathLength 1
// lets `motion-stroke` run the dash over the whole line).
function Tick({ draw }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
    >
      {CheckIcon.nodes.map(([Tag, attrs], i) => (
        <Tag key={i} {...attrs} pathLength={1} className={draw ? "motion-stroke" : undefined} />
      ))}
    </svg>
  );
}

function Answered({ item, ref, notUseful, onNotUseful, promptId, justAnswered }) {
  const { t } = useTranslation();
  const shown = useShown();
  const { given, correct, expected, explanation, spelling, trap_title: trapTitle } = item.answer;
  // An mcq's choices are in the language the item names (French for drills,
  // traps and word questions; unnamed when they may be English). A true or
  // false label follows the interface, and a short answer may be English.
  const lang = item.kind === "mcq" ? item.lang : undefined;
  return (
    <div ref={ref} tabIndex={-1} className="mt-2 focus:outline-hidden">
      {correct ? (
        <p lang={lang} className="m-0 flex items-center gap-2 text-ok">
          <Tick draw={justAnswered} />
          <span className="sr-only">{t("today.correct")}</span>
          <span>{frenchSpaces(shown(item, given), lang)}</span>
        </p>
      ) : (
        <p className="m-0 flex flex-wrap items-baseline gap-x-3">
          <span className="sr-only">{t("today.yourAnswer")}</span>
          <s lang={lang} className={cx("text-err", justAnswered && "motion-strike")}>{frenchSpaces(shown(item, given), lang)}</s>
          <span className="sr-only">{t("today.rightAnswer")}</span>
          <span lang={lang} className="text-ok">{frenchSpaces(shown(item, expected), lang)}</span>
        </p>
      )}
      {correct && spelling ? (
        // Only a question on a French grammar point has one.
        <p className="m-0 mt-1 max-w-[70ch] text-small leading-[1.5] text-fg-2">
          <Spelling spelling={spelling} lang="fr" />
        </p>
      ) : null}
      {trapTitle || explanation ? (
        <div
          className={cx("mt-1 max-w-[70ch]", justAnswered && "motion-unfold")}
          style={justAnswered ? { "--motion-delay": "120ms" } : undefined}
        >
          {trapTitle ? <p className="m-0 text-small font-medium leading-[1.5] text-fg">{trapTitle}</p> : null}
          {explanation ? <p className="m-0 text-small leading-[1.5] text-fg-2">{explanation}</p> : null}
        </div>
      ) : null}
      {onNotUseful && (
        <FeedbackToggle
          on={notUseful}
          offLabel={t("today.notUseful")}
          onLabel={t("today.notUsefulDone")}
          describedBy={promptId}
          onToggle={(value) => onNotUseful(item, value)}
        />
      )}
    </div>
  );
}

const CHOICE = "min-h-11 w-full justify-start whitespace-normal text-left sm:w-auto";

export default function SessionQuestion({
  item,
  sessionId,
  onAnswer,
  notUseful = false,
  onNotUseful,
  justAnswered = false,
  className,
  style,
  hidden,
  after,
}) {
  const { t } = useTranslation();
  const promptId = useId();
  const [text, setText] = useState(() => readDraft(sessionId, item.id));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alertRef = useRef(null);
  const { answeredRef, formProps, sending } = useAnsweredFocus(item.answer);

  // A failed save disables nothing for good: focus goes to the message.
  useEffect(() => {
    if (failed) alertRef.current?.focus();
  }, [failed]);

  const send = async (value) => {
    sending();
    setBusy(true);
    setFailed(false);
    try {
      await onAnswer(item, value);
      dropDraft(sessionId, item.id);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (text.trim() && !busy) send(text.trim());
  };

  return (
    // The first and last shown items, counting only those not hidden.
    <li
      hidden={hidden}
      className={cx(
        "min-w-0 border-b border-line-soft py-4",
        "[&:nth-child(1_of_:not([hidden]))]:pt-0 [&:nth-last-child(1_of_:not([hidden]))]:border-b-0",
        className,
      )}
      style={style}
    >
      <SheetLine>
        <p id={promptId} className="m-0 mb-2 max-w-[70ch] text-body leading-[1.5] text-fg">
          {item.prompt}
        </p>
      </SheetLine>
      {item.answer ? (
        <Answered
          item={item}
          ref={answeredRef}
          promptId={promptId}
          notUseful={notUseful}
          onNotUseful={onNotUseful}
          justAnswered={justAnswered}
        />
      ) : (
        <div {...formProps}>
          {item.kind === "mcq" && (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap" role="group" aria-labelledby={promptId}>
              {(item.options || []).map((option) => (
                <Button key={option} variant="secondary" className={CHOICE} disabled={busy} onClick={() => send(option)}>
                  <span lang={item.lang}>{frenchSpaces(option, item.lang)}</span>
                </Button>
              ))}
            </div>
          )}
          {item.kind === "true_false" && (
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby={promptId}>
              <Button variant="secondary" disabled={busy} onClick={() => send(true)}>{t("today.true")}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => send(false)}>{t("today.false")}</Button>
            </div>
          )}
          {item.kind === "short" && (
            <form onSubmit={submit} className="flex flex-wrap items-start gap-2">
              <Input
                aria-labelledby={promptId}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  keepDraft(sessionId, item.id, e.target.value);
                }}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="min-w-0 flex-1 sm:max-w-sm"
              />
              <Button type="submit" variant="secondary" disabled={busy || !text.trim()}>
                {t("today.check")}
              </Button>
            </form>
          )}
          {failed && (
            <p ref={alertRef} tabIndex={-1} role="alert" className="m-0 mt-2 text-small text-err focus:outline-hidden">{t("today.answerError")}</p>
          )}
        </div>
      )}
      {after?.(promptId)}
    </li>
  );
}
