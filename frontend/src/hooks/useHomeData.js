import { useEffect, useState } from "react";
import { getStats } from "../api/gamification";
import { getSRSDueCards } from "../api/progress";
import { getRandomVocabulary, normalizeVocabResponse } from "../api/content";

// The due count is the number of cards the server sends back, at most this.
export const DUE_LIMIT = 50;

/*
 * The data of the small home panels: the streak, the flashcards due and a
 * word of the day. The three calls start together on mount and never wait
 * for anything else; each value stays null when its call fails or returns
 * nothing, so its panel stays hidden.
 */
export function useHomeData() {
  const [streak, setStreak] = useState(null);
  const [due, setDue] = useState(null);
  const [word, setWord] = useState(null);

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
    getRandomVocabulary(1)
      .then((res) => {
        const [entry] = normalizeVocabResponse(res.data);
        if (live && entry?.french) setWord(entry);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return { streak, due, word };
}
