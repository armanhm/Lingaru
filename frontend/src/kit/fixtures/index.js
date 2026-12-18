import { userRoutes } from "./users";
import { coreRoutes } from "./core";
import { gamificationRoutes } from "./gamification";
import { learningRoutes } from "./learning";
import { assistantRoutes } from "./assistant";
import { youRoutes } from "./you";

// Every answer the kit's screens get on first render, by method and path
// (the API base, /api, is not part of the path). `path` is a string for an
// exact match or a RegExp; `reply({ learner, params, body })` returns the data.
// The first match wins: the You place's journal answers /progress/mistakes/.
const ROUTES = [...youRoutes, ...userRoutes, ...coreRoutes, ...gamificationRoutes, ...learningRoutes, ...assistantRoutes];

export function findReply(method, path) {
  const route = ROUTES.find(
    (r) => r.method === method && (typeof r.path === "string" ? r.path === path : r.path.test(path)),
  );
  return route ? route.reply : null;
}
