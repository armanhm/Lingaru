import client from "./client";
import { PROGRESS_TIMEOUT_MS } from "./limits";

export const getStats = () => client.get("/gamification/stats/");

export const getBadges = () => client.get("/gamification/badges/");

// { badges: [...] }, the ones no page has shown yet, and the word that these
// are on the screen now (components/BadgeMoment.jsx).
export const getNewBadges = () => client.get("/gamification/badges/new/");

export const markBadgesAnnounced = (ids) => client.post("/gamification/badges/announced/", { ids });

export const getLeaderboard = (page = 1) =>
  client.get("/gamification/leaderboard/", { params: { page } });

export const getXPHistory = (page = 1) =>
  client.get("/gamification/history/", { params: { page } });

export const getTrendReport = () => client.get("/gamification/trend/", { timeout: PROGRESS_TIMEOUT_MS });

// `moves` (optional) is Match pairs' move count, kept with its last result.
export const submitMiniGameScore = (game, score, total, moves) =>
  client.post("/gamification/mini-game/score/", moves == null ? { game, score, total } : { game, score, total, moves });

// The learner's last round of each mini-game: { results: { word_scramble:
// { score, total, played_at }, ... } }, only the games played.
export const getMiniGameResults = () => client.get("/gamification/mini-game/results/");
