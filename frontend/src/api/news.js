import client from "./client";

// A page of articles, { count, next, previous, results }, with `topics`: how many
// articles each topic has, whatever the topic asked for.
export const getNews = ({ topic, page = 1 } = {}) =>
  client.get("/news/", { params: { topic: topic || undefined, page } });

export const getNewsArticle = (id) =>
  client.get(`/news/${id}/`);

export const generateNews = (topic, count = 3) =>
  client.post("/news/generate/", { topic: topic || undefined, count });

export const interactWithNews = (id) =>
  client.post(`/news/${id}/interact/`);
