import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../../../hooks/useRetryFocus";
import { REVIEW_LINK, useStartReview } from "../../../hooks/useStartReview";
import { useTween } from "../../../hooks/useTween";
import { lastShown, remember } from "../../../lib/lastShown";
import { CARDS_FOR_A_DAY, minutesLeft, sessionHolds, sessionPoints, sessionProgress, sessionSummary } from "../../../lib/todaySummary";
import { CheckIcon } from "../../icons";
import { Button, Skeleton, cx } from "../../ui";
import { buildPlanRows } from "../planRows";
import { Card } from "./Card";

/*
 * Today's session on the first page: what it holds and is built around, the
 * minutes of the day against the goal in a ring, its parts with what is done,
 * and the clearest button of the page, to the session's own page. When all is
 * done it shows the result and one real thing to do next.
 *
 * It loads by itself (`session` null) and fails by itself (`failed`, with
 * Retry): the rest of the page never waits for it. `home` is GET /core/home/'s
 * answer, or null (loading, or `homeFailed`): without it there is no ring, and
 * the next thing is Practice.
 */
export function SessionCard({ session, failed, onRetry, home, homeFailed = false, opening = false }) {
  const { t } = useTranslation();
  const titleId = useId();
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const markRetry = useRetryFocus({ failed, ready: Boolean(session), titleRef, messageRef });
  const goal = home?.daily_goal;

  return (
    <Card labelledBy={titleId} card="session" bright>
      {/* With text twice as large the ring goes under the words. */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-[8.5rem]">
          <h2 id={titleId} ref={titleRef} tabIndex={-1} className="m-0 text-small font-semibold text-fg-2 focus:outline-hidden">
            {t("today.session.title")}
          </h2>
          {session && <Holds session={session} />}
          {!session && !failed && <Loading />}
        </div>
        {goal?.goal_minutes > 0 && <Ring minutes={goal.estimated_minutes} goal={goal.goal_minutes} opening={opening} />}
        {/* Its room is kept while home loads, so the text beside it never moves. */}
        {!home && !homeFailed && <div aria-hidden="true" className={cx(RING_SIZE, "shrink-0")} />}
      </div>
      {failed && (
        <div className="mt-2">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-body text-fg focus:outline-hidden">
            {t("today.error")}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              markRetry();
              onRetry();
            }}
          >
            {t("common.retry")}
          </Button>
        </div>
      )}
      {session && (sessionProgress(session).finished ? (
        <>
          <Steps session={session} />
          <Done home={home} />
        </>
      ) : <Open session={session} />)}
    </Card>
  );
}

function Loading() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" className="mt-2">
      <span className="sr-only">{t("today.loading")}</span>
      <div aria-hidden="true">
        <Skeleton className="h-7 w-11/12 rounded-md" />
        <Skeleton className="mt-2 h-7 w-2/3 rounded-md" />
        <Skeleton className="mt-8 h-4 w-full rounded-sm" />
        <Skeleton className="mt-4 h-4 w-full rounded-sm" />
        <Skeleton className="mt-8 h-12 w-56 max-w-full rounded-full" />
      </div>
    </div>
  );
}

// The page's clearest button; its words wrap when the text is very large.
const WAY_IN = "h-auto! min-h-12 max-w-full whitespace-normal! px-5! py-2! text-center";

const HEADLINE = "m-0 mt-1 text-balance break-words text-[clamp(1.25rem,5.6vw,1.5rem)] font-semibold leading-[1.2] tracking-[-0.01em] text-fg";

function Holds({ session }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const { finished, score, total } = sessionProgress(session);
  if (finished) {
    return (
      <p className={HEADLINE}>
        {total > 0 ? t("today.dash.session.result", { count: score, total }) : t("today.dash.session.doneTitle")}
      </p>
    );
  }
  const points = sessionPoints(session.targets);
  const list = new Intl.ListFormat(lang?.startsWith("fr") ? "fr" : "en-GB", { type: "conjunction" }).format(points);
  // An ending such as "-ment" never leaves its hyphen at the end of a line, nor
  // a French quotation mark its word.
  const around = points.length
    ? t("today.dash.session.around", { points: list }).replace(/(^|\s)-(?=\p{L})/gu, "$1-\u2060").replace(/« /g, "«\u00a0").replace(/ »/g, "\u00a0»")
    : sessionSummary(t, session);
  return (
    <>
      <p className={HEADLINE}>{sessionHolds(t, lang, session) || session.article?.title}</p>
      {around && <p className="m-0 mt-2 break-words text-small text-fg-2">{around}</p>}
    </>
  );
}

function Open({ session }) {
  const { t } = useTranslation();
  const { started } = sessionProgress(session);
  const minutes = minutesLeft(session);
  return (
    <>
      <Steps session={session} />
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-5">
        <Button asChild size="lg" className={WAY_IN}>
          <Link to="/today/session">
            {t(`today.dash.session.${started ? "continueMinutes" : "startMinutes"}`, { count: minutes })}
          </Link>
        </Button>
        <Link to="/practice" className={REVIEW_LINK}>{t("today.dash.session.else")}</Link>
      </div>
    </>
  );
}

// The parts of the session with what is done. A session of questions only
// names its reading too, so it never looks empty.
function Steps({ session }) {
  const { t } = useTranslation();
  const { answered, total, practice } = sessionProgress(session);
  const reading = practice.length ? {} : { article: session.article, weather: session.weather };
  const { rows } = buildPlanRows(t, { ...reading, answered, total, practice });
  if (rows.length < 2) return null;
  return (
    <ul role="list" aria-label={t("today.dash.session.steps")} className="m-0 mt-5 list-none p-0">
      {rows.map((row) => (
        <li key={row.key} className="flex min-h-11 items-center gap-3 border-t border-line-soft text-body">
          <StepMark done={row.done} part={row.key === "questions" ? answered / total : 0} />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 py-1">
            <span className={cx("min-w-0 break-words", row.done ? "text-fg-2" : "text-fg")}>{row.label}</span>
            <span className="text-small text-fg-2">{row.value}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// A part of the session: an open circle, one filled as far as it is, or a tick.
function StepMark({ done, part }) {
  if (done) {
    return (
      <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
        <CheckIcon size={13} />
      </span>
    );
  }
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" className="step-mark size-5 shrink-0">
      <circle cx="10" cy="10" r="8.75" />
      {part > 0 && <circle className="step-part" cx="10" cy="10" r="4" pathLength="1" strokeDasharray={`${part} 1`} transform="rotate(-90 10 10)" />}
    </svg>
  );
}

const PRACTISE = { listening: "/practice/dictation", reading: "/read", writing: "/exam-prep/EE", speaking: "/exam-prep/EO", structures: "/grammar" };

// The one thing to do after the session: a review left open, what is due, else
// the skill the compass knows least about. Exam practice may be proposed here:
// the label never says that the compass will move.
function nextThing(home) {
  const openId = home?.rhythm?.core_review?.open_review_id;
  if (openId) return { key: "review", to: `/today/review?id=${openId}` };
  const due = home?.rhythm?.srs_due ?? 0;
  if (due > CARDS_FOR_A_DAY) return { key: "someFlashcards", to: "/practice/srs" };
  if (due > 0) return { key: "flashcards", count: due, to: "/practice/srs" };
  const points = home?.rhythm?.core_review?.due ?? 0;
  if (points > 0) return { key: "points", count: points, review: true };
  const open = (home?.compass ?? []).filter((s) => s.value == null).sort((a, b) => a.answers / a.needed - b.answers / b.needed);
  return open.length ? { key: open[0].skill, to: PRACTISE[open[0].skill] } : { key: "practice", to: "/practice" };
}

function Done({ home }) {
  const { t } = useTranslation();
  const { start, pending, message } = useStartReview();
  const next = nextThing(home);
  const label = t(`today.dash.session.next.${next.key}`, { count: next.count });
  return (
    <div className="mt-auto pt-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {next.review ? (
          <Button size="lg" aria-disabled={pending || undefined} onClick={() => start("due")}>{label}</Button>
        ) : (
          <Button asChild size="lg" className={WAY_IN}>
            <Link to={next.to}>{label}</Link>
          </Button>
        )}
        <Link to="/today/session" className={REVIEW_LINK}>{t("today.dash.session.again")}</Link>
      </div>
      <p role="status" className="m-0 text-small text-fg-2">{message ? t(message) : ""}</p>
    </div>
  );
}

const RING_SIZE = "size-[5.5rem] sm:size-[6.5rem]";
const RADIUS = 46;
const ROUND = 2 * Math.PI * RADIUS;

// The day's minutes against the goal. They are estimates, so it is read out
// as "about". A goal reached closes the ring and is ticked.
function Ring({ minutes, goal, opening }) {
  const { t } = useTranslation();
  const [from] = useState(() => (opening ? [0] : lastShown("ring")));
  const [shown] = useTween([minutes], { from, delay: opening ? 900 : 200, duration: 700 });
  useEffect(() => remember("ring", [minutes]), [minutes]);
  const share = Math.min(1, shown / goal);
  const reached = minutes >= goal;
  return (
    <div className={cx(RING_SIZE, "relative shrink-0")} data-ring={minutes}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 104 104" className="ring-drawing size-full">
        <circle className="ring-track" cx="52" cy="52" r={RADIUS} />
        {share > 0 && (
          <circle
            className="ring-fill"
            cx="52"
            cy="52"
            r={RADIUS}
            strokeDasharray={`${share * ROUND} ${ROUND}`}
            transform="rotate(-90 52 52)"
          />
        )}
      </svg>
      <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-[1.5rem] font-semibold tracking-[-0.02em] text-fg">{minutes}</span>
        {reached ? (
          <CheckIcon size={18} className="mt-0.5 text-accent" />
        ) : (
          <span className="mt-1 text-[0.6875rem] text-fg-2 sm:text-caption">{t("today.dash.ring.of", { goal })}</span>
        )}
      </div>
      <p className="sr-only">{t(`today.dash.ring.${reached ? "reached" : "text"}`, { minutes, goal })}</p>
    </div>
  );
}

export default SessionCard;
