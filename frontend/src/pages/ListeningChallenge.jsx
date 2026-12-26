import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { generateTTS } from "../api/media";
import { useAuth } from "../contexts/AuthContext";
import { Field, GLASS_FOCUS, Input, cx } from "../components/ui";
import { PlayIcon } from "../components/icons";
import { GameResults, GameShell, MostlyRight, ResultMark, useMiniGame } from "../components/games";
import {
  ExerciseCard,
  ExerciseFeedback,
  EXERCISE_ACTION,
  focusExerciseCard,
  useExerciseKeys,
} from "../components/patterns/exercise";
import { heardWord, listeningHint } from "../lib/games";
import { resolveMediaUrl } from "../lib/media";
import { stripArticle } from "../lib/text";

/*
 * Listening challenge (/mini-games/listening-challenge), on the Exercise
 * pattern: a French word is spoken and the learner types it, with or
 * without its article. A word right but for its accents counts as right and
 * shows as mostly right, with the accents to mind. Listen plays it again;
 * up to two hints show its first letter, then its last too. Check shows the
 * result in the card; Next (or Enter) goes on. The round, the score and
 * Again are useMiniGame's; the page draws one word at a time.
 */

const DEFAULT_ROUNDS = 8;
const MAX_HINTS = 2;

// The round Listen button: glass, 80 px.
const LISTEN =
  "glass-control inline-flex size-20 cursor-pointer items-center justify-center rounded-full text-accent " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "not-aria-disabled:hover:bg-(--control-hover) aria-disabled:cursor-default";

// The hint button: a quiet glass pill, at least 44 px tall.
const HINT =
  "glass-control inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full px-4 text-small font-semibold text-accent " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "not-aria-disabled:hover:bg-(--control-hover) aria-disabled:cursor-default aria-disabled:text-fg-2";

export default function ListeningChallenge() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const rounds = user?.preferences?.listening_challenge_rounds ?? DEFAULT_ROUNDS;

  const game = useMiniGame({
    game: "listening_challenge",
    load: () =>
      getRandomWords(rounds, { singleWord: true }).then((words) =>
        words.map((w) => ({ ...w, target: stripArticle(w.french) })),
      ),
    min: 3,
  });

  // The end: the Next that had focus is gone, so the end's card takes it (an
  // end comes only after a round, never on the first load). A new word's
  // field takes focus itself (autoFocus), after Next and after Again.
  useEffect(() => {
    if (game.phase === "done") focusExerciseCard();
  }, [game.phase]);

  const done = game.index + (game.answered ? 1 : 0);

  return (
    <GameShell title={t("miniGames.names.listening")} game={game} done={done} total={game.items.length}>
      {game.phase === "done" ? (
        <GameResults game={game} renderResult={(result) => <HeardResult result={result} />} />
      ) : (
        game.item && (
          <Board
            key={`${game.round}-${game.index}`}
            word={game.item}
            last={game.index + 1 >= game.items.length}
            answer={game.answer}
            onNext={game.next}
          />
        )
      )}
    </GameShell>
  );
}

// One word: its clip, its hints, the field and the answer.
function Board({ word, last, answer, onNext }) {
  const { t } = useTranslation();
  const titleId = useId();
  const [guess, setGuess] = useState("");
  const [outcome, setOutcome] = useState(null);
  // Set once this word is checked: a second Check (Enter held, a double
  // press) is ignored.
  const checkingRef = useRef(false);
  const hintsRef = useRef(0);
  const [hints, setHints] = useState(0);

  // The clip. The handlers read the refs; the state draws them.
  //   audioRef    the Audio playing, paused when the word goes (the next
  //               word, Again, leaving the page)
  //   urlRef      the clip's address once known, so Listen plays it again
  //               without asking anew
  //   genRef      bumped when the word goes: a speech answer that comes
  //               after is dropped (no sound on the next word or page)
  const audioRef = useRef(null);
  const urlRef = useRef(null);
  // The clip starts as the word shows, so it is playing from the start.
  const playingRef = useRef(true);
  const genRef = useRef(0);
  const [playing, setPlaying] = useState(true);
  const [plays, setPlays] = useState(0);

  // The clip of the word's generation `gen` has ended or failed.
  const finished = useCallback((gen) => {
    if (gen !== genRef.current) return;
    playingRef.current = false;
    setPlaying(false);
  }, []);

  // Plays the clip at urlRef.
  const playUrl = useCallback(
    (gen) => {
      if (!urlRef.current) {
        finished(gen);
        return;
      }
      const audio = new Audio(urlRef.current);
      audioRef.current = audio;
      audio.onended = () => finished(gen);
      audio.onerror = () => finished(gen);
      setPlays((n) => n + 1);
      Promise.resolve(audio.play()).catch(() => finished(gen));
    },
    [finished],
  );

  // Asks for the clip, then plays it, unless the word went meanwhile.
  const ask = useCallback(
    (gen) => {
      generateTTS(word.french, "fr").then(
        (res) => {
          if (gen !== genRef.current) return;
          urlRef.current = resolveMediaUrl(res?.data?.audio_url);
          playUrl(gen);
        },
        () => finished(gen),
      );
    },
    [word.french, playUrl, finished],
  );

  // Listen: again, unless it is playing.
  const play = () => {
    if (playingRef.current) return;
    playingRef.current = true;
    setPlaying(true);
    if (urlRef.current) playUrl(genRef.current);
    else ask(genRef.current);
  };

  // The clip plays when the word shows, and stops when it goes.
  useEffect(() => {
    playingRef.current = true;
    ask(genRef.current);
    return () => {
      genRef.current += 1;
      playingRef.current = false;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, [ask]);

  const hint = () => {
    if (checkingRef.current || hintsRef.current >= MAX_HINTS) return;
    hintsRef.current += 1;
    setHints(hintsRef.current);
  };

  // Records the answer once (useMiniGame's answer() says whether this call
  // was the one) and only then shows it. The field goes with the answer, so
  // the card takes focus.
  const check = (event) => {
    event.preventDefault();
    const given = guess.trim();
    if (checkingRef.current || !given) return;
    const kind = heardWord(given, word);
    const correct = kind !== "wrong";
    const accent = kind === "accent";
    if (!answer(correct, { guess: given, hints: hintsRef.current, accent })) return;
    checkingRef.current = true;
    setOutcome({ correct, given, accent });
    focusExerciseCard();
  };

  // Answered: Enter and Space go on (Next itself keeps its own keys).
  let bindings = {};
  if (outcome) {
    const go = (e) => {
      e.preventDefault();
      onNext();
    };
    bindings = { Enter: go, " ": go };
  }
  useExerciseKeys({ bindings });

  const shownHint = listeningHint(word.target, hints);

  return (
    <ExerciseCard labelledBy={titleId}>
      <h2 id={titleId} className="m-0 text-h2 text-fg">
        {t("miniGames.listening.prompt")}
      </h2>
      <div className="mt-6 flex justify-center">
        <button
          type="button"
          onClick={play}
          aria-disabled={playing ? "true" : undefined}
          aria-label={playing ? t("miniGames.listening.playing") : t("miniGames.listening.listen")}
          className={cx(LISTEN, GLASS_FOCUS)}
        >
          <PlayIcon mono size={32} className={playing ? "animate-pulse motion-reduce:animate-none" : undefined} />
        </button>
      </div>
      <p className="m-0 mt-3 text-small text-fg-2">
        {plays > 0 ? t("miniGames.listening.plays", { count: plays }) : t("miniGames.listening.notPlayed")}
      </p>

      <div className="mt-4 min-h-7">
        {shownHint && (
          <p className="m-0 text-body text-fg">
            <Trans
              i18nKey="miniGames.listening.hintLine"
              count={shownHint.length}
              values={{ pattern: shownHint.pattern, count: shownHint.length }}
              components={{ fr: <span lang="fr" className="font-mono font-semibold tracking-widest" /> }}
            />
          </p>
        )}
      </div>

      {outcome ? (
        <>
          <ExerciseFeedback
            correct={outcome.correct}
            mostly={outcome.accent}
            given={outcome.given}
            expected={word.french}
            why={t("miniGames.listening.meaning", { english: word.english })}
            lang="fr"
          />
          <div className="mt-6">
            <button type="button" onClick={onNext} className={EXERCISE_ACTION.primary}>
              {last ? t("miniGames.seeResults") : t("miniGames.listening.next")}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mt-2">
            <button
              type="button"
              onClick={hint}
              aria-disabled={hints >= MAX_HINTS ? "true" : undefined}
              className={cx(HINT, GLASS_FOCUS)}
            >
              {hints >= MAX_HINTS
                ? t("miniGames.listening.noHints")
                : t("miniGames.listening.hint", { count: MAX_HINTS - hints })}
            </button>
          </div>
          <form onSubmit={check} className="mx-auto mt-6 max-w-sm">
            <div className="text-left">
              <Field label={t("miniGames.listening.fieldLabel")}>
                <Input
                  value={guess}
                  onChange={(e) => setGuess(e.target.value)}
                  lang="fr"
                  autoFocus
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Field>
            </div>
            <button
              type="submit"
              disabled={!guess.trim()}
              className={cx(EXERCISE_ACTION.primary, "mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50")}
            >
              {t("miniGames.listening.check")}
            </button>
          </form>
        </>
      )}
    </ExerciseCard>
  );
}

// One word at the end: the verdict, the word and its meaning, then what was
// typed when it was wrong or right but for its accents (mostly right), and
// the hints when some were used.
function HeardResult({ result }) {
  const { t } = useTranslation();
  const { item, correct, guess, hints, accent } = result;
  const almost = correct && accent;
  return (
    <div className="flex items-start gap-3">
      <ResultMark correct={correct} mostly={accent} />
      <span className="min-w-0 break-words">
        <span lang="fr" className="font-semibold text-fg">
          {item.french}
        </span>{" "}
        <span className="text-fg-2">{item.english}</span>
        {almost && <MostlyRight />}
        {(!correct || almost || hints > 0) && (
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-small text-fg-2">
            {(!correct || almost) && (
              <span>
                <Trans
                  i18nKey="miniGames.listening.guess"
                  values={{ guess }}
                  components={{ fr: <span lang="fr" className="font-semibold text-fg" /> }}
                />
              </span>
            )}
            {hints > 0 && <span>{t("miniGames.listening.hintsUsed", { count: hints })}</span>}
          </span>
        )}
      </span>
    </div>
  );
}
