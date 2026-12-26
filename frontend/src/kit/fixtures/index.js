import { userRoutes } from "./users";
import { coreRoutes } from "./core";
import { gamificationRoutes } from "./gamification";
import { learningRoutes } from "./learning";
import { assistantRoutes } from "./assistant";
import { askRoutes } from "./ask";
import { examModeRoutes } from "./examMode";
import { flashcardRoutes } from "./flashcards";
import { practice1Routes } from "./practice1";
import { practice2Routes } from "./practice2";
import { readRoutes } from "./read";
import { youRoutes } from "./you";

// Every answer the kit's screens get on first render, by method and path
// (the API base, /api, is not part of the path). `path` is a string for an
// exact match or a RegExp; `reply({ learner, params, body, url })` returns the data.
// The place projects' own answers come first, so they win over the general ones
// (exam mode's sessions are answered before Practice 2's exam replies; Practice 2's random words answer by `count`, over learningRoutes' one word).
// Practice 1's answers stay last: its path patterns are broad, and no general
// answer shares their paths.
const ROUTES = [
  ...youRoutes,
  ...askRoutes,
  ...examModeRoutes,
  ...practice2Routes,
  ...readRoutes,
  ...flashcardRoutes,
  ...userRoutes,
  ...coreRoutes,
  ...gamificationRoutes,
  ...learningRoutes,
  ...assistantRoutes,
  ...practice1Routes,
];

export function findReply(method, path) {
  const route = ROUTES.find(
    (r) => r.method === method && (typeof r.path === "string" ? r.path === path : r.path.test(path)),
  );
  return route ? route.reply : null;
}
