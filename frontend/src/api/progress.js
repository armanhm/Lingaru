import client from "./client";

export const getSRSDueCards = (limit = 20) =>
  client.get("/progress/srs/due/", { params: { limit } });

export const submitSRSReview = (cardId, quality) =>
  client.post("/progress/srs/review/", { card_id: cardId, quality });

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

// Save a tapped word to the learner's own flashcards, with the sentence it
// was read in. Answers { id, saved: true, created }.
export const saveWordToFlashcards = ({ word, meaning, example, source, sourceId }) =>
  client.post("/progress/srs/cards/", { word, meaning, example, source, source_id: sourceId });

// Which of a page's words the learner has saved: { saved: [...] }, the
// words as given. One request per page.
export const getSavedWords = (words) =>
  client.get("/progress/srs/cards/saved/", { params: new URLSearchParams(words.map((w) => ["words", w])) });
