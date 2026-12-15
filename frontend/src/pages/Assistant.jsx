import { useState, useRef, useEffect, useCallback, useMemo, useId } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  sendChatMessage,
  getConversations,
  getConversation,
  sendImageQuery,
  sendVoiceChat,
} from "../api/assistant";
import { deleteMemoryNote, getMemoryCount, listMemoryNotes } from "../api/memory";
import useVoiceRecorder from "../hooks/useVoiceRecorder";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "../components/ui";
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
} from "./assistant/content";
import { AssistantBar, MemoryNotes } from "./assistant/AssistantBar";
import { ImagePreviewBanner, MentionEcho, MentionPopover, RecordingLine } from "./assistant/ComposerParts";
import { EmptyThread } from "./assistant/EmptyThread";
import { ErreursDrawer, HistoryDrawer, TuteurDrawer } from "./assistant/Drawers";
import { AssistantMessage, TypingIndicator } from "./assistant/Message";
import { GlobeGlyph, ImageGlyph, MicGlyph } from "./assistant/icons";

/*
 * The Assistant (/assistant), on the Chat pattern (components/patterns/chat),
 * declared <Surface sky fill> at its route: the page bar on top, recent chats
 * in a side list on wide screens, the thread and its composer. This file
 * keeps the page's state and calls; its content (modes, scenes, agents) and
 * its pieces (drawers, messages, composer slots, page bar) live in
 * ./assistant/.
 */

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/* ──────────────────────────────────────────────────────────────
 * MAIN, Assistant
 * ────────────────────────────────────────────────────────────── */
export default function Assistant() {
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
  const [input, setInput] = useState(() => searchParams.get("prompt") || "");
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [error, setError] = useState(null);
  const [imageFile, setImageFile] = useState(null);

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
  useEffect(() => {
    if (mentionIndex >= mentionMatches.length) setMentionIndex(0);
  }, [mentionMatches.length, mentionIndex]);

  // Mistakes are derived per-message, not yet provided by the backend.
  // We keep the UI for future wiring.
  const mistakes = useMemo(
    () => messages.flatMap((m) => (m.role === "user" && m.issues) ? m.issues : []),
    [messages]
  );

  const scrollToBottom = () =>
    messagesEndRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
  useEffect(() => { scrollToBottom(); }, [messages, loading]);

  // Memory helpers
  const refreshMemoryCount = async () => {
    try {
      const n = await getMemoryCount();
      setMemoryCount(n);
    } catch {
      setMemoryCount(0);
    }
  };

  useEffect(() => { refreshMemoryCount(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
      // eslint-disable-next-line no-console
      console.error("Failed to undo memory save:", exc);
    }
  };

  useEffect(() => {
    getConversations()
      .then((res) => setConversations(res.data.results || []))
      .catch(() => {});
  }, [conversationId]);

  // Auto-resume the most recent conversation on first mount so the user
  // doesn't lose context after a page reload. Skipped when the user
  // explicitly hit "Nouvelle conversation" (startNewChat clears
  // resumedRef) or when they followed a /assistant/<id> deep-link.
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current || conversationId) return;
    if (!conversations.length) return;
    resumedRef.current = true;
    const latest = conversations[0]; // backend orders by -updated_at
    if (latest?.id) loadConversation(latest.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations]);

  const loadConversation = useCallback(async (id) => {
    try {
      const res = await getConversation(id);
      setMessages(res.data.messages || []);
      setConversationId(id);
      setError(null);
    } catch {
      setError(t("assistant.errors.loadConversation"));
    }
  }, [t]);

  const startNewChat = useCallback(() => {
    setMessages([]);
    setConversationId(null);
    setError(null);
    setImageFile(null);
    // Mark resume as done so the auto-resume effect doesn't immediately
    // pull the previous conversation back when the list refreshes.
    resumedRef.current = true;
  }, []);

  // Image upload
  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) setImageFile(file);
  };
  const removeImage = () => {
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Send
  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (loading) return;
    if (!trimmed && !imageFile) return;
    setError(null);
    setLoading(true);

    if (imageFile) {
      const imagePreview = URL.createObjectURL(imageFile);
      const userMessage = {
        role: "user",
        content: trimmed || t("assistant.placeholderBubble.image"),
        imagePreview,
      };
      setMessages((prev) => [...prev, userMessage]);
      setInput("");
      try {
        const res = await sendImageQuery(imageFile, trimmed, conversationId);
        const assistantMessage = {
          role: "assistant",
          content: res.data.ai_response,
          provider: res.data.provider,
        };
        setMessages((prev) => [...prev, assistantMessage]);
        setConversationId(res.data.conversation_id);
      } catch (err) {
        setError(err.response?.data?.detail || t("assistant.errors.imageAnalysis"));
      } finally {
        setLoading(false);
        setImageFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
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
      const res = await sendChatMessage(outgoingText, outgoingMode, conversationId);
      const assistantMessage = {
        role: "assistant",
        content: res.data.reply,
        blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
        provider: res.data.provider,
        ragUsed: res.data.rag_used || false,
        memory_saved: res.data.memory_saved || null,
      };
      setMessages((prev) => [...prev, assistantMessage]);
      setConversationId(res.data.conversation_id);
      if (res.data.memory_saved) {
        refreshMemoryCount();
      }
    } catch (err) {
      setError(err.response?.data?.detail || t("assistant.errors.sendFailed"));
    } finally {
      setLoading(false);
    }
  }, [input, loading, mode, scenario, conversationId, imageFile, t]);

  // Voice
  const handleVoiceToggle = useCallback(async () => {
    if (isRecording) {
      const blob = await stopRecording();
      if (!blob) return;
      setLoading(true);
      setError(null);
      const userMessage = { role: "user", content: t("assistant.placeholderBubble.voice") };
      setMessages((prev) => [...prev, userMessage]);
      try {
        const res = await sendVoiceChat(blob, conversationId);
        setMessages((prev) => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: "user", content: res.data.transcription };
          return updated;
        });
        const assistantMessage = {
          role: "assistant",
          content: res.data.ai_response_text,
          blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
          provider: res.data.provider,
          audioUrl: res.data.ai_response_audio_url,
        };
        setMessages((prev) => [...prev, assistantMessage]);
        setConversationId(res.data.conversation_id);
      } catch (err) {
        setError(err.response?.data?.detail || t("assistant.errors.voiceFailed"));
      } finally {
        setLoading(false);
      }
    } else {
      try { await startRecording(); }
      catch { setError(t("assistant.errors.micDenied")); }
    }
  }, [isRecording, startRecording, stopRecording, conversationId, t]);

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
  const errorPanel = error && (
    <div
      role="alert"
      className="glass flex items-start gap-2 rounded-2xl px-4 py-3 text-small text-err animate-shake motion-reduce:animate-none"
    >
      <svg aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm-1-5a1 1 0 102 0v-1a1 1 0 10-2 0v1zm0-7a1 1 0 012 0v3a1 1 0 11-2 0V6z" clipRule="evenodd" /></svg>
      <span>{error}</span>
    </div>
  );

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
              <AssistantMessage key={i} msg={m} onUndoMemorySave={handleUndoMemorySave} />
            ))
          )}
          {loading && <TypingIndicator />}
          {errorPanel}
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
