import client from "./client";

export const getTopics = () => client.get("/content/topics/");
export const getTopic = (id) => client.get(`/content/topics/${id}/`);
export const getLesson = (id) => client.get(`/content/lessons/${id}/`);
export const submitLessonVideo = (lessonId, youtubeUrl) =>
  client.post(`/content/lessons/${lessonId}/video/`, { youtube_url: youtubeUrl });

// Random words of the language the learner learns, always a list: `count` of
// them, or as many as there are.
export const getRandomWords = (count = 1, { singleWord, gendered } = {}) =>
  client
    .get("/content/vocabulary/random/", {
      params: { count, single_word: singleWord || undefined, gendered: gendered || undefined },
    })
    .then((res) => res.data);
