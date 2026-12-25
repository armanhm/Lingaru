import { useEffect, useSyncExternalStore } from "react";
import { submitSRSReview, undoSRSReview } from "../api/progress";
import { useAuth } from "../contexts/AuthContext";
import { createFlashcardOutbox } from "../lib/flashcardOutbox";

// Unique enough to name an answer. randomUUID is missing on a page served
// without https (the app opened from a phone at home).
function newRef() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, "0")).join("");
}

// One per learner on this page, so the shell and the pages share the queue.
const outboxes = new Map();

function outboxOf(id) {
  if (!outboxes.has(id)) {
    outboxes.set(id, createFlashcardOutbox({
      id,
      // Asked for at each use: only reading it may throw where storage is off.
      storage: {
        getItem: (key) => localStorage.getItem(key),
        setItem: (key, value) => localStorage.setItem(key, value),
        removeItem: (key) => localStorage.removeItem(key),
      },
      review: submitSRSReview,
      undo: undoSRSReview,
      newRef,
    }));
  }
  return outboxes.get(id);
}

/** The learner's flashcard answers on their way: the outbox, and how many wait or were refused. */
export function useFlashcardOutbox() {
  const { user } = useAuth();
  const outbox = outboxOf(user?.id ?? "me");
  const { waiting, refused } = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot);
  return { outbox, waiting, refused };
}

/** For the shell: sends what an earlier visit left, on any page, and stops when the learner goes. */
export function useSendFlashcardAnswers() {
  const { user } = useAuth();
  const id = user?.id;
  useEffect(() => {
    if (id == null) return undefined;
    const outbox = outboxOf(id);
    outbox.start();
    return outbox.stop;
  }, [id]);
}
