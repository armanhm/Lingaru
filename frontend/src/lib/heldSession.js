/*
 * A grammar or exam practice session this tab holds: what the server sent at its start,
 * in sessionStorage (`grammar_session_<id>`, `exam_session_<id>`), so a reload shows it at
 * once. A tab that holds nothing reads the session from the server (useReopenedSession).
 * Storage that is full or blocked loses nothing for the same reason.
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
