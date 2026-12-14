/* eslint-disable react-refresh/only-export-components -- the hook and the first-paint helper live with their provider, as in the other contexts */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { getSky } from "../api/core";
import { skyFor } from "../lib/sky";
import { useAuth } from "./AuthContext";

// The learner's sky choice: "sky" follows the place and the clock, "day" and
// "night" pin the phase (the weather stays live). Stored under the old
// "theme" key; the earlier "dark" and "light" values migrate.
const STORAGE_KEY = "theme";
const THEMES = ["sky", "day", "night"];
const CACHE_KEY = "sky-body";
const RECHECK_MS = 10 * 60 * 1000;

const SkyContext = createContext(null);

function readTheme() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark") return "night";
    if (stored === "light") return "sky";
    return THEMES.includes(stored) ? stored : "sky";
  } catch {
    return "sky";
  }
}

function resolveSky(theme, nowMs, sky) {
  const live = skyFor({ nowMs, sky });
  if (theme === "day") return { ...live, phase: "day", dark: false };
  if (theme === "night") return { ...live, phase: "night", dark: true };
  return live;
}

function applyToPage({ phase, weather, dark }) {
  const root = document.documentElement;
  root.setAttribute("data-sky-phase", phase);
  root.setAttribute("data-sky-weather", weather);
  root.classList.toggle("dark", dark);
}

// Called before React renders, so the first frame already has sky variables.
export function applyInitialSky() {
  applyToPage(resolveSky(readTheme(), Date.now(), null));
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

function localDate(nowMs) {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function SkyProvider({ children }) {
  const { user } = useAuth();
  const [theme, setThemeState] = useState(readTheme);
  const [now, setNow] = useState(() => Date.now());
  const [fetched, setFetched] = useState(readCache); // { key, data }, kept on the device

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
    if (!signedIn || fetched?.key === key) return undefined;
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
  }, [signedIn, key, fetched]);

  const sky = fetched && fetched.key === key ? fetched.data : null;
  const state = useMemo(() => resolveSky(theme, now, sky), [theme, now, sky]);

  useLayoutEffect(() => {
    applyToPage(state);
  }, [state]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // storage unavailable: the choice lasts for this visit
    }
  }, [theme]);

  const setTheme = useCallback((next) => {
    if (THEMES.includes(next)) setThemeState(next);
  }, []);

  const value = useMemo(() => ({ ...state, theme, setTheme }), [state, theme, setTheme]);
  return <SkyContext.Provider value={value}>{children}</SkyContext.Provider>;
}

export function useSky() {
  return useContext(SkyContext);
}
