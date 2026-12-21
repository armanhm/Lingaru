/**
 * The label of an XP entry, from the locale's `gamification.activities`.
 *
 * The backend writes fixed types ("quiz_perfect") and prefixed families:
 * `mini_game_<game>`, `exam_<section>_<mode>` and `grammar_<mode>`. The exact
 * key wins; then the longest key that is a whole-word prefix of the type
 * ("exam_co" for "exam_CO_mock", "mini_game" for an untranslated game); the
 * server's own label (`fallback`) only for a type nobody knows. Case is
 * ignored (exam sections arrive upper-case).
 */
export function activityLabel(type, labels, fallback) {
  const key = String(type ?? "").toLowerCase();
  if (key && typeof labels?.[key] === "string") return labels[key];
  let best = "";
  for (const k of Object.keys(labels ?? {})) {
    if (k.length > best.length && key.startsWith(`${k}_`) && typeof labels[k] === "string") best = k;
  }
  return best ? labels[best] : fallback;
}
