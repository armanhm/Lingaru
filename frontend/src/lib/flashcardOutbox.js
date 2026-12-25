/*
 * The flashcard answers on their way to the server. An answer is kept on the
 * device first, then sent, and forgotten once the server has it: so none is
 * lost without a connection or when the page is closed, and each counts once
 * (the server knows an answer by its `ref`).
 *
 * - Oldest first, one at a time: an answer that arrives after a later one of
 *   the same card would only be practice.
 * - An answer that had to wait carries its time (`answeredAt`), so it counts
 *   for the day it was given; one sent at once does not.
 * - Undo drops an answer that was never sent. One sent without a reply counts
 *   as sent: it is not sent again, and the undo goes to the server, which says
 *   404 when it never had the answer.
 * - Without a reply everything waits. A server error (5xx) holds back that
 *   card only. Any other refusal is final: the answer is dropped and counted
 *   (`refused`).
 *
 * Only ids, ratings and times are kept, never a word. One key per learner, and
 * a stopped outbox sends nothing, so answers never go out as someone else.
 */
const KEY = "lingaru:flashcard-answers:";
const RETRY_MS = 15000;
// An answer older than this when it first goes out had to wait.
const LATE_MS = 5000;
// The session is over, or too many requests: try again later.
const LATER = new Set([401, 403, 408, 429]);

const valid = (op) => op && typeof op === "object" && op.ref && op.cardId && (op.undo || (op.rating && op.at));

export function createFlashcardOutbox({
  id,
  storage,
  review,
  undo,
  now = () => Date.now(),
  isOnline = () => globalThis.navigator?.onLine !== false,
  newRef,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  const key = `${KEY}${id}`;
  const listeners = new Set();
  let memory = null; // stands in where the browser keeps nothing
  let running = null;
  let stopped = false;
  let timer = null;
  let refused = 0;

  // Read from storage each time, so two tabs do not undo each other's writes.
  const read = () => {
    if (memory) return memory;
    try {
      const kept = JSON.parse(storage.getItem(key) ?? "[]");
      return Array.isArray(kept) ? kept.filter(valid) : [];
    } catch {
      return [];
    }
  };
  const write = (ops) => {
    try {
      if (ops.length) storage.setItem(key, JSON.stringify(ops));
      else storage.removeItem(key);
      memory = null;
    } catch {
      memory = ops;
    }
  };

  // Whether what is left could not be sent, rather than being on its way.
  let stuck = read().length > 0;
  let snapshot = null;
  const count = () => ({ waiting: stuck ? read().filter((op) => !op.undo).length : 0, refused });
  const emit = () => {
    const next = count();
    if (snapshot && next.waiting === snapshot.waiting && next.refused === snapshot.refused) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const same = (a, b) => a.ref === b.ref && Boolean(a.undo) === Boolean(b.undo);
  const remove = (op) => write(read().filter((other) => !same(other, op)));

  // Sends one, and says what is next: "sent", "later" (stop here) or "hold".
  const send = async (op) => {
    const late = op.tried || now() - Date.parse(op.at) > LATE_MS;
    write(read().map((other) => (same(other, op) ? { ...other, tried: true } : other)));
    try {
      if (op.undo) await undo({ cardId: op.cardId, ref: op.ref });
      else await review({ cardId: op.cardId, rating: op.rating, ref: op.ref, answeredAt: late ? op.at : undefined });
    } catch (error) {
      const status = error?.response?.status;
      if (!status || LATER.has(status)) return "later";
      if (status >= 500) return "hold";
      if (!op.undo) refused += 1;
    }
    remove(op);
    return "sent";
  };

  const run = async () => {
    // Yield first, so flush() has set `running` before this can end.
    await null;
    const held = new Set();
    try {
      while (!stopped && isOnline()) {
        const op = read().find((next) => !held.has(next.cardId));
        if (!op) break;
        const outcome = await send(op);
        if (outcome === "later") break;
        if (outcome === "hold") held.add(op.cardId);
        emit();
      }
    } finally {
      running = null;
      stuck = read().length > 0;
      clearTimer(timer);
      timer = stuck && !stopped ? setTimer(flush, RETRY_MS) : null;
      emit();
    }
  };

  // Resolves once everything is sent, or as much as can be for now.
  function flush() {
    if (running) return running;
    if (stopped || !read().length) return Promise.resolve();
    running = run();
    return running;
  }

  return {
    /** Keeps an answer and sends it; gives its ref. */
    add({ cardId, rating }) {
      const ref = newRef();
      write([...read(), { ref, cardId, rating, at: new Date(now()).toISOString() }]);
      flush();
      emit();
      return ref;
    },
    /** Takes an answer back, on the device or on the server. */
    undo({ cardId, ref }) {
      const ops = read();
      const kept = ops.find((op) => op.ref === ref && !op.undo);
      const rest = ops.filter((op) => op !== kept);
      const neverSent = kept && !kept.tried;
      write(neverSent ? rest : [...rest, { ref, cardId, undo: true, at: new Date(now()).toISOString() }]);
      flush();
      emit();
    },
    /** The cards whose answers are still here: the server does not know them yet. */
    waitingCards: () => new Set(read().filter((op) => !op.undo).map((op) => op.cardId)),
    flush,
    start() {
      stopped = false;
      globalThis.addEventListener?.("online", flush);
      flush();
    },
    stop() {
      stopped = true;
      clearTimer(timer);
      globalThis.removeEventListener?.("online", flush);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      snapshot ??= count();
      return snapshot;
    },
  };
}
