import { useEffect, useId, useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageState } from "../patterns";
import {
  ExerciseBar,
  ExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
  focusExerciseCard,
} from "../patterns/exercise";
import { FOCUS_SKIP_TARGET } from "../shell/surfaceContext";

const HUB = "/mini-games";

/*
 * The page of a mini-game on the Exercise pattern: the bar (`title`, "4 of
 * 12" from `done` and `total`, Leave to `backTo`), then one of:
 * - `unavailable`, checked before any phase: a card saying the game is
 *   coming for English, with the way back to the mini-games;
 * - "loading": a quiet line;
 * - "error": a card with the error and Retry (game.retry);
 * - "short" (too few words to play): a card saying so, with the way back;
 * - otherwise `children`, the game's board and its end.
 * `game` is what useMiniGame returns.
 *
 * Focus, which every game relies on: never on the first load. After Again
 * (a new round) and after a Retry, once the round is playing, the card takes
 * focus once, as the button that had it is gone, unless focus is already
 * inside the card (a field with autoFocus wins). An Again that finds too few
 * words puts focus on that notice's card. A Retry, or an Again, that fails
 * puts focus on the error line.
 */
export function GameShell({ title, game, done, total, backTo = HUB, unavailable = false, children }) {
  const { t } = useTranslation();
  const errorId = useId();
  const messageRef = useRef(null);
  const { phase, round } = game;

  // `pending`: a step removed the control that had focus (Again, Retry), so
  // the next round that shows takes it.
  const focus = useRef({ round, pending: false });
  useEffect(() => {
    const now = focus.current;
    if (round !== now.round) {
      now.round = round;
      if (round > 0) now.pending = true;
    }
    if (unavailable || !now.pending) return;
    if (phase === "playing") {
      now.pending = false;
      const card = document.getElementById(FOCUS_SKIP_TARGET);
      if (!card?.contains(document.activeElement)) focusExerciseCard();
    } else if (phase === "short") {
      // The notice is a card too.
      now.pending = false;
      focusExerciseCard();
    } else if (phase === "error") {
      now.pending = false;
      messageRef.current?.focus();
    }
  }, [round, phase, unavailable]);

  const retry = () => {
    focus.current.pending = true;
    game.retry();
  };

  let body;
  if (unavailable) {
    body = <GameNotice message={t("common.comingSoonForEnglish")} line={t("miniGames.comingSoonLine")} />;
  } else if (phase === "loading") {
    body = <PageState kind="loading" message={t("miniGames.loading")} className="text-center" />;
  } else if (phase === "error") {
    body = (
      <ExerciseCard labelledBy={errorId}>
        <PageState
          kind="error"
          on="panel"
          id={errorId}
          message={t("miniGames.loadError")}
          onRetry={retry}
          messageRef={messageRef}
        />
      </ExerciseCard>
    );
  } else if (phase === "short") {
    body = <GameNotice message={t("miniGames.short")} />;
  } else {
    body = children;
  }

  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={title} done={done} total={total} backTo={backTo} />
      <div className={EXERCISE_BODY}>{body}</div>
    </div>
  );
}

// A card with one line, an optional second one and the way back.
function GameNotice({ message, line }) {
  const { t } = useTranslation();
  const lineId = useId();
  return (
    <ExerciseCard labelledBy={lineId}>
      <PageState
        kind="empty"
        on="panel"
        id={lineId}
        message={message}
        action={
          <>
            {line && <p className="m-0 mb-6 text-body text-fg-2">{line}</p>}
            <div className="flex flex-wrap justify-center gap-3">
              <Link to={HUB} className={EXERCISE_ACTION.secondary}>
                {t("miniGames.back")}
              </Link>
            </div>
          </>
        }
      />
    </ExerciseCard>
  );
}

export default GameShell;
