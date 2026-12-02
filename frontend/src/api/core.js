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
