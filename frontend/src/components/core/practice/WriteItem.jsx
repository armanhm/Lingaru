import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAnsweredFocus } from "../../../hooks/useAnsweredFocus";
import { keepDraft, readDraft } from "../../../lib/sessionDrafts";
import { Button, Textarea } from "../../ui";
import PracticeMark from "./PracticeMark";
import { sendErrorKey, usePracticeAnswer } from "./usePracticeAnswer";

/*
 * The writing item of today's session: the prompt in French, a text box, "Send
 * for marking" (from 20 characters after trimming; the box takes at most
 * 1,200) and "Not today". Once sent the text stays as written and the mark
 * follows (PracticeMark). Until then it is kept as a draft in memory
 * (lib/sessionDrafts), so leaving the page does not lose it. No follow-up
 * panel and no "not useful" toggle.
 * `onAnswer(itemId, answer)` hears of each stored answer (sent or skipped).
 */

export const MIN_CHARS = 20;
export const MAX_CHARS = 1200;

export default function WriteItem({ sessionId, item, onAnswer }) {
  const { t } = useTranslation();
  const promptId = useId();
  const hintId = useId();
  const { answer, stalled, submit } = usePracticeAnswer(item.answer);
  const [text, setText] = useState(() => readDraft(sessionId, item.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const alertRef = useRef(null);
  const { answeredRef: sentRef, formProps, sending } = useAnsweredFocus(answer);

  // The page follows the answer too (Today's line and plan).
  useEffect(() => {
    if (answer) onAnswer?.(item.id, answer);
  }, [answer, item.id, onAnswer]);

  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);

  const trimmed = text.trim();
  const ready = trimmed.length >= MIN_CHARS && !busy;

  const send = async (body) => {
    sending();
    setBusy(true);
    setError(null);
    try {
      await submit(sessionId, item.id, body);
    } catch (err) {
      setError(sendErrorKey(err));
      setBusy(false);
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (ready) send({ text: trimmed });
  };

  return (
    <div className="min-w-0">
      <p id={promptId} lang="fr" className="m-0 mb-3 max-w-[70ch] text-body leading-[1.5] text-fg">
        {item.prompt}
      </p>
      {answer ? (
        <PracticeMark ref={sentRef} answer={answer} target={item.target} stalled={stalled} />
      ) : (
        <form onSubmit={onSubmit} {...formProps} className="min-w-0">
          <Textarea
            lang="fr"
            size="lg"
            rows={5}
            maxLength={MAX_CHARS}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              keepDraft(sessionId, item.id, e.target.value);
            }}
            aria-labelledby={promptId}
            aria-describedby={hintId}
            spellCheck={false}
            autoComplete="off"
            className="w-full max-w-[70ch]"
          />
          <p id={hintId} className="m-0 mt-1 text-small text-fg-3">
            {t("today.write.hint", { count: trimmed.length })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" disabled={!ready}>
              {t("today.mark.send")}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => send({ skip: true })}>
              {t("today.mark.skip")}
            </Button>
          </div>
          {error && (
            <p ref={alertRef} tabIndex={-1} role="alert" className="m-0 mt-2 text-small text-err focus:outline-hidden">
              {t(error)}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
