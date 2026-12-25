/*
 * What the learner has written or said in today's session but not sent yet,
 * by session and item: the text to write, the transcript of what they said, a
 * typed answer. The way from the session to the first page and back must not
 * lose it. It lives in this module's memory only, never in storage, an address
 * or a log, and it is gone once sent, when the learner signs out and when the
 * next day's session is read.
 */
const drafts = new Map();
const keyOf = (sessionId, itemId) => `${sessionId}:${itemId}`;

// Counts the sign-outs, so a text that arrives after one (a transcript the
// server was still writing down) is not kept for whoever signs in next.
let life = 0;
export const draftsLife = () => life;

/** The draft of an item, or "". */
export function readDraft(sessionId, itemId) {
  return drafts.get(keyOf(sessionId, itemId)) ?? "";
}

/** Keeps a draft; an empty one is dropped. Without a session (the review), nothing is kept. With `since` (draftsLife()), only while nobody has signed out since. */
export function keepDraft(sessionId, itemId, text, since = life) {
  if (sessionId == null || since !== life) return;
  if (text) drafts.set(keyOf(sessionId, itemId), text);
  else drafts.delete(keyOf(sessionId, itemId));
}

export function dropDraft(sessionId, itemId) {
  drafts.delete(keyOf(sessionId, itemId));
}

/** Puts away the drafts of every session but this one. */
export function keepOnlyDraftsOf(sessionId) {
  for (const key of drafts.keys()) if (!key.startsWith(`${sessionId}:`)) drafts.delete(key);
}

export function dropDrafts() {
  life += 1;
  drafts.clear();
}
