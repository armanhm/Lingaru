import { learnerNow, nameSend, sendFailed, sendSignal } from "../lib/unsentChat";
import client from "./client";
import { audioFileName } from "./audioFile";

// Each send carries a key, and the same thing sent again after a failure keeps
// it: when only the answer was lost (a cut line, a gateway timeout), the server
// gives that answer instead of storing the message twice (lib/unsentChat.js).
async function sendWithKey(what, post) {
  const learner = learnerNow();
  const key = nameSend(what);
  try {
    return await post(key, sendSignal());
  } catch (err) {
    sendFailed(what, key, learner);
    throw err;
  }
}

// What became of a send: { status: "stored" | "running" | "unknown",
// conversation_id when stored }.
export const getSendState = (key) => client.get(`/assistant/sends/${encodeURIComponent(key)}/`);

// The level of the learner's daily session, which the tutor speaks at in a chat
// without a choice: { automatic: "B1" }. For learners of French.
export const getAutomaticLevel = () => client.get("/assistant/level/");

// `level` is the learner's new choice for the chat, for a message, a picture
// and a recording alike: A1 to C2, "" for back to automatic, nothing when there
// is no news. It is no part of what names a send: the same words sent again
// with another level are the same send.
//
// `mention` is the key of the @agent this message calls, when it calls one: the
// server chooses the turn's mode and adds the agent's instruction. The message
// itself goes as the learner wrote it.
export const sendChatMessage = (
  message,
  mode = "conversation",
  conversationId = null,
  agentSlug = null,
  { mention, level } = {},
) =>
  sendWithKey(["text", message, mode, conversationId, agentSlug], (key, signal) =>
    client.post("/assistant/chat/", {
      message,
      mode,
      conversation_id: conversationId,
      agent_slug: agentSlug,
      mention,
      level: level ?? undefined,
      send_key: key,
    }, { signal }),
  );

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

// A picture and a recording say which mode or scene they belong to, as a
// message does.
export const sendImageQuery = (imageFile, question = "", conversationId = null, mode = "conversation", { level } = {}) =>
  sendWithKey(["picture", imageFile, question, conversationId, mode], (key, signal) => {
    const formData = new FormData();
    formData.append("image", imageFile);
    if (question) formData.append("question", question);
    if (conversationId) formData.append("conversation_id", conversationId);
    formData.append("mode", mode);
    // In form data a null would become the text "null".
    if (level != null) formData.append("level", level);
    formData.append("send_key", key);

    return client.post("/assistant/image-query/", formData, {
      headers: { "Content-Type": "multipart/form-data" },
      signal,
    });
  });

export const sendVoiceChat = (audioBlob, conversationId = null, mode = "conversation", { level } = {}) =>
  sendWithKey(["voice", audioBlob, conversationId, mode], (key, signal) => {
    const formData = new FormData();
    formData.append("audio", audioBlob, audioFileName(audioBlob, "voice"));
    if (conversationId) formData.append("conversation_id", conversationId);
    formData.append("mode", mode);
    // In form data a null would become the text "null".
    if (level != null) formData.append("level", level);
    formData.append("send_key", key);

    return client.post("/assistant/voice-chat/", formData, {
      headers: { "Content-Type": "multipart/form-data" },
      signal,
    });
  });
