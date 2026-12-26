import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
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
} from "./assistant/content";
import { AssistantBar, MemoryNotes } from "./assistant/AssistantBar";
import { AssistantComposer } from "./assistant/AssistantComposer";
import { LevelButton } from "./assistant/LevelButton";
import { EmptyThread } from "./assistant/EmptyThread";
import { ErreursDrawer, HistoryDrawer, TuteurDrawer } from "./assistant/Drawers";
import { AssistantMessage, TypingIndicator } from "./assistant/Message";
import { KeptRecordings } from "./assistant/KeptRecordings";
import { RestoredLine } from "./assistant/RestoredLine";
import useArrival from "./assistant/useArrival";
import useChatLevel from "./assistant/useChatLevel";
import useConversation from "./assistant/useConversation";
import useMemoryNotes from "./assistant/useMemoryNotes";
import useSending from "./assistant/useSending";

/*
 * The Assistant (/assistant), on the Chat pattern (components/patterns/chat),
 * declared <Surface sky fill> at its route: the page bar on top, recent chats
 * in a side list on wide screens, the thread and its composer. This file
 * keeps the mode or scene chosen and what is open; the open chat
 * (useConversation), the level spoken in it (useChatLevel), what is sent in it (useSending), the composer with its
 * draft, the content (modes, scenes, agents) and the other pieces (drawers,
 * messages, page bar) live in ./assistant/.
 */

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

  const arrival = useArrival();
  const memory = useMemoryNotes();
  const { refreshMemoryCount } = memory;
  // The composer's own state (AssistantComposer), given to and taken from the hooks.
  const composerRef = useRef(null);
  const level = useChatLevel({ enabled: Boolean(user) && !isEn });
  const chat = useConversation({ arrival, composerRef, refreshMemoryCount, level });
  const {
    messages, loading, error, setError,
    conversationId, conversations, agentChat, loadConversation, startNewChat,
    earlierCursor, loadingEarlier, earlierError, loadEarlier,
    messagesEndRef, earlierRef,
    dismissing, handleDismissCorrection, handleUndoMemorySave,
  } = chat;
  const sending = useSending({ chat, arrival, composerRef, mode, scenario, refreshMemoryCount, level });

  const [historyOpen, setHistoryOpen] = useState(false);
  const [tuteurOpen, setTuteurOpen] = useState(false);
  const [erreursOpen, setErreursOpen] = useState(false);

  // The Erreurs drawer lists every correction of the learner's messages in
  // this thread (each message's `issues`, from its stored corrections).
  const mistakes = useMemo(
    () => messages.flatMap((m) => (m.role === "user" && m.issues) ? m.issues : []),
    [messages]
  );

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
      <RestoredLine restored={sending.restored} />
      <AssistantBar
        title={mode === "roleplay" ? sc.label : t(activeMode.labelKey)}
        level={isEn && mode === "roleplay" ? sc.level : null}
        line={mode === "roleplay" ? sc.blurb || sc.sub : t(activeMode.descriptionKey)}
        onOpenHistory={() => setHistoryOpen(true)}
        onNewChat={startNewChat}
        onOpenTutor={() => setTuteurOpen(true)}
        onOpenCorrections={() => setErreursOpen(true)}
        correctionCount={mistakes.length}
        levelButton={!agentChat && (
          <LevelButton
            shown={level.shown}
            chosen={level.chosen}
            simpler={level.simpler}
            harder={level.harder}
            automatic={level.automatic}
          />
        )}
        memory={<MemoryNotes {...memory.popover} />}
      />

      <div className={cx(CHAT_PAGE, "flex min-h-0 flex-1 gap-4")}>
        {/* Recent chats beside the thread on wide screens. Narrower ones open
            the same chats from the page bar (the History drawer) instead. */}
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
          searchLabel={t("assistant.drawer.search")}
          noMatchLabel={t("assistant.drawer.noMatch")}
          emptyLabel={t("assistant.noSessions")}
        />

        <ChatThread label={t("assistant.title")} composer={
          <AssistantComposer
            ref={composerRef}
            start={arrival.prompt}
            loading={loading}
            placeholder={placeholder}
            onSend={sending.handleSend}
            onRecording={sending.sendRecording}
            onMicDenied={() => setError(t("assistant.errors.micDenied"))}
            onTyped={sending.typed}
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
            recordings={sending.recordings.filter((r) => r.chat === conversationId)}
            disabled={loading}
            onSend={sending.sendAgain}
            onDiscard={sending.discardRecording}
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
