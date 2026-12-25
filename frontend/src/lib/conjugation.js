// The conjugation questions, for the drill and the chat's card.

const PRONOUNS = ["je", "tu", "il/elle", "nous", "vous", "ils/elles"];

/**
 * What can be asked: { verb: { tense: [pronouns] } }. An answer without
 * `conjugations` (an older server) names verbs and tenses only: then each
 * verb is taken to have each tense, with the six pronouns.
 */
export function formsToAsk({ verbs = [], tenses = [], conjugations }) {
  if (conjugations) return conjugations;
  const all = Object.fromEntries(tenses.map((tense) => [tense, PRONOUNS]));
  return Object.fromEntries(verbs.map((verb) => [verb, all]));
}

/** What stands before a tense's name in a sentence: "au passé composé", "à l'imparfait". */
export function beforeTense(name) {
  return /^[aeiouéê]/i.test(name) ? "à l'" : "au ";
}

/** A form as it is written after its pronoun: "ai" after "j'" is "j'ai", other forms stay. */
export function writtenForm(pronoun, form) {
  if (pronoun !== "j'" || /^j['’]/i.test(form)) return form;
  return `j'${form}`;
}
