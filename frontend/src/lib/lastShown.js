/*
 * What the first page showed last, in this tab: the minutes of the ring, the
 * values of the compass, the pieces of the path. Back from the session, each
 * moves from there to what is new, so only what changed moves. In memory only.
 */
const shown = new Map();

export const lastShown = (name) => shown.get(name) ?? null;
export const remember = (name, values) => void shown.set(name, values);
export const forgetShown = () => shown.clear();
