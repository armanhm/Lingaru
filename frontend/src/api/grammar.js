import client from "./client";

export const getGrammarHub      = () => client.get("/grammar/hub/");
export const getGrammarTopics   = (params = {}) => client.get("/grammar/topics/", { params });
export const getGrammarTopic    = (slug) => client.get(`/grammar/topics/${slug}/`);
export const startGrammarSession = ({ topicId, mode = "drill" } = {}) =>
  client.post("/grammar/sessions/start/", { topic_id: topicId, mode });
// The server checks the answer: { correct, spelling, running_score }. The
// timeout lets a hung answer be sent again.
export const submitGrammarAnswer = (sessionId, drillItemId, userAnswer) =>
  client.post(
    `/grammar/sessions/${sessionId}/answer/`,
    { drill_item_id: drillItemId, user_answer: userAnswer },
    { timeout: 15000 },
  );
export const completeGrammarSession = (sessionId) =>
  client.post(`/grammar/sessions/${sessionId}/complete/`);
