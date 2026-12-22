/**
 * Build a concise, factual 1-line personalization cue for Today's header from
 * the session's real data (returning mistakes, target points and article topic).
 * Returns an empty string when there is nothing concrete to say.
 */
export function sessionReasonLine(t, { returningMistakes = 0, targets = [], topicPhrase = "" } = {}) {
  const mistakes = Number(returningMistakes) || 0;
  const targetCount = (targets || []).filter((point) => point?.label_fr).length;
  const topic = (topicPhrase || "").trim();

  if (mistakes > 0 && topic) {
    return t("today.summary.mistakesAndTopic", { count: mistakes, topic });
  }
  if (mistakes > 0) {
    return t("today.summary.mistakesOnly", { count: mistakes });
  }
  if (targetCount > 0 && topic) {
    return t("today.summary.targetsAndTopic", { count: targetCount, topic });
  }
  if (targetCount > 0) {
    return t("today.summary.targetsOnly", { count: targetCount });
  }
  if (topic) {
    return t("today.summary.topicOnly", { topic });
  }
  return "";
}
