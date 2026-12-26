import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { sendChatMessage, sendImageQuery, sendVoiceChat } from "../../api/assistant";
import useUnsentChat from "../../hooks/useUnsentChat";
import { parseMentions } from "./content";
import { sendErrorLine } from "./sendErrors";

// The chat Ask opens by itself: one with messages, and not an agent's (their
// `context` is "agent:<slug>"), which would go on without its agent here.
const canResume = (c) => c.message_count > 0 && !(c.context || "").startsWith("agent:");

// A message made here has no id yet: it gets a key of its own, which it keeps
// once the server has named it, and wherever it moves in the thread.
let made = 0;
const withKey = (message) => {
  made += 1;
  return { key: `n${made}`, ...message };
};

// The last argument of a send: there only when there is news of the level.
const withLevel = (level) => (level == null ? [] : [{ level }]);

/*
 * What the learner sends in the open chat (`chat`, from useConversation.js):
 * a text, a picture or a recording, the prompt of a link, and what comes of
 * each when it fails. It also opens the chat the page starts with, since
 * words left unsent before have the first say in that. A choice of level the
 * server does not have yet goes along (`level`, useChatLevel.js).
 */
export default function useSending({ chat, arrival, composerRef, mode, scenario, refreshMemoryCount, level }) {
  const { t } = useTranslation();
  const {
    setMessages,
    loading, setLoading,
    conversationId, setConversationId,
    conversations,
    setError,
    setTurns,
    threadRef, openingRef, resumedRef, shownIdRef,
    watchCorrections,
    fetchConversation, dropOpening, readAgain,
  } = chat;
  const { toSend: levelToSend, answered: levelAnswered, failed: levelFailed } = level;
  // The mode or scene that what is sent now belongs to.
  const sendMode = mode === "roleplay" ? scenario : mode;
  // Recordings that were not answered: { id, blob, chat, mode }, each offered
  // in the chat it was for until it is sent or discarded, or the page is left.
  const [recordings, setRecordings] = useState([]);
  const recordingIdRef = useRef(0);

  // Words left unsent when the page was last open come back first, in the chat
  // they were for (a new one when they were to start it).
  const { settled, restored, begin, answered, failed, typed } = useUnsentChat("ask", arrival.prompt, {
    enabled: !arrival.prompt,
    onBack: (entry, atOnce) => {
      composerRef.current?.giveBack(entry.text);
      levelFailed(entry.chat ?? null, entry.level);
      if (!atOnce || resumedRef.current) return;
      resumedRef.current = true;
      if (entry.chat) fetchConversation(entry.chat, { first: true });
    },
    onStored: (id) => {
      setTurns((n) => n + 1);
      if (id && id === conversationId && !loading) fetchConversation(id);
    },
  });
  // Then the newest chat that fits, once (resumedRef, useConversation.js).
  useEffect(() => {
    if (!settled || resumedRef.current || conversationId) return;
    if (!conversations.length) return;
    resumedRef.current = true;
    // The newest activity first (ConversationListView); none that fits: a new chat.
    const latest = conversations.find(canResume);
    if (latest) fetchConversation(latest.id, { first: true }); // no earlier page is loading yet
  }, [settled, conversations, conversationId, fetchConversation, resumedRef]);

  // A send that failed left nothing on the server: its bubble goes and its
  // words are back in the field, even when the learner has opened another chat
  // meanwhile. `sent` is what begin() answered; false when someone else is
  // signed in by now, who gets nothing of it.
  const takeBack = useCallback((bubble, text, sent, err, { news, heard }) => {
    setMessages((prev) => prev.filter((m) => m !== bubble));
    if (!failed(sent, err, { here: true, heard })) return false;
    levelFailed(sent.chat, news); // its level too, in the chat it was for
    composerRef.current?.giveBack(text);
    if (text || bubble.picture) composerRef.current?.focusBack();
    return true;
  }, [failed, setMessages, composerRef, levelFailed]);

  // The chat a turn was answered in. One that began it takes along the
  // recordings that were waiting in it before it had an id.
  const landIn = useCallback((from, id) => {
    setConversationId(id);
    if (from == null) setRecordings((prev) => prev.map((r) => (r.chat == null ? { ...r, chat: id } : r)));
  }, [setConversationId]);

  // Send
  const handleSend = useCallback(async (trimmed, imageFile) => {
    if (loading) return;
    if (openingRef.current === threadRef.current) return;
    if (!trimmed && !imageFile) return;
    setError(null);
    setLoading(true);
    // From here on the page stays in the chat this goes to.
    resumedRef.current = true;
    const thread = threadRef.current;
    const news = levelToSend();
    const sent = begin(trimmed, conversationId, news);

    if (imageFile) {
      const userMessage = withKey({
        role: "user",
        content: trimmed || t("assistant.placeholderBubble.image"),
        picture: imageFile,
      });
      setMessages((prev) => [...prev, userMessage]);
      composerRef.current?.setInput("");
      composerRef.current?.removeImage();
      try {
        const res = await sendImageQuery(imageFile, trimmed, conversationId, sendMode, ...withLevel(news));
        answered(sent);
        setTurns((n) => n + 1);
        if (thread !== threadRef.current) return await readAgain(res.data.conversation_id, sent, res.data.level);
        const assistantMessage = withKey({
          role: "assistant",
          content: res.data.ai_response,
          blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
          provider: res.data.provider,
        });
        setMessages((prev) => [...prev, assistantMessage]);
        landIn(conversationId, res.data.conversation_id);
        levelAnswered(res.data.conversation_id, res.data.level, conversationId);
      } catch (err) {
        if (!takeBack(userMessage, trimmed, sent, err, { news })) return;
        setTurns((n) => n + 1);
        // The picture is attached again in the chat it was for, never in another.
        const same = thread === threadRef.current;
        if (same) composerRef.current?.setImageFile(imageFile);
        setError(sendErrorLine(t, err, t("assistant.errors.imageAnalysis"), {
          textBack: Boolean(trimmed),
          pictureGone: !same,
        }));
      } finally {
        setLoading(false);
      }
      return;
    }

    const userMessage = withKey({ role: "user", content: trimmed });
    setMessages((prev) => [...prev, userMessage]);
    composerRef.current?.setInput("");

    // Of several @agents, the last one counts. The message goes as it was
    // written, and the server gives the turn the agent's mode and instruction,
    // so the chat's own mode or scene is not sent.
    const agent = parseMentions(trimmed).at(-1)?.key;

    try {
      const extra = { ...(agent && { mention: agent }), ...withLevel(news)[0] };
      const res = await sendChatMessage(
        trimmed, agent ? "conversation" : sendMode, conversationId, ...(Object.keys(extra).length ? [null, extra] : []),
      );
      answered(sent);
      setTurns((n) => n + 1);
      // The learner opened another chat meanwhile: this reply belongs to the
      // one they left, so it neither lands here nor points back there. Back
      // in that one, they get it as it is read again.
      if (thread !== threadRef.current) return await readAgain(res.data.conversation_id, sent, res.data.level);
      const messageId = res.data.user_message_id;
      if (messageId != null) {
        setMessages((prev) => prev.map((m) => (m === userMessage ? { ...m, id: messageId } : m)));
        if (res.data.corrections_pending) watchCorrections(messageId);
      }
      const assistantMessage = withKey({
        role: "assistant",
        content: res.data.reply,
        blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
        provider: res.data.provider,
        ragUsed: res.data.rag_used || false,
        memory_saved: res.data.memory_saved || null,
      });
      setMessages((prev) => [...prev, assistantMessage]);
      landIn(conversationId, res.data.conversation_id);
      levelAnswered(res.data.conversation_id, res.data.level, conversationId);
      if (res.data.memory_saved) {
        refreshMemoryCount();
      }
    } catch (err) {
      if (!takeBack(userMessage, trimmed, sent, err, { news })) return;
      setTurns((n) => n + 1);
      setError(sendErrorLine(t, err, t("assistant.errors.sendFailed"), { textBack: true }));
    } finally {
      setLoading(false);
    }
  }, [
    loading, sendMode, conversationId, t, watchCorrections, refreshMemoryCount, begin, answered, takeBack, landIn,
    readAgain, levelToSend, levelAnswered,
    // These stay the same.
    composerRef, threadRef, openingRef, resumedRef, setMessages, setLoading, setError, setTurns,
  ]);

  // The prompt of one of the app's links, sent once: the ref outlives strict
  // mode's second run of the effect.
  const sentArrivalRef = useRef(false);
  useEffect(() => {
    if (!arrival.send || sentArrivalRef.current) return;
    sentArrivalRef.current = true;
    handleSend(arrival.prompt.trim(), null);
  }, [arrival, handleSend]);

  // Voice. A recording whose words are known comes back as text when its reply
  // fails; one that was not understood is kept, to be sent again.
  const keepRecording = useCallback((blob, chat, spokenIn) => {
    recordingIdRef.current += 1;
    const id = recordingIdRef.current;
    setRecordings((prev) => [...prev, { id, blob, chat, mode: spokenIn }]);
  }, []);
  const dropRecording = useCallback((kept) => {
    setRecordings((prev) => prev.filter((r) => r.id !== kept.id));
  }, []);

  // `spokenIn` is the mode or scene chosen when Stop is pressed: one that waited keeps it.
  const sendRecording = useCallback(async (blob, spokenIn = sendMode) => {
    // Read now: the chat shown may have changed since Stop was pressed.
    const chatId = shownIdRef.current;
    // Stopped while a message was on its way: it waits for its turn.
    if (loading) {
      keepRecording(blob, chatId, spokenIn);
      return;
    }
    dropOpening();
    setLoading(true);
    setError(null);
    resumedRef.current = true;
    const userMessage = withKey({ role: "user", content: t("assistant.placeholderBubble.voice") });
    setMessages((prev) => [...prev, userMessage]);
    const thread = threadRef.current;
    const news = levelToSend();
    const sent = begin("", chatId, news);
    try {
      const res = await sendVoiceChat(blob, chatId, spokenIn, ...withLevel(news));
      setTurns((n) => n + 1);
      if (thread !== threadRef.current) return await readAgain(res.data.conversation_id, sent, res.data.level);
      const assistantMessage = withKey({
        role: "assistant",
        content: res.data.ai_response_text,
        blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
        provider: res.data.provider,
        audioUrl: res.data.ai_response_audio_url,
      });
      setMessages((prev) => [
        ...prev.map((m) => (m === userMessage ? { ...m, content: res.data.transcription } : m)),
        assistantMessage,
      ]);
      landIn(chatId, res.data.conversation_id);
      levelAnswered(res.data.conversation_id, res.data.level, chatId);
    } catch (err) {
      const heard = err.response?.data?.transcription || "";
      if (!takeBack(userMessage, heard, sent, err, { news, heard })) {
        setRecordings([]); // of the learner before
        return;
      }
      setTurns((n) => n + 1);
      if (!heard) keepRecording(blob, chatId, spokenIn);
      const same = thread === threadRef.current;
      setError(sendErrorLine(t, err, t("assistant.errors.voiceFailed"), {
        textBack: Boolean(heard),
        recordingKept: !heard && same,
        recordingElsewhere: !heard && !same,
      }));
    } finally {
      setLoading(false);
    }
  }, [
    loading, sendMode, t, begin, takeBack, landIn, keepRecording, readAgain, levelToSend, levelAnswered,
    // These stay the same.
    dropOpening, shownIdRef, threadRef, resumedRef, setMessages, setLoading, setError, setTurns,
  ]);

  // Its buttons go with it: the field takes the focus after.
  const sendAgain = (kept) => {
    dropRecording(kept);
    sendRecording(kept.blob, kept.mode).finally(() => composerRef.current?.focusBack());
  };
  const discardRecording = (kept) => {
    dropRecording(kept);
    composerRef.current?.focusBack();
  };

  return { restored, typed, handleSend, sendRecording, recordings, sendAgain, discardRecording };
}
