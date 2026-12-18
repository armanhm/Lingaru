import { userRoutes } from "./users";
import { coreRoutes } from "./core";
import { gamificationRoutes } from "./gamification";
import { learningRoutes } from "./learning";
import { assistantRoutes } from "./assistant";
import { practice1Routes } from "./practice1";

// Every answer the kit's screens get on first render, by method and path
// (the API base, /api, is not part of the path). `path` is a string for an
// exact match or a RegExp; `reply({ learner, params, body })` returns the data.
const ROUTES = [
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
