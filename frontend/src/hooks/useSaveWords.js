import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getSavedWords, saveWordToFlashcards } from "../api/progress";

/**
 * "Save to flashcards" for the words a reading page marks (the article, the
 * lesson): a word card action that saves the tapped word to the learner's
 * own flashcards, with the sentence it was read in as its example.
 *
 * `words` are the page's marked words, `source` ("news" or "lesson") and
 * `sourceId` the page they come from. The hook asks once per page which of
 * them the learner has already saved (not when there are none; a failure
 * leaves every word ready and says nothing).
 *
 * `saveAction(item)` gives the action for `item.text`, for WordCard's
 * `actions`: "Saved" and done once saved; busy while its save runs (a second
 * tap sends nothing); on a failure, ready again with a quiet note. Its
 * `onClick(item, { sentence })` saves the word. The state lives with the
 * page, so a card closed and opened again still reads "Saved". It belongs
 * to one page: another `source` or `sourceId` starts with every word ready
 * (a save still running for the page before changes nothing here).
 */

// The backend's fold, so a word reads as saved whatever its case or form.
const fold = (word) =>
  String(word || "")
    .normalize("NFC")
    .replace(/\u2019/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

// One page's key for a word: its source, its id and the folded word.
const pageKey = (source, sourceId, word) => JSON.stringify([source ?? null, sourceId ?? null, fold(word)]);

export function useSaveWords({ words, source, sourceId }) {
  const { t } = useTranslation();
  // Page key -> "busy" | "done" | "error". Keyed by the page, so another
  // page reads none of this one's states.
  const [states, setStates] = useState(() => new Map());
  const running = useRef(new Set());

  const setState = useCallback((key, state) => {
    setStates((current) => new Map(current).set(key, state));
  }, []);

  // A new array with the same words asks nothing more; another page asks again.
  const wordsKey = JSON.stringify(words || []);
  useEffect(() => {
    const list = JSON.parse(wordsKey).filter((word) => typeof word === "string" && word.trim());
    if (list.length === 0) return undefined;
    let live = true;
    getSavedWords(list)
      .then((res) => {
        if (!live) return;
        const saved = res?.data?.saved || [];
        setStates((current) => {
          const next = new Map(current);
          for (const word of saved) next.set(pageKey(source, sourceId, word), "done");
          return next;
        });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [wordsKey, source, sourceId]);

  const save = useCallback(
    async (item, { sentence } = {}) => {
      if (!fold(item?.text)) return;
      const key = pageKey(source, sourceId, item.text);
      if (running.current.has(key)) return;
      running.current.add(key);
      setState(key, "busy");
      try {
        await saveWordToFlashcards({ word: item.text, meaning: item.meaning, example: sentence || "", source, sourceId });
        setState(key, "done");
      } catch {
        setState(key, "error");
        running.current.delete(key);
      }
    },
    [source, sourceId, setState],
  );

  const saveAction = useCallback(
    (item) => {
      const state = states.get(pageKey(source, sourceId, item?.text)) || "ready";
      const onClick = (tapped, context) => (state === "done" ? Promise.resolve() : save(tapped || item, context));
      if (state === "done") return { label: t("reading.saved"), state, onClick };
      if (state === "error") return { label: t("reading.saveToFlashcards"), state, note: t("reading.saveFailed"), onClick };
      return { label: t("reading.saveToFlashcards"), state, onClick };
    },
    [states, save, source, sourceId, t],
  );

  return { saveAction };
}

export default useSaveWords;
