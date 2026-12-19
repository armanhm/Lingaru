import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "../components/ui";
import { CloseIcon, SuccessIcon } from "../components/icons";
import { GameResults, GameShell, GameTimer, useCountdown, useMiniGame } from "../components/games";
import {
  AnswerButtons,
  ExerciseCard,
  ExerciseFeedback,
  focusExerciseCard,
  useExerciseKeys,
} from "../components/patterns/exercise";
import { buildSpeedQuestions } from "../lib/games";

/*
 * Speed round (/mini-games/speed-round), on the Exercise pattern: after a
 * count-in of 3, 2, 1, a French word and a translation, right or not, as
 * many as the learner can in the time. True and False are the buttons, keys
 * 1 and 2, the arrows, and T, F and V (vrai). Each answer shows its result
 * for a moment, then the next word. When the time runs out the round ends
 * with the answers given and the real score (#110). The round, the score
 * and Again are useMiniGame's.
 */

const DEFAULT_QUESTIONS = 12;
const DEFAULT_TIMER = 45;
const COUNT_IN = 3;
// How long a result shows before the next word.
const RESULT_MS = 500;

export default function SpeedRound() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const count = user?.preferences?.speed_round_questions ?? DEFAULT_QUESTIONS;
  const seconds = user?.preferences?.speed_round_timer ?? DEFAULT_TIMER;

  const game = useMiniGame({
    game: "speed_round",
    // Fewer words than questions is "short", as before.
    load: () =>
      getRandomWords(count * 2, { singleWord: true }).then((words) =>
        words.length < count ? [] : buildSpeedQuestions(words, count),
      ),
    min: 1,
  });

  // The end: the buttons that had focus are gone, so the end's card takes it
  // (an end comes only after a round, never on the first load).
  useEffect(() => {
    if (game.phase === "done") focusExerciseCard();
  }, [game.phase]);

  const done = game.index + (game.answered ? 1 : 0);

  return (
    <GameShell title={t("miniGames.names.speedRound")} game={game} done={done} total={game.items.length}>
      {game.phase === "done" ? (
        <GameResults game={game} total={game.results.length} renderResult={(result) => <QuestionResult result={result} />} />
      ) : (
        game.item && <Board key={game.round} game={game} seconds={seconds} />
      )}
    </GameShell>
  );
}

// One round: the count-in, then the questions against the clock. One card
// for both, so focus on it stays through the count-in and every question.
function Board({ game, seconds }) {
  const { t } = useTranslation();
  const promptId = useId();
  const wordId = useId();
  const { item, index, answer, next, finish } = game;

  const [started, setStarted] = useState(false);
  const countIn = useCountdown({ seconds: COUNT_IN, running: !started, onEnd: () => setStarted(true) });
  // The round's clock: its end is the end of the round, with the answers
  // given so far (finish() reads them from useMiniGame, never a copy here).
  const left = useCountdown({ seconds, running: started, onEnd: () => finish() });

  // The answer showing, until the next word.
  const [shown, setShown] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Records the answer once (useMiniGame's answer() says whether this call
  // was the one) and only then shows it: keys and clicks faster than React's
  // renders give one result.
  const choose = (saidTrue) => {
    if (!answer(saidTrue === item.isCorrect, { saidTrue })) return;
    setShown({ saidTrue });
    timer.current = setTimeout(() => {
      setShown(null);
      next();
    }, RESULT_MS);
  };

  const busy = shown !== null;
  let bindings = {};
  if (started && !busy) {
    const sayFalse = (e) => {
      e.preventDefault();
      choose(false);
    };
    const sayTrue = (e) => {
      e.preventDefault();
      choose(true);
    };
    bindings = { ArrowLeft: sayFalse, f: sayFalse, F: sayFalse, ArrowRight: sayTrue, t: sayTrue, T: sayTrue, v: sayTrue, V: sayTrue };
  }
  useExerciseKeys({ bindings });

  const word = (value) => (value ? t("miniGames.speedRound.true") : t("miniGames.speedRound.false"));

  return (
    <>
      <ExerciseCard labelledBy={started ? wordId : promptId}>
        {started ? (
          <>
            <GameTimer left={left} total={seconds} />
            <p className="m-0 mt-6 text-small text-fg-2">{t("miniGames.speedRound.prompt")}</p>
            <h2 id={wordId} lang="fr" className="m-0 mt-2 text-h1 break-words text-fg">
              {item.french}
            </h2>
            <p lang="en" className="m-0 mt-2 text-h3 break-words text-fg">
              {item.shown}
            </p>
            {/* Room for the result, so the buttons under the card never move. */}
            <div className="flow-root min-h-36">
              {shown && (
                <ExerciseFeedback
                  key={index}
                  correct={shown.saidTrue === item.isCorrect}
                  given={word(shown.saidTrue)}
                  expected={word(item.isCorrect)}
                  why={item.isCorrect ? null : t("miniGames.speedRound.itMeant", { english: item.english })}
                />
              )}
            </div>
          </>
        ) : (
          <>
            <h2 id={promptId} className="m-0 text-h2 text-fg">
              {t("miniGames.speedRound.prompt")}
            </h2>
            <p className="m-0 mt-2 text-body text-fg-2">
              {t("miniGames.speedRound.intro", { count: game.items.length, seconds })}
            </p>
            {/* The live line stays put (one that mounts with its text is often
               not read); each number in it is new, so it bounces in. */}
            <p role="status" className="m-0 mt-8 text-display font-semibold tabular-nums text-fg">
              <span key={countIn} className="inline-block animate-bounce-in motion-reduce:animate-none">
                {countIn > 0 ? countIn : t("miniGames.speedRound.go")}
              </span>
            </p>
          </>
        )}
      </ExerciseCard>
      {started && (
        <AnswerButtons
          label={t("miniGames.speedRound.answers")}
          keysHint={t("miniGames.speedRound.keys")}
          busy={busy}
          options={[
            { key: "false", label: word(false), tone: "neutral", onChoose: () => choose(false) },
            { key: "true", label: word(true), onChoose: () => choose(true) },
          ]}
        />
      )}
    </>
  );
}

// One answer at the end: the verdict, the word and what was shown, then
// the answer (and the word's meaning when what was shown was not it).
function QuestionResult({ result }) {
  const { t } = useTranslation();
  const { item, correct } = result;
  return (
    <div className="flex items-start gap-3">
      <span className={cx("mt-0.5 inline-flex shrink-0", correct ? "text-ok" : "text-fg")}>
        {correct ? <SuccessIcon mono size={18} /> : <CloseIcon mono size={18} />}
      </span>
      <span className="min-w-0 break-words">
        <span lang="fr" className="font-semibold text-fg">
          {item.french}
        </span>{" "}
        <span lang="en" className="text-fg-2">
          {item.shown}
        </span>
        <span className="mt-0.5 flex flex-wrap gap-x-2 text-small text-fg-2">
          <span className="font-semibold text-fg">
            {correct ? t("exercise.feedback.right") : t("exercise.feedback.wrong")}
          </span>
          <span>
            {t("miniGames.speedRound.answerWas", {
              answer: item.isCorrect ? t("miniGames.speedRound.true") : t("miniGames.speedRound.false"),
            })}
          </span>
          {!item.isCorrect && <span>{t("miniGames.speedRound.itMeant", { english: item.english })}</span>}
        </span>
      </span>
    </div>
  );
}
