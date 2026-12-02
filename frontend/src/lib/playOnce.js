/*
 * Whether a motion sequence should play for this event: true the first time
 * `id` is seen for `name`, false after that, across tabs and reloads. Only the
 * last id is kept for each name (`lingaru-played:<name>`), so storage never
 * grows. When storage cannot be read or written, the motion plays: it never
 * blocks anything, so playing again is the safe side.
 */
export function playOnce(name, id) {
  const key = `lingaru-played:${name}`;
  const value = String(id);
  try {
    if (localStorage.getItem(key) === value) return false;
    localStorage.setItem(key, value);
  } catch {
    return true;
  }
  return true;
}
