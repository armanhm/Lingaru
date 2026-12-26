/*
 * The word that a badge was just earned, from the API client to the message
 * (components/BadgeMoment.jsx). The server puts `X-New-Badges` on the answer
 * to the request that earned one, whichever it was, so no page has to ask
 * after an answer.
 */
const HEADER = "X-New-Badges";
const listeners = new Set();

/** Reads an answer's headers (axios' or fetch's); an answer may have none. */
export function tellNewBadges(headers) {
  if (!headers?.get?.(HEADER)) return;
  for (const listener of listeners) listener();
}

/** Calls `listener` at every new badge; returns the way to stop. */
export function onNewBadges(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// An exam from its start screen to its review (App.jsx); not training.
export const isExamPath = (pathname) => /^\/exam-prep\/[^/]+\/exam\//i.test(pathname);
