import client from "./client";
import { audioFileName } from "./audioFile";

// Without `language` the server speaks the learner's target language.
export const generateTTS = (text, language) =>
  client.post("/media/tts/", language ? { text, language } : { text });

export const checkPronunciation = (audioBlob, expectedText, vocabularyId) => {
  const formData = new FormData();
  formData.append("audio", audioBlob, audioFileName(audioBlob, "recording"));
  formData.append("expected_text", expectedText);
  if (vocabularyId) {
    formData.append("vocabulary_id", vocabularyId);
  }
  return client.post("/media/pronunciation/check/", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
};

export const transcribeAudio = (audioBlob, exerciseId) => {
  const formData = new FormData();
  formData.append("audio", audioBlob, audioFileName(audioBlob, "recording"));
  if (exerciseId) {
    formData.append("exercise_id", exerciseId);
  }
  return client.post("/media/transcribe/", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
};

export const startDictation = () =>
  client.get("/media/dictation/start/");

export const checkDictation = (audioClipId, userText) =>
  client.post("/media/dictation/check/", {
    audio_clip_id: audioClipId,
    user_text: userText,
  });
