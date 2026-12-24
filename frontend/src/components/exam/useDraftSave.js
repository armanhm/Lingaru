import { useCallback, useEffect, useRef, useState } from "react";
import { saveExamDraft, saveExamDraftOnHide } from "../../api/examPrep";

const DEBOUNCE_MS = 3000;
// The longest a change waits while the typing never pauses.
const MAX_WAIT_MS = 15_000;
// The waits between retries; the last one repeats.
const BACKOFF_MS = [2000, 5000, 10_000];
// The server says no draft will be taken any more.
const CLOSED_CODES = ["completed", "deadline_passed"];

const newBox = (sessionId) => ({
  sessionId,
  // exercise id -> { text, dirty, failed, heldByPause, sent: { seq, text, pending, onHide, promise } }
  // (heldByPause: the last failure was a 409 "paused")
  entries: new Map(),
  closed: false,
  disposed: false,
  maxWait: null,
  retry: null,
  attempt: 0,
});

const someEntry = (box, test) => [...box.entries.values()].some(test);

function stateOf(box) {
  if (box.closed) return "idle";
  if (someEntry(box, (e) => e.dirty && e.failed)) return "retrying";
  if (someEntry(box, (e) => e.sent?.pending)) return "saving";
  if (someEntry(box, (e) => e.dirty) || !someEntry(box, (e) => e.sent)) return "idle";
  return "saved";
}

/**
 * Autosaves a writing exam's texts: 3 s after the last change (at the latest
 * 15 s after the first unsaved one), on `flush()` and when the page is hidden.
 * Each send carries a higher `seq` than the one before, starting above
 * `initialSeq` (the highest resumed seq). The save on hide is a keepalive
 * request, so it still reaches the server when the page is being closed.
 *
 * A reply with `stored: false` (the server keeps an equal or newer seq from
 * another page) means this text was not kept: it stays unsaved and is sent
 * again above the server's seq.
 *
 * A failed save is retried after 2, 5, 10 and then every 10 seconds, and the
 * text stays unsaved until the server takes it. That includes a save refused
 * with 409 "paused": it is retried while `enabled`, and `flush()` sends it at
 * once after the test resumes. On 409 "completed" or "deadline_passed" saving
 * stops and `onClosed(code)` is called.
 *
 * `enabled` gates the automatic saves only; `flush()` always sends what is
 * unsaved and resolves to whether everything is now saved. `heldByPause()`
 * says whether every unsaved text was last refused only because the test is
 * paused on the server (it then waits for the unpause, and nothing else is
 * wrong).
 *
 * Returns { state: "idle" | "saving" | "saved" | "retrying", unsaved, flush, heldByPause }.
 */
export function useDraftSave({ sessionId, exerciseId, text, enabled, initialSeq = 0, onClosed }) {
  const [view, setView] = useState({ state: "idle", unsaved: false });
  const boxRef = useRef(null);
  const seqRef = useRef(0);
  const live = useRef({ enabled, initialSeq, onClosed });

  useEffect(() => {
    live.current = { enabled, initialSeq, onClosed };
  });

  const publish = useCallback((box) => {
    if (box !== boxRef.current || box.disposed) return;
    const state = stateOf(box);
    const unsaved = someEntry(box, (e) => e.dirty);
    setView((v) => (v.state === state && v.unsaved === unsaved ? v : { state, unsaved }));
  }, []);

  // Sends every unsaved text that is not already on its way; `onHide`, by
  // the request that outlives the page.
  const sendAll = useCallback(
    function sendAll(box, { onHide = false } = {}) {
      const scheduleRetry = () => {
        if (box.disposed || box.retry !== null) return;
        const delay = BACKOFF_MS[Math.min(box.attempt, BACKOFF_MS.length - 1)];
        box.attempt += 1;
        box.retry = setTimeout(() => {
          box.retry = null;
          if (live.current.enabled) sendAll(box);
        }, delay);
      };

      const send = (exerciseId, entry) => {
        // A save on its way is waited for, unless the page is going and it
        // would not outlive it.
        const onItsWay = entry.sent?.pending && entry.sent.text === entry.text;
        if (onItsWay && (entry.sent.onHide || !onHide)) return entry.sent.promise;
        seqRef.current = Math.max(seqRef.current, live.current.initialSeq) + 1;
        const sent = { seq: seqRef.current, text: entry.text, pending: true, onHide };
        entry.sent = sent;
        const failed = () => {
          entry.failed = true;
          scheduleRetry();
        };
        const save = onHide ? saveExamDraftOnHide : saveExamDraft;
        sent.promise = save(box.sessionId, { exerciseId, text: sent.text, seq: sent.seq })
          .then(
            ({ data }) => {
              // A later send of this text is in charge.
              if (entry.sent !== sent) return;
              sent.pending = false;
              // The server kept an equal or newer seq from another page and
              // not this text: it is sent again above that seq.
              if (data.stored === false || data.saved_seq > sent.seq) {
                seqRef.current = Math.max(seqRef.current, data.saved_seq);
                entry.heldByPause = false;
                failed();
                return;
              }
              entry.failed = false;
              entry.heldByPause = false;
              entry.dirty = entry.text !== sent.text;
              if (!someEntry(box, (e) => e.failed)) {
                clearTimeout(box.retry);
                box.retry = null;
                box.attempt = 0;
              }
            },
            (error) => {
              const code = error?.response?.status === 409 && error.response.data?.code;
              if (CLOSED_CODES.includes(code)) {
                if (box.closed) return;
                box.closed = true;
                clearTimeout(box.retry);
                box.retry = null;
                if (!box.disposed) live.current.onClosed?.(code);
                return;
              }
              if (entry.sent !== sent) return;
              sent.pending = false;
              entry.heldByPause = code === "paused";
              failed();
            },
          )
          .finally(() => publish(box));
        return sent.promise;
      };

      // Whatever is unsaved goes out now: the next change starts a new wait.
      clearTimeout(box.maxWait);
      box.maxWait = null;
      if (box.closed) return Promise.resolve([]);
      const sends = [...box.entries]
        .filter(([, entry]) => entry.dirty)
        .map(([id, entry]) => send(id, entry));
      publish(box);
      return Promise.all(sends);
    },
    [publish],
  );

  const flush = useCallback(async () => {
    const box = boxRef.current;
    if (!box) return true;
    await sendAll(box);
    return !someEntry(box, (e) => e.dirty);
  }, [sendAll]);

  const heldByPause = useCallback(() => {
    const box = boxRef.current;
    const unsaved = box ? [...box.entries.values()].filter((e) => e.dirty) : [];
    return unsaved.length > 0 && unsaved.every((e) => e.failed && e.heldByPause);
  }, []);

  // One box of unsaved texts per session. Leaving it sends what is left.
  useEffect(() => {
    const box = newBox(sessionId);
    boxRef.current = box;
    const onHide = () => {
      if (document.visibilityState === "hidden" && live.current.enabled) {
        sendAll(box, { onHide: true });
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      box.disposed = true;
      clearTimeout(box.retry);
      box.retry = null;
      sendAll(box);
    };
  }, [sessionId, sendAll]);

  useEffect(() => {
    const box = boxRef.current;
    if (box.closed || exerciseId == null) return undefined;
    const entry = box.entries.get(exerciseId);
    let changed = false;
    if (!entry) {
      // The first text seen once enabled is what the server already has.
      if (enabled) box.entries.set(exerciseId, { text, dirty: false, failed: false, sent: null });
    } else if (entry.text !== text) {
      entry.text = text;
      entry.dirty = true;
      changed = true;
    }
    publish(box);
    // Not cleared by the next change, unlike the timer below.
    if (changed && enabled && box.maxWait === null) {
      box.maxWait = setTimeout(() => {
        box.maxWait = null;
        if (live.current.enabled) sendAll(box);
      }, MAX_WAIT_MS);
    }
    if (!enabled || !someEntry(box, (e) => e.dirty)) return undefined;
    const timer = setTimeout(() => sendAll(box), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [sessionId, exerciseId, text, enabled, publish, sendAll]);

  return { ...view, flush, heldByPause };
}
