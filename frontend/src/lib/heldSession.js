/*
 * What the server sent at the start of a grammar or exam practice session, handed from
 * the page that starts it to the page that shows it, in sessionStorage
 * (`grammar_session_<id>`, `exam_session_<id>`), so the first question shows at once,
 * without a request. It holds no answers, so it is for that one showing only: the page
 * drops it as it shows (useReopenedSession), and a reload, a restored or a duplicated tab
 * reads the session from the server, as a new tab does. Storage that is full or blocked
 * loses nothing for the same reason.
 */
const keyOf = (kind, id) => `${kind}_session_${id}`;
const QUESTIONS = { grammar: "items", exam: "exercises" };

export function holdSession(kind, payload) {
  try {
    sessionStorage.setItem(keyOf(kind, payload.session_id), JSON.stringify(payload));
  } catch {
    // The page reads it from the server instead.
  }
}

/** The held session, or null: none, unreadable, or without a question. */
export function heldSession(kind, id) {
  try {
    const payload = JSON.parse(sessionStorage.getItem(keyOf(kind, id)));
    return payload?.[QUESTIONS[kind]]?.length ? payload : null;
  } catch {
    return null;
  }
}

export function dropHeldSession(kind, id) {
  try {
    sessionStorage.removeItem(keyOf(kind, id));
  } catch {
    // storage unavailable: nothing is held
  }
}
