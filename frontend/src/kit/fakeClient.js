import { findReply } from "./fixtures";

/*
 * The UI kit's stand-in for the app's API client (src/api/client.js), which
 * the kit build swaps for this module (vite.kit.config.mjs). Same interface:
 * get, post, patch, put, delete and postKeepalive answer { data } from the fixtures after a
 * short delay, so loading states flash as they do in the app; an unknown URL
 * answers { data: {} } and logs nothing. No request ever leaves the page.
 */

const DELAY_MS = 120;

// The fixture user the screens are signed in as: "fr" (Camille, learning
// French) or "en" (Léa, learning English). A frame sets it once, before it
// renders. The stored token only tells the app someone is signed in: this
// client never sends it anywhere.
let learner = "fr";

export function setLearner(key) {
  learner = key === "en" ? "en" : "fr";
  localStorage.setItem("access_token", "ui-kit");
}

// A frame can show a page's states: "wait" leaves every call pending (the
// loading state), "fail" fails it (the error state). The signed-in user
// still answers, so the shell and the page stay. Anything else: answers.
const USER_PATH = "/users/me/";
let apiMode = null;

export function setApiMode(mode) {
  apiMode = mode === "wait" || mode === "fail" ? mode : null;
}

function failure() {
  const failed = Object.assign(new Error("UI kit: this call fails on purpose"), { response: { status: 503, data: {} } });
  return new Promise((_, reject) => {
    setTimeout(() => reject(failed), DELAY_MS);
  });
}

// A fixture that answers { fails: true } fails that call alone.
function answer(method, url, body, config = {}) {
  const path = String(url).split("?")[0];
  if (apiMode === "wait" && path !== USER_PATH) return new Promise(() => {});
  if (apiMode === "fail" && path !== USER_PATH) return failure();
  const reply = findReply(method, path);
  let data;
  try {
    data = reply ? structuredClone(reply({ learner, params: config.params || {}, body, url: path })) : {};
  } catch (err) {
    // A made-up refusal (fixtures/coach.js) reaches the page as the server's would.
    return new Promise((_, reject) => {
      setTimeout(() => reject(err), DELAY_MS);
    });
  }
  if (data.fails) return failure();
  return new Promise((resolve) => {
    setTimeout(() => resolve({ data }), DELAY_MS);
  });
}

const noInterceptor = { use: () => 0, eject: () => {}, clear: () => {} };

const client = {
  get: (url, config) => answer("get", url, undefined, config),
  delete: (url, config) => answer("delete", url, undefined, config),
  post: (url, body, config) => answer("post", url, body, config),
  patch: (url, body, config) => answer("patch", url, body, config),
  put: (url, body, config) => answer("put", url, body, config),
  interceptors: { request: noInterceptor, response: noInterceptor },
  defaults: { headers: { common: {} } },
};

// The keepalive POST (a save as the page is hidden) answers like any post.
export const postKeepalive = (url, body) => answer("post", url, body);

export default client;
