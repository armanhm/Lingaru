import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import { cx } from "../components/ui";
import { GAME_EDGE, GameResults, GameShell, useMiniGame, useWidth } from "../components/games";
import {
  ExerciseCard,
  ExerciseFeedback,
  EXERCISE_ACTION,
  focusExerciseCard,
  useExerciseKeys,
} from "../components/patterns/exercise";
import { compareBlanks, compareWord, pickBlanks, tileLayout } from "../lib/games";
import { stripArticle } from "../lib/text";

/*
 * Missing letter (/mini-games/missing-letter), on the Exercise pattern: the
 * English word and the French one with some letters blank. Each blank is a
 * one-letter field, so a phone's keyboard can type into it; typing moves on
 * to the next blank, and Backspace in an empty blank goes back. The word is
 * checked when every blank is filled. A letter right but for its accent ("e"
 * for "é") counts as right and shows as mostly right, the letter in amber
 * under the one typed. A wrong word or Skip costs one of three
 * lives; with none left, Next ends the game. The round, the score and Again
 * are useMiniGame's; the page draws one word at a time.
 *
 * Focus: after an answer the card takes it (the fields are gone); after Next
 * and after Again the new word's first blank takes it (autoFocus).
 */

const DEFAULT_ROUNDS = 8;
const MAX_LIVES = 3;

// The word is one row of equal cells, a given letter or a blank, sized as
// Word scramble's circles (tileLayout): one line when the word fits at a
// tappable size, else balanced lines. A cell is a little taller than wide.
const CELL_HEIGHT = 1.2;
// A blank: a one-letter field in the look of Input (ui/Input.jsx), its edge
// strong enough to find on the card (GAME_EDGE). Its letter is never under
// 16 px, so a phone does not zoom in when it takes focus.
const BLANK = cx(
  "shrink-0 rounded-md glass-control p-0 text-center font-semibold text-fg " +
    "transition-colors duration-150 ease-out motion-reduce:transition-none " +
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
    "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
  GAME_EDGE,
);
const LETTER = "inline-flex shrink-0 flex-col items-center justify-center font-semibold leading-none";
// The letters a key outside the blanks types into the first empty one.
const TYPED = "abcdefghijklmnopqrstuvwxyzàâäçéèêëîïôöùûüÿœæ";

export default function MissingLetter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const rounds = user?.preferences?.missing_letter_rounds ?? DEFAULT_ROUNDS;

  const game = useMiniGame({
    game: "missing_letter",
    load: () =>
      getRandomWords(rounds, { singleWord: true }).then((words) =>
        words.map((w) => ({ ...w, target: stripArticle(w.french) })),
      ),
    min: 3,
  });

  // Derived from the answers, so Again starts with all of them.
  const lives = Math.max(0, MAX_LIVES - game.results.filter((r) => !r.correct).length);
  const ends = lives === 0 || game.index + 1 >= game.items.length;

  // Next to the end removes the control that had focus: the end's card takes
  // it once it shows. Next to another word lets its first blank take it.
  const [cardFocus, setCardFocus] = useState(0);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);
  const { next, finish } = game;
  const goOn = useCallback(() => {
    if (ends) {
      finish();
      setCardFocus((n) => n + 1);
    } else {
      next();
    }
  }, [ends, finish, next]);

  const done = game.index + (game.answered ? 1 : 0);

  return (
    <GameShell title={t("miniGames.names.missingLetter")} game={game} done={done} total={game.items.length}>
      {game.phase === "done" ? (
        <GameResults game={game} extra={<Lives lives={lives} />} />
      ) : (
        game.item && (
          <Board
            key={`${game.round}-${game.index}`}
            word={game.item}
            last={ends}
            lives={lives}
            answer={game.answer}
            onNext={goOn}
          />
        )
      )}
    </GameShell>
  );
}

// "2 of 3 lives" in words, with the dots beside it for the eye only.
function Lives({ lives }) {
  const { t } = useTranslation();
  return (
    <p className="m-0 flex items-center justify-center gap-2 text-small text-fg-2">
      <span aria-hidden="true" className="flex gap-1">
        {Array.from({ length: MAX_LIVES }, (_, i) => (
          <span
            key={i}
            className={cx("size-2.5 rounded-full", i < lives ? "bg-accent" : "border border-(--glass-edge)")}
          />
        ))}
      </span>
      <span>{t("miniGames.missingLetter.lives", { count: lives, max: MAX_LIVES })}</span>
    </p>
  );
}

// One word: its card, its blanks and its answer.
function Board({ word, last, lives, answer, onNext }) {
  const { t } = useTranslation();
  const titleId = useId();
  const target = word.target;
  const [blanks] = useState(() => pickBlanks(target));

  // The letters typed, by their place in the word. The ref is what the
  // handlers read, so fast typing never checks a stale word.
  const [typed, setTypedState] = useState({});
  const typedRef = useRef({});
  const fields = useRef({});
  const [rowRef, width] = useWidth();
  const { lines, perLine, size, gap } = tileLayout(target.length, width);
  const rowStyle = { width: perLine * size + (perLine - 1) * gap, gap };
  const cellStyle = { width: size, height: Math.round(size * CELL_HEIGHT), fontSize: Math.round(size / 2) };
  const blankStyle = { ...cellStyle, fontSize: Math.max(16, Math.round(size / 2)) };
  // Set once this word has its answer: the blanks take nothing more.
  const settledRef = useRef(false);
  const [outcome, setOutcome] = useState(null);

  const setTyped = (letters) => {
    typedRef.current = letters;
    setTypedState(letters);
  };

  // Records the answer once (useMiniGame's answer() says whether this call
  // was the one) and only then shows it, so a double Skip costs one life.
  // What was written goes with it, for the mistake journal.
  const settle = (correct, extra = {}) => {
    const letters = typedRef.current;
    const any = blanks.some((b) => letters[b]);
    const given = any
      ? target
          .split("")
          .map((ch, i) => (blanks.includes(i) ? letters[i] || "_" : ch))
          .join("")
      : "";
    if (!answer(correct, { ...extra, given })) return;
    settledRef.current = true;
    setOutcome({ correct, accent: !!extra.accent, given, letters, why: extra.skipped ? t("miniGames.skipped") : null });
    focusExerciseCard();
  };

  // `composing`: a dead key's mark is in the field (an accent on its way),
  // so it shows but nothing moves on until the composition ends.
  const write = (place, value, composing = false) => {
    if (settledRef.current) return;
    const last = value.slice(-1);
    const letter = last.trim();
    // A space is not a letter: the blank keeps what it had.
    if (last && !letter) return;
    const letters = { ...typedRef.current };
    if (letter) letters[place] = letter;
    else delete letters[place];
    setTyped(letters);
    if (!letter || composing) return;
    if (blanks.every((b) => letters[b])) {
      const kind = compareBlanks(letters, target, blanks);
      settle(kind !== "wrong", kind === "accent" ? { accent: true } : {});
      return;
    }
    const empty = blanks.filter((b) => !letters[b]);
    const to = empty.find((b) => b > place) ?? empty[0];
    fields.current[to]?.focus();
  };

  // A letter typed into a filled blank replaces it and moves on, as the
  // field's one-letter limit would otherwise refuse it (a phone gets the
  // letter selected on focus instead). Backspace in an empty blank clears the
  // one before and goes there.
  const keyDown = (place, event) => {
    if (settledRef.current || event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key.length === 1 && !key.trim()) {
      event.preventDefault();
      return;
    }
    if (key.length === 1 && typedRef.current[place] && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      write(place, key);
      return;
    }
    if (key !== "Backspace" || typedRef.current[place]) return;
    const before = blanks[blanks.indexOf(place) - 1];
    if (before === undefined) return;
    event.preventDefault();
    const letters = { ...typedRef.current };
    delete letters[before];
    setTyped(letters);
    fields.current[before]?.focus();
  };

  const clear = () => {
    if (settledRef.current) return;
    setTyped({});
    fields.current[blanks[0]]?.focus();
  };

  // Answered: Enter and Space go on. The blanks are text fields, whose keys
  // useExerciseKeys leaves to them; a letter typed once focus has left them
  // (Escape blurs a field) goes into the first empty one.
  let bindings = {};
  if (outcome) {
    const go = (e) => {
      e.preventDefault();
      onNext();
    };
    bindings = { Enter: go, " ": go };
  } else {
    const typeIn = (e) => {
      const to = blanks.find((b) => !typedRef.current[b]);
      if (to === undefined) return;
      e.preventDefault();
      fields.current[to]?.focus();
      write(to, e.key);
    };
    for (const letter of TYPED) {
      bindings[letter] = typeIn;
      bindings[letter.toUpperCase()] = typeIn;
    }
  }
  useExerciseKeys({ bindings });

  const article = word.french.slice(0, word.french.length - target.length).trim();
  const pos = word.part_of_speech;

  return (
    <ExerciseCard labelledBy={titleId}>
      <Lives lives={lives} />
      <p className="m-0 mt-6 text-small text-fg-2">{t("miniGames.missingLetter.prompt")}</p>
      <h2 id={titleId} className="m-0 mt-1 text-h2 break-words text-fg">
        {word.english}
      </h2>
      {pos && <p className="m-0 mt-2 text-small text-fg-2">{t(`dictionary.pos.${pos}`, { defaultValue: pos })}</p>}
      {article && (
        <p className="m-0 mt-1 text-small text-fg-2">
          <Trans
            i18nKey="miniGames.missingLetter.article"
            values={{ article }}
            components={{ fr: <span lang="fr" className="font-semibold text-fg" /> }}
          />
        </p>
      )}

      <div ref={rowRef} className="mt-6">
        <div
          data-word
          data-lines={lines}
          lang="fr"
          className="mx-auto flex max-w-full flex-wrap items-center justify-center"
          style={rowStyle}
        >
          {target.split("").map((ch, i) => {
            if (!blanks.includes(i)) {
              return (
                <span key={i} style={cellStyle} className={cx(LETTER, "text-fg")}>
                  {ch}
                </span>
              );
            }
            if (outcome) {
              const got = outcome.letters[i];
              const kind = got ? compareWord(got, ch) : "wrong";
              if (kind === "exact") {
                return (
                  <span key={i} style={cellStyle} className={cx(LETTER, "text-ok")}>
                    {ch}
                  </span>
                );
              }
              // A wrong letter stands struck through above the right one, so
              // the cell keeps its width. A letter right but for its accent
              // stands above it too, muted, the right one in amber.
              const near = kind === "accent";
              return (
                <span key={i} data-letter={near ? "accent" : "wrong"} style={cellStyle} className={cx(LETTER, "gap-0.5")}>
                  {got && (
                    <del
                      className={cx("font-medium line-through decoration-2", near ? "text-fg-2" : "text-err")}
                      style={{ fontSize: Math.round(size * 0.4) }}
                    >
                      {got}
                    </del>
                  )}
                  <ins className={cx("no-underline", near ? "text-warn" : "text-ok")}>{ch}</ins>
                </span>
              );
            }
            return (
              <input
                key={i}
                ref={(node) => {
                  fields.current[i] = node;
                }}
                type="text"
                value={typed[i] ?? ""}
                onChange={(e) => write(i, e.target.value, e.nativeEvent.isComposing)}
                onCompositionEnd={(e) => write(i, e.currentTarget.value)}
                onKeyDown={(e) => keyDown(i, e)}
                onFocus={(e) => e.target.select()}
                onMouseUp={(e) => e.preventDefault()}
                maxLength={1}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                lang="fr"
                autoFocus={i === blanks[0]}
                aria-label={t("miniGames.missingLetter.blank", { place: i + 1, total: target.length })}
                style={blankStyle}
                className={BLANK}
              />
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
              {last ? t("miniGames.seeResults") : t("miniGames.missingLetter.next")}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => settle(false, { skipped: true })} className={EXERCISE_ACTION.secondary}>
            {t("miniGames.missingLetter.skip")}
          </button>
          <button type="button" onClick={clear} className={EXERCISE_ACTION.secondary}>
            {t("miniGames.missingLetter.clear")}
          </button>
        </div>
      )}
    </ExerciseCard>
  );
}
