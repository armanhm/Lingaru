import client from "./client";

// Today's flashcards: { cards, count, plan }, the reviews first, then the new
// words (docs/specs/progress-srs.md). `more` asks for that many beyond the day.
export const getFlashcards = ({ more } = {}) =>
  client.get("/progress/srs/due/", { params: more ? { more } : {} });

// The same plan without its cards, for a page that only counts them.
export const getFlashcardPlan = () => client.get("/progress/srs/due/", { params: { limit: 0 } });

// A send without a reply by then counts as unknown and is sent again.
const SRS_TIMEOUT_MS = 15000;

// One answer: "again", "hard" or "good". `ref` names it, so that it counts once
// however often it is sent; `answeredAt` dates one that had to wait. Pages send
// theirs through the outbox (hooks/useFlashcardOutbox.js).
export const submitSRSReview = ({ cardId, rating, ref, answeredAt }) =>
  client.post(
    "/progress/srs/review/",
    { card_id: cardId, rating, ref, answered_at: answeredAt },
    { timeout: SRS_TIMEOUT_MS },
  );

// Takes the answer named `ref` back, the card's latest one of its day;
// `undoneAt` dates an undo that had to wait.
export const undoSRSReview = ({ cardId, ref, undoneAt }) =>
  client.post("/progress/srs/undo/", { card_id: cardId, ref, undone_at: undoneAt }, { timeout: SRS_TIMEOUT_MS });

export const getMistakes = (params = {}) =>
  client.get("/progress/mistakes/", { params });

// One mini-game round's wrong answers, once at its end: { source: the
// game, mistakes: [{ vocabulary_id, prompt, user_answer, correct_answer,
// mistake_type }] }. Answers { saved }.
export const saveGameMistakes = (source, mistakes) =>
  client.post("/progress/mistakes/", { source, mistakes });

export const markMistakesReviewed = (mistakeIds) =>
  client.post("/progress/mistakes/reviewed/", { mistake_ids: mistakeIds });

export const getConjugationVerbs = () =>
  client.get("/progress/conjugation/verbs/");

export const checkConjugation = (verb, tense, subject, answer) =>
  client.post("/progress/conjugation/check/", { verb, tense, subject, answer });

export const completeLesson = (lessonId, score, totalQuestions) =>
  client.post(`/progress/lessons/${lessonId}/complete/`, {
    score,
    total_questions: totalQuestions,
  });

export const getTopicProgress = (topicId) =>
  client.get(`/progress/topics/${topicId}/`);

// The number of mistakes in the journal not yet reviewed.
export const getOpenMistakeCount = () =>
  client.get("/progress/mistakes/", { params: { reviewed: "false" } }).then((res) => res.data.count);

// Part of the Progress page waits for these numbers, so they have this long.
const KNOWN_WORDS_TIMEOUT_MS = 4000;

// How well the learner knows the words they started: { total, mastered,
// groups: [{ key, count }], hardest: [{ id, word, translation }] }.
export const getKnownWords = () =>
  client.get("/progress/srs/words/", { timeout: KNOWN_WORDS_TIMEOUT_MS });

// Save a tapped word to the learner's own flashcards, with the sentence it
// was read in. Answers { id, saved: true, created }.
export const saveWordToFlashcards = ({ word, meaning, example, source, sourceId }) =>
  client.post("/progress/srs/cards/", { word, meaning, example, source, source_id: sourceId });

// Which of a page's words the learner has saved: { saved: [...] }, the
// words as given. One request per page.
export const getSavedWords = (words) =>
  client.get("/progress/srs/cards/saved/", { params: new URLSearchParams(words.map((w) => ["words", w])) });
