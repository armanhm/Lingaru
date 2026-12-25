/*
 * What this device keeps of one learner beyond their session, for when the
 * account is deleted: flashcard answers not sent yet, the word of the day,
 * the weather of their city, the last session whose steps were played.
 * The look of the app (theme, menu, language) is the device's and stays.
 */
const EVERY = ["sky-body", "lingaru-tz-detected"];

export function forgetLearner({ id, username }, storage = globalThis.localStorage) {
  const prefixes = [`word-of-day:${username}:`, "lingaru-played:"];
  const exact = new Set([...EVERY, `lingaru:flashcard-answers:${id}`]);
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) {
      if (exact.has(key) || prefixes.some((prefix) => key.startsWith(prefix))) storage.removeItem(key);
    }
  } catch {
    // storage unavailable: nothing was kept
  }
}
