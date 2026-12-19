// Where to go after signing in. ProtectedRoute passes the location the
// learner asked for as router state; only a plain path inside this app is
// kept (it starts with one "/", has no backslash or control character, and
// is not the sign-in or sign-up page). Anything else leads home.

const HOME = "/";
const AUTH_PAGES = new Set(["login", "register"]);
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function toPath(from) {
  if (typeof from === "string") return from;
  if (!from || typeof from !== "object" || typeof from.pathname !== "string") return "";
  const search = typeof from.search === "string" ? from.search : "";
  const hash = typeof from.hash === "string" ? from.hash : "";
  return from.pathname + search + hash;
}

export function returnPath(from) {
  const path = toPath(from);
  if (!path.startsWith("/") || path.startsWith("//")) return HOME;
  if (path.includes("\\") || CONTROL.test(path)) return HOME;
  const first = path.slice(1).split(/[/?#]/, 1)[0].toLowerCase();
  if (AUTH_PAGES.has(first)) return HOME;
  return path;
}
