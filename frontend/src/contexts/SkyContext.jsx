/* eslint-disable react-refresh/only-export-components -- the hook and the first-paint helper live with their provider, as in the other contexts */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { getSky } from "../api/core";
import { SCENE_TIMES } from "../design/scenePictures";
import { THEMES } from "../design/themes";
import { skyFor } from "../lib/sky";
import { useAuth } from "./AuthContext";

// The learner's theme (design/themes.js, generated from tokens.json): "sky"
// follows the place and the clock, "day" and "night" pin the phase (the weather
// stays live), and the others are skies of one colour, whatever the hour and the
// weather, or painted scenes. Stored under the old "theme" key; the earlier "dark"
// and "light" values migrate, and anything unknown is "sky".
const STORAGE_KEY = "theme";
// Which picture a painted scene shows: "auto" follows the clock, "day" and "night"
// hold one. Kept whatever the theme; anything unknown is "auto".
const SCENE_TIME_KEY = "scene-time";
const BY_ID = new Map(THEMES.map((theme) => [theme.id, theme]));
const CACHE_KEY = "sky-body";
const RECHECK_MS = 10 * 60 * 1000;

const SkyContext = createContext(null);

function readTheme() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark") return "night";
    if (stored === "light") return "sky";
    return BY_ID.has(stored) ? stored : "sky";
  } catch {
    return "sky";
  }
}

function readSceneTime() {
  try {
    const stored = localStorage.getItem(SCENE_TIME_KEY);
    return SCENE_TIMES.includes(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

// The theme pins the look only. `livePhase` keeps the phase of the real clock and
// sky, for what follows the time of day whatever the look (the greeting).
function withTheme(theme, sceneTime, sky) {
  const live = { ...sky, livePhase: sky.phase };
  const { mode, fixed, scene } = BY_ID.get(theme);
  if (scene) {
    // One of its two pictures stands in for the phase: "mountains-night". Only the
    // night of the clock is the night picture; dawn and evening are still the day.
    const byClock = sky.phase === "night" ? "night" : "day";
    const time = sceneTime === "auto" ? byClock : sceneTime;
    return { ...live, phase: `${theme}-${time}`, weather: "clear", dark: time === "night" };
  }
  if (!mode) return live;
  // A theme of one colour stands in for the phase, and has no weather to mix in.
  return { ...live, phase: theme, weather: fixed ? "clear" : live.weather, dark: mode === "dark" };
}

function resolveSky(theme, sceneTime, nowMs, cached) {
  return withTheme(theme, sceneTime, skyFor(withBody(cached, nowMs)));
}

// The kit's hand-picked sky, with the theme on top as for the live one. A painted
// scene follows the picked phase.
function pinSky(theme, phase, weather) {
  return withTheme(theme, "auto", { phase, weather, dark: phase === "night" });
}

function localDate(nowMs) {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function signedInOnDevice() {
  try {
    return Boolean(localStorage.getItem("access_token"));
  } catch {
    return false;
  }
}

function applyToPage({ phase, weather, dark }) {
  const root = document.documentElement;
  root.setAttribute("data-sky-phase", phase);
  root.setAttribute("data-sky-weather", weather);
  root.classList.toggle("dark", dark);
}

// Called before React renders, so the first frame already has sky variables.
export function applyInitialSky() {
  const now = Date.now();
  applyToPage(resolveSky(readTheme(), readSceneTime(), now, signedInOnDevice() ? readCache() : null));
}

// What a cached body says about now, as skyFor takes it: all of it when it is
// today's. Until today's arrives an older one, of the last two weeks, gives its sun
// alone, no weather: the phase its own day had at this hour. Before the learner is
// loaded it counts whatever the city in its key, if someone is signed in on this
// device. index.html makes the same choice before the bundle runs.
function withBody(cached, nowMs) {
  const [date] = cached ? cached.key.split("|") : [];
  if (date === localDate(nowMs)) return { nowMs, sky: cached.data };
  const [year, month, day] = date ? date.split("-") : [];
  const then = new Date(nowMs);
  then.setFullYear(year, month - 1, day);
  // Half a day more, for a change of the clocks. False too when the key has no date.
  const near = Math.abs(nowMs - then.getTime()) < 14.5 * 864e5;
  if (!near) return { nowMs, sky: null };
  return { nowMs: then.getTime(), sky: { ...cached.data, hourly: [] } };
}

function readCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    return cached && typeof cached.key === "string" ? cached : null;
  } catch {
    return null;
  }
}

function writeCache(entry) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    // storage unavailable: the body lives in memory for this visit
  }
}

// `override` ({ phase, weather, theme }) is for the UI kit, which drives the sky by
// hand: its phase and weather stand in for the live sky, its theme for the stored
// choice. Nothing is fetched or stored then.
export function SkyProvider({ children, override = null }) {
  const { user, loading } = useAuth();
  const [storedTheme, setThemeState] = useState(readTheme);
  const [sceneTime, setSceneTimeState] = useState(readSceneTime);
  const [now, setNow] = useState(() => Date.now());
  const [fetched, setFetched] = useState(readCache); // { key, data }, kept on the device

  const pinned = Boolean(override);
  const theme = override?.theme ?? storedTheme;
  const pinnedPhase = override?.phase;
  const pinnedWeather = override?.weather;
  const signedIn = Boolean(user);
  const city = user?.city || "";
  const date = localDate(now);
  const key = `${date}|${city}`;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), RECHECK_MS);
    return () => clearInterval(id);
  }, []);

  // One request per local date (and per city): an older body only stands in for it.
  useEffect(() => {
    if (pinned || !signedIn || fetched?.key === key) return undefined;
    let current = true;
    getSky()
      .then((res) => {
        const entry = { key, data: res.data };
        writeCache(entry);
        if (current) setFetched(entry);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [pinned, signedIn, key, fetched]);

  // Until the learner loads, the cached body stands in (no flip on reload); once
  // loaded, only a body for their city counts, and another city is fetched above.
  const waitingForLearner = !signedIn && Boolean(loading);
  const theirs = signedIn
    ? fetched?.key.slice(fetched.key.indexOf("|") + 1) === city
    : waitingForLearner && signedInOnDevice();
  const cached = theirs ? fetched : null;
  const state = useMemo(
    () => (pinned ? pinSky(theme, pinnedPhase, pinnedWeather) : resolveSky(theme, sceneTime, now, cached)),
    [pinned, pinnedPhase, pinnedWeather, theme, sceneTime, now, cached],
  );

  useLayoutEffect(() => {
    applyToPage(state);
  }, [state]);

  useEffect(() => {
    if (pinned) return;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.setItem(SCENE_TIME_KEY, sceneTime);
    } catch {
      // storage unavailable: the choices last for this visit
    }
  }, [pinned, theme, sceneTime]);

  const setTheme = useCallback((next) => {
    if (BY_ID.has(next)) setThemeState(next);
  }, []);

  const setSceneTime = useCallback((next) => {
    if (SCENE_TIMES.includes(next)) setSceneTimeState(next);
  }, []);

  const value = useMemo(
    () => ({ ...state, theme, setTheme, sceneTime, setSceneTime }),
    [state, theme, setTheme, sceneTime, setSceneTime],
  );
  return <SkyContext.Provider value={value}>{children}</SkyContext.Provider>;
}

export function useSky() {
  return useContext(SkyContext);
}
