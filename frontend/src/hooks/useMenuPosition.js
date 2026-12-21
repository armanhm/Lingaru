import { useLayoutEffect, useSyncExternalStore } from "react";
import { useAuth } from "../contexts/AuthContext";
import {
  DEFAULT_MENU_POSITION,
  MENU_STORAGE_KEY,
  MENU_WIDE_QUERY,
  applyMenuAttribute,
  cleanMenuPosition,
  effectiveMenuPosition,
} from "../lib/menuPosition";
import { useMediaQuery } from "./useMediaQuery";

/*
 * The menu's place (lib/menuPosition.js). The saved choice lives here, one
 * value for the whole app: the device's copy until the account loads, then
 * the account's (an account with none is at the bottom). Settings sets it
 * the moment the learner chooses, before the save returns, so the menu moves
 * at once; useMenuPosition, which the shell calls once, puts it on the root.
 */

let saved = null;
const listeners = new Set();

function readStored() {
  try {
    return cleanMenuPosition(localStorage.getItem(MENU_STORAGE_KEY));
  } catch {
    return DEFAULT_MENU_POSITION;
  }
}

function getSaved() {
  if (saved === null) saved = readStored();
  return saved;
}

function subscribe(onChange) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Sets the saved place (cleaned) and keeps a copy on the device. */
export function setSavedMenuPosition(value) {
  const next = cleanMenuPosition(value);
  try {
    localStorage.setItem(MENU_STORAGE_KEY, next);
  } catch {
    // storage unavailable: the choice lasts for this visit
  }
  if (next === saved) return;
  saved = next;
  listeners.forEach((fn) => fn());
}

/** The saved place, whatever the screen (what Settings shows as chosen). */
export function useSavedMenuPosition() {
  return useSyncExternalStore(subscribe, getSaved, getSaved);
}

/**
 * Where the menu is on this screen ("bottom", "top" or "left"), with
 * data-menu set on the root to match. Called once, by the shell.
 */
export function useMenuPosition() {
  const { user } = useAuth();
  const signedIn = Boolean(user);
  const account = user?.preferences?.menu_position;

  // The account's place, whenever it loads or changes.
  useLayoutEffect(() => {
    if (signedIn) setSavedMenuPosition(account);
  }, [signedIn, account]);

  const wide = useMediaQuery(MENU_WIDE_QUERY);
  const position = effectiveMenuPosition(useSavedMenuPosition(), wide);

  useLayoutEffect(() => {
    const root = document.documentElement;
    applyMenuAttribute(root, position);
    return () => applyMenuAttribute(root, DEFAULT_MENU_POSITION);
  }, [position]);

  return position;
}

export default useMenuPosition;
