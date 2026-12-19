import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import { cx } from "../components/ui";
import { GameResults, GameShell, useMiniGame } from "../components/games";
import {
  AnswerButtons,
  ExerciseCard,
  ExerciseFeedback,
  focusExerciseCard,
  useExerciseKeys,
} from "../components/patterns/exercise";
import { isAvailable } from "../lib/featureAvailability";
import { stripArticle } from "../lib/text";

/*
 * Gender snap (/mini-games/gender-snap), on the Exercise pattern: a French
 * noun without its article, and the learner says le or la with the buttons,
 * keys 1 and 2, the arrows (left la, right le) or a swipe of the card. The
 * result shows in the card for a moment, then the card flies off the way it
 * was sent and the next word comes. French only for now: a learner of
 * English sees it is coming, and nothing is asked of the server. The round,
 * the score and Again are useMiniGame's.
 */

const DEFAULT_ROUNDS = 10;
const SWIPE_THRESHOLD = 60;
const FLY_DISTANCE = 500;
const FLY_MS = 350;
// How long the result shows before the card flies off.
const RESULT_MS = 1200;

const ARTICLE = { la: "la", le: "le" };

export default function GenderSnap() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const available = isAvailable("gender_snap", user?.target_language);
  const rounds = user?.preferences?.gender_snap_rounds ?? DEFAULT_ROUNDS;

  const game = useMiniGame({
    game: "gender_snap",
    load: () =>
      getRandomWords(rounds, { singleWord: true, gendered: true }).then((words) =>
        words.map((w) => ({ ...w, display: stripArticle(w.french), isM: w.gender === "m" })),
      ),
    min: 5,
    enabled: available,
  });

  // The end: the buttons that had focus are gone, so the end's card takes it
  // (an end comes only after a round, never on the first load).
  useEffect(() => {
    if (game.phase === "done") focusExerciseCard();
  }, [game.phase]);

  const done = game.index + (game.answered ? 1 : 0);

  return (
    <GameShell
      title={t("miniGames.names.genderSnap")}
      game={game}
      done={done}
      total={game.items.length}
      unavailable={!available}
    >
      {game.phase === "done" ? (
        <GameResults game={game} />
      ) : (
        game.item && <Board key={game.round} game={game} />
      )}
    </GameShell>
  );
}

// One round. One card for every word, so focus on it (or on a button under
// it) stays from word to word.
function Board({ game }) {
  const { t } = useTranslation();
  const wordId = useId();
  const { item: word, index, answer, next } = game;

  // The drag under way, read by the handlers ahead of React's renders.
  const drag = useRef(null);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  // The article chosen for this word, until the next one shows.
  const [chosen, setChosen] = useState(null);
  // Where the card flies once its result has shown.
  const [flyTo, setFlyTo] = useState(0);

  const pause = useRef(null);
  const fly = useRef(null);
  useEffect(
    () => () => {
      clearTimeout(pause.current);
      clearTimeout(fly.current);
    },
    [],
  );

  // Records the answer once (useMiniGame's answer() says whether this call
  // was the one) and only then shows it: keys, clicks and a swipe faster
  // than React's renders give one result. Says whether it was taken.
  const choose = (article) => {
    const masculine = article === ARTICLE.le;
    if (!answer(masculine === word.isM, { chose: article })) return false;
    drag.current = null;
    setDragging(false);
    setDx(0);
    setChosen(article);
    pause.current = setTimeout(() => {
      setFlyTo(masculine ? FLY_DISTANCE : -FLY_DISTANCE);
      fly.current = setTimeout(() => {
        setFlyTo(0);
        setChosen(null);
        next();
      }, FLY_MS + 100);
    }, RESULT_MS);
    return true;
  };

  const busy = chosen !== null;

  // A drag of the card: past the threshold it answers (right le, left la);
  // short of it, or an answer not taken, the card springs back. Not from a
  // button in the card (the sound).
  const onPointerDown = (e) => {
    if (busy || e.target.closest?.("button")) return;
    drag.current = { x: e.clientX, dx: 0 };
    setDragging(true);
    setDx(0);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const now = drag.current;
    if (!now) return;
    now.dx = e.clientX - now.x;
    setDx(now.dx);
  };
  const onPointerUp = () => {
    const now = drag.current;
    if (!now) return;
    drag.current = null;
    setDragging(false);
    let taken = false;
    if (now.dx > SWIPE_THRESHOLD) taken = choose(ARTICLE.le);
    else if (now.dx < -SWIPE_THRESHOLD) taken = choose(ARTICLE.la);
    if (!taken) setDx(0);
  };

  const bindings = busy
    ? {}
    : {
        ArrowLeft: (e) => {
          e.preventDefault();
          choose(ARTICLE.la);
        },
        ArrowRight: (e) => {
          e.preventDefault();
          choose(ARTICLE.le);
        },
      };
  useExerciseKeys({ bindings });

  const tx = flyTo || dx;
  const right = word.isM ? ARTICLE.le : ARTICLE.la;
  const pos = word.part_of_speech;

  return (
    <>
      <ExerciseCard
        labelledBy={wordId}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={cx(
          "touch-none select-none",
          dragging
            ? "cursor-grabbing transition-none"
            : "cursor-grab transition-[transform,opacity] duration-350 ease-out motion-reduce:transition-none",
        )}
        style={{ transform: `translateX(${tx}px) rotate(${tx * 0.05}deg)`, opacity: flyTo ? 0 : 1 }}
      >
        {dragging && <SwipeOverlay dx={dx} />}
        <p className="m-0 text-small text-fg-2">{t("miniGames.genderSnap.prompt")}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <h2 id={wordId} lang="fr" className="m-0 text-h1 break-words text-fg">
            {word.display}
          </h2>
          <AudioPlayButton text={word.display} />
        </div>
        <p lang="en" className="m-0 mt-2 text-body text-fg-2">
          {word.english}
        </p>
        {pos && <p className="m-0 mt-1 text-small text-fg-2">{t(`dictionary.pos.${pos}`, { defaultValue: pos })}</p>}
        {/* Room for the result, so the buttons under the card never move. */}
        <div className="flow-root min-h-36">
          {chosen && (
            <ExerciseFeedback
              key={index}
              correct={chosen === right}
              given={`${chosen} ${word.display}`}
              expected={`${right} ${word.display}`}
              lang="fr"
            />
          )}
        </div>
      </ExerciseCard>
      <AnswerButtons
        label={t("miniGames.genderSnap.answers")}
        keysHint={t("miniGames.genderSnap.keys")}
        busy={busy}
        options={[
          { key: "la", label: t("miniGames.genderSnap.la"), onChoose: () => choose(ARTICLE.la) },
          { key: "le", label: t("miniGames.genderSnap.le"), onChoose: () => choose(ARTICLE.le) },
        ]}
      />
    </>
  );
}

// While the card is dragged: the article it leans toward, as a word on the
// card (la to the left, le to the right), stronger the further it goes.
function SwipeOverlay({ dx }) {
  const lean = Math.max(-1, Math.min(1, dx / SWIPE_THRESHOLD));
  if (lean === 0) return null;
  const article = lean > 0 ? ARTICLE.le : ARTICLE.la;
  return (
    <div
      aria-hidden="true"
      data-swipe={article}
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-panel bg-(--sheet-fill)"
      style={{ opacity: Math.abs(lean) * 0.92 }}
    >
      <span lang="fr" className="text-display font-semibold text-fg">
        {article}
      </span>
    </div>
  );
}
