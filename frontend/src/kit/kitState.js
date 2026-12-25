import { ASK_SCREENS } from "./places/ask";
import { PRACTICE_SCREENS } from "./places/practice";
import { EXAM_MODE_SCREENS } from "./places/examMode";
import { FLASHCARD_SCREENS } from "./places/flashcards";
import { PRACTICE2_SCREENS } from "./places/practice2";
import { READ_SCREENS } from "./places/read";
import { TODAY_SCREENS } from "./places/today";
import { YOU_SCREENS } from "./places/you";
import { THEMES as THEME_LIST } from "../design/themes";

// What the control bar sets, the screens on the board, and how the board and
// its frames talk: a frame is the kit page itself loaded with ?frame=<route>,
// in an iframe, so phone frames get phone media queries and a real viewport.

export const PHASES = ["night", "dawn", "morning", "day", "evening"];
export const WEATHERS = ["clear", "cloudy", "rain", "snow", "fog", "storm"];
// The app's own list (design/themes.js): a new theme is in the bar at once. The
// painted ones are left out until their pictures are drawn.
export const THEMES = THEME_LIST.filter((theme) => !theme.scene).map((theme) => theme.id);
export const LANGUAGES = ["en", "fr"];

export const DEFAULT_STATE = { phase: "day", weather: "clear", theme: "sky", lang: "en" };

// The board sends STATE_MESSAGE ({ type, state }) to each frame when the control
// bar changes; a frame sends READY_MESSAGE once it listens, and gets the state back.
export const STATE_MESSAGE = "lingaru-kit:state";
export const READY_MESSAGE = "lingaru-kit:ready";

// Each screen is shown at both sizes. `learner` picks the fixture user.
export const SIZES = [
  { key: "phone", width: 390, height: 844 },
  { key: "desktop", width: 1280, height: 800 },
];

export const SCREENS = [
  { id: "today-fr", route: "/today", learner: "fr" },
  { id: "today-en", route: "/today", learner: "en" },
  { id: "practice", route: "/practice", learner: "fr" },
  { id: "read", route: "/read", learner: "fr" },
  { id: "ask", route: "/ask", learner: "fr" },
  { id: "you", route: "/you", learner: "fr" },
  { id: "settings", route: "/settings", learner: "fr" },
  { id: "progress", route: "/progress", learner: "fr" },
];

// The five pilots of the page patterns, at the routes the patterns are checked on.
// They follow the control bar like every frame, so one frame each shows a day
// and a night sky by turning the bar.
export const PATTERN_SCREENS = [
  { id: "pattern-exercise", route: "/practice/srs", learner: "fr" },
  { id: "pattern-reading", route: "/news/7", learner: "fr" },
  { id: "pattern-library", route: "/grammar", learner: "fr" },
  { id: "pattern-chat", route: "/assistant", learner: "fr" },
  { id: "pattern-settings", route: "/settings/profile", learner: "fr" },
];

// The place projects' pages, each on its page pattern: each project lists
// its own frames in places/<project>.js, joined here.
export const PLACE_SCREENS = [...TODAY_SCREENS, ...ASK_SCREENS, ...PRACTICE_SCREENS, ...PRACTICE2_SCREENS, ...FLASHCARD_SCREENS, ...EXAM_MODE_SCREENS, ...READ_SCREENS, ...YOU_SCREENS];

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export function cleanState(raw = {}) {
  return {
    phase: pick(raw.phase, PHASES, DEFAULT_STATE.phase),
    weather: pick(raw.weather, WEATHERS, DEFAULT_STATE.weather),
    theme: pick(raw.theme, THEMES, DEFAULT_STATE.theme),
    lang: pick(raw.lang, LANGUAGES, DEFAULT_STATE.lang),
  };
}

// The frame's address: the kit page with the route, the learner and the state
// at the time the frame was made (later changes arrive as messages).
export function frameSrc(pathname, { route, learner, mode, history }, state) {
  const params = new URLSearchParams({ frame: route, learner, ...state });
  if (mode) params.set("mode", mode);
  if (history) params.set("history", history);
  return `${pathname}?${params}`;
}

// `api` ("wait" or "fail", from &api= in a frame's address, never set by the
// board) holds or fails the fake API, to see a page's loading or error state.
export function readFrameParams(search) {
  const params = new URLSearchParams(search);
  const route = params.get("frame");
  if (!route || !route.startsWith("/")) return null;
  const api = params.get("api");
  const menu = params.get("menu");
  const mode = params.get("mode");
  return {
    route,
    learner: params.get("learner") === "en" ? "en" : "fr",
    api: api === "wait" || api === "fail" ? api : null,
    // Where the frame's learner keeps the glass menu (top or left; else the
    // bottom). It shows from the lg breakpoint, as in the app.
    menu: menu === "top" || menu === "left" ? menu : null,
    mode: mode === "exam" || mode === "agentic" ? mode : null,
    // How long the frame's learner has practised (fixtures/histories.js).
    history: params.get("history"),
    state: cleanState(Object.fromEntries(params)),
  };
}
