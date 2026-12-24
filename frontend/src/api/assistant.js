import client from "./client";
import { audioFileName } from "./audioFile";

// `checkMistakes: false` asks the server not to check this message (an
// @agent turn, whose text carries the agent's directive).
export const sendChatMessage = (
  message,
  mode = "conversation",
  conversationId = null,
  agentSlug = null,
  { checkMistakes = true } = {},
) =>
  client.post("/assistant/chat/", {
    message,
    mode,
    conversation_id: conversationId,
    agent_slug: agentSlug,
    check_mistakes: checkMistakes,
  });

// Where the check of one of the learner's messages stands:
// { status: "" | "pending" | "done" | "failed", corrections: [...] }.
export const getMessageCorrections = (messageId) =>
  client.get(`/assistant/messages/${messageId}/corrections/`);

// "Not a mistake": answers { corrections } left on the message.
export const dismissCorrection = (messageId, correctionId) =>
  client.delete(`/assistant/messages/${messageId}/corrections/${correctionId}/`);

export const getConversations = () =>
  client.get("/assistant/conversations/");

// A page of a conversation's messages, oldest first within it: the newest page,
// or with `before` (a message id) the page before that message. The answer
// says `has_more` and gives `next_before`, the cursor for the page before.
export const getConversation = (id, { before, limit } = {}) => {
  const params = {};
  if (before != null) params.before = before;
  if (limit != null) params.limit = limit;
  return Object.keys(params).length
    ? client.get(`/assistant/conversations/${id}/`, { params })
    : client.get(`/assistant/conversations/${id}/`);
};

export const sendImageQuery = (imageFile, question = "", conversationId = null) => {
  const formData = new FormData();
  formData.append("image", imageFile);
  if (question) formData.append("question", question);
  if (conversationId) formData.append("conversation_id", conversationId);

  return client.post("/assistant/image-query/", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
};

export const sendVoiceChat = (audioBlob, conversationId = null) => {
  const formData = new FormData();
  formData.append("audio", audioBlob, audioFileName(audioBlob, "voice"));
  if (conversationId) formData.append("conversation_id", conversationId);

  return client.post("/assistant/voice-chat/", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
};
