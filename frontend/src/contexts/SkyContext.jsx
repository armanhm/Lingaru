/* eslint-disable react-refresh/only-export-components -- the hook and the first-paint helper live with their provider, as in the other contexts */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { getSky } from "../api/core";
import { THEMES } from "../design/themes";
import { skyFor } from "../lib/sky";
import { useAuth } from "./AuthContext";

// The learner's theme (design/themes.js, generated from tokens.json): "sky"
// follows the place and the clock, "day" and "night" pin the phase (the weather
// stays live), and the others are skies of one colour, whatever the hour and the
// weather. Stored under the old "theme" key; the earlier "dark" and "light"
// values migrate, and anything unknown is "sky".
const STORAGE_KEY = "theme";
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

// The theme pins the look only. `livePhase` keeps the phase of the real clock and
// sky, for what follows the time of day whatever the look (the greeting).
function withTheme(theme, sky) {
  const live = { ...sky, livePhase: sky.phase };
  const { mode, fixed } = BY_ID.get(theme);
  if (!mode) return live;
  // A theme of one colour stands in for the phase, and has no weather to mix in.
  return { ...live, phase: theme, weather: fixed ? "clear" : live.weather, dark: mode === "dark" };
}

function resolveSky(theme, nowMs, sky) {
  return withTheme(theme, skyFor({ nowMs, sky }));
}

// The kit's hand-picked sky, with the theme on top as for the live one.
function pinSky(theme, phase, weather) {
  return withTheme(theme, { phase, weather, dark: phase === "night" });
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
  applyToPage(resolveSky(readTheme(), now, readCachedToday(readCache(), now)));
}

// The cached body when it is for today's local date and a learner is signed in on
// this device, whatever the city in its key: the learner is not loaded yet when the
// page first paints. index.html makes the same choice before the bundle runs.
function readCachedToday(cached, nowMs) {
  if (!cached || cached.key.split("|")[0] !== localDate(nowMs)) return null;
  return signedInOnDevice() ? cached.data : null;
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

  // One request per local date (and per city): a body from yesterday never drives today.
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

  // Until the learner loads, today's cached body stands in (no flip on reload); once
  // loaded, only a body for their city counts, and another city is fetched above.
  const waitingForLearner = !signedIn && Boolean(loading);
  let sky = null;
  if (signedIn && fetched?.key === key) sky = fetched.data;
  else if (waitingForLearner) sky = readCachedToday(fetched, now);
  const state = useMemo(
    () => (pinned ? pinSky(theme, pinnedPhase, pinnedWeather) : resolveSky(theme, now, sky)),
    [pinned, pinnedPhase, pinnedWeather, theme, now, sky],
  );

  useLayoutEffect(() => {
    applyToPage(state);
  }, [state]);

  useEffect(() => {
    if (pinned) return;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // storage unavailable: the choice lasts for this visit
    }
  }, [pinned, theme]);

  const setTheme = useCallback((next) => {
    if (BY_ID.has(next)) setThemeState(next);
  }, []);

  const value = useMemo(() => ({ ...state, theme, setTheme }), [state, theme, setTheme]);
  return <SkyContext.Provider value={value}>{children}</SkyContext.Provider>;
}

export function useSky() {
  return useContext(SkyContext);
}
