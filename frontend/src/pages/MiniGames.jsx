import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { getAgents } from "../api/agents";
import { getMiniGameResults } from "../api/gamification";
import { ComingSoonBadge } from "../components/ui/ComingSoonBadge";
import { GameCard } from "../components/games/GameCard";
import { isAvailable } from "../lib/featureAvailability";
import { hostFor } from "../lib/gameHosts";
import { formatRelative } from "../lib/relativeTime";
import { LIBRARY_PAGE, LibraryHeader } from "../components/patterns/library";

// `id` is the camelCase name of the game's copy (miniGames.names.<id>, and
// the game's own sub-namespace); the route is kebab case; `game` is the
// name its score is sent under. `length` is the round's size as the learner
// set it in Settings (`pref`), else the game's own default, counted in
// `unit` (miniGames.card.<unit>).
const GAMES = [
  {
    id: "wordScramble",
    game: "word_scramble",
    to: "/mini-games/word-scramble",
    length: { pref: "word_scramble_rounds", fallback: 8, unit: "words" },
  },
  {
    id: "matchPairs",
    game: "match_pairs",
    to: "/mini-games/match-pairs",
    length: { pref: "match_pairs_count", fallback: 6, unit: "pairs" },
  },
  {
    id: "genderSnap",
    game: "gender_snap",
    to: "/mini-games/gender-snap",
    length: { pref: "gender_snap_rounds", fallback: 10, unit: "words" },
  },
  {
    id: "speedRound",
    game: "speed_round",
    to: "/mini-games/speed-round",
    length: { pref: "speed_round_timer", fallback: 45, unit: "seconds" },
  },
  {
    id: "missingLetter",
    game: "missing_letter",
    to: "/mini-games/missing-letter",
    length: { pref: "missing_letter_rounds", fallback: 8, unit: "words" },
  },
  {
    id: "listening",
    game: "listening_challenge",
    to: "/mini-games/listening-challenge",
    length: { pref: "listening_challenge_rounds", fallback: 8, unit: "words" },
  },
];

// Fetches once (pass module-level functions); `undefined` until it settles,
// `fallback` if it fails.
function useOnce(load, pick, fallback) {
  const [value, setValue] = useState(undefined);
  useEffect(() => {
    let live = true;
    load().then(
      (res) => live && setValue(pick(res)),
      () => live && setValue(fallback),
    );
    return () => {
      live = false;
    };
  }, [load, pick, fallback]);
  return value;
}

const pickAgents = (res) => (Array.isArray(res?.data) ? res.data : []);
const pickResults = (res) => res?.data?.results ?? {};

/*
 * The mini-games, a library on the sky: one glass card each, hosted by one
 * of the app's agents (lib/gameHosts.js), with its keywords and the
 * learner's last result. The cards show at once; the hosts and the results
 * fill in when they arrive. Without the agents the cards show a neutral
 * mark; without the results, no result line.
 */
export default function MiniGames() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const agents = useOnce(getAgents, pickAgents, null);
  const results = useOnce(getMiniGameResults, pickResults, null);
  const lang = i18n.resolvedLanguage || i18n.language;

  const lastLine = (game) => {
    if (!results) return "";
    const last = results[game];
    if (!last) return t("miniGames.card.notPlayed");
    const when = formatRelative(last.played_at, lang);
    // A round of Match pairs ends only when every pair is found, and its
    // score counts moves, not pairs: say what its own end said.
    if (game === "match_pairs") {
      const pairs = Math.round(last.total / 2);
      return last.moves
        ? t("miniGames.card.lastPairsMoves", { pairs, moves: last.moves, when })
        : t("miniGames.card.lastPairs", { pairs, when });
    }
    return t("miniGames.card.lastTime", {
      score: last.score,
      total: last.total,
      when,
    });
  };

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader eyebrow={t("shell.places.practice")} title={t("miniGames.title")} line={t("miniGames.line")} />
      <ul
        role="list"
        aria-label={t("miniGames.listLabel")}
        className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:auto-rows-fr sm:grid-cols-2 lg:grid-cols-3"
      >
        {GAMES.map(({ id, game, to, length }) => {
          const host = hostFor(id, agents === undefined ? undefined : agents ?? []);
          const count = user?.preferences?.[length.pref] ?? length.fallback;
          const card = (
            <GameCard
              title={t(`miniGames.names.${id}`)}
              to={to}
              host={host}
              hostLine={host ? t("miniGames.card.host", { name: host.name }) : ""}
              keywords={[
                t(`miniGames.card.skills.${id}`),
                t(`miniGames.card.${length.unit}`, { count }),
                t(`miniGames.card.inputs.${id}`),
              ]}
              last={lastLine(game)}
            />
          );
          return (
            <li key={id} className="min-w-0">
              {id === "genderSnap" ? (
                <ComingSoonBadge available={isAvailable("gender_snap", user?.target_language)}>{card}</ComingSoonBadge>
              ) : (
                card
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
