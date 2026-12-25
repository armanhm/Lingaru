/*
 * The flashcard answers on their way to the server. An answer is kept on the
 * device first, then sent, and forgotten once the server has it: so none is
 * lost without a connection or when the page is closed, and each counts once
 * (the server knows an answer by its `ref`).
 *
 * - Oldest first, one at a time: an answer that arrives after a later one of
 *   the same card would only be practice.
 * - Only while its own learner is signed in (`isOwner`): another tab may have
 *   signed in someone else, and then the queue waits.
 * - Sent whatever the browser says of the connection: a server at home answers
 *   without the internet. Being back online only brings the next try forward.
 * - An answer or an undo that had to wait carries its time (`answeredAt`,
 *   `undoneAt`), so it counts for its own day; one sent at once does not.
 * - Undo drops an answer that was never sent. One sent without a reply counts
 *   as sent: it is not sent again, and the undo goes to the server, which says
 *   404 when it never had the answer.
 * - Without a reply everything waits. A server error (5xx) holds back that
 *   card only. Any other refusal is final: the answer is dropped and counted
 *   (`refused`), and so is an undo (`undoRefused`), until `clearRefused`.
 *
 * Only ids, ratings and times are kept, never a word. One key per learner, and
 * a stopped outbox sends nothing.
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
  isOwner = () => true,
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
  const refused = new Set(); // the refs of answers the server refused
  let undoRefused = 0;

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
  const count = () => ({
    waiting: stuck ? read().filter((op) => !op.undo).length : 0,
    refused: refused.size,
    undoRefused,
  });
  const emit = () => {
    const next = count();
    if (snapshot && Object.keys(next).every((name) => next[name] === snapshot[name])) return;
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
      const at = late ? op.at : undefined;
      if (op.undo) await undo({ cardId: op.cardId, ref: op.ref, undoneAt: at });
      else await review({ cardId: op.cardId, rating: op.rating, ref: op.ref, answeredAt: at });
    } catch (error) {
      const status = error?.response?.status;
      if (!status || LATER.has(status)) return "later";
      if (status >= 500) return "hold";
      if (op.undo) {
        // 404: the server never had the answer, so there is nothing to take back.
        if (status !== 404) undoRefused += 1;
      } else if (read().some((other) => same(other, op))) {
        // Else it was taken back meanwhile.
        refused.add(op.ref);
      }
    }
    remove(op);
    return "sent";
  };

  const run = async () => {
    // Yield first, so flush() has set `running` before this can end.
    await null;
    const held = new Set();
    try {
      while (!stopped) {
        const op = read().find((next) => !held.has(next.cardId));
        if (!op || !isOwner()) break;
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
    if (stopped) return Promise.resolve();
    if (!read().length) {
      // Another tab may have sent what this one could not.
      stuck = false;
      emit();
      return Promise.resolve();
    }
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
      if (refused.delete(ref)) {
        // The server does not have it.
        emit();
        return;
      }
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
    /** What was refused has been said. */
    clearRefused() {
      refused.clear();
      undoRefused = 0;
      emit();
    },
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
