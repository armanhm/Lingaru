import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useWidth } from "../../../hooks/useWidth";
import { packRows } from "../../../lib/boardRows";
import { targetBand } from "../../../lib/tcf";
import { Button, Skeleton } from "../../ui";
import { DailyPickWidget } from "../widgets/DailyPickWidget";
import { QuickAskWidget } from "../widgets/QuickAskWidget";
import { Card } from "./Card";
import { Compass } from "./Compass";
import { Days } from "./Days";
import { FlashcardsCard } from "./FlashcardsCard";
import { Path } from "./Path";
import { SessionCard } from "./SessionCard";
import { TcfCard } from "./TcfCard";

/*
 * The cards of the first page, in the learner's order (`ids`), with the
 * session's right after the path (or first). They share their rows by weight
 * (lib/boardRows.js), so any choice of cards fills the page.
 *
 * `home` is GET /core/home/'s answer: null while it loads, or when it
 * `homeFailed`. A part of it that failed on its own (`home.failed`) says so
 * with Retry, and is never shown as a first day; the path is left out then.
 * `session`, `sessionFailed` and `onSessionRetry` are the session card's.
 */
const GAP = "1rem";

// The goal before there is a path: the learner's own settings.
function goalOf(user, today) {
  const date = user?.tcf_exam_date || null;
  return {
    level: targetBand(user?.tcf_target_nclc) ?? user?.target_level ?? "B2",
    nclc: user?.tcf_target_nclc ?? null,
    date,
    date_passed: Boolean(date && date < today),
    reached: false,
  };
}

export function Board({ ids, user, home, homeFailed, onHomeRetry, today, opening, session, sessionFailed, onSessionRetry }) {
  const { t } = useTranslation();
  const box = useRef(null);
  const width = useWidth(box, 1104);
  const goal = home?.path?.goal ?? goalOf(user, today);
  const broken = (part) => homeFailed || home?.failed?.includes(part);
  const pick = home?.daily_pick?.headword ? home.daily_pick : null;
  // The word is chosen with the session, so it may still be on its way.
  const pickComing = !homeFailed && !sessionFailed && (!home || !session);

  const waiting = <Skeleton className="h-full min-h-40 w-full rounded-panel" />;
  const missing = (part) => <Missing title={t(`today.dash.${part}.title`)} card={part} onRetry={onHomeRetry} />;
  const cards = {
    // While it loads, the room it will take.
    path: () =>
      broken("path") ? null : home ? (
        <Path path={home.path} goal={goal} today={home.date ?? today} opening={opening} />
      ) : (
        <div className="h-[12rem] sm:h-[16rem]" />
      ),
    session: () => (
      <SessionCard session={session} failed={sessionFailed} onRetry={onSessionRetry} home={home} opening={opening} />
    ),
    compass: () => (broken("compass") ? missing("compass") : home ? home.compass && <Compass skills={home.compass} opening={opening} /> : waiting),
    days: () => (broken("days") ? missing("days") : home ? <Days days={home.days} today={home.date ?? today} /> : waiting),
    word_of_day: () =>
      // By word too: on a page open past 03:00 the next day's word starts afresh.
      pick ? <DailyPickWidget key={pick.point_key ?? pick.headword} pick={pick} /> : pickComing ? waiting : null,
    tcf: () =>
      home ? (
        <TcfCard readiness={home.readiness} date={goal.date} passed={goal.date_passed} today={home.date ?? today} />
      ) : homeFailed ? null : waiting,
    flashcards: () =>
      home?.rhythm ? <FlashcardsCard due={home.rhythm.srs_due} review={home.rhythm.core_review} /> : home || homeFailed ? null : waiting,
    quick_ask: () => (home ? <QuickAskWidget quickAsk={home.quick_ask} /> : null),
  };

  const at = ids[0] === "path" ? 1 : 0;
  const shown = [...ids.slice(0, at), "session", ...ids.slice(at)]
    .map((id) => [id, cards[id]()])
    .filter(([, card]) => card);
  const content = Object.fromEntries(shown);
  const rows = packRows(shown.map(([id]) => id), width);

  return (
    <section ref={box} aria-label={t("today.dash.label")} className="flex min-w-0 flex-wrap" style={{ gap: GAP }}>
      {rows.flatMap((row) => {
        const total = row.reduce((sum, card) => sum + card.weight, 0);
        return row.map(({ id, weight }) => (
          <div
            key={id}
            data-slot={id}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)]"
            // One pixel short, so rounding never sends the last card of a row down.
            style={{ flex: `1 0 calc((100% - ${row.length - 1} * ${GAP}) * ${(weight / total).toFixed(4)} - 1px)`, maxWidth: "100%" }}
          >
            {content[id]}
          </div>
        ));
      })}
    </section>
  );
}

function Missing({ title, card, onRetry }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Card labelledBy={titleId} card={card}>
      <h2 id={titleId} className="m-0 text-h4 text-fg">{title}</h2>
      <p className="m-0 mb-4 mt-1 text-body text-fg-2">{t("today.dash.missing")}</p>
      <div>
        <Button variant="secondary" onClick={onRetry}>{t("common.retry")}</Button>
      </div>
    </Card>
  );
}

export default Board;
