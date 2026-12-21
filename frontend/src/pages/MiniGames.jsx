import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { ComingSoonBadge } from "../components/ui/ComingSoonBadge";
import { isAvailable } from "../lib/featureAvailability";
import { LIBRARY_PAGE, LibraryHeader, Tile, TileGrid } from "../components/patterns/library";

// `id` is the camelCase name of the game's copy (miniGames.names.<id>, and
// the game's own sub-namespace); the route is kebab case.
const GAMES = [
  { id: "wordScramble", to: "/mini-games/word-scramble" },
  { id: "matchPairs", to: "/mini-games/match-pairs" },
  { id: "genderSnap", to: "/mini-games/gender-snap" },
  { id: "speedRound", to: "/mini-games/speed-round" },
  { id: "missingLetter", to: "/mini-games/missing-letter" },
  { id: "listening", to: "/mini-games/listening-challenge" },
];

/*
 * The six mini-games, a library on the sky: one tile each, named by the
 * game and its line (the kind of game, then what you do).
 */
export default function MiniGames() {
  const { t } = useTranslation();
  const { user } = useAuth();
  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader eyebrow={t("shell.places.practice")} title={t("miniGames.title")} line={t("miniGames.line")} />
      <TileGrid label={t("miniGames.listLabel")}>
        {GAMES.map(({ id, to }) => {
          const tile = (
            <Tile
              key={id}
              title={t(`miniGames.names.${id}`)}
              status={`${t(`miniGames.tags.${id}`)} · ${t(`miniGames.descriptions.${id}`)}`}
              to={to}
            />
          );
          if (id === "genderSnap") {
            return (
              <ComingSoonBadge key={id} available={isAvailable("gender_snap", user?.target_language)}>
                {tile}
              </ComingSoonBadge>
            );
          }
          return tile;
        })}
      </TileGrid>
    </div>
  );
}
