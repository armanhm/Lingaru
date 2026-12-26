import client from "./client";

export const getAgents = () =>
  client.get("/agents/");

export const getAgent = (slug) =>
  client.get(`/agents/${slug}/`);

export const startAgentRun = (slug) =>
  client.post(`/agents/${slug}/start/`);

export const getAgentRuns = (slug) =>
  client.get(`/agents/${slug}/runs/`);

// The led session of Grammar Coach, for learners of French. The plan creates nothing.
// The others answer the session: { conversation_id, topic, messages, round, next }, or 409
// { code: "starting" } while a text of the coach is being written: ask again shortly.
export const getCoachPlan = () =>
  client.get("/agents/coach/");

// `topic` is a slug, or null for the check. A session that waits on it goes on.
export const startCoach = (topic) =>
  client.post("/agents/coach/", { topic });

export const getCoachSession = (id) =>
  client.get(`/agents/coach/${id}/`);

export const newCoachRound = (id) =>
  client.post(`/agents/coach/${id}/round/`);

export const changeCoachTopic = (id, topic) =>
  client.post(`/agents/coach/${id}/topic/`, { topic });

// Why the answer to a question was wrong, in the coach's words: { reason }, null when none.
export const getCoachReason = (id, itemId) =>
  client.post(`/agents/coach/${id}/reason/`, { item_id: itemId });
