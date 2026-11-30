import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getStats, getBadges, getLeaderboard, getXPHistory, getTrendReport } from "../api/gamification";
import { getOpenMistakeCount } from "../api/progress";
import { useAuth } from "../contexts/AuthContext";
import { Sheet, SheetLine, SheetBlock, Label, Mark, RuledList, Button, ShortOnPhone } from "../components/ui";
import { badgeKey, markWord } from "../lib/marks";
import { marginDate } from "../lib/frenchDate";
import { activityLabel } from "../lib/activityLabel";

/*
 * Progress: one ruled sheet, top to bottom (spec 5.10). Every block is a whole
 * number of 32 px lines; spacing between sections is one empty line.
 *
 * Real data only: the label from /gamification/stats/ (level from next_level,
 * not the stored `level`, which can lag behind total_xp) and the trend's
 * week; the marks from /gamification/badges/; the ranking from the
 * leaderboard (all time) plus the learner's own rank from the stats; the
 * history from /gamification/history/; the mistake count from the journal.
 */

const TOP_LEVEL = 5;
const RANKING_ROWS = 5;
const HISTORY_ROWS = 5;
const PENCIL_MARKS = 3;

const FOCUS = "rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// One empty line of the sheet. `desktopOnly` follows the first look, where
// the phone page is a little tighter at the top.
function Gap({ desktopOnly = false }) {
  return <div aria-hidden="true" className={desktopOnly ? "hidden h-8 md:block" : "h-8"} />;
}

// A margin note with a phone form and a desktop form; only the visible one
// is read.
function Note({ full, short, lang }) {
  return (
    <span lang={lang}>
      <ShortOnPhone full={full} short={short} />
    </span>
  );
}

function SectionTitle({ children }) {
  return <h2 className="m-0 truncate font-editorial text-[25px] font-normal leading-8 text-fg">{children}</h2>;
}

function Header({ t, username, today, h1Ref }) {
  return (
    <>
      <Gap desktopOnly />
      <SheetLine
        note={<Note lang="fr" full={marginDate(today)} short={marginDate(today, { short: true })} />}
      >
        <p className="m-0 truncate text-fg-2">{username ? t("progress.notebook", { name: username }) : " "}</p>
      </SheetLine>
      <SheetLine lines={2}>
        <h1
          ref={h1Ref}
          tabIndex={-1}
          className="m-0 truncate font-editorial focus:outline-hidden text-[34px] font-normal leading-[64px] text-accent-strong md:text-[40px]"
        >
          {t("progress.pageTitle")}
        </h1>
      </SheetLine>
      <Gap desktopOnly />
    </>
  );
}

function Loading() {
  return (
    <div data-testid="progress-loading" aria-busy="true">
      <SheetBlock lines={3}>
        <div aria-hidden="true" className="h-24 rounded-[4px] border-[1.5px] border-line bg-card" />
      </SheetBlock>
      <Gap />
      <SheetBlock lines={5}>
        <div aria-hidden="true" className="mt-2 h-4 w-32 rounded-sm bg-line-soft" />
      </SheetBlock>
    </div>
  );
}

function Failed({ t, onRetry, messageRef }) {
  return (
    <>
      <SheetLine>
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 text-fg focus:outline-hidden">
          {t("progress.error")}
        </p>
      </SheetLine>
      <SheetBlock lines={2} className="pt-2.5">
        <Button variant="secondary" onClick={onRetry}>{t("common.retry")}</Button>
      </SheetBlock>
    </>
  );
}

function ProgressLabel({ t, stats, week, nf }) {
  // Only an explicit null is the top level; a missing field (an unexpected
  // response) names no level rather than the wrong one.
  const top = stats.next_level === null;
  const known = top || Number.isInteger(stats.next_level);
  const items = [];
  if (known) {
    const current = top ? TOP_LEVEL : stats.next_level - 1;
    items.push({
      caption: t("progress.label.level"),
      value: t(`gamification.levels.${current}`),
      detail:
        top || !Number.isInteger(stats.xp_to_next_level)
          ? undefined
          : t("progress.label.xpToNext", {
              xp: nf.format(stats.xp_to_next_level),
              level: t(`gamification.levels.${stats.next_level}`),
            }),
      fit: true,
    });
  }
  items.push(
    {
      caption: t("progress.label.experience"),
      shortCaption: t("progress.label.experienceShort"),
      value: t("progress.label.xp", { xp: nf.format(stats.total_xp) }),
      shortValue: nf.format(stats.total_xp),
      detail: week == null ? undefined : t("progress.label.thisWeek", { xp: nf.format(week) }),
    },
    {
      caption: t("progress.label.streak"),
      shortCaption: t("progress.label.streakShort"),
      value: nf.format(stats.current_streak),
      shortValue: t("progress.label.days", { count: stats.current_streak, days: nf.format(stats.current_streak) }),
      detail: t("progress.label.longest", { days: nf.format(stats.longest_streak) }),
    },
  );
  return (
    <SheetBlock lines={3}>
      <div data-testid="progress-label">
        <Label items={items} />
      </div>
    </SheetBlock>
  );
}

function Marks({ t, badges, nf, lang, spell }) {
  const [expanded, setExpanded] = useState(false);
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
    <section aria-labelledby="progress-marks">
      <SheetLine
        note={
          <>
            <span aria-hidden="true">
              <Note full={t("progress.marks.note", counts)} short={t("progress.marks.noteShort", counts)} />
            </span>
            <span className="sr-only">{t("progress.marks.noteSr", counts)}</span>
          </>
        }
      >
        <SectionTitle>
          <span id="progress-marks">{t("progress.marks.title")}</span>
        </SectionTitle>
      </SheetLine>
      {/* Columns follow the room the sheet gives (a container query): two at
          320 px, three on a phone, five on a desktop. */}
      <SheetBlock className="@container">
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
      </SheetBlock>
      {hidden > 0 && (
        <SheetLine>
          <p className="m-0 text-fg-2">
            {!expanded && <>{capitalize(t("progress.marks.more", { count: hidden, n: spell(hidden) }))} </>}
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className={`sheet-hit cursor-pointer text-accent-strong underline decoration-[1.5px] underline-offset-[5px] ${FOCUS}`}
            >
              {expanded ? t("progress.marks.showFewer") : t("progress.marks.seeAll", { n: spell(total) })}
            </button>
          </p>
        </SheetLine>
      )}
    </section>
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
    <section aria-labelledby="progress-ranking">
      <SheetLine note={t("progress.ranking.note")}>
        <SectionTitle>
          <span id="progress-ranking">{t("progress.ranking.title")}</span>
        </SectionTitle>
      </SheetLine>
      <RuledList rows={rows} label={t("progress.ranking.listLabel")} selfLabel={t("progress.ranking.you")} />
    </section>
  );
}

function History({ t, history, nf }) {
  const activities = t("gamification.activities", { returnObjects: true });
  return (
    <section aria-labelledby="progress-history">
      <SheetLine>
        <SectionTitle>
          <span id="progress-history">{t("progress.history.title")}</span>
        </SectionTitle>
      </SheetLine>
      {history.length === 0 ? (
        <SheetLine>
          <p className="m-0 text-fg-2">{t("progress.history.empty")}</p>
        </SheetLine>
      ) : (
        <RuledList
          label={t("progress.history.listLabel")}
          rows={history.map((h) => ({
            key: h.id,
            rank: (
              <Note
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
    </section>
  );
}

function MistakesLine({ t, count, spell }) {
  return (
    <SheetLine note={<span lang="fr">à revoir</span>}>
      <Link
        to="/progress/mistakes"
        className={`sheet-hit text-fg underline decoration-pen decoration-[1.5px] underline-offset-[5px] ${FOCUS}`}
      >
        {capitalize(t("progress.mistakes.waiting", { count, n: spell(count) }))}
      </Link>
    </SheetLine>
  );
}

export default function Progress() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const username = user?.username ?? "";
  const [primary, setPrimary] = useState({ status: "loading" });
  const [week, setWeek] = useState(null);
  const [mistakes, setMistakes] = useState(0);
  // undefined while pending, null when it failed, else the entries.
  const [history, setHistory] = useState(undefined);
  const [announce, setAnnounce] = useState(false);
  const h1Ref = useRef(null);
  const messageRef = useRef(null);
  const retrying = useRef(false);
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
    // Secondary: each fails quietly and its line is simply absent.
    getTrendReport()
      .then((r) => live && setWeek(r.data?.week?.total_xp ?? null))
      .catch(() => {});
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

  // The live region is in the page before its text, so the loading message
  // is announced (politely, once per load) rather than missed at mount.
  useEffect(() => {
    const id = setTimeout(() => setAnnounce(true), 150);
    return () => clearTimeout(id);
  }, []);

  // After Retry, focus goes to the title (success) or the message (failure),
  // not to the document body.
  useEffect(() => {
    if (!retrying.current) return;
    if (primary.status === "ready") h1Ref.current?.focus();
    else if (primary.status === "error") messageRef.current?.focus();
    else return;
    retrying.current = false;
  }, [primary.status]);

  const retry = () => {
    retrying.current = true;
    setPrimary({ status: "loading" });
    setAttempt((a) => a + 1);
  };

  const lang = i18n.language;
  const nf = new Intl.NumberFormat(lang);
  const spell = (n) => (n >= 0 && n <= 20 ? t(`progress.numbers.${n}`) : nf.format(n));

  return (
    <Sheet className="pb-8">
      <p role="status" aria-live="polite" className="sr-only">
        {primary.status === "loading" && announce ? t("progress.loading") : ""}
      </p>
      <Header t={t} username={username} today={today} h1Ref={h1Ref} />
      {primary.status === "loading" && <Loading />}
      {primary.status === "error" && <Failed t={t} onRetry={retry} messageRef={messageRef} />}
      {primary.status === "ready" && (
        <>
          <ProgressLabel t={t} stats={primary.stats} week={week} nf={nf} />
          <Gap />
          <Marks t={t} badges={primary.badges} nf={nf} lang={lang} spell={spell} />
          <Gap />
          <Ranking t={t} board={primary.board} stats={primary.stats} username={username} nf={nf} />
          {history && (
            <>
              <Gap />
              <History t={t} history={history} nf={nf} />
            </>
          )}
          {/* Only once the history has settled, so the line never moves. */}
          {history !== undefined && mistakes > 0 && (
            <>
              <Gap />
              <MistakesLine t={t} count={mistakes} spell={spell} />
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
