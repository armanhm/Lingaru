import client from "./client";

export const getMistakesByPoint = ({ days = 30 } = {}) =>
  client.get("/core/mistakes/by-point/", { params: { days } });

// Only the Today page passes `open: true`: that marks the session as opened. The dashboard
// widget's plain GET is a glance and does not count.
export const getToday = ({ open = false } = {}) =>
  client.get("/core/today/", open ? { params: { open: 1 } } : undefined);

// `sessionId` is the id GET /core/today/ returned; a true_false answer is a boolean.
export const answerToday = (sessionId, itemId, answer) =>
  client.post("/core/today/answer/", { session_id: sessionId, item_id: itemId, answer });

// kind "not_useful": { item_id, value }; "rating": { value }; "less_topic": { value }.
// Answers { not_useful, rating, less_topic }.
export const sendFeedback = (sessionId, kind, extra = {}) =>
  client.post("/core/today/feedback/", { session_id: sessionId, kind, ...extra });

export const getInterests = () => client.get("/core/interests/");

// Either { picked: [topics] } (not empty) or { skip: true }.
export const saveInterests = (body) => client.post("/core/interests/", body);

export const toggleInterest = (topic, picked) => client.patch("/core/interests/", { topic, picked });

// Review: { due, next_due_at, has_practised, open_review_id } for Today's line.
export const getReviewSummary = () => client.get("/core/review/");

// mode "due" or "weakest"; resumes today's unfinished review. 409 when there is nothing to review.
export const startReview = (mode) => client.post("/core/review/", { mode });

export const getReview = (id) => client.get(`/core/review/${id}/`);

// Answers { correct, result, summary }.
export const answerReview = (id, itemId, answer) =>
  client.post(`/core/review/${id}/answer/`, { item_id: itemId, answer });

// "Not useful" (value true) and its undo; answers { not_useful }.
export const reviewFeedback = (id, itemId, value) =>
  client.post(`/core/review/${id}/feedback/`, { item_id: itemId, value });
