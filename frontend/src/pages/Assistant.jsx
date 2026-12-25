import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, useId } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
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
import useVoiceRecorder from "../hooks/useVoiceRecorder";
import { useAuth } from "../contexts/AuthContext";
import { Button, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { CHAT_PAGE, CHAT_TOOL, ChatSideList, ChatThread, Composer } from "../components/patterns/chat";
import {
  AGENTS,
  AGENTS_BY_KEY,
  MODE_OPTIONS,
  PROMPT_TEMPLATES_EN,
  PROMPT_TEMPLATES_FR,
  ROLEPLAY_SCENARIOS_EN,
  ROLEPLAY_SCENARIOS_FR,
  findActiveMention,
  parseMentions,
  stripMentions,
  toIssues,
  withIssues,
} from "./assistant/content";
import { AssistantBar, MemoryNotes } from "./assistant/AssistantBar";
import { ImagePreviewBanner, MentionEcho, MentionPopover, RecordingLine } from "./assistant/ComposerParts";
import { EmptyThread } from "./assistant/EmptyThread";
import { ErreursDrawer, HistoryDrawer, TuteurDrawer } from "./assistant/Drawers";
import { AssistantMessage, TypingIndicator } from "./assistant/Message";
import { GlobeGlyph, ImageGlyph, MicGlyph } from "./assistant/icons";
import { KeptRecordings } from "./assistant/KeptRecordings";
import { RestoredLine } from "./assistant/RestoredLine";
import { focusField, sendErrorLine } from "./assistant/sendErrors";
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
  const [input, setInput] = useState(arrival.prompt);
  // It is read once: taken out of the address and the state, it is neither
  // filled in nor sent again by a reload or back/forward to this entry.
  useEffect(() => {
    if (!arrival.prompt) return;
    const rest = new URLSearchParams(location.search);
    rest.delete("prompt");
    const search = rest.toString();
    navigate(location.pathname + (search ? `?${search}` : ""), { replace: true, state: null });
    // Only on arrival: the prompt was copied into the input above.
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
  // Bumped after each turn, so the list of chats has the open one on top.
  const [turns, setTurns] = useState(0);
  const [imageFile, setImageFile] = useState(null);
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
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const mentionListId = useId();
  const { isRecording, startRecording, stopRecording } = useVoiceRecorder();

  // @-mention state
  const [mention, setMention] = useState(null); // { start, end, query } when active
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionMatches = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    if (!q) return AGENTS;
    return AGENTS.filter((a) =>
      a.key.startsWith(q) || a.label.toLowerCase().startsWith(q)
    );
  }, [mention]);
  // A shorter list takes the choice back to its first agent.
  if (mentionIndex !== 0 && mentionIndex >= mentionMatches.length) setMentionIndex(0);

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

  const handleUndoMemorySave = async (msg) => {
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
  };

  useEffect(() => {
    getConversations()
      .then((res) => setConversations(res.data.results || []))
      .catch(() => {});
  }, [conversationId, turns]);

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

  // Words that were sent and not answered are back in the field, after
  // anything already there.
  const giveBack = useCallback((text) => {
    if (text) setInput((now) => (now.trim() ? `${now}\n${text}` : text));
  }, []);
  // Bumped when they come back, or a send failed: the field takes the focus.
  const [backCount, setBackCount] = useState(0);
  useEffect(() => {
    if (backCount) focusField(textareaRef.current);
  }, [backCount]);

  // Auto-resume the most recent conversation on first mount so the user
  // doesn't lose context after a page reload. Skipped when the user
  // explicitly hit "Nouvelle conversation" (startNewChat sets
  // resumedRef) or when they arrived with a prompt, which starts a new chat.
  const resumedRef = useRef(Boolean(arrival.prompt));
  // Words left unsent when the page was last open come back first, in the chat
  // they were for (a new one when they were to start it).
  const { settled, restored, begin, answered, failed } = useUnsentChat("ask", input, {
    enabled: !arrival.prompt,
    onBack: (entry, atOnce) => {
      giveBack(entry.text);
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
    setImageFile(null);
    // Mark resume as done so the auto-resume effect doesn't immediately
    // pull the previous conversation back when the list refreshes.
    resumedRef.current = true;
  }, [stopCorrections]);

  // Image upload
  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) setImageFile(file);
  };
  const removeImage = () => {
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // A send that failed left nothing on the server: its bubble goes and its
  // words are back in the field, even when the learner has opened another chat
  // meanwhile. `sent` is what begin() answered; false when someone else is
  // signed in by now, who gets nothing of it.
  const takeBack = useCallback((bubble, text, sent, err, heard) => {
    setMessages((prev) => prev.filter((m) => m !== bubble));
    if (!failed(sent, err, { here: true, heard })) return false;
    giveBack(text);
    if (text || bubble.picture) setBackCount((n) => n + 1);
    return true;
  }, [failed, giveBack]);

  // The chat a turn was answered in. One that began it takes along the
  // recordings that were waiting in it before it had an id.
  const landIn = useCallback((from, id) => {
    setConversationId(id);
    if (from == null) setRecordings((prev) => prev.map((r) => (r.chat == null ? { ...r, chat: id } : r)));
  }, []);

  // Send
  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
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
      const userMessage = {
        role: "user",
        content: trimmed || t("assistant.placeholderBubble.image"),
        picture: imageFile,
      };
      setMessages((prev) => [...prev, userMessage]);
      setInput("");
      setImageFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      try {
        const res = await sendImageQuery(imageFile, trimmed, conversationId);
        answered(sent);
        setTurns((n) => n + 1);
        if (thread !== threadRef.current) return;
        const assistantMessage = {
          role: "assistant",
          content: res.data.ai_response,
          provider: res.data.provider,
        };
        setMessages((prev) => [...prev, assistantMessage]);
        landIn(conversationId, res.data.conversation_id);
      } catch (err) {
        if (!takeBack(userMessage, trimmed, sent, err)) return;
        // The picture is attached again in the chat it was for, never in another.
        const same = thread === threadRef.current;
        if (same) setImageFile(imageFile);
        setError(sendErrorLine(t, err, t("assistant.errors.imageAnalysis"), {
          textBack: Boolean(trimmed),
          pictureGone: !same,
        }));
      } finally {
        setLoading(false);
      }
      return;
    }

    // The user's bubble shows the original (with @-mentions visible).
    const userMessage = { role: "user", content: trimmed };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");

    // If the message has agent mentions, the LAST one wins for routing
    //, its mode overrides the session mode for this turn, and its
    // directive is prepended to the message body sent to the LLM.
    const mentions = parseMentions(trimmed);
    const lastAgent = mentions.length ? AGENTS_BY_KEY[mentions[mentions.length - 1].key] : null;

    let outgoingText = trimmed;
    let outgoingMode = mode === "roleplay" ? scenario : mode;
    if (lastAgent) {
      outgoingMode = lastAgent.mode;
      const cleaned = stripMentions(trimmed);
      outgoingText = cleaned ? `${lastAgent.directive}\n\n${cleaned}` : lastAgent.directive;
    }

    try {
      // An @agent turn is a tool's run, not the learner's practice: no check.
      const res = lastAgent
        ? await sendChatMessage(outgoingText, outgoingMode, conversationId, null, { checkMistakes: false })
        : await sendChatMessage(outgoingText, outgoingMode, conversationId);
      answered(sent);
      setTurns((n) => n + 1);
      // The learner opened another chat meanwhile: this reply belongs to the
      // one they left, so it neither lands here nor points back there.
      if (thread !== threadRef.current) return;
      const messageId = res.data.user_message_id;
      if (messageId != null) {
        setMessages((prev) => prev.map((m) => (m === userMessage ? { ...m, id: messageId } : m)));
        if (res.data.corrections_pending && !lastAgent) watchCorrections(messageId);
      }
      const assistantMessage = {
        role: "assistant",
        content: res.data.reply,
        blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
        provider: res.data.provider,
        ragUsed: res.data.rag_used || false,
        memory_saved: res.data.memory_saved || null,
      };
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
  }, [input, loading, mode, scenario, conversationId, imageFile, t, watchCorrections, refreshMemoryCount, begin, answered, takeBack, landIn]);

  // The prompt of one of the app's links, sent once: the ref outlives strict
  // mode's second run of the effect.
  const sentArrivalRef = useRef(false);
  useEffect(() => {
    if (!arrival.send || sentArrivalRef.current) return;
    sentArrivalRef.current = true;
    handleSend();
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
      textareaRef.current?.focus();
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
    const userMessage = { role: "user", content: t("assistant.placeholderBubble.voice") };
    setMessages((prev) => [...prev, userMessage]);
    const thread = threadRef.current;
    const sent = begin("", conversationId);
    try {
      const res = await sendVoiceChat(blob, conversationId);
      setTurns((n) => n + 1);
      if (thread !== threadRef.current) return;
      const assistantMessage = {
        role: "assistant",
        content: res.data.ai_response_text,
        blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
        provider: res.data.provider,
        audioUrl: res.data.ai_response_audio_url,
      };
      setMessages((prev) => [
        ...prev.map((m) => (m === userMessage ? { role: "user", content: res.data.transcription } : m)),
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
    sendRecording(kept.blob).finally(() => setBackCount((n) => n + 1));
  };
  const discardRecording = (kept) => {
    dropRecording(kept);
    setBackCount((n) => n + 1);
  };

  const handleVoiceToggle = useCallback(async () => {
    if (isRecording) {
      const blob = await stopRecording();
      if (blob) await sendRecording(blob);
    } else {
      try { await startRecording(); }
      catch { setError(t("assistant.errors.micDenied")); }
    }
  }, [isRecording, startRecording, stopRecording, sendRecording, t]);

  const handleTemplate = useCallback((text) => setInput(text), []);

  // Update mention state from current textarea selection
  const updateMentionFromCaret = useCallback((nextValue, caret) => {
    const m = findActiveMention(nextValue, caret);
    setMention(m);
    setMentionIndex(0);
  }, []);

  const handleInputChange = (e) => {
    const value = e.target.value;
    setInput(value);
    updateMentionFromCaret(value, e.target.selectionStart);
  };

  const handleSelectionChange = (e) => {
    updateMentionFromCaret(e.target.value, e.target.selectionStart);
  };

  /** Insert the agent in place of the active @-fragment, append a space. */
  const insertAgent = useCallback((agent) => {
    if (!mention) return;
    const before = input.slice(0, mention.start);
    const after  = input.slice(mention.end);
    const inserted = `@${agent.key}`;
    const next = `${before}${inserted}${after.startsWith(" ") ? "" : " "}${after}`;
    setInput(next);
    setMention(null);
    // Move caret just after the inserted token + space
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        const pos = before.length + inserted.length + 1;
        ta.focus();
        ta.setSelectionRange(pos, pos);
      }
    });
  }, [input, mention]);

  const handleKeyDown = (e) => {
    // Mention popover is open and we have results, intercept nav keys
    if (mention && mentionMatches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        insertAgent(mentionMatches[mentionIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    // Enter sends and Shift+Enter keeps a new line in the Composer, which
    // hears this handler first: a prevented key (above) does not send.
  };

  const sc = SCENARIOS_BY_VALUE[scenario] || ROLEPLAY_SCENARIOS[0];
  const activeMode = MODE_OPTIONS.find((m) => m.value === mode) || MODE_OPTIONS[0];
  const placeholder =
    imageFile ? t("assistant.placeholders.imageQuestion")
    : mode === "grammar_correction" ? t("assistant.placeholders.grammarCorrection")
    : mode === "grammar_explanation" ? t("assistant.placeholders.grammarExplanation")
    : mode === "roleplay" ? (sc.placeholder || t("assistant.placeholders.roleplayDefault"))
    : t("assistant.placeholders.conversation");

  // Suggested starters: scenario-specific in roleplay, mode-specific otherwise.
  const starters = mode === "roleplay"
    ? (sc.starters || [])
    : (PROMPT_TEMPLATES[mode] || PROMPT_TEMPLATES.conversation);
  const isEmpty = messages.length === 0 && !loading;
  // The @-agent list, named from the field with the option the arrows are on.
  const mentionOpen = !!mention && mentionMatches.length > 0;
  const mentionField = {
    "aria-autocomplete": "list",
    "aria-controls": mentionOpen ? mentionListId : undefined,
    "aria-activedescendant": mentionOpen ? `${mentionListId}-${mentionMatches[mentionIndex]?.key}` : undefined,
  };
  // A message that failed to send, a refused microphone, a chat that would
  // not open: one line in the thread, on its own glass. Sending again is the
  // retry, so there is no Retry button.
  const errorPanel = error && <PageState kind="error" message={error} />;

  const composer = (
    <Composer
      value={input}
      onChange={handleInputChange}
      onKeyDown={handleKeyDown}
      onSend={handleSend}
      disabled={loading}
      canSend={!!input.trim() || !!imageFile}
      label={t("assistant.composer.fieldLabel")}
      sendLabel={t("assistant.composer.send")}
      placeholder={placeholder}
      inputRef={textareaRef}
      fieldProps={{ onSelect: handleSelectionChange, onClick: handleSelectionChange, ...mentionField }}
      voice={isRecording ? <RecordingLine /> : null}
      above={
        <>
          {/* @-mention popover */}
          <MentionPopover
            id={mentionListId}
            open={!!mention}
            query={mention?.query || ""}
            matches={mentionMatches}
            activeIndex={mentionIndex}
            setActiveIndex={setMentionIndex}
            onPick={insertAgent}
          />
          <ImagePreviewBanner file={imageFile} onRemove={removeImage} />
          {/* The typed message with its @mentions drawn, once there is one. */}
          {parseMentions(input).length > 0 && <MentionEcho text={input} />}
        </>
      }
      tools={
        <>
          <input type="file" ref={fileInputRef} accept="image/*" onChange={handleImageSelect} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
            title={t("assistant.composer.image")}
            aria-label={t("assistant.composer.image")}
            className={CHAT_TOOL}
          >
            <ImageGlyph className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleVoiceToggle}
            disabled={loading && !isRecording}
            title={isRecording ? t("assistant.composer.stopRecording") : t("assistant.composer.voice")}
            aria-label={isRecording ? t("assistant.composer.stopRecording") : t("assistant.composer.voice")}
            aria-pressed={isRecording}
            className={cx(CHAT_TOOL, isRecording && "bg-err-bg text-err animate-recording-pulse motion-reduce:animate-none")}
          >
            <MicGlyph className="h-4 w-4" />
          </button>
          <button
            type="button"
            title={t("assistant.composer.translate")}
            aria-label={t("assistant.composer.translate")}
            className={CHAT_TOOL}
          >
            <GlobeGlyph className="h-4 w-4" />
          </button>
        </>
      }
      hint={
        <>
          {t("assistant.composer.footerHelpPrefix")}
          <kbd className="kbd">@</kbd>
          {t("assistant.composer.footerHelpSuffix")}{" "}
          <Link to="/agents" className="rounded-sm text-accent underline underline-offset-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
            {t("assistant.composer.agentsGallery")}
          </Link>
        </>
      }
    />
  );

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

        <ChatThread label={t("assistant.title")} composer={composer}>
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
              onPick={handleTemplate}
            />
          ) : (
            messages.map((m, i) => (
              <AssistantMessage
                key={m.id != null ? `m${m.id}` : `i${i}`}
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
