import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { answerToday, getHome, getToday, listFollowUps, sendFeedback } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import FeedbackToggle from "../components/core/FeedbackToggle";
import FollowUpPanel from "../components/core/FollowUpPanel";
import InterestsCard from "../components/core/InterestsCard";
import ReviewLine from "../components/core/ReviewLine";
import { SKY_LINK } from "../hooks/useStartReview";
import SessionQuestion from "../components/core/SessionQuestion";
import SessionRating from "../components/core/SessionRating";
import SpeakItem from "../components/core/practice/SpeakItem";
import WriteItem from "../components/core/practice/WriteItem";
import { HomePanels } from "../components/today/HomePanels";
import { MobilePlanBar } from "../components/today/MobilePlanBar";
import { PlanPanel } from "../components/today/PlanPanel";
import { TodayGreeting } from "../components/today/TodayGreeting";
import { TodayRail } from "../components/today/TodayRail";
import { CustomizeDrawer } from "../components/today/widgets/CustomizeDrawer";
import { WidgetBoard } from "../components/today/widgets/WidgetBoard";
import { resolveWidgets } from "../components/today/widgets/widgetConfig";
import { ChevronDownIcon } from "../components/icons";
import { EXPANDABLE_TOGGLE, Expandable } from "../components/patterns";
import { isTcfLearner } from "../lib/tcf";
import { fullDate } from "../lib/frenchDate";
import { playOnce } from "../lib/playOnce";
import { scoreLine } from "../lib/scoreLine";
import { sessionReasonLine } from "../lib/todaySummary";
import { Button, Example, Prose, Skeleton, TranslationToggle, cx } from "../components/ui";

/*
 * Today, the home page, on the sky. On top a greeting that follows the day
 * and one line from the session, with the weather beside it. For a French
 * learner, a rail (TodayRail) and the session follow side by side from
 * `lg`; below it the session comes first, under a compact plan bar
 * (MobilePlanBar), and the rail after it. The rail holds the plan with its progress,
 * the points practised today, the streak and flashcards, the exam countdown
 * and the word of the day, and stays in view while the session scrolls when
 * it fits. The session is glass panels: on a first visit a slim strip that
 * asks for the learner's interests, then the article to read, the weather in French, up to eight questions
 * (a part at a time, see PracticeList), the examples (once every question
 * is answered; a long text or list shows its first part and the rest on
 * demand, see Expandable), the writing and speaking
 * items (in any order, beside the questions: they never count towards the
 * score or "done"), and how the session was made (collapsed). Each question, and the text, has an "Ask" panel
 * for a follow-up question to the AI. The server never sends a solution
 * before a question is answered; an answered question comes back with its
 * correction. A learner of English, who has no session yet, gets the
 * greeting and the home panels (streak, flashcards due, word of the day) in
 * a grid, without a rail.
 *
 * Light motion shows the work that went into the session, never more: the
 * steps of how it was made are written in the first time they are opened
 * (once per session, whichever visit that is; never again on reopening),
 * the questions rise in, answers given on this visit are marked by the pen,
 * and the end line is written in when the last answer arrives. Nothing waits for it.
 */

// Questions rise in this far apart, and the steps of how the session was
// made are written in this far apart (ms).
const QUESTION_STAGGER = 60;
const STEP_STAGGER = 90;

// The writing and speaking items, by kind; an old session has none.
const PRACTICE_KINDS = { write: WriteItem, speak: SpeakItem };

// The page column on the sky, and one glass panel of it.
const PAGE = "mx-auto w-full max-w-6xl px-4 pt-6 pb-6 sm:px-6 sm:pt-10";
const PANEL = "glass min-w-0 rounded-panel p-5 sm:p-6";

// One part of the session on its own glass panel, with its title and an
// optional note (the count of answers, the time a block takes) beside it.
function Section({ id, title, note, children }) {
  return (
    <section
      aria-labelledby={id}
      tabIndex={-1}
      className={cx(PANEL, "scroll-mt-4 focus:outline-hidden")}
    >
      <div className="mb-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="m-0 min-w-0 break-words text-h4 text-fg [overflow-wrap:anywhere]">
          <span id={id}>{title}</span>
        </h2>
        {note ? <span className="shrink-0 text-small tabular-nums text-fg-2">{note}</span> : null}
      </div>
      {children}
    </section>
  );
}

// Key vocabulary entries are strings or objects; the English may be missing:
// the server hides it while an open question names the word, and sends the
// list again with each answer, so a translation appears without a reload.
function vocabularyRows(entries) {
  return (entries || [])
    .map((entry) => {
      if (typeof entry === "string") return { fr: entry, en: "" };
      return {
        fr: entry?.fr || entry?.french || entry?.word || "",
        en: entry?.en || entry?.english || "",
      };
    })
    .filter((row) => row.fr);
}

// A quiet list that wraps: the French in ink, the English in fg-2 after it
// (beneath it on narrow widths). Nothing is ever truncated.
function WordList({ label, rows }) {
  return (
    <ul role="list" aria-label={label} className="m-0 list-none p-0">
      {rows.map((row, i) => (
        <li key={`${i}-${row.fr}`} className="flex min-w-0 flex-wrap items-baseline gap-x-3 border-b border-line-soft py-1.5 last:border-b-0">
          <span lang="fr" className="basis-full break-words text-fg sm:basis-auto">{row.fr}</span>
          {row.en && <span className="break-words text-small text-fg-2">{row.en}</span>}
        </li>
      ))}
    </ul>
  );
}

// How the session was made, at the end of it and collapsed: a disclosure
// button (aria-expanded) over the numbered steps. The first time this
// session's steps are ever opened, they are written in as they show; when
// reopened, on this visit or a later one, they are simply there.
function HowMade({ steps, sessionId }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [play, setPlay] = useState(false);
  const opened = useRef(false);
  const id = useId();
  const toggle = () => {
    if (!open) {
      setPlay(!opened.current && playOnce("today-steps", sessionId));
      opened.current = true;
    }
    setOpen(!open);
  };
  return (
    <div className={PANEL}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
        className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-sm bg-transparent p-0 text-small text-accent-strong underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
      >
        {t("today.howMade")}
        <ChevronDownIcon size={16} className={cx("shrink-0", open && "rotate-180")} />
      </button>
      <div id={id} hidden={!open} className="max-w-[70ch]">
        <StepList label={t("today.howMade")} steps={steps} play={play} />
      </div>
    </div>
  );
}

function StepList({ label, steps, play }) {
  return (
    <ol role="list" aria-label={label} className="m-0 list-none p-0">
      {steps.map((step, i) => (
        <li
          key={i}
          className={cx(
            "flex min-w-0 items-baseline gap-3 border-b border-line-soft py-1.5 last:border-b-0",
            play && "motion-pen",
          )}
          style={play ? { "--motion-delay": `${i * STEP_STAGGER}ms` } : undefined}
        >
          <span className="w-5 shrink-0 text-small tabular-nums text-fg-3">{i + 1}</span>
          <span className="min-w-0 break-words text-fg">{step}</span>
        </li>
      ))}
    </ol>
  );
}

// A long text, or a long list, shows this much and the rest on demand
// (Expandable, by height): about ten lines of the article, and of the
// examples about what a laptop screen shows beside the rail.
const TEXT_HEIGHT = "18rem";
const LIST_HEIGHT = "30rem";

// The French text, then its translation behind a toggle. With `clamp`, a
// long text shows its first lines and the rest on demand.
function Translated({ fr, en, clamp = false }) {
  const text = (
    <Prose>
      <div lang="fr" className="whitespace-pre-line">{fr}</div>
    </Prose>
  );
  return (
    <>
      {clamp ? <Expandable maxHeight={TEXT_HEIGHT}>{text}</Expandable> : text}
      {en ? (
        <TranslationToggle>
          <div lang="en" className="whitespace-pre-line">{en}</div>
        </TranslationToggle>
      ) : null}
    </>
  );
}

// The questions left to answer that show at once; the rest wait behind
// "Show all 8 questions".
const QUESTIONS_SHOWN = 3;

/*
 * The session's questions, a part at a time (Expandable, by items): the
 * questions not yet answered, up to three, so the current one (the first
 * not answered, the plan's "you are here") always shows. Questions answered
 * before this visit fold into one quiet line ("5 answered", Show); one
 * answered on this visit stays where it is, with its correction, so nothing
 * moves under the learner. "Show all 8 questions" opens the rest, and the
 * question that holds focus is never hidden. The open states last while
 * the page is open. Every question stays mounted, hidden or not.
 */
function PracticeList({ items, answeredHere, renderQuestion }) {
  const { t } = useTranslation();
  const listId = useId();
  const [all, setAll] = useState(false);
  const [answeredOpen, setAnsweredOpen] = useState(false);

  // Each open question's place among the open ones.
  const openRank = new Map();
  for (const item of items) if (!item.answer) openRank.set(item.id, openRank.size);
  const folds = (item) => Boolean(item.answer) && !answeredHere.has(item.id);
  const folded = items.filter(folds).length;

  return (
    <>
      {folded > 0 && !all && (
        <div className="mb-3 flex flex-wrap items-center gap-x-2 border-b border-line-soft pb-1 text-small text-fg-2">
          <span>{t("today.practiceFold.answered", { count: folded })}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            aria-expanded={answeredOpen}
            aria-controls={listId}
            aria-label={t(answeredOpen ? "today.practiceFold.hideAnswered" : "today.practiceFold.showAnswered", { count: folded })}
            onClick={() => setAnsweredOpen(!answeredOpen)}
            className={EXPANDABLE_TOGGLE}
          >
            {t(answeredOpen ? "today.practiceFold.hide" : "today.practiceFold.show")}
          </button>
        </div>
      )}
      <Expandable
        items={items}
        as="ol"
        listProps={{ id: listId, role: "list", "aria-labelledby": "today-practice", className: "m-0 list-none p-0" }}
        shown={(item) => (item.answer ? true : openRank.get(item.id) < QUESTIONS_SHOWN)}
        open={all}
        onOpenChange={setAll}
        moreLabel={(count) => t("today.practiceFold.showAll", { count })}
        renderItem={(item, { index, hidden, focused }) =>
          renderQuestion(item, index, hidden || (!all && !answeredOpen && folds(item) && !focused))
        }
      />
    </>
  );
}

// Rounded half up like the server's bulletin; one value when low equals high.
function weatherSummary(t, weather) {
  const low = Math.round(weather.low);
  const high = Math.round(weather.high);
  const condition = t(`today.conditions.${weather.condition}`, { defaultValue: weather.condition });
  return low === high
    ? t("today.weatherLineOne", { city: weather.city, condition, temp: low })
    : t("today.weatherLine", { city: weather.city, condition, low, high });
}

export default function Today() {
  const { user } = useAuth();
  if ((user?.target_language || "fr") === "en") return <EnglishToday />;
  return <TodaySession />;
}

// A learner of English has no morning session yet: the greeting and the home
// panels only, and no call for a session.
function EnglishToday() {
  const { t } = useTranslation();
  return (
    <div className={PAGE}>
      <header className="mb-6 sm:mb-8">
        <TodayGreeting line={t("today.line.english")} />
      </header>
      <HomePanels className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" />
    </div>
  );
}

// The line under the greeting, once the session is started: the questions
// left, then the writing and speaking still open (neither answered nor
// skipped). Before starting it stays empty so the header never duplicates or
// disagrees with the Daily Goal widget's approximate minutes.
const QUESTIONS_LINE = { both: "questionsBoth", write: "questionsWrite", speak: "questionsSpeak", none: "questions" };
const PRACTICE_MINUTES = { write: 5, speak: 2 };

function sessionLine(t, { started, questionsLeft, writeOpen, speakOpen }) {
  if (!started) return "";
  const open = writeOpen && speakOpen ? "both" : writeOpen ? "write" : speakOpen ? "speak" : "none";
  if (questionsLeft > 0) return t(`today.line.${QUESTIONS_LINE[open]}`, { count: questionsLeft });
  return open === "none" ? t("today.line.done") : t(`today.line.${open}`);
}

// Whether the session counts as started for the daily goal, as the server
// counts it: an answered question or a writing or speaking answer not skipped.
function hasActivity(s) {
  return (
    (s?.items || []).some((it) => it.answer) ||
    (s?.practice || []).some((p) => p.answer && p.answer.status !== "skipped")
  );
}

// The reading credit for this answer: the first one takes it, once per
// session (`credited` is the ref that remembers it).
function takeReadingCredit(credited, s) {
  if (credited.current) return 0;
  credited.current = true;
  return s?.article ? 2 : s?.weather ? 1 : 0;
}

// Whether the header carries the review line: only while the Daily Goal
// widget is not there to carry it (home still loading, failed, or without a
// daily goal), so the review never shows in both places. One rule, kept in
// one place.
function showHeaderReview(home) {
  return !home?.daily_goal;
}

function addDailyGoalMinutes(home, deltaMinutes) {
  if (!home?.daily_goal || deltaMinutes <= 0) return home;
  const nextMinutes = (Number(home.daily_goal.estimated_minutes) || 0) + deltaMinutes;
  const goal = Number(home.daily_goal.goal_minutes) || 15;
  return {
    ...home,
    daily_goal: {
      ...home.daily_goal,
      estimated_minutes: nextMinutes,
      activities_today: (Number(home.daily_goal.activities_today) || 0) + 1,
      goal_reached: goal > 0 && nextMinutes >= goal,
    },
  };
}

function TodaySession() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [session, setSession] = useState(null);
  const [home, setHome] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Whether the steps are written in (once per session, across visits), and
  // the questions answered on this visit, which the pen marks.
  const [answeredHere, setAnsweredHere] = useState(() => new Set());
  // The session's follow-ups, loaded once, and how many are left today.
  const [followUps, setFollowUps] = useState([]);
  const [followUpsLeft, setFollowUpsLeft] = useState(null);
  const messageRef = useRef(null);
  const titleRef = useRef(null);
  const queue = useRef(Promise.resolve());
  const creditedPractice = useRef(new Set());
  // Whether today's reading (2 min for the article, 1 for the weather) is in
  // the daily goal estimate already: true when the session loads started
  // (the server counted it), then set by the first answer or practice sent
  // here. One ref, so two answers that resolve before a re-render never
  // credit it twice.
  const readingCredited = useRef(false);

  // The widget board's data is asked for once the session has loaded, never
  // beside it: GET /core/home/ never builds a session, so on a first visit
  // the session is built once, by GET /core/today/. Until home loads (or if
  // it fails) the header keeps the review line.
  useEffect(() => {
    let live = true;
    getToday({ open: true })
      .then((res) => {
        if (!live) return;
        readingCredited.current = hasActivity(res.data);
        setSession(res.data);
        return getHome().then(
          (homeRes) => {
            if (live) setHome(homeRes.data);
          },
          () => {},
        );
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const sessionId = session?.id;
  useEffect(() => {
    if (!sessionId) return undefined;
    let live = true;
    listFollowUps("daily", sessionId)
      .then((res) => {
        if (!live) return;
        setFollowUps(res.data.followups || []);
        setFollowUpsLeft(res.data.remaining);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sessionId]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: session !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setSession(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  // A writing or speaking answer sent (or skipped) on this visit, so the
  // greeting, the line, the plan and the daily goal ring follow it.
  const practiceAnswered = useCallback((itemId, practiceAnswer) => {
    setSession((s) => {
      if (!s?.practice?.some((p) => p.id === itemId && p.answer !== practiceAnswer)) return s;
      const item = s.practice.find((p) => p.id === itemId);
      if (
        item &&
        !item.answer &&
        practiceAnswer?.status &&
        practiceAnswer.status !== "skipped" &&
        !creditedPractice.current.has(itemId)
      ) {
        creditedPractice.current.add(itemId);
        const delta = takeReadingCredit(readingCredited, s) + (PRACTICE_MINUTES[item.kind] || 0);
        setHome((h) => addDailyGoalMinutes(h, delta));
      }
      return { ...s, practice: s.practice.map((p) => (p.id === itemId ? { ...p, answer: practiceAnswer } : p)) };
    });
  }, []);

  const answer = async (item, value) => {
    const { data } = await answerToday(session.id, item.id, value);
    const firstAnswer = !item.answer;
    setSession((s) => ({
      ...s,
      article:
        s.article && Array.isArray(data.key_vocabulary)
          ? { ...s.article, key_vocabulary: data.key_vocabulary }
          : s.article,
      items: s.items.map((it) =>
        it.id === item.id
          ? {
              ...it,
              answer: {
                given: value,
                correct: data.correct,
                expected: data.expected,
                explanation: data.explanation,
                helped: Boolean(data.helped),
                ...(data.spelling ? { spelling: data.spelling } : {}),
                ...(data.trap_title ? { trap_title: data.trap_title } : {}),
              },
            }
          : it,
      ),
    }));
    setAnsweredHere((ids) => new Set(ids).add(item.id));
    if (firstAnswer) {
      const delta = takeReadingCredit(readingCredited, session) + 1;
      setHome((h) => addDailyGoalMinutes(h, delta));
    }
  };

  // The new state always comes from the response, never from a guess.
  // Calls run one after another, so responses apply in the order sent.
  const feedback = (kind, extra) => {
    const run = queue.current.then(async () => {
      const { data } = await sendFeedback(session.id, kind, extra);
      setSession((s) => ({ ...s, feedback: data }));
    });
    queue.current = run.catch(() => {});
    return run;
  };

  // DOM order matches narrow-screen visual order: MobilePlanBar + session
  // first, then the slim rail (Plan + Focus), then the Bento widget board.
  // From lg, CSS Grid places the widget board across row 1, the rail in row 2
  // col 1, and the session in row 2 col 2.
  const page = (top, plan, parts) => (
    <div className={PAGE}>
      {top}
      <div className="grid gap-5 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5 lg:col-start-2 lg:row-start-2">{parts}</div>
        <TodayRail
          plan={plan}
          targets={session?.targets}
          returningMistakes={session?.returning_mistakes}
          className="lg:col-start-1 lg:row-start-2"
        />
        <WidgetBoard home={home} user={user} className="lg:col-span-2 lg:row-start-1" />
      </div>
      <CustomizeDrawer open={customizeOpen} onOpenChange={setCustomizeOpen} user={user} />
    </div>
  );

  if (failed) {
    return page(
      <div className={cx(PANEL, "mb-5")}>
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
          {t("today.error")}
        </p>
        <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
      </div>,
      null,
      null,
    );
  }

  if (!session) {
    return page(
      <div role="status" aria-live="polite" className="mb-5">
        <span className="sr-only">{t("today.loading")}</span>
        <div aria-hidden="true">
          <Skeleton className="mb-3 h-11 w-2/3 max-w-md rounded-lg" />
          <Skeleton className="h-5 w-1/2 max-w-xs rounded-sm" />
        </div>
      </div>,
      <Skeleton aria-hidden="true" className="h-48 w-full rounded-panel" />,
      null,
    );
  }

  const { article, weather, items, examples, steps } = session;
  // The counters come from the items themselves, so answers that return out
  // of order can never leave them stale.
  const total = items.length;
  const answered = items.filter((it) => it.answer).length;
  const score = items.filter((it) => it.answer?.correct).length;
  const helped = items.filter((it) => it.answer?.correct && it.answer?.helped).length;
  const done = total > 0 && answered >= total;
  // The writing and speaking items, with the answer each has now (sent,
  // marked or skipped). They never count towards "done" above; the line and
  // the plan follow them.
  const practice = (session.practice || []).filter((item) => PRACTICE_KINDS[item.kind]);
  const practiceLeft = practice.filter((item) => !item.answer).length;
  const started = answered > 0 || practiceLeft < practice.length;
  const finished = started && answered >= total && practiceLeft === 0;
  const line = sessionLine(t, {
    started,
    questionsLeft: total - answered,
    writeOpen: practice.some((item) => item.kind === "write" && !item.answer),
    speakOpen: practice.some((item) => item.kind === "speak" && !item.answer),
  });
  const fb = session.feedback || {};
  const topic = article?.topic;
  // The topic as it reads mid-sentence ("l'économie", "the economy"), for the "less of" line.
  const topicPhrase = topic && topic !== "misc" ? t(`today.topicPhrase.${topic}`, { defaultValue: "" }) : "";
  const summaryLine = sessionReasonLine(t, {
    returningMistakes: session.returning_mistakes,
    targets: session.targets,
    topicPhrase,
  });
  const weatherLine = weather ? weatherSummary(t, weather) : null;
  const followUp = (itemId, answeredAnchor, describedBy) => (
    <FollowUpPanel
      sessionKind="daily"
      sessionId={session.id}
      itemId={itemId}
      answered={answeredAnchor}
      threads={followUps.filter((f) => (f.item_id ?? null) === itemId)}
      remaining={followUpsLeft}
      onRemaining={setFollowUpsLeft}
      describedBy={describedBy}
    />
  );

  const { visible: visibleWidgets } = resolveWidgets(user);
  const dailyGoalHidden = !visibleWidgets.includes("daily_goal");

  // The header sits straight on the sky: its text uses only the on-sky roles
  // (fg, link-sky), which the contrast gate checks over every sky (Ruling 16).
  const top = (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-3 sm:mb-6">
      <div className="min-w-0 flex-[1_1_18rem]">
        <p lang="fr" className="m-0 mb-1.5 text-small font-medium text-fg">{fullDate(session.date)}</p>
        <TodayGreeting ref={titleRef} started={started} line={line} />
        {summaryLine ? (
          <p className="m-0 mt-1 max-w-[52ch] text-small text-fg">{summaryLine}</p>
        ) : null}
        {/* The review line hugs the line while the widget board is not
            there to carry it (home loading, failed or without a daily
            goal) or the learner has hidden the Daily Goal widget; once the
            widget shows, it leaves the header, so the two never show together. The block collapses when
            neither it nor the TCF report link has anything to say. */}
        <div className="mt-1 flex flex-col empty:hidden">
          {(showHeaderReview(home) || dailyGoalHidden) && <ReviewLine />}
          {isTcfLearner(user) && (
            <Link to="/report" className={SKY_LINK}>
              {t("today.tcfReport")}
            </Link>
          )}
        </div>
      </div>
      <div className="flex flex-col items-start gap-0.5 sm:items-end sm:pt-7">
        {weatherLine && (
          <p className="m-0 max-w-[24ch] text-body text-fg sm:text-right">{weatherLine}</p>
        )}
        <button
          type="button"
          onClick={() => setCustomizeOpen(true)}
          className={cx(SKY_LINK, "cursor-pointer border-0 bg-transparent p-0 text-small")}
        >
          {t("today.customize.button")}
        </button>
      </div>
    </header>
  );

  const planProps = { article, weather, answered, total, practice, done: finished };
  const plan = <PlanPanel {...planProps} />;

  // A first visit asks for the learner's interests in a slim strip at the
  // top of the session.
  const parts = (
    <>
      <MobilePlanBar {...planProps} />

      {session.interests_set === false && (
        <InterestsCard
          onDone={() => {
            titleRef.current?.focus();
            setSession((s) => ({ ...s, interests_set: true }));
          }}
        />
      )}

      {article && (
        <Section id="today-read" title={t("today.read")}>
          <p lang="fr" className="m-0 mb-3 text-[1.375rem] font-semibold leading-[1.25] text-fg">{article.title}</p>
          <Translated fr={article.article_fr} en={article.article_en} clamp />
          {article.key_vocabulary?.length > 0 && (
            <div className="mt-4">
              <WordList label={t("today.keyWords")} rows={vocabularyRows(article.key_vocabulary)} />
            </div>
          )}
          {topicPhrase && (
            <div className="mt-2">
              <FeedbackToggle
                on={Boolean(fb.less_topic)}
                offLabel={t("today.lessTopic")}
                onLabel={t("today.lessTopicDone", { topic: topicPhrase })}
                lang={i18n.language?.startsWith("fr") ? "fr" : undefined}
                onToggle={(value) => feedback("less_topic", { value })}
              />
            </div>
          )}
          {followUp(null, false, "today-read")}
        </Section>
      )}

      {weather && (
        <Section id="today-weather" title={t("today.weather")}>
          <Translated fr={weather.text_fr} en={weather.text_en} />
          {weather.words?.length > 0 && (
            <div className="mt-4">
              <WordList label={t("today.weatherWords")} rows={weather.words} />
            </div>
          )}
          {!article && followUp(null, false, "today-weather")}
        </Section>
      )}

      {items.length > 0 && (
        <Section id="today-practice" title={t("today.practice")} note={`${answered}/${total}`}>
          <PracticeList
            items={items}
            answeredHere={answeredHere}
            renderQuestion={(item, i, hidden) => (
              <SessionQuestion
                key={item.id}
                item={item}
                hidden={hidden}
                justAnswered={answeredHere.has(item.id)}
                className="motion-rise"
                style={{ "--motion-delay": `${i * QUESTION_STAGGER}ms` }}
                onAnswer={answer}
                notUseful={(fb.not_useful || []).includes(item.id)}
                onNotUseful={(it, value) => feedback("not_useful", { item_id: it.id, value })}
                after={(promptId) => followUp(item.id, Boolean(item.answer), promptId)}
              />
            )}
          />
          {/* Always mounted, so the score is announced when it is filled;
              written in only when the last answer arrives on this visit. */}
          <p
            role="status"
            className={cx("m-0 mt-4 w-fit max-w-full font-editorial text-[20px] text-pen", done && answeredHere.size > 0 && "motion-pen")}
          >
            {done ? scoreLine(t, { answered, total, score, helped }) : null}
          </p>
          {done && (
            <SessionRating value={fb.rating ?? null} onRate={(value) => feedback("rating", { value })} />
          )}
        </Section>
      )}

      {/* The examples practise the same targets, so they wait until every
          question is answered: nothing on the page gives an answer away. */}
      {done && examples?.length > 0 && (
        <Section id="today-examples" title={t("today.examples")}>
          <Expandable maxHeight={LIST_HEIGHT}>
            <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
              {examples.map((ex, i) => (
                <li key={i}>
                  <Example text={ex.fr} translation={ex.en} lang="fr" />
                </li>
              ))}
            </ul>
          </Expandable>
        </Section>
      )}

      {practice.map((item) => {
        const Item = PRACTICE_KINDS[item.kind];
        return (
          <Section
            key={item.id}
            id={`today-${item.kind}-${item.id}`}
            title={t(`today.${item.kind}.title`)}
            note={t(`today.${item.kind}.time`)}
          >
            <Item sessionId={session.id} item={item} onAnswer={practiceAnswered} />
          </Section>
        );
      })}

      {steps?.length > 0 && <HowMade key={session.id} steps={steps} sessionId={session.id} />}
    </>
  );

  return page(top, plan, parts);
}
