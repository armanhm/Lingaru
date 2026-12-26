import { useEffect, useId, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomWords } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import { GLASS_FOCUS, cx } from "../components/ui";
import { CheckIcon, GamesIcon } from "../components/icons";
import { GameResults, GameShell, useCountdown, useMiniGame } from "../components/games";
import { ExerciseCard, focusExerciseCard } from "../components/patterns/exercise";
import { buildPairCards, formatClock, pairMistake, pairScore } from "../lib/games";

/*
 * Match pairs (/mini-games/match-pairs), on the Exercise pattern: a French
 * word and its English one on two cards each, shuffled. Every card shows
 * face up for a short look, then turns down; the learner turns two at a
 * time (a click, or Enter or Space on a focused card). A pair stays face up;
 * a miss turns back after a moment. Finding every pair ends the round with
 * the moves and the time. The round is one item for useMiniGame (the card
 * set); the score is pairScore's, sent by finish() with the moves. A miss that turned a
 * French card with the wrong English one is a meaning mistake: the round's
 * go to the mistake journal with the score, each word once.
 */

const DEFAULT_PAIRS = 6;
const DEFAULT_LOOK = 3;
// How long a miss stays face up before it turns back.
const MISS_MS = 800;

const CARD =
  "glass-control h-full min-h-24 min-w-11 cursor-pointer rounded-xl p-2 text-fg [overflow-wrap:anywhere] [perspective:600px] " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "not-aria-disabled:hover:bg-(--control-hover) aria-disabled:cursor-default";

// A face of a card: both share one grid cell, so the taller one sizes it.
const FACE = "flex flex-col items-center justify-center gap-1 [grid-area:1/1] [backface-visibility:hidden]";

export default function MatchPairs() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const count = user?.preferences?.match_pairs_count ?? DEFAULT_PAIRS;
  const look = user?.preferences?.match_pairs_preview ?? DEFAULT_LOOK;

  const game = useMiniGame({
    game: "match_pairs",
    // Fewer words than pairs is "short", as before.
    load: () =>
      getRandomWords(count, { singleWord: true }).then((words) =>
        words.length < count ? [] : [buildPairCards(words, count)],
      ),
    min: 1,
  });

  // What the board reports: the pairs found, the moves and the time. Kept
  // with its round, so a new round starts from nothing.
  const [stats, setStats] = useState({ round: -1, found: 0, moves: 0, seconds: 0 });
  const now = stats.round === game.round ? stats : { found: 0, moves: 0, seconds: 0 };

  // The end: the card that had focus is gone, so the end's card takes it (an
  // end comes only after a round, never on the first load).
  useEffect(() => {
    if (game.phase === "done") focusExerciseCard();
  }, [game.phase]);

  const cards = game.items[0] ?? [];
  const pairs = cards.length / 2;
  const { round } = game;

  return (
    <GameShell title={t("miniGames.names.matchPairs")} game={game} done={now.found} total={pairs}>
      {game.phase === "done" ? (
        <GameResults
          game={game}
          summary={
            <p className="m-0 text-body text-fg">
              {t("miniGames.matchPairs.summary", { pairs, moves: now.moves, time: formatClock(now.seconds) })}
            </p>
          }
          extra={<PairList cards={cards} />}
        />
      ) : (
        game.item && (
          <Board
            key={round}
            cards={cards}
            look={look}
            finish={game.finish}
            onStats={(next) => setStats({ round, ...next })}
          />
        )
      )}
    </GameShell>
  );
}

// One round: the look, then the cards against the clock.
function Board({ cards, look, finish, onStats }) {
  const { t } = useTranslation();
  const titleId = useId();
  const pairs = cards.length / 2;

  // The handlers read the refs, so presses faster than React's renders
  // still count once; the state draws them.
  const lookingRef = useRef(true);
  const [looking, setLooking] = useState(true);
  const turnedRef = useRef([]);
  const [turned, setTurnedState] = useState([]);
  const matchedRef = useRef(new Set());
  const [matched, setMatched] = useState(() => new Set());
  const movesRef = useRef(0);
  const [moves, setMoves] = useState(0);
  // A miss is showing: no card turns until it turns back.
  const lockRef = useRef(false);
  // Every pair is found: nothing more.
  const overRef = useRef(false);
  // The round's meaning mistakes (pairMistake of each miss), sent at the end.
  const missesRef = useRef([]);
  const missTimer = useRef(null);
  // The live line: the look's countdown, then each pair or miss. Kept as
  // its parts (the key and the two cards), so each word keeps its language.
  const [said, setSaid] = useState(null);

  const setTurned = (list) => {
    turnedRef.current = list;
    setTurnedState(list);
  };

  const left = useCountdown({
    seconds: look,
    running: looking,
    onEnd: () => {
      lookingRef.current = false;
      setLooking(false);
      setSaid({ key: "start" });
    },
  });

  // The time since the cards turned down, in seconds, read from the clock
  // (a tab in the background gets fewer ticks; the ticks only redraw it).
  const startedAt = useRef(0);
  const sinceStart = () => Math.floor((Date.now() - startedAt.current) / 1000);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (looking) return undefined;
    startedAt.current = Date.now();
    const id = setInterval(() => {
      if (!overRef.current) setElapsed(sinceStart());
    }, 1000);
    return () => clearInterval(id);
  }, [looking]);

  useEffect(() => () => clearTimeout(missTimer.current), []);

  const press = (card) => {
    if (lookingRef.current || lockRef.current || overRef.current) return;
    if (matchedRef.current.has(card.pairId) || turnedRef.current.includes(card.id)) return;
    const up = [...turnedRef.current, card.id];
    setTurned(up);
    if (up.length < 2) return;

    const moveCount = movesRef.current + 1;
    movesRef.current = moveCount;
    setMoves(moveCount);
    const [a, b] = up.map((id) => cards.find((c) => c.id === id));
    if (a.pairId === b.pairId) {
      const found = new Set(matchedRef.current).add(a.pairId);
      matchedRef.current = found;
      setMatched(found);
      setTurned([]);
      const [french, english] = a.lang === "fr" ? [a, b] : [b, a];
      setSaid({ key: "pair", cards: [french, english] });
      onStats({ found: found.size, moves: moveCount, seconds: sinceStart() });
      if (found.size === pairs) {
        overRef.current = true;
        finish({ ...pairScore(pairs, moveCount), moves: moveCount }, missesRef.current);
      }
    } else {
      missesRef.current = [...missesRef.current, pairMistake(a, b)];
      lockRef.current = true;
      setSaid({ key: "miss", cards: [a, b] });
      onStats({ found: matchedRef.current.size, moves: moveCount, seconds: sinceStart() });
      missTimer.current = setTimeout(() => {
        lockRef.current = false;
        setTurned([]);
        // Cleared, so the same miss again is announced again.
        setSaid(null);
      }, MISS_MS);
    }
  };

  return (
    <ExerciseCard labelledBy={titleId}>
      <h2 id={titleId} className="m-0 text-h2 text-fg">
        {t("miniGames.matchPairs.prompt")}
      </h2>
      {/* Room for two lines on a phone, so the cards stay put when it wraps. */}
      <p role="status" className="m-0 mt-2 min-h-12 text-body text-fg-2 sm:min-h-6">
        {looking ? t("miniGames.matchPairs.look", { seconds: left }) : <Said said={said} />}
      </p>
      <p className="m-0 mt-1 flex min-h-6 flex-wrap justify-center gap-x-4 text-small tabular-nums text-fg-2">
        {!looking && (
          <>
            <span>{t("miniGames.matchPairs.moves", { count: moves })}</span>
            <span>{t("miniGames.matchPairs.time", { time: formatClock(elapsed) })}</span>
          </>
        )}
      </p>
      <div
        role="group"
        aria-label={t("miniGames.matchPairs.cards")}
        className="mt-6 grid auto-rows-fr grid-cols-3 gap-2 sm:grid-cols-4"
      >
        {cards.map((card, i) => {
          const isMatched = matched.has(card.pairId);
          const up = looking || isMatched || turned.includes(card.id);
          return (
            <PairCard
              key={card.id}
              card={card}
              place={i + 1}
              up={up}
              matched={isMatched}
              onPress={() => press(card)}
            />
          );
        })}
      </div>
    </ExerciseCard>
  );
}

// A card: a button that keeps its place and its focus. Face down it shows a
// drawn mark and is named by its place; face up, its word. The faces turn
// in 3D inside the button (at once with reduced motion). A face-up card
// takes no press (aria-disabled, and the board's guard).
function PairCard({ card, place, up, matched, onPress }) {
  const { t } = useTranslation();
  const isFr = card.lang === "fr";
  return (
    <button
      type="button"
      onClick={onPress}
      aria-disabled={up ? "true" : undefined}
      aria-label={up ? undefined : t("miniGames.matchPairs.faceDown", { place })}
      className={cx(CARD, GLASS_FOCUS)}
    >
      <span
        className={cx(
          "grid h-full transition-transform duration-500 ease-out [transform-style:preserve-3d] motion-reduce:transition-none",
          up && "[transform:rotateY(180deg)]",
        )}
      >
        <span aria-hidden="true" className={cx(FACE, "text-fg-2")}>
          <GamesIcon mono size={24} />
        </span>
        <span aria-hidden={up ? undefined : "true"} className={cx(FACE, "[transform:rotateY(180deg)]")}>
          <span aria-hidden="true" className="text-caption font-semibold tracking-wider text-fg-2">
            {isFr ? t("miniGames.matchPairs.langFr") : t("miniGames.matchPairs.langEn")}
          </span>
          <span
            lang={isFr ? "fr" : "en"}
            className={cx("text-small font-semibold leading-tight hyphens-auto sm:text-body", matched ? "text-ok" : "text-fg")}
          >
            {card.text}
          </span>
          {/* The space keeps the word and "matched" apart in the name. */}
          {matched && " "}
          {matched && (
            <span className="inline-flex text-ok">
              <CheckIcon mono size={18} />
              <span className="sr-only">{t("miniGames.matchPairs.matched")}</span>
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

// What the live line says after the look: the start, or a pair or a miss
// with each card's word in its own language.
function Said({ said }) {
  const { t } = useTranslation();
  if (!said) return null;
  if (said.key === "start") return t("miniGames.matchPairs.start");
  const [a, b] = said.cards;
  const word = (card) => <span lang={card.lang} />;
  if (said.key === "pair") {
    return (
      <Trans
        i18nKey="miniGames.matchPairs.pair"
        values={{ french: a.text, english: b.text }}
        components={{ fr: word(a), en: word(b) }}
      />
    );
  }
  return (
    <Trans
      i18nKey="miniGames.matchPairs.miss"
      values={{ first: a.text, second: b.text }}
      components={{ a: word(a), b: word(b) }}
    />
  );
}

// The end's list: each pair, the French word and its English one.
function PairList({ cards }) {
  const { t } = useTranslation();
  const french = cards.filter((c) => c.lang === "fr").sort((a, b) => a.pairId - b.pairId);
  return (
    <ul role="list" aria-label={t("miniGames.results")} className="m-0 flex list-none flex-col gap-2 p-0 text-left">
      {french.map((fr) => {
        const english = cards.find((c) => c.pairId === fr.pairId && c.lang === "en");
        return (
          <li key={fr.pairId} className="text-body break-words">
            <span lang="fr" className="font-semibold text-fg">
              {fr.text}
            </span>{" "}
            <span lang="en" className="text-fg-2">
              {english?.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
