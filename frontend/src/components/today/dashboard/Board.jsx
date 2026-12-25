import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../../../hooks/useRetryFocus";
import { useWidth } from "../../../hooks/useWidth";
import { packRows } from "../../../lib/boardRows";
import { targetBand } from "../../../lib/tcf";
import { hasFlashcards } from "../../../lib/todaySummary";
import { Button, Skeleton } from "../../ui";
import { DailyPickWidget } from "../widgets/DailyPickWidget";
import { QuickAskWidget } from "../widgets/QuickAskWidget";
import { Card } from "./Card";
import { Compass } from "./Compass";
import { Days } from "./Days";
import { FlashcardsCard } from "./FlashcardsCard";
import { Path, PathRoom } from "./Path";
import { SessionCard } from "./SessionCard";
import { TcfCard } from "./TcfCard";

/*
 * The cards of the first page, in the learner's order (`ids`), with the
 * session's right after the path (or first). They share their rows by weight
 * (lib/boardRows.js), so any choice of cards fills the page.
 *
 * `home` is GET /core/home/'s answer: null while it loads, or when it
 * `homeFailed`. Then one message at the top says so with Retry, and its cards
 * are left out. A part that failed on its own (`home.failed`) says so in its
 * card and is never shown as a first day; the path has no card, so the message
 * speaks for it. After a Retry that works, focus goes to `titleRef`, the page's
 * title; `homeSettled` changes with each answer of home, so a Retry that fails
 * again is said again. `session`, `sessionFailed` and `onSessionRetry` are the session card's.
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

export function Board({ ids, user, home, homeFailed, homeSettled, onHomeRetry, titleRef, today, opening, session, sessionFailed, onSessionRetry }) {
  const { t } = useTranslation();
  const box = useRef(null);
  const width = useWidth(box, 1104);
  const goal = home?.path?.goal ?? goalOf(user, today);
  const broken = (part) => home?.failed?.includes(part);
  const failure = homeFailed ? "home" : ids.includes("path") && broken("path") ? "path" : null;
  const messageRef = useRef(null);
  const markRetry = useRetryFocus({ failed: Boolean(failure), ready: Boolean(home) && !failure, titleRef, messageRef, settled: homeSettled });
  const part = (name) => ({ failed: Boolean(broken(name)), ready: Boolean(home) && !broken(name), settled: homeSettled, retry: onHomeRetry });
  const compass = usePartRetry(part("compass"));
  const daysPart = usePartRetry(part("days"));
  const pick = home?.daily_pick?.headword ? home.daily_pick : null;
  // The word is chosen with the session, so it may still be on its way.
  const pickComing = !homeFailed && !sessionFailed && (!home || !session);

  const waiting = <Skeleton className="h-full min-h-40 w-full rounded-panel" />;
  const missing = (name, { messageRef, onRetry }) => (
    <Missing title={t(`today.dash.${name}.title`)} card={name} messageRef={messageRef} onRetry={onRetry} />
  );
  const cards = {
    // While it loads, the room it will take.
    path: () =>
      broken("path") || homeFailed ? null : home ? (
        <Path path={home.path} goal={goal} today={home.date ?? today} opening={opening} />
      ) : (
        <PathRoom width={width} />
      ),
    session: () => (
      <SessionCard session={session} failed={sessionFailed} onRetry={onSessionRetry} home={home} homeFailed={homeFailed} opening={opening} />
    ),
    compass: () => (broken("compass") ? missing("compass", compass) : home ? home.compass && <Compass skills={home.compass} session={session} titleRef={compass.titleRef} opening={opening} /> : homeFailed ? null : waiting),
    days: () => (broken("days") ? missing("days", daysPart) : home ? <Days days={home.days} today={home.date ?? today} titleRef={daysPart.titleRef} /> : homeFailed ? null : waiting),
    word_of_day: () =>
      // By word too: on a page open past 03:00 the next day's word starts afresh.
      pick ? <DailyPickWidget key={pick.point_key ?? pick.headword} pick={pick} /> : pickComing ? waiting : null,
    tcf: () =>
      home ? (
        <TcfCard readiness={home.readiness} date={goal.date} passed={goal.date_passed} today={home.date ?? today} />
      ) : homeFailed ? null : waiting,
    flashcards: () =>
      hasFlashcards(home?.rhythm) ? <FlashcardsCard cards={home.rhythm.flashcards} review={home.rhythm.core_review} /> : home || homeFailed ? null : waiting,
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
      {failure && (
        <div data-failure={failure} className="glass flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-panel p-5">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 min-w-0 flex-1 basis-60 text-body text-fg focus:outline-hidden">
            {t(`today.dash.failed.${failure}`)}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              markRetry();
              onHomeRetry();
            }}
          >
            {t("common.retry")}
          </Button>
        </div>
      )}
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

// Retry in the card of one part keeps the focus in that card: on its title once
// the part is there, on the message when it failed again.
function usePartRetry({ failed, ready, settled, retry }) {
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const markRetry = useRetryFocus({ failed, ready, settled, titleRef, messageRef });
  const onRetry = () => {
    markRetry();
    retry();
  };
  return { titleRef, messageRef, onRetry };
}

function Missing({ title, card, messageRef, onRetry }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Card labelledBy={titleId} card={card}>
      <h2 id={titleId} className="m-0 text-h4 text-fg">{title}</h2>
      <p ref={messageRef} tabIndex={-1} className="m-0 mb-4 mt-1 text-body text-fg-2 focus:outline-hidden">{t("today.dash.missing")}</p>
      <div>
        <Button variant="secondary" onClick={onRetry}>{t("common.retry")}</Button>
      </div>
    </Card>
  );
}

export default Board;
