import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { answerReview, getReview, getReviewSummary, listFollowUps, reviewFeedback } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import FollowUpPanel from "../components/core/FollowUpPanel";
import SessionQuestion from "../components/core/SessionQuestion";
import WrittenLines from "../components/core/WrittenLines";
import { REVIEW_LINK, useStartReview } from "../hooks/useStartReview";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { nothingDueText } from "../lib/nextReview";
import { playOnce } from "../lib/playOnce";
import { scoreLine } from "../lib/scoreLine";
import { Button, Sheet, SheetBlock, SheetTitle, Skeleton, cx } from "../components/ui";

/*
 * One review, at /today/review?id=<id>: the title and how many points were
 * due when it was built (it holds at most 8 of them), the steps the core took (written in once per review), the questions in
 * the morning session's style (each with an "Ask" panel for a follow-up
 * question to the AI), the end line, and then "Review again" while
 * points are still due, or when the next review is. The server never sends a
 * solution before a question is answered. A review that is not the learner's
 * (404) sends them back to Today. French learners only.
 */

// Questions rise in this far apart (ms), as on Today.
const QUESTION_STAGGER = 60;

export default function Review() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  if ((user?.target_language || "fr") === "en") return <Navigate to="/dashboard" replace />;
  const id = Number(params.get("id"));
  if (!Number.isInteger(id) || id < 1) return <Navigate to="/today" replace />;
  // A new id (after "Review again") starts from a clean page.
  return <ReviewSheet key={id} id={id} />;
}

function ReviewSheet({ id }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [review, setReview] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [playSteps, setPlaySteps] = useState(false);
  const [answeredHere, setAnsweredHere] = useState(() => new Set());
  // What is due once every question is answered: { due, next_due_at }.
  const [after, setAfter] = useState(null);
  // The review's follow-ups, loaded once, and how many are left today.
  const [followUps, setFollowUps] = useState([]);
  const [followUpsLeft, setFollowUpsLeft] = useState(null);
  const { start, pending, message } = useStartReview();
  const messageRef = useRef(null);
  const titleRef = useRef(null);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    let live = true;
    getReview(id)
      .then((res) => {
        if (!live) return;
        setReview(res.data);
        setPlaySteps(playOnce("review-steps", id));
      })
      .catch((error) => {
        if (!live) return;
        if (error?.response?.status === 404) navigate("/today", { replace: true });
        else setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, attempt, navigate]);

  useEffect(() => {
    let live = true;
    listFollowUps("review", id)
      .then((res) => {
        if (!live) return;
        setFollowUps(res.data.followups || []);
        setFollowUpsLeft(res.data.remaining);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);

  const markRetry = useRetryFocus({ failed, ready: review !== null, titleRef, messageRef });

  // The control that opened this review (Start on Today, or Review again on
  // the last one) unmounts on the way here, so focus goes to the title once
  // the review arrives and the new page is announced.
  const loaded = review !== null;
  useEffect(() => {
    if (loaded) titleRef.current?.focus();
  }, [loaded]);

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setReview(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const items = review?.items || [];
  const total = items.length;
  // The counters come from the items themselves, so answers that return out
  // of order can never leave them stale.
  const answered = items.filter((it) => it.answer).length;
  const score = items.filter((it) => it.answer?.correct).length;
  const helped = items.filter((it) => it.answer?.correct && it.answer?.helped).length;
  const done = total > 0 && answered >= total;

  // Once the last answer is in, ask what is still due and when the next
  // review is; a review opened already finished asks once on load.
  useEffect(() => {
    if (!done) return undefined;
    let live = true;
    getReviewSummary()
      .then((res) => {
        if (live) setAfter(res.data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [done]);

  const answer = async (item, value) => {
    const { data } = await answerReview(id, item.id, value);
    setReview((r) => ({
      ...r,
      summary: data.summary,
      items: r.items.map((it) => (it.id === item.id ? { ...it, answer: data.result } : it)),
    }));
    setAnsweredHere((ids) => new Set(ids).add(item.id));
  };

  // The new state always comes from the response; calls run one after
  // another, so responses apply in the order sent.
  const notUseful = (item, value) => {
    const run = queue.current.then(async () => {
      const { data } = await reviewFeedback(id, item.id, value);
      setReview((r) => ({ ...r, feedback: data }));
    });
    queue.current = run.catch(() => {});
    return run;
  };

  if (failed) {
    return (
      <Sheet>
        <SheetBlock className="mt-4">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("review.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </SheetBlock>
      </Sheet>
    );
  }

  if (!review) {
    return (
      <Sheet>
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("review.loading")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-5 h-10 w-1/3 rounded-sm" />
            <Skeleton className="mb-3 h-4 w-2/3 rounded-sm" />
            <Skeleton className="h-24 w-full rounded-sm" />
          </div>
        </div>
      </Sheet>
    );
  }

  const steps = review.steps || [];
  const notUsefulIds = review.feedback?.not_useful || [];

  return (
    <Sheet>
      <SheetTitle
        ref={titleRef}
        note={review.mode === "due" && review.due_found != null ? t("review.dueNote", { count: review.due_found }) : undefined}
      >
        {t("review.title")}
      </SheetTitle>
      {steps.length > 0 && (
        <WrittenLines
          lines={steps}
          play={playSteps}
          aria-label={t("review.howMade")}
          className="-mt-3 mb-6 text-small leading-[1.6] text-fg-2"
        />
      )}

      <ol role="list" aria-label={t("review.questions")} className="m-0 list-none p-0">
        {items.map((item, i) => (
          <SessionQuestion
            key={item.id}
            item={item}
            justAnswered={answeredHere.has(item.id)}
            className="motion-rise"
            style={{ "--motion-delay": `${i * QUESTION_STAGGER}ms` }}
            onAnswer={answer}
            notUseful={notUsefulIds.includes(item.id)}
            onNotUseful={notUseful}
            after={(promptId) => (
              <FollowUpPanel
                sessionKind="review"
                sessionId={id}
                itemId={item.id}
                answered={Boolean(item.answer)}
                threads={followUps.filter((f) => f.item_id === item.id)}
                remaining={followUpsLeft}
                onRemaining={setFollowUpsLeft}
                describedBy={promptId}
              />
            )}
          />
        ))}
      </ol>

      {/* Always mounted, so the score is announced when it is filled;
          written in only when the last answer arrives on this visit. */}
      <p
        role="status"
        className={cx("m-0 mt-4 w-fit max-w-full font-editorial text-[20px] text-pen", done && answeredHere.size > 0 && "motion-pen")}
      >
        {done ? scoreLine(t, { answered, total, score, helped }) : null}
      </p>

      {done && after && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 text-small text-fg-2">
          {after.due > 0 ? (
            <>
              <button
                type="button"
                className={REVIEW_LINK}
                aria-disabled={pending || undefined}
                onClick={() => start("due")}
              >
                {t("review.again")}
              </button>{" "}
              <span aria-hidden="true">·</span>{" "}
              <span>{t("review.stillDue", { count: after.due })}</span>
            </>
          ) : (
            <span>{nothingDueText(t, i18n.resolvedLanguage || i18n.language, after.next_due_at)}</span>
          )}
        </div>
      )}
      <p role="status" className="m-0 text-small text-fg">{message ? t(message) : ""}</p>
    </Sheet>
  );
}
