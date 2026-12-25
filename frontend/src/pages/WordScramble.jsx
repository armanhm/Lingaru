import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import { GLASS_FOCUS, cx } from "../components/ui";
import { GAME_EDGE, GameResults, GameShell, GameTimer, useCountdown, useMiniGame, useWidth } from "../components/games";
import {
  ExerciseCard,
  ExerciseFeedback,
  EXERCISE_ACTION,
  focusExerciseCard,
  useExerciseKeys,
} from "../components/patterns/exercise";
import { compareWord, findLetter, scrambleLetters, tileLayout } from "../lib/games";
import { foldText, stripArticle } from "../lib/text";

/*
 * Word scramble (/mini-games/word-scramble), on the Exercise pattern: the
 * English word, the French one's letters shuffled as tiles, and a timer per
 * word. The learner places the tiles (a click, Enter on a focused tile, or
 * typing the letter, accents aside) and the word is checked when every slot
 * is full. A word whose accented letters stand in the wrong places ("èléve"
 * for "élève") counts as right and shows as mostly right. A placed letter
 * goes back with a click or Backspace. Skip and the end of the time count
 * as wrong. The round, the score and Again are useMiniGame's; the page
 * draws one word at a time.
 */

const DEFAULT_ROUNDS = 8;
const DEFAULT_TIMER = 30;

// A tile or a filled slot: a round glass button, its size (44 px, smaller
// on a narrow card, never below a tappable minimum) and its letter's size
// set by tileLayout. Its edge keeps 3:1 against the card (GAME_EDGE).
const TILE = cx(
  "glass-control inline-flex shrink-0 items-center justify-center font-semibold leading-none uppercase text-fg",
  "transition-colors duration-150 ease-out motion-reduce:transition-none",
  GAME_EDGE,
);
const BUTTON_TILE = cx(
  TILE,
  "cursor-pointer hover:bg-(--control-hover) aria-disabled:cursor-default aria-disabled:opacity-40",
  GLASS_FOCUS,
);
// The answer slots and the tiles: the same lines (one when the word fits,
// else balanced ones), so both rows wrap alike.
const ROW = "mx-auto flex max-w-full flex-wrap justify-center";

export default function WordScramble() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const rounds = user?.preferences?.word_scramble_rounds ?? DEFAULT_ROUNDS;
  const seconds = user?.preferences?.word_scramble_timer ?? DEFAULT_TIMER;

  const game = useMiniGame({
    game: "word_scramble",
    load: () =>
      getRandomWords(rounds, { singleWord: true }).then((words) =>
        words.map((w) => ({ ...w, target: stripArticle(w.french) })),
      ),
    min: 3,
  });

  // After Next the control that had focus is gone: the next word's card (or
  // the end) takes it once it shows.
  const [cardFocus, setCardFocus] = useState(0);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);
  const { next } = game;
  const goOn = useCallback(() => {
    next();
    setCardFocus((n) => n + 1);
  }, [next]);

  const done = game.index + (game.answered ? 1 : 0);

  return (
    <GameShell title={t("miniGames.names.wordScramble")} game={game} done={done} total={game.items.length}>
      {game.phase === "done" ? (
        <GameResults game={game} />
      ) : (
        game.item && (
          <Board
            key={`${game.round}-${game.index}`}
            word={game.item}
            last={game.index + 1 >= game.items.length}
            seconds={seconds}
            answer={game.answer}
            onNext={goOn}
          />
        )
      )}
    </GameShell>
  );
}

// The keys a tile answers to: its letter in both cases, and without its
// accent (typing "e" places an "é").
function keysFor(letter) {
  const base = foldText(letter);
  return new Set([letter.toLowerCase(), letter.toUpperCase(), base, base.toUpperCase()]);
}

// One word: its card, its timer, its tiles and its answer.
function Board({ word, last, seconds, answer, onNext }) {
  const { t } = useTranslation();
  const titleId = useId();
  const target = word.target;
  const [letters] = useState(() => scrambleLetters(target));

  // The tiles placed, in order (indices into `letters`). The ref is what the
  // handlers read, so keys faster than React's renders still count once.
  const [placed, setPlacedState] = useState([]);
  const placedRef = useRef([]);
  // Set once this word has its answer: the tiles take nothing more.
  const settledRef = useRef(false);
  const [outcome, setOutcome] = useState(null);
  const slotsRef = useRef(null);
  const tilesRef = useRef([]);
  const [boardRef, width] = useWidth();
  const { perLine, lines, size, gap } = tileLayout(letters.length, width);
  const rowStyle = { width: perLine * size + (perLine - 1) * gap, gap };
  const tileStyle = { width: size, height: size, fontSize: Math.round(size / 2) };

  const setPlaced = (list) => {
    placedRef.current = list;
    setPlacedState(list);
  };

  // Records the answer once (useMiniGame's answer() says whether this call
  // was the one) and only then shows it: the time running out and a last
  // letter in the same tick give one result, the one that was recorded.
  // What was built goes with it, for the mistake journal.
  const settle = (correct, extra = {}) => {
    const given = placedRef.current.map((i) => letters[i]).join("");
    if (!answer(correct, { ...extra, given })) return;
    settledRef.current = true;
    let why = null;
    if (extra.timedOut) why = t("miniGames.timeUp");
    else if (extra.skipped) why = t("miniGames.skipped");
    setOutcome({ correct, accent: !!extra.accent, given, why });
    focusExerciseCard();
  };

  const place = (i) => {
    const now = placedRef.current;
    if (settledRef.current || now.includes(i)) return;
    const list = [...now, i];
    setPlaced(list);
    if (list.length === letters.length) {
      const kind = compareWord(list.map((j) => letters[j]).join(""), target);
      settle(kind !== "wrong", kind === "accent" ? { accent: true } : {});
    }
  };

  // A placed letter goes back to its tile. If a slot had focus, the tile
  // that came back takes it: the last filled slot turns into an empty box,
  // which would leave focus on nothing.
  const takeBack = (slot) => {
    if (settledRef.current) return;
    const tile = placedRef.current[slot];
    setPlaced(placedRef.current.filter((_, j) => j !== slot));
    if (slotsRef.current?.contains(document.activeElement)) tilesRef.current[tile]?.focus();
  };

  const type = (key) => {
    if (settledRef.current) return;
    const i = findLetter(letters, placedRef.current, key);
    if (i !== -1) place(i);
  };

  const left = useCountdown({
    seconds,
    running: !outcome,
    onEnd: () => settle(false, { timedOut: true }),
  });

  // Unanswered: each tile's letter places it and Backspace takes the last
  // back. Answered: Enter and Space go on.
  let bindings;
  if (outcome) {
    const go = (e) => {
      e.preventDefault();
      onNext();
    };
    bindings = { Enter: go, " ": go };
  } else {
    bindings = {
      Backspace: (e) => {
        e.preventDefault();
        if (placedRef.current.length > 0) takeBack(placedRef.current.length - 1);
      },
    };
    for (const letter of letters) {
      for (const key of keysFor(letter)) {
        bindings[key] = (e) => {
          e.preventDefault();
          type(e.key);
        };
      }
    }
  }
  useExerciseKeys({ bindings });

  const article = word.french.slice(0, word.french.length - target.length).trim();
  const pos = word.part_of_speech;

  return (
    <ExerciseCard labelledBy={titleId}>
      <GameTimer left={left} total={seconds} />
      <p className="m-0 mt-6 text-small text-fg-2">{t("miniGames.wordScramble.prompt")}</p>
      <h2 id={titleId} className="m-0 mt-1 text-h2 break-words text-fg">
        {word.english}
      </h2>
      {pos && <p className="m-0 mt-2 text-small text-fg-2">{t(`dictionary.pos.${pos}`, { defaultValue: pos })}</p>}
      {article && (
        <p className="m-0 mt-1 text-small text-fg-2">
          <Trans
            i18nKey="miniGames.wordScramble.article"
            values={{ article }}
            components={{ fr: <span lang="fr" className="font-semibold text-fg" /> }}
          />
        </p>
      )}

      <div ref={boardRef} className="mt-6">
        <div
          ref={slotsRef}
          role="group"
          aria-label={t("miniGames.wordScramble.answer")}
          lang="fr"
          data-lines={lines}
          className={ROW}
          style={rowStyle}
        >
          {letters.map((_, slot) => {
            const tile = placed[slot];
            if (tile === undefined) {
              return (
                <span key={slot} style={tileStyle} className={cx("inline-flex shrink-0 rounded-full border border-dashed", GAME_EDGE)}>
                  <span className="sr-only">{t("miniGames.wordScramble.empty", { place: slot + 1, total: letters.length })}</span>
                </span>
              );
            }
            const letter = letters[tile];
            return outcome ? (
              <span key={slot} style={tileStyle} className={TILE}>
                {letter}
              </span>
            ) : (
              <button
                key={slot}
                type="button"
                onClick={() => takeBack(slot)}
                aria-label={t("miniGames.wordScramble.takeBack", { letter })}
                style={tileStyle}
                className={BUTTON_TILE}
              >
                {letter}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={t("miniGames.wordScramble.letters")}
          lang="fr"
          data-lines={lines}
          className={cx(ROW, "mt-4")}
          style={rowStyle}
        >
          {letters.map((letter, i) => {
            const used = !!outcome || placed.includes(i);
            return (
              <button
                key={i}
                ref={(node) => {
                  tilesRef.current[i] = node;
                }}
                type="button"
                onClick={() => place(i)}
                aria-disabled={used ? "true" : undefined}
                style={tileStyle}
                className={BUTTON_TILE}
              >
                {letter}
              </button>
            );
          })}
        </div>
      </div>

      {outcome ? (
        <>
          <ExerciseFeedback
            correct={outcome.correct}
            mostly={outcome.accent}
            given={outcome.given}
            noAnswer={!outcome.given}
            expected={word.french}
            why={outcome.why}
            lang="fr"
          />
          {outcome.correct && (
            <div className="mt-3 flex justify-center">
              <AudioPlayButton text={word.french} lang="fr" size="md" />
            </div>
          )}
          <div className="mt-6">
            <button type="button" onClick={onNext} className={EXERCISE_ACTION.primary}>
              {last ? t("miniGames.seeResults") : t("miniGames.wordScramble.next")}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => settle(false, { skipped: true })} className={EXERCISE_ACTION.secondary}>
            {t("miniGames.wordScramble.skip")}
          </button>
          <button type="button" onClick={() => !settledRef.current && setPlaced([])} className={EXERCISE_ACTION.secondary}>
            {t("miniGames.wordScramble.clear")}
          </button>
        </div>
      )}
    </ExerciseCard>
  );
}
