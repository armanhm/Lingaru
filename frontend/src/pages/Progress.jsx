import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getStats, getBadges, getLeaderboard, getXPHistory, getTrendReport } from "../api/gamification";
import { getKnownWords, getOpenMistakeCount } from "../api/progress";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { GLASS_FOCUS, MarginNote, Mark, RuledList, ShortOnPhone, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader, StatCard } from "../components/patterns/library";
import { YouPanel } from "../components/you/YouPanel";
import { YOU_PANEL } from "../components/you/styles";
import { badgeKey, markWord } from "../lib/marks";
import { marginDate } from "../lib/frenchDate";
import { activityLabel } from "../lib/activityLabel";
import KnownWords from "../components/progress/KnownWords";
import HybridHeader from "../components/progress/HybridHeader";
import RecentActivity from "../components/progress/RecentActivity";
import ExamCountdown from "../components/progress/ExamCountdown";

/*
 * Progress: a library page on the sky (the Library pattern), top to bottom:
 * the header, the overview, the three numbers as stat cards of one height,
 * then how well the learner knows their words, the marks, the ranking and the
 * recent XP, each a glass panel with its note beside its heading, and the
 * mistake journal line.
 *
 * Real data only: the label from /gamification/stats/ (level from next_level,
 * not the stored `level`, which can lag behind total_xp) and the trend's
 * week; the marks from /gamification/badges/; the ranking from the
 * leaderboard (all time) plus the learner's own rank from the stats; the
 * history from /gamification/history/; the words from /progress/srs/words/;
 * the mistake count from the journal.
 */

const TOP_LEVEL = 5;
const RANKING_ROWS = 5;
const HISTORY_ROWS = 5;
const PENCIL_MARKS = 3;
const MARKS_ID = "progress-marks";

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// What the dashboard used to show: the mode, streak and XP, the exam countdown (only with an exam date) and the week's activity.
function Overview({ user, stats, trend }) {
  return (
    <div className={YOU_PANEL}>
      <HybridHeader user={user} stats={stats} />
      <div className="mt-6 flex min-w-0 flex-col gap-6">
        <ExamCountdown examDate={user?.tcf_exam_date} />
        <RecentActivity trend={trend} />
      </div>
    </div>
  );
}

const COLUMNS = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3" };

function ProgressLabel({ t, stats, week, nf }) {
  // Only an explicit null is the top level; a missing field (an unexpected
  // response) names no level rather than the wrong one.
  const top = stats.next_level === null;
  const known = top || Number.isInteger(stats.next_level);
  const cards = [];
  if (known) {
    const current = top ? TOP_LEVEL : stats.next_level - 1;
    cards.push({
      key: "level",
      label: t("progress.label.level"),
      value: t(`gamification.levels.${current}`),
      detail:
        top || !Number.isInteger(stats.xp_to_next_level)
          ? undefined
          : t("progress.label.xpToNext", {
              xp: nf.format(stats.xp_to_next_level),
              level: t(`gamification.levels.${stats.next_level}`),
            }),
    });
  }
  cards.push(
    {
      key: "experience",
      label: t("progress.label.experience"),
      value: t("progress.label.xp", { xp: nf.format(stats.total_xp) }),
      detail: week == null ? undefined : t("progress.label.thisWeek", { xp: nf.format(week) }),
    },
  );
  // A streak of 0 is never shown: the longest run stands in its place, if there is one.
  if (stats.current_streak > 0) {
    cards.push({
      key: "streak",
      label: t("progress.label.streak"),
      value: nf.format(stats.current_streak),
      detail: t("progress.label.longest", { days: nf.format(stats.longest_streak) }),
    });
  } else if (stats.longest_streak > 0) {
    cards.push({
      key: "streak",
      label: t("progress.label.longestRun"),
      value: t("progress.label.days", { count: stats.longest_streak }),
    });
  }
  // Cards side by side share one height (sm:auto-rows-fr), whatever their
  // text; a phone's single column keeps each card's own height.
  return (
    <div
      data-testid="progress-label"
      className={cx("grid gap-3 sm:auto-rows-fr", COLUMNS[cards.length])}
    >
      {cards.map((c) => (
        <StatCard key={c.key} label={c.label} value={c.value} detail={c.detail} />
      ))}
    </div>
  );
}

function Marks({ t, badges, nf, lang, spell }) {
  const [expanded, setExpanded] = useState(false);
  // The message of a new badge leads here (BadgeMoment.jsx). The marks come
  // after the page, so the browser cannot find them by itself.
  const { hash, key } = useLocation();
  useEffect(() => {
    if (hash === `#${MARKS_ID}`) document.getElementById(MARKS_ID)?.scrollIntoView();
  }, [hash, key]);
  const earned = [...badges.earned].sort((a, b) => new Date(b.earned_at) - new Date(a.earned_at));
  const ratio = (b) => (b.criteria_value > 0 ? (b.current_value ?? 0) / b.criteria_value : 0);
  const todo = [...badges.available].sort((a, b) => ratio(b) - ratio(a));
  const total = earned.length + todo.length;
  const hidden = Math.max(todo.length - PENCIL_MARKS, 0);
  const shownTodo = expanded ? todo : todo.slice(0, PENCIL_MARKS);
  const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" });
  const name = (b) => t(`gamification.badges.${badgeKey(b)}`, { defaultValue: b.name });
  const counts = { earned: nf.format(earned.length), total: nf.format(total) };
  // Phones show only the date; assistive technology still hears "Earned".
  const earnedDetail = (b) => {
    const date = day.format(new Date(b.earned_at));
    const text = t("progress.marks.earned", { date });
    return (
      <ShortOnPhone
        full={text}
        short={
          <>
            <span aria-hidden="true">{date}</span>
            <span className="sr-only">{text}</span>
          </>
        }
      />
    );
  };

  return (
    <YouPanel
      title={t("progress.marks.title")}
      titleId={MARKS_ID}
      note={
        <MarginNote
          full={t("progress.marks.note", counts)}
          short={t("progress.marks.noteShort", counts)}
          srText={t("progress.marks.noteSr", counts)}
        />
      }
    >
      {/* Columns follow the room the panel gives (a container query): two at
          320 px, three on a phone, five on a desktop. */}
      <div className="@container">
        <ul
          role="list"
          aria-label={t("progress.marks.listLabel")}
          className="m-0 grid list-none grid-cols-2 gap-x-2 p-0 @min-[17rem]:grid-cols-3 @min-[34rem]:grid-cols-4 @min-[44rem]:grid-cols-5"
        >
          {earned.map((b) => (
            <li key={`e-${b.id}`} className="min-w-0">
              <Mark
                earned
                word={markWord(b)}
                name={name(b)}
                detail={earnedDetail(b)}
              />
            </li>
          ))}
          {shownTodo.map((b) => (
            <li key={`a-${b.id}`} className="min-w-0">
              <Mark
                earned={false}
                word={markWord(b)}
                name={name(b)}
                detail={t(
                  [`gamification.badgeProgress.${b.criteria_type}`, "gamification.badgeProgress.other"],
                  {
                    count: b.criteria_value,
                    current: nf.format(b.current_value ?? 0),
                    total: nf.format(b.criteria_value),
                  },
                )}
              />
            </li>
          ))}
        </ul>
      </div>
      {hidden > 0 && (
        <p className="m-0 mt-2 text-fg-2">
          {!expanded && <>{capitalize(t("progress.marks.more", { count: hidden, n: spell(hidden) }))} </>}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className={cx(
              "min-h-11 cursor-pointer rounded-sm text-accent-strong underline decoration-[1.5px] underline-offset-[5px]",
              GLASS_FOCUS,
            )}
          >
            {expanded ? t("progress.marks.showFewer") : t("progress.marks.seeAll", { n: spell(total) })}
          </button>
        </p>
      )}
    </YouPanel>
  );
}

function Ranking({ t, board, stats, username, nf }) {
  const rankNote = (rank) => (
    <>
      <span aria-hidden="true">{nf.format(rank)}</span>
      <span className="sr-only">{t("progress.ranking.rankSr", { rank: nf.format(rank) })}</span>
    </>
  );
  const row = (rank, name, xp, isSelf) => ({
    key: `${rank}-${name}`,
    rank: rankNote(rank),
    name,
    value: t("progress.ranking.xp", { xp: nf.format(xp) }),
    isSelf,
  });
  // Competition rank, as the stats compute it: one more than the number of
  // learners with more XP, so tied learners share a rank ("1, 2, 2, 4") and
  // the learner's own row (stats.rank) follows the same rule.
  const rankOf = (e) => board.findIndex((o) => o.total_xp === e.total_xp) + 1;
  const rows = board
    .slice(0, RANKING_ROWS)
    .map((e) => row(rankOf(e), e.username, e.total_xp, e.username === username));
  if (username && !rows.some((r) => r.isSelf)) {
    rows.push(row(stats.rank, username, stats.total_xp, true));
  }
  return (
    <YouPanel
      title={t("progress.ranking.title")}
      titleId="progress-ranking"
      note={<MarginNote full={t("progress.ranking.note")} />}
    >
      <RuledList rows={rows} label={t("progress.ranking.listLabel")} selfLabel={t("progress.ranking.you")} />
    </YouPanel>
  );
}

function History({ t, history, nf }) {
  const activities = t("gamification.activities", { returnObjects: true });
  return (
    <YouPanel title={t("progress.history.title")} titleId="progress-history">
      {history.length === 0 ? (
        <p className="m-0 text-fg-2">{t("progress.history.empty")}</p>
      ) : (
        <RuledList
          label={t("progress.history.listLabel")}
          rows={history.map((h) => ({
            key: h.id,
            rank: (
              <MarginNote
                lang="fr"
                full={marginDate(h.created_at)}
                short={marginDate(h.created_at, { short: true })}
              />
            ),
            name: activityLabel(h.activity_type, activities, h.description),
            value: t("progress.history.xp", { xp: nf.format(h.xp_amount) }),
          }))}
        />
      )}
    </YouPanel>
  );
}

function MistakesLine({ t, count, spell }) {
  return (
    <p className={cx(YOU_PANEL, "m-0 flex min-w-0 items-baseline gap-x-3")}>
      <MarginNote lang="fr" full="à revoir" />
      <Link
        to="/progress/mistakes"
        className={cx(
          "inline-flex min-h-11 min-w-0 items-center rounded-sm text-fg underline decoration-pen decoration-[1.5px] underline-offset-[5px]",
          GLASS_FOCUS,
        )}
      >
        {capitalize(t("progress.mistakes.waiting", { count, n: spell(count) }))}
      </Link>
    </p>
  );
}

export default function Progress() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const username = user?.username ?? "";
  const [primary, setPrimary] = useState({ status: "loading" });
  // undefined while pending, null when it failed or took too long; the same for the words.
  const [trend, setTrend] = useState(undefined);
  const week = trend?.week?.total_xp ?? null;
  const [mistakes, setMistakes] = useState(0);
  // undefined while pending, null when it failed, else the entries.
  const [history, setHistory] = useState(undefined);
  const [words, setWords] = useState(undefined);
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [today] = useState(() => new Date());

  useEffect(() => {
    let live = true;
    Promise.all([getStats(), getBadges(), getLeaderboard()])
      .then(([s, b, l]) => {
        if (live) setPrimary({ status: "ready", stats: s.data, badges: b.data, board: l.data.results || [] });
      })
      .catch(() => {
        if (live) setPrimary({ status: "error" });
      });
    // Secondary: each fails quietly and its line is simply absent, but Recent activity,
    // which always has its place, says that it could not be loaded. The two with a time
    // limit go first, as the browser sends only a few requests at once.
    getKnownWords()
      .then((r) => live && setWords(r.data ?? null))
      .catch(() => live && setWords(null));
    getTrendReport()
      .then((r) => live && setTrend(r.data ?? null))
      .catch(() => live && setTrend(null));
    getOpenMistakeCount()
      .then((n) => live && setMistakes(n || 0))
      .catch(() => {});
    getXPHistory()
      .then((r) => live && setHistory((r.data.results || []).slice(0, HISTORY_ROWS)))
      .catch(() => live && setHistory(null));
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry, focus goes to the title (success) or the message (failure),
  // not to the document body.
  const markRetry = useRetryFocus({
    failed: primary.status === "error",
    ready: primary.status === "ready",
    titleRef,
    messageRef,
  });

  const retry = useCallback(() => {
    markRetry();
    setPrimary({ status: "loading" });
    setTrend(undefined);
    setWords(undefined);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const lang = i18n.language;
  const nf = new Intl.NumberFormat(lang);
  const spell = (n) => (n >= 0 && n <= 20 ? t(`progress.numbers.${n}`) : nf.format(n));

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.you")}
        title={t("progress.pageTitle")}
        titleRef={titleRef}
        line={
          username ? (
            <span className="flex min-w-0 items-baseline gap-3">
              <span className="min-w-0 truncate">{t("progress.notebook", { name: username })}</span>
              <span lang="fr" className="shrink-0">
                {marginDate(today)}
              </span>
            </span>
          ) : (
            ""
          )
        }
      />
      {primary.status === "loading" && <PageState kind="loading" message={t("progress.loading")} />}
      {primary.status === "error" && (
        <PageState kind="error" message={t("progress.error")} onRetry={retry} messageRef={messageRef} />
      )}
      {primary.status === "ready" && (
        <div className="space-y-6">
          <Overview user={user} stats={primary.stats} trend={trend} />
          <ProgressLabel t={t} stats={primary.stats} week={week} nf={nf} />
          {/* Only once the trend report and the words have settled: the first grows the
              overview above, the second is a panel or none, and nothing from here on
              ever moves. Both requests have a time limit, so this waits a few seconds
              at most, with a quiet line in its place. */}
          {trend === undefined || words === undefined ? (
            <PageState kind="loading" />
          ) : (
            <>
              {words?.total > 0 && (
                <KnownWords words={words} learnsEnglish={user?.target_language === "en"} nf={nf} />
              )}
              <Marks t={t} badges={primary.badges} nf={nf} lang={lang} spell={spell} />
              <Ranking t={t} board={primary.board} stats={primary.stats} username={username} nf={nf} />
              {history && <History t={t} history={history} nf={nf} />}
              {/* Only once the history has settled, so the line never moves. */}
              {history !== undefined && mistakes > 0 && <MistakesLine t={t} count={mistakes} spell={spell} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}
