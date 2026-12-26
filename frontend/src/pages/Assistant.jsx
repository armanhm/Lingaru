import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  sendChatMessage,
  getConversations,
  getConversation,
  sendImageQuery,
  sendVoiceChat,
  dismissCorrection,
} from "../api/assistant";
import { deleteMemoryNote, getMemoryCount, listMemoryNotes } from "../api/memory";
import useUnsentChat from "../hooks/useUnsentChat";
import { useAuth } from "../contexts/AuthContext";
import { Button, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { CHAT_PAGE, ChatSideList, ChatThread } from "../components/patterns/chat";
import {
  MODE_OPTIONS,
  PROMPT_TEMPLATES_EN,
  PROMPT_TEMPLATES_FR,
  ROLEPLAY_SCENARIOS_EN,
  ROLEPLAY_SCENARIOS_FR,
  parseMentions,
  toIssues,
  withIssues,
} from "./assistant/content";
import { AssistantBar, MemoryNotes } from "./assistant/AssistantBar";
import { AssistantComposer } from "./assistant/AssistantComposer";
import { EmptyThread } from "./assistant/EmptyThread";
import { ErreursDrawer, HistoryDrawer, TuteurDrawer } from "./assistant/Drawers";
import { AssistantMessage, TypingIndicator } from "./assistant/Message";
import { KeptRecordings } from "./assistant/KeptRecordings";
import { RestoredLine } from "./assistant/RestoredLine";
import { sendErrorLine } from "./assistant/sendErrors";
import useCorrectionsPoll from "./assistant/useCorrectionsPoll";

/*
 * The Assistant (/assistant), on the Chat pattern (components/patterns/chat),
 * declared <Surface sky fill> at its route: the page bar on top, recent chats
 * in a side list on wide screens, the thread and its composer. This file
 * keeps the page's state and calls; its content (modes, scenes, agents) and
 * its pieces (drawers, messages, composer slots, page bar) live in
 * ./assistant/.
 */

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

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/* ──────────────────────────────────────────────────────────────
 * MAIN, Assistant
 * ────────────────────────────────────────────────────────────── */
export default function Assistant() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  const { user } = useAuth();
  const isEn = user?.target_language === "en";
  const ROLEPLAY_SCENARIOS = isEn ? ROLEPLAY_SCENARIOS_EN : ROLEPLAY_SCENARIOS_FR;
  const PROMPT_TEMPLATES = isEn ? PROMPT_TEMPLATES_EN : PROMPT_TEMPLATES_FR;
  const SCENARIOS_BY_VALUE = useMemo(
    () => Object.fromEntries(ROLEPLAY_SCENARIOS.map((s) => [s.value, s])),
    [ROLEPLAY_SCENARIOS]
  );

  const [mode, setMode] = useState(() => {
    const m = searchParams.get("mode");
    return ["conversation", "grammar_correction", "grammar_explanation", "roleplay"].includes(m) ? m : "conversation";
  });
  const [scenario, setScenario] = useState(() => {
    const s = searchParams.get("scenario");
    const defaultScenario = isEn ? "roleplay_deli" : "roleplay_market";
    return s && s.startsWith("roleplay_") ? s : defaultScenario;
  });

  const [messages, setMessages] = useState([]);
  // A prompt handed over on arrival, in router state (the learner's own words,
  // never in the address) or as `?prompt=`: it gets a chat of its own. One of
  // the app's links asks for it to be sent at once (`state.sendPrompt`); an
  // address opened from anywhere else only fills the field, so that no link
  // from outside speaks for the learner.
  const [arrival] = useState(() => {
    const fromState = typeof location.state?.prompt === "string" ? location.state.prompt : "";
    const prompt = fromState || searchParams.get("prompt") || "";
    return { prompt, send: Boolean(prompt.trim()) && location.state?.sendPrompt === true };
  });
  // It is read once: taken out of the address and the state, it is neither
  // filled in nor sent again by a reload or back/forward to this entry.
  useEffect(() => {
    if (!arrival.prompt) return;
    const rest = new URLSearchParams(location.search);
    rest.delete("prompt");
    const search = rest.toString();
    navigate(location.pathname + (search ? `?${search}` : ""), { replace: true, state: null });
    // Only on arrival: the prompt was copied into `arrival` above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [error, setError] = useState(null);
  // Recordings that were not answered: { id, blob, chat }, each offered in the
  // chat it was for until it is sent or discarded, or the page is left.
  const [recordings, setRecordings] = useState([]);
  const recordingIdRef = useRef(0);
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
  const earlierRef = useRef(null);
  // The thread's height and position before earlier messages go in on top,
  // so the learner stays on the message they were reading.
  const keepPositionRef = useRef(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [tuteurOpen, setTuteurOpen] = useState(false);
  const [erreursOpen, setErreursOpen] = useState(false);

  // Memory indicator + popover
  const [memoryCount, setMemoryCount] = useState(0);
  const [memoryPopoverOpen, setMemoryPopoverOpen] = useState(false);
  const [memoryPopoverNotes, setMemoryPopoverNotes] = useState([]);

  const messagesEndRef = useRef(null);
  // The composer's own state (AssistantComposer), given to and taken from here.
  const composerRef = useRef(null);

  // The Erreurs drawer lists every correction of the learner's messages in
  // this thread (each message's `issues`, from its stored corrections).
  const mistakes = useMemo(
    () => messages.flatMap((m) => (m.role === "user" && m.issues) ? m.issues : []),
    [messages]
  );

  const scrollToBottom = () =>
    messagesEndRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
  // Earlier messages put in on top keep the reading position: the thread
  // moves down by what they added, before the page is painted.
  useLayoutEffect(() => {
    const kept = keepPositionRef.current;
    if (!kept) return;
    kept.thread.scrollTop = kept.top + (kept.thread.scrollHeight - kept.height);
    kept.done = true;
  }, [messages.length]);
  // A new message, the tutor starting to write or a conversation opened
  // scrolls the thread down; a message that changes in place (its
  // corrections arriving or going, its id) does not, nor do earlier ones.
  useEffect(() => {
    if (keepPositionRef.current?.done) {
      keepPositionRef.current = null;
      return;
    }
    scrollToBottom();
  }, [messages.length, loading, shownThread]);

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

  // Memory helpers
  const refreshMemoryCount = useCallback(() => getMemoryCount()
    .then((n) => setMemoryCount(n))
    .catch(() => setMemoryCount(0)), []);

  useEffect(() => { refreshMemoryCount(); }, [refreshMemoryCount]);

  const openMemoryPopover = async () => {
    setMemoryPopoverOpen(true);
    try {
      const res = await listMemoryNotes();
      setMemoryPopoverNotes(res.data || []);
    } catch {
      setMemoryPopoverNotes([]);
    }
  };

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
  // Words left unsent when the page was last open come back first, in the chat
  // they were for (a new one when they were to start it).
  const { settled, restored, begin, answered, failed, typed } = useUnsentChat("ask", arrival.prompt, {
    enabled: !arrival.prompt,
    onBack: (entry, atOnce) => {
      composerRef.current?.giveBack(entry.text);
      if (!atOnce || resumedRef.current) return;
      resumedRef.current = true;
      if (entry.chat) fetchConversation(entry.chat);
    },
    onStored: (id) => {
      setTurns((n) => n + 1);
      if (id && id === conversationId && !loading) fetchConversation(id);
    },
  });
  useEffect(() => {
    if (!settled || resumedRef.current || conversationId) return;
    if (!conversations.length) return;
    resumedRef.current = true;
    // The newest activity first (ConversationListView); none that fits: a new chat.
    const latest = conversations.find(canResume);
    if (latest) fetchConversation(latest.id); // no earlier page is loading yet
  }, [settled, conversations, conversationId, fetchConversation]);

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
      const scroller = earlierRef.current?.closest("[data-chat-thread]");
      if (scroller && older.length) {
        keepPositionRef.current = { thread: scroller, top: scroller.scrollTop, height: scroller.scrollHeight };
      }
      // The cursor is the oldest message shown, so the page never repeats one.
      if (older.length) setMessages((prev) => [...older, ...prev]);
      setEarlierCursor(res.data.has_more ? res.data.next_before ?? null : null);
    } catch {
      if (thread === threadRef.current) setEarlierError(true);
    } finally {
      if (thread === threadRef.current) setLoadingEarlier(false);
    }
  }, [conversationId, earlierCursor, loadingEarlier]);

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
  }, [stopCorrections]);

  // A send that failed left nothing on the server: its bubble goes and its
  // words are back in the field, even when the learner has opened another chat
  // meanwhile. `sent` is what begin() answered; false when someone else is
  // signed in by now, who gets nothing of it.
  const takeBack = useCallback((bubble, text, sent, err, heard) => {
    setMessages((prev) => prev.filter((m) => m !== bubble));
    if (!failed(sent, err, { here: true, heard })) return false;
    composerRef.current?.giveBack(text);
    if (text || bubble.picture) composerRef.current?.focusBack();
    return true;
  }, [failed]);

  // The chat a turn was answered in. One that began it takes along the
  // recordings that were waiting in it before it had an id.
  const landIn = useCallback((from, id) => {
    setConversationId(id);
    if (from == null) setRecordings((prev) => prev.map((r) => (r.chat == null ? { ...r, chat: id } : r)));
  }, []);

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
    const sent = begin(trimmed, conversationId);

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
        const res = await sendImageQuery(imageFile, trimmed, conversationId);
        answered(sent);
        setTurns((n) => n + 1);
        if (thread !== threadRef.current) return;
        const assistantMessage = withKey({
          role: "assistant",
          content: res.data.ai_response,
          provider: res.data.provider,
        });
        setMessages((prev) => [...prev, assistantMessage]);
        landIn(conversationId, res.data.conversation_id);
      } catch (err) {
        if (!takeBack(userMessage, trimmed, sent, err)) return;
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
      const res = agent
        ? await sendChatMessage(trimmed, "conversation", conversationId, null, { mention: agent })
        : await sendChatMessage(trimmed, mode === "roleplay" ? scenario : mode, conversationId);
      answered(sent);
      setTurns((n) => n + 1);
      // The learner opened another chat meanwhile: this reply belongs to the
      // one they left, so it neither lands here nor points back there.
      if (thread !== threadRef.current) return;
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
      if (res.data.memory_saved) {
        refreshMemoryCount();
      }
    } catch (err) {
      if (!takeBack(userMessage, trimmed, sent, err)) return;
      setError(sendErrorLine(t, err, t("assistant.errors.sendFailed"), { textBack: true }));
    } finally {
      setLoading(false);
    }
  }, [loading, mode, scenario, conversationId, t, watchCorrections, refreshMemoryCount, begin, answered, takeBack, landIn]);

  // The prompt of one of the app's links, sent once: the ref outlives strict
  // mode's second run of the effect.
  const sentArrivalRef = useRef(false);
  useEffect(() => {
    if (!arrival.send || sentArrivalRef.current) return;
    sentArrivalRef.current = true;
    handleSend(arrival.prompt.trim(), null);
  }, [arrival, handleSend]);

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
  }, [t]);

  // Voice. A recording whose words are known comes back as text when its reply
  // fails; one that was not understood is kept, to be sent again.
  const keepRecording = useCallback((blob, chat) => {
    recordingIdRef.current += 1;
    const id = recordingIdRef.current;
    setRecordings((prev) => [...prev, { id, blob, chat }]);
  }, []);
  const dropRecording = useCallback((kept) => {
    setRecordings((prev) => prev.filter((r) => r.id !== kept.id));
  }, []);

  const sendRecording = useCallback(async (blob) => {
    // Stopped while a message was on its way: it waits for its turn.
    if (loading) {
      keepRecording(blob, conversationId);
      return;
    }
    setLoading(true);
    setError(null);
    resumedRef.current = true;
    const userMessage = withKey({ role: "user", content: t("assistant.placeholderBubble.voice") });
    setMessages((prev) => [...prev, userMessage]);
    const thread = threadRef.current;
    const sent = begin("", conversationId);
    try {
      const res = await sendVoiceChat(blob, conversationId);
      setTurns((n) => n + 1);
      if (thread !== threadRef.current) return;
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
      landIn(conversationId, res.data.conversation_id);
    } catch (err) {
      const heard = err.response?.data?.transcription || "";
      if (!takeBack(userMessage, heard, sent, err, heard)) {
        setRecordings([]); // of the learner before
        return;
      }
      if (!heard) keepRecording(blob, conversationId);
      const same = thread === threadRef.current;
      setError(sendErrorLine(t, err, t("assistant.errors.voiceFailed"), {
        textBack: Boolean(heard),
        recordingKept: !heard && same,
        recordingElsewhere: !heard && !same,
      }));
    } finally {
      setLoading(false);
    }
  }, [loading, conversationId, t, begin, takeBack, landIn, keepRecording]);

  // Its buttons go with it: the field takes the focus after.
  const sendAgain = (kept) => {
    dropRecording(kept);
    sendRecording(kept.blob).finally(() => composerRef.current?.focusBack());
  };
  const discardRecording = (kept) => {
    dropRecording(kept);
    composerRef.current?.focusBack();
  };

  const sc = SCENARIOS_BY_VALUE[scenario] || ROLEPLAY_SCENARIOS[0];
  const activeMode = MODE_OPTIONS.find((m) => m.value === mode) || MODE_OPTIONS[0];
  const placeholder =
    mode === "grammar_correction" ? t("assistant.placeholders.grammarCorrection")
    : mode === "grammar_explanation" ? t("assistant.placeholders.grammarExplanation")
    : mode === "roleplay" ? (sc.placeholder || t("assistant.placeholders.roleplayDefault"))
    : t("assistant.placeholders.conversation");

  // Suggested starters: scenario-specific in roleplay, mode-specific otherwise.
  const starters = mode === "roleplay"
    ? (sc.starters || [])
    : (PROMPT_TEMPLATES[mode] || PROMPT_TEMPLATES.conversation);
  const isEmpty = messages.length === 0 && !loading;
  // A message that failed to send, a refused microphone, a chat that would
  // not open: one line in the thread, on its own glass. Sending again is the
  // retry, so there is no Retry button.
  const errorPanel = error && <PageState kind="error" message={error} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RestoredLine restored={restored} />
      <AssistantBar
        title={mode === "roleplay" ? sc.label : t(activeMode.labelKey)}
        level={mode === "roleplay" ? sc.level : null}
        line={mode === "roleplay" ? sc.blurb || sc.sub : t(activeMode.descriptionKey)}
        onOpenHistory={() => setHistoryOpen(true)}
        onNewChat={startNewChat}
        onOpenTutor={() => setTuteurOpen(true)}
        onOpenCorrections={() => setErreursOpen(true)}
        correctionCount={mistakes.length}
        memory={
          <MemoryNotes
            count={memoryCount}
            open={memoryPopoverOpen}
            notes={memoryPopoverNotes}
            onOpen={openMemoryPopover}
            onClose={() => setMemoryPopoverOpen(false)}
          />
        }
      />

      <div className={cx(CHAT_PAGE, "flex min-h-0 flex-1 gap-4")}>
        {/* Recent chats: the History drawer's conversations, beside the
            thread on wide screens (a phone opens them from the page bar). */}
        <ChatSideList
          label={t("assistant.recentSessions")}
          items={conversations.map((c) => ({
            id: c.id,
            title: c.title || t("assistant.drawer.untitled"),
            active: c.id === conversationId,
          }))}
          onSelect={loadConversation}
          onNew={startNewChat}
          newLabel={t("assistant.newChat")}
          emptyLabel={t("assistant.noSessions")}
        />

        <ChatThread label={t("assistant.title")} composer={
          <AssistantComposer
            ref={composerRef}
            start={arrival.prompt}
            loading={loading}
            placeholder={placeholder}
            onSend={handleSend}
            onRecording={sendRecording}
            onMicDenied={() => setError(t("assistant.errors.micDenied"))}
            onTyped={typed}
          />
        }>
          {!isEmpty && earlierCursor != null && (
            <div className="flex flex-col items-center gap-2">
              <Button
                ref={earlierRef}
                variant="secondary"
                size="sm"
                loading={loadingEarlier}
                onClick={loadEarlier}
              >
                {t("assistant.earlier.show")}
              </Button>
              {earlierError && <PageState kind="error" message={t("assistant.earlier.failed")} />}
            </div>
          )}
          {isEmpty ? (
            <EmptyThread
              eyebrow={mode === "roleplay" ? t("assistant.empty.scenarioEyebrow") : t(activeMode.labelKey)}
              text={mode === "roleplay" ? sc.sub : t(activeMode.taglineKey)}
              startersLabel={mode === "roleplay" ? t("assistant.empty.startScene") : t("assistant.empty.tryThese")}
              starters={starters}
              onPick={(text) => composerRef.current?.setInput(text)}
            />
          ) : (
            messages.map((m, i) => (
              <AssistantMessage
                key={m.key ?? (m.id != null ? `m${m.id}` : `i${i}`)}
                msg={m}
                onUndoMemorySave={handleUndoMemorySave}
                onDismissCorrection={handleDismissCorrection}
                dismissing={dismissing}
              />
            ))
          )}
          {loading && <TypingIndicator />}
          {errorPanel}
          <KeptRecordings
            recordings={recordings.filter((r) => r.chat === conversationId)}
            disabled={loading}
            onSend={sendAgain}
            onDiscard={discardRecording}
          />
          {/* Only after messages: an empty thread stays at its top, the scene first. */}
          {!isEmpty && <div ref={messagesEndRef} />}
        </ChatThread>
      </div>

      {/* ═══ Drawers ═══════════════════════════════════════════ */}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        mode={mode}
        onModeChange={setMode}
        scenario={scenario}
        onScenarioChange={setScenario}
        conversations={conversations}
        activeId={conversationId}
        onPickConversation={loadConversation}
        onNewChat={startNewChat}
      />
      <TuteurDrawer
        open={tuteurOpen}
        onClose={() => setTuteurOpen(false)}
        mode={mode}
        onModeChange={setMode}
        scenario={scenario}
        onScenarioChange={setScenario}
      />
      <ErreursDrawer
        open={erreursOpen}
        onClose={() => setErreursOpen(false)}
        mistakes={mistakes}
      />
    </div>
  );
}
