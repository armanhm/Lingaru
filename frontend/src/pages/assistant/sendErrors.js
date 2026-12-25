/*
 * What the alert says when a message of a chat page was not answered, in the
 * learner's language: why, then what became of it. The server's own texts are
 * English, so its status is read, not its words.
 */
export function sendErrorLine(t, err, fallback, { textBack = false, pictureGone = false, recordingKept = false, recordingElsewhere = false } = {}) {
  const why = {
    409: t("assistant.errors.stillAnswering"),
    422: t("assistant.errors.noWords"),
    503: t("assistant.errors.unavailable"),
  }[err.response?.status];
  return [
    why ?? fallback,
    textBack && t("assistant.errors.textBack"),
    pictureGone && t("assistant.errors.pictureGone"),
    recordingKept && t("assistant.errors.recordingKept"),
    recordingElsewhere && t("assistant.errors.recordingElsewhere"),
  ]
    .filter(Boolean)
    .join(" ");
}

/*
 * Focus goes back to the field once a message failed: the field was off while
 * it waited, so the focus is nowhere. It is never taken from another place the
 * learner has gone to meanwhile (a drawer, the list of chats).
 */
export function focusField(field) {
  const at = document.activeElement;
  const nowhere = !at || at === document.body || field?.closest("[data-composer]")?.contains(at);
  if (!field || !nowhere) return;
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}
