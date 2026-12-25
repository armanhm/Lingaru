/*
 * The answers of today's session still on their way to the server, whichever
 * page is open. A learner may leave the session page right after an answer:
 * the first page then reads its numbers once at once, and once more when
 * these are saved (useTodaySession), so it never keeps numbers from before
 * the last answer.
 */
const onTheirWay = new Set();

/** Remembers a save until it succeeds or fails; gives the same promise back. */
export function trackSave(save) {
  onTheirWay.add(save);
  const forget = () => onTheirWay.delete(save);
  Promise.resolve(save).then(forget, forget);
  return save;
}

/** A promise for when every save now on its way has ended, or null when there is none. */
export function savesEnded() {
  return onTheirWay.size > 0 ? Promise.allSettled([...onTheirWay]) : null;
}
