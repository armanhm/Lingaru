import { useEffect, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { getStats } from "../api/gamification";
import { getSRSDueCards } from "../api/progress";
import { getRandomVocabulary, normalizeVocabResponse } from "../api/content";

// The due count is the number of cards the server sends back, at most this.
export const DUE_LIMIT = 50;

function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// One word per local day, per learner and language learned, kept on the device.
function wordKey(user) {
  return `word-of-day:${user?.username || ""}:${user?.target_language || "fr"}`;
}

function readWord(key) {
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    return stored && stored.date === localDate() && stored.word ? stored.word : null;
  } catch {
    return null;
  }
}

function keepWord(key, word) {
  try {
    localStorage.setItem(key, JSON.stringify({ date: localDate(), word }));
  } catch {
    // storage unavailable: a new word next visit
  }
}

/*
 * The data of the small home panels: the streak, the flashcards due and a
 * word of the day. The calls start together on mount and never wait for
 * anything else; each value stays null when its call fails or returns
 * nothing, so its panel stays hidden. The word is fetched once a day: later
 * visits that day read it back from the device.
 */
export function useHomeData() {
  const { user } = useAuth();
  const key = wordKey(user);
  const [streak, setStreak] = useState(null);
  const [due, setDue] = useState(null);
  const [fetched, setFetched] = useState(null); // { key, word }, for when storage fails

  useEffect(() => {
    let live = true;
    getStats()
      .then((res) => {
        const count = res.data?.current_streak;
        if (live && Number.isFinite(count)) setStreak(count);
      })
      .catch(() => {});
    getSRSDueCards(DUE_LIMIT)
      .then((res) => {
        const count = res.data?.count ?? res.data?.cards?.length;
        if (live && Number.isFinite(count)) setDue(count);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (readWord(key)) return undefined;
    let live = true;
    getRandomVocabulary(1)
      .then((res) => {
        const [entry] = normalizeVocabResponse(res.data);
        if (!entry?.french && !entry?.english) return;
        keepWord(key, entry);
        if (live) setFetched({ key, word: entry });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key]);

  const word = (fetched?.key === key ? fetched.word : null) ?? readWord(key);
  return { streak, due, word };
}
