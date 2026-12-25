import client from "./client";

export const getGrammarHub      = () => client.get("/grammar/hub/");
export const getGrammarTopics   = (params = {}) => client.get("/grammar/topics/", { params });
export const getGrammarTopic    = (slug) => client.get(`/grammar/topics/${slug}/`);
export const startGrammarSession = ({ topicId, mode = "drill" } = {}) =>
  client.post("/grammar/sessions/start/", { topic_id: topicId, mode });
// One session as the server holds it: its questions with the results so far, without
// the answers still open; or, once finished, { completed: true, result }.
export const getGrammarSession = (sessionId) => client.get(`/grammar/sessions/${sessionId}/`);
// The server checks the answer: { correct, spelling, correct_answer, explanation }. The
// timeout lets a hung answer be sent again.
export const submitGrammarAnswer = (sessionId, drillItemId, userAnswer) =>
  client.post(
    `/grammar/sessions/${sessionId}/answer/`,
    { drill_item_id: drillItemId, user_answer: userAnswer },
    { timeout: 15000 },
  );
export const completeGrammarSession = (sessionId) =>
  client.post(`/grammar/sessions/${sessionId}/complete/`);
