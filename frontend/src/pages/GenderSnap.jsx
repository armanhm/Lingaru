import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import { cx } from "../components/ui";
import { GameResults, GameShell, SWIPE_THRESHOLD, SwipeOverlay, useMiniGame, useSwipe } from "../components/games";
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
const FLY_DISTANCE = 500;
const FLY_MS = 350;
// How long the result shows before the card flies off.
const RESULT_MS = 1200;
// A noun whose article is elided (l'arbre): "le arbre" is not French, so
// its answer is the word as stored with its gender word.
const ELIDED = /^l'/i;

export default function GenderSnap() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const available = isAvailable("gender_snap", user?.target_language);
  const rounds = user?.preferences?.gender_snap_rounds ?? DEFAULT_ROUNDS;

  // The answer as the learner reads it, for `article` (le or la): the
  // article and the word, or an elided noun as stored with its gender word.
  const form = (word, article) =>
    word.elided
      ? `${word.stored}, ${t(article === "le" ? "miniGames.genderSnap.masculin" : "miniGames.genderSnap.feminin")}`
      : `${article} ${word.display}`;

  const game = useMiniGame({
    game: "gender_snap",
    // `french` is what the end list shows: the right answer's form.
    load: () =>
      getRandomWords(rounds, { singleWord: true, gendered: true }).then((words) =>
        words.map((w) => {
          const isM = w.gender === "m";
          const word = { ...w, stored: w.french, display: stripArticle(w.french), isM, elided: ELIDED.test(w.french) };
          return { ...word, french: word.elided ? form(word, isM ? "le" : "la") : w.french };
        }),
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
        game.item && <Board key={game.round} game={game} form={form} />
      )}
    </GameShell>
  );
}

// One round. One card for every word, so focus on it (or on a button under
// it) stays from word to word.
function Board({ game, form }) {
  const { t } = useTranslation();
  const wordId = useId();
  const { item: word, index, answer, next } = game;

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
  // than React's renders give one result. Says whether it was taken. The
  // form chosen goes with it, for the mistake journal.
  const choose = (article) => {
    const masculine = article === "le";
    if (!answer(masculine === word.isM, { chose: article, given: form(word, article) })) return false;
    swipe.reset();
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

  // A drag of the card (useSwipe): past the threshold it answers (right le,
  // left la); short of it, mostly up or down, or an answer not taken, the
  // card springs back. Not from a button in the card (the sound).
  const swipe = useSwipe({ onSwipe: (side) => choose(side === "right" ? "le" : "la"), disabled: busy });
  const { dx, dragging } = swipe;

  const bindings = busy
    ? {}
    : {
        ArrowLeft: (e) => {
          e.preventDefault();
          choose("la");
        },
        ArrowRight: (e) => {
          e.preventDefault();
          choose("le");
        },
      };
  useExerciseKeys({ bindings });

  const tx = flyTo || dx;
  const right = word.isM ? "le" : "la";
  const pos = word.part_of_speech;

  return (
    <>
      <ExerciseCard
        labelledBy={wordId}
        {...swipe.handlers}
        className={cx(
          // A phone still scrolls the page up and down; a sideways drag is the swipe.
          "touch-pan-y select-none",
          dragging
            ? "cursor-grabbing transition-none"
            : "cursor-grab transition-[transform,opacity] duration-350 ease-out motion-reduce:transition-none",
        )}
        style={{ transform: `translateX(${tx}px) rotate(${tx * 0.05}deg)`, opacity: flyTo ? 0 : 1 }}
      >
        {dragging && (
          <SwipeOverlay
            dx={dx}
            threshold={SWIPE_THRESHOLD}
            left={{ value: "la", label: "la", lang: "fr" }}
            right={{ value: "le", label: "le", lang: "fr" }}
          />
        )}
        <p className="m-0 text-small text-fg-2">{t("miniGames.genderSnap.prompt")}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <h2 id={wordId} lang="fr" className="m-0 text-h1 break-words text-fg">
            {word.display}
          </h2>
          <AudioPlayButton text={word.display} lang="fr" />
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
              given={form(word, chosen)}
              expected={form(word, right)}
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
          { key: "la", label: t("miniGames.genderSnap.la"), onChoose: () => choose("la") },
          { key: "le", label: t("miniGames.genderSnap.le"), onChoose: () => choose("le") },
        ]}
      />
    </>
  );
}
