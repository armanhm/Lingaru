import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTodaySession } from "../hooks/useTodaySession";
import { getHome } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import { SKY_LINK } from "../hooks/useStartReview";
import { Board } from "../components/today/dashboard/Board";
import { HomePanels } from "../components/today/HomePanels";
import { TodayGreeting } from "../components/today/TodayGreeting";
import { CustomizeDrawer } from "../components/today/widgets/CustomizeDrawer";
import { resolveCards } from "../lib/dashboardCards";
import { dashboardLine } from "../lib/dashboardLine";
import { fullDate } from "../lib/frenchDate";
import { playOnce } from "../lib/playOnce";
import { sessionDay } from "../lib/sessionDay";
import { sessionProgress } from "../lib/todaySummary";
import { cx } from "../components/ui";

/*
 * Today, the first page, on the sky. For a French learner: a greeting that
 * follows the day with the one most useful fact, then the board: the path
 * across the sky, today's session (its own page, TodaySession), the compass,
 * the days and the small cards the learner keeps. This page only reads the
 * session: it never counts as opening it. A learner of
 * English, who has no session yet, gets the greeting and the home panels
 * (streak, flashcards due, word of the day) in a grid.
 */

// The page column on the sky.
const PAGE = "mx-auto w-full max-w-6xl px-4 pt-6 pb-6 sm:px-6 sm:pt-10";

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

/*
 * The board's data, GET /core/home/. It is asked for at once, beside the
 * session, so neither waits for the other; it never builds a session itself.
 * It is read again with each later reading of the session, and with the first
 * one when the answer came before the session of the day was made (no word of
 * the day yet). A quiet reading that fails keeps what is on screen.
 *
 * `opening` is true for the first board of the day, which draws itself once.
 * `settled` counts the readings that ended, well or not.
 */
function useHome(session) {
  const [board, setBoard] = useState({ home: null, failed: false, opening: false, settled: 0 });
  const [attempt, setAttempt] = useState(0);
  const reading = useRef(null);
  const seen = useRef(null);
  const first = useRef(null); // whether the first board was the first of its day

  const read = useCallback(() => {
    const mine = getHome().then(
      ({ data }) => {
        if (reading.current !== mine) return null;
        first.current ??= playOnce("dashboard", data.date);
        setBoard((b) => ({ home: data, failed: false, opening: first.current, settled: b.settled + 1 }));
        return data;
      },
      () => {
        if (reading.current === mine) setBoard((b) => ({ ...b, failed: !b.home, settled: b.settled + 1 }));
        return null;
      },
    );
    reading.current = mine;
  }, []);

  useEffect(() => {
    read();
    return () => {
      reading.current = null;
    };
  }, [read, attempt]);

  useEffect(() => {
    if (!session || seen.current === session) return;
    const first = seen.current === null;
    seen.current = session;
    if (!first) {
      read();
      return;
    }
    const before = reading.current;
    before?.then((data) => {
      if (reading.current === before && !data?.daily_pick) read();
    });
  }, [session, read]);

  const retry = useCallback(() => {
    setBoard((b) => ({ ...b, failed: false }));
    setAttempt((n) => n + 1);
  }, []);
  return { ...board, retry };
}

function FrenchToday() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { session, failed, retry } = useTodaySession();
  const { home, failed: homeFailed, opening, settled, retry: retryHome } = useHome(session);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const titleRef = useRef(null);
  const [openedOn] = useState(() => sessionDay(Date.now(), user?.timezone));

  const { visible: ids } = resolveCards(user);
  const today = session?.date ?? home?.date ?? openedOn;
  const progress = session ? sessionProgress(session) : null;
  const line = homeFailed ? t("today.dash.line.day") : dashboardLine(t, home, { finished: progress?.finished });

  // The header sits straight on the sky: its text uses only the on-sky roles
  // (fg, link-sky), which the contrast gate checks over every sky (Ruling 16).
  return (
    <div className={PAGE}>
      <header className={ids[0] === "path" && !home?.failed?.includes("path") && !homeFailed ? "mb-2" : "mb-7"}>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6">
          <p lang="fr" className="m-0 text-small font-medium text-fg">{fullDate(today)}</p>
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className={cx(SKY_LINK, "shrink-0 cursor-pointer border-0 bg-transparent p-0 text-small")}
          >
            {t("today.customize.button")}
          </button>
        </div>
        {/* The line's room, two lines on a phone, is kept while it loads, so
            nothing below moves. */}
        <TodayGreeting ref={titleRef} started={progress?.started} line={line || "\u00a0"} lineClass="min-h-[2lh] sm:min-h-[1lh]" />
      </header>
      <Board
        ids={ids}
        user={user}
        home={home}
        homeFailed={homeFailed}
        homeSettled={settled}
        onHomeRetry={retryHome}
        titleRef={titleRef}
        today={today}
        opening={opening}
        session={session}
        sessionFailed={failed}
        onSessionRetry={retry}
      />
      <CustomizeDrawer open={customizeOpen} onOpenChange={setCustomizeOpen} user={user} />
    </div>
  );
}
