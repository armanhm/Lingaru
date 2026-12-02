import client from "./client";

export const getMistakesByPoint = ({ days = 30 } = {}) =>
  client.get("/core/mistakes/by-point/", { params: { days } });

export const getToday = () => client.get("/core/today/");

// `sessionId` is the id GET /core/today/ returned; a true_false answer is a boolean.
export const answerToday = (sessionId, itemId, answer) =>
  client.post("/core/today/answer/", { session_id: sessionId, item_id: itemId, answer });
