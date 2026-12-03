import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { answerFollowUp, askFollowUp, getFollowUp } from "../../api/core";
import { REVIEW_LINK as LINK } from "../../hooks/useStartReview";
import MessageBlocks from "../blocks/MessageBlocks";
import { CheckIcon } from "../icons";
import { Button, Input, ReadingMarkdown, cx } from "../ui";
import SessionQuestion from "./SessionQuestion";

/*
 * Ask the AI about one question of a session (`itemId`), or about the Today
 * text (`itemId` null). Closed, it is a quiet "Ask" link, with the earlier
 * threads on this anchor collapsed above it ("2 questions asked"). Open, it
 * shows the hint notice while the question is not answered yet, this visit's
 * threads (each with its look-up steps, the answer and its cards, and any
 * "three more" practice questions, answered in place), how many questions
 * are left today, and the input; at 0 left, a line to the Assistant instead.
 *
 * A step that found nothing, failed or was declined (`ok: false`), or that never
 * finished in a finished thread, gets a quiet dash instead of a tick. A step's
 * argument may come back empty (the server hides it while it could give an
 * open answer away); its line then names the tool alone.
 *
 * A follow-up that is not finished is asked for again every second until it
 * is done or failed, for 90 seconds at most. One polite live region says
 * only that it is working, that the answer is ready, or that it failed; the
 * steps are not read out one by one. Every payload's `remaining` goes to
 * `onRemaining`, so the page keeps one count for all its panels.
 */

const POLL_MS = 1000;
const GIVE_UP_MS = 90_000;
const QUESTION_MAX = 300;
const FINISHED = new Set(["done", "failed"]);
const ARG_TOOLS = new Set(["dictionary", "conjugate", "map_point"]);

// A new anchor starts from a clean panel, and its polling stops with the old one.
export default function FollowUpPanel(props) {
  const { sessionKind, sessionId, itemId = null } = props;
  return <Panel key={`${sessionKind}:${sessionId}:${itemId ?? ""}`} {...props} itemId={itemId} />;
}

function stepLine(t, step, sessionKind) {
  const { tool, arg } = step;
  let line;
  if (tool === "my_mistakes") {
    line = arg ? t("followUp.step.my_mistakes", { arg }) : t("followUp.step.my_mistakesAll");
    if (step.count != null) line += t("followUp.step.thisWeek", { count: step.count });
  } else if (tool === "session_text") {
    line = t(sessionKind === "review" ? "followUp.step.session_textReview" : "followUp.step.session_text");
  } else if (ARG_TOOLS.has(tool)) {
    line = arg ? t(`followUp.step.${tool}`, { arg }) : t(`followUp.step.${tool}Any`);
  } else if (tool !== "error" && !step.done) {
    // A call still running under a name we do not know: it is not a failure yet.
    line = t("followUp.step.lookup");
  } else {
    line = t("followUp.step.error");
  }
  return line;
}

// A short pen stroke: the step ended without a result.
function Dash({ label }) {
  return (
    <>
      <span
        aria-hidden="true"
        data-mark="dash"
        className="inline-block w-2.5 shrink-0 -translate-y-[0.3em] border-t-[1.5px] border-current text-fg-3"
      />
      <span className="sr-only">{label}</span>
    </>
  );
}

function StepMark({ step, finished }) {
  const { t } = useTranslation();
  if (step.ok === false) return <Dash label={t("followUp.notOk")} />;
  if (step.done) return <CheckIcon size={14} className="shrink-0 translate-y-0.5 text-ok" />;
  if (finished) return <Dash label={t("followUp.unfinished")} />;
  return (
    <>
      <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full border border-fg-3" />
      <span className="sr-only">{t("followUp.running")}</span>
    </>
  );
}

function Steps({ steps, sessionKind, live, finished }) {
  const { t } = useTranslation();
  return (
    <ol role="list" aria-label={t("followUp.steps")} className="m-0 mt-2 list-none p-0">
      {steps.map((step, i) => (
        <li
          key={i}
          className={cx("flex w-fit max-w-full items-baseline gap-2 py-0.5 text-small text-fg-2", live && "motion-pen")}
        >
          <StepMark step={step} finished={finished} />
          <span className="min-w-0 break-words">{stepLine(t, step, sessionKind)}</span>
        </li>
      ))}
    </ol>
  );
}

function Thread({ followUp, sessionKind, live, practiced, onPractice }) {
  const { t } = useTranslation();
  const { kind, question, status, steps, answer, blocks, practice } = followUp;
  return (
    <div className="min-w-0 border-b border-line-soft py-3 first:pt-0 last:border-b-0">
      <p className="m-0 break-words text-small text-fg">
        {kind === "more" ? t("followUp.more") : t("followUp.quoted", { question })}
      </p>
      {steps?.length > 0 && (
        <Steps steps={steps} sessionKind={sessionKind} live={live} finished={FINISHED.has(status)} />
      )}
      {status === "failed" && <p className="m-0 mt-2 text-small text-err">{t("followUp.failed")}</p>}
      {status === "done" && (
        <div className={cx("mt-2", live && "motion-rise")}>
          {answer && (
            <div className="break-words [&_p]:leading-[1.5] [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
              <ReadingMarkdown>{answer}</ReadingMarkdown>
            </div>
          )}
          <MessageBlocks blocks={blocks} />
          {practice?.length > 0 && (
            <ol role="list" aria-label={t("followUp.practice")} className="m-0 mt-3 list-none p-0">
              {practice.map((item) => (
                <SessionQuestion
                  key={item.id}
                  item={item}
                  justAnswered={practiced.has(`${followUp.id}:${item.id}`)}
                  onAnswer={(it, value) => onPractice(followUp, it, value)}
                />
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function Panel({ sessionKind, sessionId, itemId, answered, threads = [], remaining, onRemaining, describedBy }) {
  const { t } = useTranslation();
  const boxId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  // The newest payload of each follow-up seen on this visit, and the ones asked here.
  const [seen, setSeen] = useState({});
  const [asked, setAsked] = useState([]);
  const [sending, setSending] = useState(false);
  // Why the last ask was refused: "busy" (another answer is on its way) or "failed".
  const [askFailed, setAskFailed] = useState(null);
  const [announced, setAnnounced] = useState("");
  const [practiced, setPracticed] = useState(() => new Set());
  const sendingRef = useRef(false);
  const inputRef = useRef(null);
  const onRemainingRef = useRef(onRemaining);

  useEffect(() => {
    onRemainingRef.current = onRemaining;
  });

  const remember = (data) => setSeen((s) => ({ ...s, [data.id]: data }));
  const report = (count) => {
    if (typeof count === "number") onRemainingRef.current?.(count);
  };

  const askedIds = new Set(asked);
  const earlier = threads.filter((f) => !askedIds.has(f.id)).map((f) => ({ ...f, ...seen[f.id] }));
  const current = asked.map((id) => seen[id]).filter(Boolean);
  // The follow-up still being worked on, if any: asked here, or found running on load.
  const watching = [...earlier, ...current].find((f) => !FINISHED.has(f.status))?.id ?? null;

  useEffect(() => {
    if (watching == null) return undefined;
    let live = true;
    let timer;
    const stop = () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(giveUp);
    };
    // After 90 seconds it is shown as failed; a request still in flight is ignored.
    const giveUp = setTimeout(() => {
      stop();
      setSeen((s) => ({ ...s, [watching]: { ...s[watching], status: "failed" } }));
      setAnnounced(t("followUp.failed"));
    }, GIVE_UP_MS);
    const poll = async () => {
      let data = null;
      try {
        ({ data } = await getFollowUp(watching));
      } catch {
        // A missed poll is tried again until the time runs out.
      }
      if (!live) return;
      if (data) {
        setSeen((s) => ({ ...s, [data.id]: data }));
        if (typeof data.remaining === "number") onRemainingRef.current?.(data.remaining);
        if (FINISHED.has(data.status)) {
          stop();
          setAnnounced(data.status === "done" ? t("followUp.ready") : t("followUp.failed"));
          return;
        }
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return stop;
  }, [watching, t]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const busy = sending || watching != null;
  const left = typeof remaining === "number" ? remaining : null;
  const exhausted = left === 0;

  const start = async (body) => {
    if (sendingRef.current || watching != null) return false;
    sendingRef.current = true;
    setSending(true);
    setAskFailed(null);
    setAnnounced(t("followUp.working"));
    try {
      const { data } = await askFollowUp({
        session_kind: sessionKind,
        session_id: sessionId,
        item_id: itemId,
        ...body,
      });
      remember(data);
      setAsked((ids) => [...ids, data.id]);
      report(data.remaining);
      if (data.status === "done") setAnnounced(t("followUp.ready"));
      else if (data.status === "failed") setAnnounced(t("followUp.failed"));
      return true;
    } catch (error) {
      const code = error?.response?.data?.code;
      if (code === "daily_limit") report(0);
      const why = code === "running" ? "busy" : "failed";
      setAskFailed(why);
      setAnnounced(t(`followUp.${why}`));
      return false;
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    if (await start({ kind: "ask", question })) setText("");
  };

  // A practice answer's result comes from the response; a failure is shown by the question.
  const answerPractice = async (followUp, item, value) => {
    const given = String(value);
    const { data } = await answerFollowUp(followUp.id, String(item.id), given);
    const result = { given, correct: data.correct, expected: data.expected, explanation: data.explanation };
    setSeen((s) => {
      const base = s[followUp.id] || followUp;
      const practice = base.practice.map((p) => (p.id === item.id ? { ...p, answer: result } : p));
      return { ...s, [followUp.id]: { ...base, practice } };
    });
    setPracticed((keys) => new Set(keys).add(`${followUp.id}:${item.id}`));
  };

  const threadProps = { sessionKind, practiced, onPractice: answerPractice };

  return (
    <div className="mt-2 min-w-0">
      {earlier.length > 0 && (
        <details className="max-w-[70ch]">
          <summary className={cx(LINK, "list-none [&::-webkit-details-marker]:hidden")}>
            {t("followUp.asked", { count: earlier.length })}
          </summary>
          <div className="mb-2 border-l border-line-soft pl-3">
            {earlier.map((f) => (
              <Thread key={f.id} followUp={f} live={false} {...threadProps} />
            ))}
          </div>
        </details>
      )}
      <button
        type="button"
        className={LINK}
        aria-expanded={open}
        aria-controls={open ? boxId : undefined}
        aria-describedby={describedBy}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? t("followUp.close") : t("followUp.ask")}
      </button>
      {open && (
        <div id={boxId} className="motion-rise max-w-[70ch] rounded-sm border border-line-soft p-3 sm:p-4">
          {itemId && !answered && <p className="m-0 mb-3 text-small text-warn">{t("followUp.hint")}</p>}
          {current.map((f) => (
            <Thread key={f.id} followUp={f} live {...threadProps} />
          ))}
          {askFailed === "failed" && <p className="m-0 mt-2 text-small text-err">{t("followUp.failed")}</p>}
          {askFailed === "busy" && <p className="m-0 mt-2 text-small text-fg-2">{t("followUp.busy")}</p>}
          {(left != null || (itemId && !exhausted)) && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 text-small text-fg-2">
              {left != null && <span>{t("followUp.remaining", { count: left })}</span>}
              {itemId && !exhausted && (
                <button
                  type="button"
                  className={LINK}
                  aria-disabled={busy || undefined}
                  onClick={() => start({ kind: "more" })}
                >
                  {t("followUp.more")}
                </button>
              )}
            </div>
          )}
          {exhausted ? (
            <p className="m-0 mt-2 text-small text-fg-2">
              {t("followUp.noneLeft")}{" "}
              <Link to="/assistant" className="text-accent-strong underline">
                {t("followUp.assistant")}
              </Link>
            </p>
          ) : (
            <form onSubmit={submit} className="mt-2 flex flex-wrap items-start gap-2">
              <Input
                ref={inputRef}
                aria-label={t(itemId ? "followUp.label" : "followUp.labelText")}
                placeholder={t(itemId ? "followUp.placeholder" : "followUp.placeholderText")}
                maxLength={QUESTION_MAX}
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoComplete="off"
                className="min-w-0 flex-1 basis-48"
              />
              <Button type="submit" variant="secondary" disabled={busy || !text.trim()}>
                {t("followUp.send")}
              </Button>
            </form>
          )}
        </div>
      )}
      <p aria-live="polite" className="sr-only">{announced}</p>
    </div>
  );
}
