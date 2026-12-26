/*
 * Our notes exist for both languages. A learner sees the notes of the
 * language they learn: the English ones are known by their number, with a
 * date, the French ones by their title.
 */

/** The language of the notes this learner sees: "fr" or "en". */
export const notesLanguage = (user) => (user?.target_language === "fr" ? "fr" : "en");

/** How a note is called: { text, lang }, `lang` only for a title in the note's own language. */
export function noteName(note, language, t) {
  const title = note.title?.trim();
  if (language === "fr" && title) return { text: title, lang: "fr" };
  return { text: t("ourNotes.detail.noteHeader", { number: note.note_number ?? note.number ?? note.id }) };
}
