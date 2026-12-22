import client from "./client";

export const getMistakesByPoint = ({ days = 30 } = {}) =>
  client.get("/core/mistakes/by-point/", { params: { days } });

// Only the Today page passes `open: true`: that marks the session as opened. The dashboard
// widget's plain GET is a glance and does not count.
export const getToday = ({ open = false } = {}) =>
  client.get("/core/today/", open ? { params: { open: 1 } } : undefined);

// Aggregated widget data for Today (French learners only): daily_goal, rhythm, daily_pick.
export const getHome = () => client.get("/core/home/");

// `sessionId` is the id GET /core/today/ returned; a true_false answer is a boolean.
export const answerToday = (sessionId, itemId, answer) =>
  client.post("/core/today/answer/", { session_id: sessionId, item_id: itemId, answer });

// kind "not_useful": { item_id, value }; "rating": { value }; "less_topic": { value }.
// Answers { not_useful, rating, less_topic }.
export const sendFeedback = (sessionId, kind, extra = {}) =>
  client.post("/core/today/feedback/", { session_id: sessionId, kind, ...extra });

// Writing and speaking. body: { text } or { skip: true }. Answers the item
// { id, kind, prompt, answer: { id, status, given, mark } }; 400 { detail } for a
// text too short or too long. The first answer wins: a repeat returns it.
export const sendPractice = (sessionId, itemId, body) =>
  client.post("/core/today/practice/", { session_id: sessionId, item_id: itemId, ...body });

// The same item payload, to check whether a pending answer is marked yet.
export const getPractice = (answerId) => client.get(`/core/today/practice/${answerId}/`);

export const getInterests = () => client.get("/core/interests/");

// Either { picked: [topics] } (not empty) or { skip: true }.
export const saveInterests = (body) => client.post("/core/interests/", body);

export const toggleInterest = (topic, picked) => client.patch("/core/interests/", { topic, picked });

// Review: { due, next_due_at, has_practised, open_review_id } for Today's line.
export const getReviewSummary = () => client.get("/core/review/");

// The TCF report (target, sections, came back, points). 404 { code: "no_target" } for a
// learner of French without a target.
export const getReport = () => client.get("/core/report/");

// mode "due" or "weakest"; resumes today's unfinished review. 409 when there is nothing to review.
export const startReview = (mode) => client.post("/core/review/", { mode });

export const getReview = (id) => client.get(`/core/review/${id}/`);

// Answers { correct, result, summary }.
export const answerReview = (id, itemId, answer) =>
  client.post(`/core/review/${id}/answer/`, { item_id: itemId, answer });

// "Not useful" (value true) and its undo; answers { not_useful }.
export const reviewFeedback = (id, itemId, value) =>
  client.post(`/core/review/${id}/feedback/`, { item_id: itemId, value });

// Follow-ups. body: { session_kind: "daily" | "review", session_id, item_id (null for
// the text), kind: "ask" | "more", question (for "ask") }. 201 with the follow-up; 429
// { detail, code: "running" | "daily_limit" }.
export const askFollowUp = (body) => client.post("/core/followups/", body);

// { id, item_id, kind, question, hint, status, steps, answer, blocks, practice, remaining }.
export const getFollowUp = (id) => client.get(`/core/followups/${id}/`);

// { followups: [...], remaining }, in the order they were asked.
export const listFollowUps = (sessionKind, sessionId) =>
  client.get("/core/followups/", { params: { session_kind: sessionKind, session_id: sessionId } });

// One "three more" practice question: `number` is its id as a string. Answers
// { correct, expected, explanation }.
export const answerFollowUp = (id, number, answer) =>
  client.post(`/core/followups/${id}/answer/`, { number, answer });

// The learner's sky: { available: false } or { available: true, sunrise, sunset, polar,
// hourly: [{ at, code }] } (ISO UTC strings).
export const getSky = () => client.get("/core/sky/");
