import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { dismissCorrection, getConversation, getConversations } from "../../api/assistant";
import { deleteMemoryNote } from "../../api/memory";
import { toIssues, withIssues } from "./content";
import useCorrectionsPoll from "./useCorrectionsPoll";
import useThreadScroll from "./useThreadScroll";

/*
 * The chat that is open and the list it was chosen from: opening one, its
 * earlier messages, a new one, and what changes a message in place (its
 * corrections, a memory note undone). What is sent in it is useSending.js,
 * which takes from here all it needs, as one object.
 */
export default function useConversation({ arrival, composerRef, refreshMemoryCount }) {
  const { t } = useTranslation();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [error, setError] = useState(null);
  // Bumped after each turn: only a turn changes the list of chats, which is
  // then read again, the open one on top.
  const [turns, setTurns] = useState(0);
  // The corrections a "Not a mistake" is removing, as "messageId:correctionId"
  // (the state draws them; the ref guards against a second press).
  const [dismissing, setDismissing] = useState(() => new Set());
  const dismissingRef = useRef(new Set());
  // Bumped when a conversation is shown, so opening one scrolls to its end
  // even when it has as many messages as the one before.
  const [shownThread, setShownThread] = useState(0);
  // A long conversation opens on its newest messages (#79): `earlierCursor`
  // is the id to load the page before, null when its start is shown.
  const [earlierCursor, setEarlierCursor] = useState(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState(false);
  const { messagesEndRef, earlierRef, keepPosition } = useThreadScroll(messages.length, loading, shownThread);

  // The check of the learner's last message: its corrections land on that
  // message (found by id) when they are done.
  const correctionsPoll = useCorrectionsPoll(
    useCallback((messageId, corrections) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, corrections, correction_status: "done", issues: toIssues(corrections) }
            : m
        )
      );
    }, [])
  );
  const { watch: watchCorrections, stop: stopCorrections } = correctionsPoll;
  // Counts the threads opened (a conversation, a new chat): an answer that
  // comes back after the learner moved on (a reply, a conversation opened
  // before another) changes nothing.
  const threadRef = useRef(0);
  // The thread number of a conversation being opened: while it is the
  // current thread, nothing is sent (it would go to the chat being left).
  const openingRef = useRef(null);

  const handleUndoMemorySave = useCallback(async (msg) => {
    if (!msg.memory_saved) return;
    try {
      await deleteMemoryNote(msg.memory_saved.id);
      setMessages((prev) =>
        prev.map((m) =>
          m.memory_saved?.id === msg.memory_saved.id ? { ...m, memory_undone: true } : m
        )
      );
      refreshMemoryCount();
    } catch (exc) {
      // Silent: a failed undo is cosmetic, the chip stays put
      console.error("Failed to undo memory save:", exc);
    }
  }, [refreshMemoryCount]);

  useEffect(() => {
    getConversations()
      .then((res) => setConversations(res.data.results || []))
      .catch(() => {});
  }, [turns]);

  // Asks for a conversation and shows it; sets nothing until the answer comes.
  const fetchConversation = useCallback((id) => {
    stopCorrections();
    threadRef.current += 1;
    const thread = threadRef.current;
    openingRef.current = thread;
    return getConversation(id)
      .then((res) => {
        if (thread !== threadRef.current) return;
        const loaded = (res.data.messages || []).map(withIssues);
        setMessages(loaded);
        setEarlierCursor(res.data.has_more ? res.data.next_before ?? null : null);
        setEarlierError(false);
        setConversationId(id);
        setShownThread((n) => n + 1);
        setError(null);
        // A last message still being checked is watched as a fresh one is.
        const lastMine = [...loaded].reverse().find((m) => m.role === "user");
        if (lastMine?.correction_status === "pending" && lastMine.id != null) watchCorrections(lastMine.id);
      })
      .catch(() => {
        if (thread === threadRef.current) setError(t("assistant.errors.loadConversation"));
      })
      .finally(() => {
        if (openingRef.current === thread) openingRef.current = null;
      });
  }, [t, stopCorrections, watchCorrections]);

  const loadConversation = useCallback((id) => {
    // A load of earlier messages still on its way belongs to the chat being left.
    setLoadingEarlier(false);
    setEarlierError(false);
    return fetchConversation(id);
  }, [fetchConversation]);

  // Auto-resume the most recent conversation on first mount so the user
  // doesn't lose context after a page reload. Skipped when the user
  // explicitly hit "Nouvelle conversation" (startNewChat sets
  // resumedRef) or when they arrived with a prompt, which starts a new chat.
  const resumedRef = useRef(Boolean(arrival.prompt));

  // The page before the oldest message shown, put in on top.
  const loadEarlier = useCallback(async () => {
    if (!conversationId || earlierCursor == null || loadingEarlier) return;
    const thread = threadRef.current;
    setLoadingEarlier(true);
    setEarlierError(false);
    try {
      const res = await getConversation(conversationId, { before: earlierCursor });
      if (thread !== threadRef.current) return;
      const older = (res.data.messages || []).map(withIssues);
      if (older.length) keepPosition();
      // The cursor is the oldest message shown, so the page never repeats one.
      if (older.length) setMessages((prev) => [...older, ...prev]);
      setEarlierCursor(res.data.has_more ? res.data.next_before ?? null : null);
    } catch {
      if (thread === threadRef.current) setEarlierError(true);
    } finally {
      if (thread === threadRef.current) setLoadingEarlier(false);
    }
  }, [conversationId, earlierCursor, loadingEarlier, keepPosition]);

  const startNewChat = useCallback(() => {
    stopCorrections();
    threadRef.current += 1;
    setMessages([]);
    setEarlierCursor(null);
    setEarlierError(false);
    setLoadingEarlier(false);
    setConversationId(null);
    setError(null);
    composerRef.current?.setImageFile(null);
    // Mark resume as done so the auto-resume effect doesn't immediately
    // pull the previous conversation back when the list refreshes.
    resumedRef.current = true;
  }, [stopCorrections, composerRef]);

  // "Not a mistake": the correction leaves the message (and so its count, its
  // underline and the Erreurs drawer), and the learner is back in the field.
  // A failed removal keeps it and says so on the page's error line.
  // The correction is removed here by its id, not replaced by the server's
  // list, so two removals answering out of order cannot bring one back. While
  // one runs, its button stays focused and does nothing (aria-disabled).
  const handleDismissCorrection = useCallback(async (msg, issue) => {
    const key = `${msg.id}:${issue.id}`;
    if (dismissingRef.current.has(key)) return;
    dismissingRef.current.add(key);
    setDismissing(new Set(dismissingRef.current));
    const failed = t("assistant.errors.dismissFailed");
    // Only a failed removal's line goes; another error stays.
    setError((e) => (e === failed ? null : e));
    try {
      await dismissCorrection(msg.id, issue.id);
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msg.id) return m;
          const left = (m.corrections || []).filter((c) => c.id !== issue.id);
          return { ...m, corrections: left, issues: toIssues(left) };
        })
      );
      composerRef.current?.focus();
    } catch {
      setError(failed);
    } finally {
      dismissingRef.current.delete(key);
      setDismissing(new Set(dismissingRef.current));
    }
  }, [t, composerRef]);

  return {
    messages, setMessages,
    loading, setLoading,
    conversationId, setConversationId,
    conversations,
    error, setError,
    setTurns,
    dismissing, handleDismissCorrection,
    handleUndoMemorySave,
    earlierCursor, loadingEarlier, earlierError, loadEarlier,
    messagesEndRef, earlierRef,
    threadRef, openingRef, resumedRef,
    watchCorrections,
    fetchConversation, loadConversation, startNewChat,
  };
}
