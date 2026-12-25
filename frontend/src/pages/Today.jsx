import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { useTodaySession } from "../hooks/useTodaySession";
import { getHome } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import ReviewLine from "../components/core/ReviewLine";
import { SKY_LINK } from "../hooks/useStartReview";
import { HomePanels } from "../components/today/HomePanels";
import { SessionCard } from "../components/today/SessionCard";
import { TodayGreeting } from "../components/today/TodayGreeting";
import { CustomizeDrawer } from "../components/today/widgets/CustomizeDrawer";
import { WidgetBoard } from "../components/today/widgets/WidgetBoard";
import { resolveWidgets } from "../components/today/widgets/widgetConfig";
import { isTcfLearner } from "../lib/tcf";
import { fullDate } from "../lib/frenchDate";
import { sessionLine, sessionProgress } from "../lib/todaySummary";
import { Button, Skeleton, cx } from "../components/ui";

/*
 * Today, the first page, on the sky. For a French learner: a greeting that
 * follows the day with one line on where the session stands, a card that leads
 * to today's session (its own page, TodaySession), and the widget board. This
 * page only reads the session: it never counts as opening it. A learner of
 * English, who has no session yet, gets the greeting and the home panels
 * (streak, flashcards due, word of the day) in a grid.
 */

// The page column on the sky, and one glass panel of it.
const PAGE = "mx-auto w-full max-w-6xl px-4 pt-6 pb-6 sm:px-6 sm:pt-10";
const PANEL = "glass min-w-0 rounded-panel p-5 sm:p-6";

// The parts of the session were on this page once (#today-practice, ...): an
// address kept from then leads to the same part on the session's own page.
const SESSION_PART = /^#today-/;

export default function Today() {
  const { user } = useAuth();
  const { hash } = useLocation();
  if ((user?.target_language || "fr") === "en") return <EnglishToday />;
  if (SESSION_PART.test(hash)) return <Navigate to={{ pathname: "/today/session", hash }} replace />;
  return <FrenchToday />;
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

// Whether the header carries the review line: only while the Daily Goal
// widget is not there to carry it (home still loading, failed, or without a
// daily goal), so the review never shows in both places. One rule, kept in
// one place.
function showHeaderReview(home) {
  return !home?.daily_goal;
}

function FrenchToday() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { session, failed, retry: load } = useTodaySession();
  const [home, setHome] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  // The widget board's data is asked for once the session has loaded, never
  // beside it: GET /core/home/ never builds a session, so on a first visit
  // the session is built once, by GET /core/today/. Asked again with each
  // reading of the session, so its minutes follow the answers. Until home
  // loads (or if it fails) the header keeps the review line.
  useEffect(() => {
    if (!session) return undefined;
    let live = true;
    getHome().then(
      (res) => {
        if (live) setHome(res.data);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [session]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: session !== null, titleRef, messageRef });
  const retry = () => {
    markRetry();
    load();
  };

  if (failed) {
    return (
      <div className={PAGE}>
        <div className={PANEL}>
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("today.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className={PAGE}>
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("today.loading")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-3 h-11 w-2/3 max-w-md rounded-lg" />
            <Skeleton className="mb-6 h-5 w-1/2 max-w-xs rounded-sm" />
            <Skeleton className="h-36 w-full rounded-panel" />
          </div>
        </div>
      </div>
    );
  }

  const progress = sessionProgress(session);
  const { visible: visibleWidgets } = resolveWidgets(user);
  const dailyGoalHidden = !visibleWidgets.includes("daily_goal");

  // The header sits straight on the sky: its text uses only the on-sky roles
  // (fg, link-sky), which the contrast gate checks over every sky (Ruling 16).
  return (
    <div className={PAGE}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-3 sm:mb-6">
        <div className="min-w-0 flex-[1_1_18rem]">
          <p lang="fr" className="m-0 mb-1.5 text-small font-medium text-fg">{fullDate(session.date)}</p>
          <TodayGreeting ref={titleRef} started={progress.started} line={sessionLine(t, progress)} />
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
        <button
          type="button"
          onClick={() => setCustomizeOpen(true)}
          className={cx(SKY_LINK, "cursor-pointer border-0 bg-transparent p-0 text-small sm:mt-7")}
        >
          {t("today.customize.button")}
        </button>
      </header>
      <div className="flex min-w-0 flex-col gap-5">
        <SessionCard session={session} />
        <WidgetBoard home={home} user={user} />
      </div>
      <CustomizeDrawer open={customizeOpen} onOpenChange={setCustomizeOpen} user={user} />
    </div>
  );
}
