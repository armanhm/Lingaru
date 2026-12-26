import { useCallback, useEffect, useRef, useState, useLayoutEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent, getCoachPlan, startAgentRun, getAgentRuns } from "../api/agents";
import { sendChatMessage, getConversation } from "../api/assistant";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import useUnsentChat from "../hooks/useUnsentChat";
import AudioPlayButton from "../components/AudioPlayButton";
import QuizBlock from "../components/QuizBlock";
import { splitChatMessage } from "../lib/quizMarkdown";
import { GrammarRoundLine, roundCard } from "../components/blocks/GrammarRoundLine";
import CardBoundary from "../components/blocks/CardBoundary";
import MessageBlocks from "../components/blocks/MessageBlocks";
import { GLASS_FOCUS, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { Bubble, CHAT_PAGE, ChatSideList, ChatThread, Composer } from "../components/patterns/chat";
import { PROSE, plainText } from "./assistant/content";
import { ChatDrawer } from "./assistant/Drawers";
import { StarterList } from "./assistant/EmptyThread";
import { TypingIndicator } from "./assistant/Message";
import { RestoredLine } from "./assistant/RestoredLine";
import { focusField, sendErrorLine } from "./assistant/sendErrors";
import { AgentRunBar } from "./agentRun/AgentRunBar";
import { AgentIntro } from "./agentRun/AgentIntro";
import { CoachPlan } from "./agentRun/CoachPlan";
import { CoachPlace } from "./agentRun/CoachRound";
import useCoach from "./agentRun/useCoach";

/*
 * An agent's run (/agents/:slug), on the Chat pattern, declared
 * <Surface sky fill> at its route, as the Assistant is: the page bar on the
 * sky, the agent's sessions in a side list on wide screens (in the
 * Sessions drawer on narrower ones), and the thread: the agent's intro, its
 * starters while there is no message (a starter sends at once), the
 * messages and the composer. A run is a tool's work, not the learner's
 * practice: its messages are never checked, so no correction is drawn and
 * none is polled for (the server skips the check for an agent's turn).
 *
 * Grammar Coach leads a learner of French (`coached`): the page opens with the
 * plan (CoachPlan) and creates nothing, a session shows its place under the
 * thread (CoachPlace), and a message typed without one begins an ordinary
 * session on the server. When the plan does not load, the page is as for any
 * other agent.
 */

const COACH = "grammar-coach";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const TIP_LINK = cx("rounded-sm text-accent-strong underline underline-offset-4", GLASS_FOCUS);

/* One message of the run: the learner's text, or the agent's markdown, quizzes and structured blocks.
   In a `led` session a quiz in the text stays text: the questions come from the app. */
function RunMessage({ msg, agentName, led }) {
  const { t } = useTranslation();
  const round = roundCard(msg);
  if (round) return <GrammarRoundLine card={round} />;
  const isUser = msg.role === "user";
  const speech = plainText(msg.content);
  return (
    <Bubble
      from={isUser ? "me" : "tutor"}
      label={isUser ? t("agentRun.you") : agentName}
      action={
        speech ? (
          <div className="glass-control rounded-full">
            <AudioPlayButton text={speech} size="xs" />
          </div>
        ) : null
      }
      footer={
        // As on the Assistant: cards under the bubble, on the sheet fill they were drawn for.
        !isUser && Array.isArray(msg.blocks) && msg.blocks.length > 0 ? (
          <div className="glass-sheet mt-2 w-full rounded-2xl px-2 pb-2">
            <MessageBlocks blocks={msg.blocks} />
          </div>
        ) : null
      }
    >
      {isUser ? (
        <p className="m-0 whitespace-pre-wrap">{msg.content}</p>
      ) : (
        <div className={PROSE}>
          {(led ? [{ type: "prose", content: msg.content }] : splitChatMessage(msg.content || "")).map((seg, i) =>
            seg.type === "quiz" ? (
              <CardBoundary key={i} card={msg.content}>
                <QuizBlock data={seg.data} />
              </CardBoundary>
            ) : (
              <ReactMarkdown key={i} remarkPlugins={[remarkGfm]}>{seg.content}</ReactMarkdown>
            )
          )}
        </div>
      )}
    </Bubble>
  );
}

/* The coach's plan when it has one to lead with, else null. */
async function readPlan() {
  try {
    const { data } = await getCoachPlan();
    return data?.check || data?.point ? data : null;
  } catch {
    return null;
  }
}

export default function AgentRun() {
  const { slug } = useParams();
  return slug === COACH ? <CoachRun /> : <Run slug={slug} />;
}

function CoachRun() {
  const { user } = useAuth();
  const coached = user?.target_language === "fr";
  return <Run key={coached} slug={COACH} coached={coached} />;
}

function Run({ slug, coached = false }) {
  const { t, i18n } = useTranslation();
  const [agent, setAgent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A line in the thread: a message that did not go, a session that did not
  // start or open. Sending again is the retry.
  const [error, setError] = useState(null);

  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);

  const [runs, setRuns] = useState([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  // Bumped when a session is shown, so opening one scrolls to its end even
  // when it has as many messages as the one before.
  const [shownRun, setShownRun] = useState(0);

  // Counts the runs shown (the agent loaded, a session opened or started): an
  // answer that comes back after the learner moved on changes nothing.
  const runRef = useRef(0);
  // The run number of a session being opened: while it is the current run,
  // nothing is sent (the message would go to the session being left).
  const resumingRef = useRef(null);

  // The coach's plan; null on an ordinary page.
  const [plan, setPlan] = useState(null);
  // True from an answer of a round until its verdict was read (CoachPlace).
  const verdictRef = useRef(false);
  const onVerdict = useCallback((shown) => {
    verdictRef.current = shown;
  }, []);

  const messagesEndRef = useRef(null);
  const readFromRef = useRef(null);
  const errorRef = useRef(null);
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const fieldRef = useRef(null);
  // Bumped when words come back to the field, which then takes the focus.
  const [backCount, setBackCount] = useState(0);
  useEffect(() => {
    if (backCount) focusField(fieldRef.current);
  }, [backCount]);

  // Words that were sent and not answered are back in the field, after
  // anything already there; also when the page opens again after it was left.
  const giveBack = useCallback((text) => {
    setInput((now) => (now.trim() ? `${now}\n${text}` : text));
  }, []);
  const slugRef = useRef(slug);
  const { restored, begin, answered, failed } = useUnsentChat(`agent:${slug}`, input, {
    onBack: (entry) => giveBack(entry.text),
  });

  // Another agent, or Retry: the page starts clean while it loads.
  const loadKey = `${attempt}:${slug}`;
  const [shownLoad, setShownLoad] = useState(loadKey);
  if (shownLoad !== loadKey) {
    setShownLoad(loadKey);
    setLoading(true);
    setLoadFailed(false);
    setAgent(null);
    setError(null);
    setSending(false);
    setMessages([]);
    setConversationId(null);
    setPlan(null);
  }

  // Load agent + start a fresh conversation (the coach: the plan) + load past runs. A layout effect:
  // the run counter moves in the same commit that empties the page, so a reply
  // to the old agent cannot land in the new thread.
  useLayoutEffect(() => {
    let cancelled = false;
    runRef.current += 1;
    slugRef.current = slug;

    const begin = async () => {
      const found = coached ? await readPlan() : null;
      return found ? { plan: found, id: null } : { plan: null, id: (await startAgentRun(slug)).data.conversation_id };
    };
    Promise.all([getAgent(slug), begin(), getAgentRuns(slug)])
      .then(([detailRes, begun, runsRes]) => {
        if (cancelled) return;
        setAgent(detailRes.data);
        setPlan(begun.plan);
        setConversationId(begun.id);
        setRuns(runsRes.data || []);
      })
      .catch(() => !cancelled && setLoadFailed(true))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [slug, attempt, coached]);

  // After Retry, focus goes to the agent's name (success) or the message (failure).
  const markRetry = useRetryFocus({ failed: loadFailed, ready: !loading && agent !== null, titleRef, messageRef });
  const retry = useCallback(() => {
    markRetry();
    setAttempt((a) => a + 1);
  }, [markRetry]);

  // The sessions again, after a message was answered. A list that will not load says
  // nothing: the side list keeps the one it had.
  const refreshRuns = useCallback(async (of) => {
    try {
      const res = await getAgentRuns(of);
      if (slugRef.current === of) setRuns(res.data || []);
    } catch {
      // The earlier list stays.
    }
  }, []);

  // A session of the coach to show: from the start, a new round or another point.
  const onLed = useCallback((session) => {
    setMessages(session.messages);
    setConversationId(session.conversation_id);
    setShownRun((n) => n + 1);
    setError(null);
    refreshRuns(slug);
  }, [refreshRuns, slug]);
  const coach = useCoach({ runRef, held: sending, onShow: onLed });
  const { busy: coachBusy, session: led, find: findLed, show: showLed } = coach;

  // A new message, the agent starting to write or a session opened scrolls
  // the thread down; nothing else moves it. In a led session a question or its
  // explanation follows, so the thread goes to where reading begins; a round just
  // shown brings itself into view (CoachPlace).
  const roundShown = Boolean(led?.round);
  const scrolledRunRef = useRef(shownRun);
  useEffect(() => {
    const justShown = scrolledRunRef.current !== shownRun;
    scrolledRunRef.current = shownRun;
    if (justShown && roundShown) return;
    const behavior = prefersReducedMotion() ? "auto" : "smooth";
    if (readFromRef.current) readFromRef.current.scrollIntoView({ behavior, block: "start" });
    else messagesEndRef.current?.scrollIntoView({ behavior });
  }, [messages.length, sending, shownRun, roundShown]);
  // What went wrong stands above the led session's question, which would leave it off screen.
  const isLed = Boolean(led);
  useEffect(() => {
    if (error && isLed) errorRef.current?.scrollIntoView({ block: "start" });
  }, [error, isLed, backCount]);

  const handleSend = useCallback(async (textOverride) => {
    const trimmed = (textOverride ?? input).trim();
    // Nothing goes while a session starts or opens: the message would go to
    // the session being left and the new one would replace it.
    if (!trimmed || sending || coachBusy || !agent) return;
    if (startingRef.current || resumingRef.current === runRef.current) return;

    setError(null);
    setSending(true);
    const userMsg = { role: "user", content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");

    const run = runRef.current;
    const sent = begin(trimmed, conversationId);
    try {
      const where = [trimmed, agent.mode || "conversation", conversationId, agent.slug];
      const res = led
        ? await sendChatMessage(...where, { questionShown: !verdictRef.current })
        : await sendChatMessage(...where);
      answered(sent);
      // A session is listed once something was said in it, with its count.
      refreshRuns(agent.slug);
      // The learner opened another session meanwhile: the reply belongs to
      // the one they left, so it neither lands here nor points back there.
      if (run !== runRef.current) return;
      setMessages((prev) => [...prev, {
        role: "assistant",
        content: res.data.reply,
        provider: res.data.provider,
        blocks: Array.isArray(res.data.blocks) ? res.data.blocks : [],
      }]);
      setConversationId(res.data.conversation_id);
    } catch (err) {
      // Nothing was stored: the bubble goes and the words come back, in another
      // session of this agent too. Another agent's page leaves them kept, and
      // someone else who signed in meanwhile gets nothing.
      const here = slugRef.current === agent.slug;
      if (failed(sent, err, { here }) && here) {
        setMessages((prev) => prev.filter((m) => m !== userMsg));
        giveBack(trimmed);
        setError(sendErrorLine(t, err, t("agentRun.sendError"), { textBack: true }));
        setBackCount((n) => n + 1);
      }
    } finally {
      if (run === runRef.current) setSending(false);
    }
  }, [agent, conversationId, input, sending, coachBusy, led, refreshRuns, t, begin, answered, failed, giveBack]);

  // New session waits while a message is on its way or a session starts:
  // its button stays focused (aria-disabled) and a press does nothing.
  const handleNewSession = useCallback(async () => {
    if (!agent || sending || coachBusy || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    runRef.current += 1;
    const run = runRef.current;
    setError(null);
    try {
      // The coach: a fresh plan, and no session until one is started.
      const id = plan ? null : (await startAgentRun(agent.slug)).data.conversation_id;
      const fresh = plan ? (await getCoachPlan()).data : null;
      if (run !== runRef.current) return;
      setPlan(fresh);
      showLed(null);
      setConversationId(id);
      setMessages([]);
    } catch {
      if (run === runRef.current) setError(t("agentRun.newSessionError"));
      return;
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }, [agent, plan, sending, coachBusy, showLed, t]);

  const handleResume = useCallback(async (run) => {
    if (!run?.conversation_id) return;
    runRef.current += 1;
    const shown = runRef.current;
    resumingRef.current = shown;
    // A message on its way belongs to the session being left.
    setSending(false);
    try {
      // The newest 100 messages (the most a page holds): AgentRun has no
      // "Show earlier messages" yet, and agent sessions are short.
      const session = plan ? await findLed(run.conversation_id) : null;
      const opened = session ?? (await getConversation(run.conversation_id, { limit: 100 })).data;
      if (shown !== runRef.current) return;
      showLed(session);
      // A new run number for the session shown: nothing sent before it lands here.
      runRef.current += 1;
      setSending(false);
      setMessages(opened.messages || []);
      setConversationId(run.conversation_id);
      setShownRun((n) => n + 1);
      setError(null);
    } catch {
      if (shown === runRef.current) setError(t("agentRun.resumeError"));
    } finally {
      if (resumingRef.current === shown) resumingRef.current = null;
    }
  }, [plan, findLed, showLed, t]);

  const resumeById = useCallback(
    (id) => handleResume(runs.find((r) => r.id === id)),
    [runs, handleResume],
  );

  const lang = i18n.resolvedLanguage || i18n.language;
  const runDate = (value) =>
    new Date(value).toLocaleDateString(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const runTitle = (r) => r.title || t("agentRun.untitled");
  // Sessions often share a title: the date tells them apart.
  const runNote = (r) => t("agentRun.sessionMeta", { date: runDate(r.started_at), count: r.message_count || 0 });

  const tip = agent && (
    <Trans
      i18nKey="agentRun.tip"
      values={{ slug: agent.slug }}
      components={{
        assistant: <Link to="/assistant" className={TIP_LINK} />,
        code: <code className="font-mono text-fg" />,
      }}
    />
  );

  const bar = (
    <AgentRunBar
      slug={agent?.slug || slug}
      name={agent?.name}
      titleRef={titleRef}
      sessionCount={runs.length}
      onOpenSessions={() => setSessionsOpen(true)}
      onNewSession={handleNewSession}
      starting={starting || sending || coachBusy}
    />
  );

  // The same place in both trees below, so the line is there before it speaks.
  const ready = !loading && !loadFailed && Boolean(agent);
  const restoredLine = <RestoredLine restored={restored && ready} />;

  if (!ready) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {restoredLine}
        {bar}
        <div className={cx(CHAT_PAGE, "min-h-0 flex-1 overflow-y-auto")}>
          <div className="mx-auto max-w-3xl px-1 pt-2">
            {loadFailed ? (
              <PageState kind="error" message={t("agentRun.loadError")} onRetry={retry} messageRef={messageRef} />
            ) : (
              <PageState kind="loading" />
            )}
          </div>
        </div>
      </div>
    );
  }

  const starters = agent.suggested_questions || [];
  const leading = Boolean(led || coachBusy || (plan && messages.length === 0));
  const composer = (
    <Composer
      value={input}
      onChange={(e) => setInput(e.target.value)}
      onSend={() => handleSend()}
      disabled={sending || starting || coachBusy}
      label={t("agentRun.fieldLabel")}
      sendLabel={t("agentRun.send")}
      inputRef={fieldRef}
      // The coach needs the room for its plan and its questions: one row.
      placeholder={(!leading && starters[0]) || t("agentRun.placeholder")}
      hint={leading ? undefined : t("agentRun.hint")}
      fieldProps={leading ? { rows: 1 } : undefined}
    />
  );

  // Under the thread, on the coach's page: the plan until something was said, then the
  // led session's place.
  let foot = null;
  if (led || coachBusy) foot = <CoachPlace coach={coach} agentName={agent.name} onVerdict={onVerdict} />;
  else if (plan && messages.length === 0 && !sending) {
    foot = starting ? (
      <PageState kind="loading" message={t("coach.planLoading")} />
    ) : (
      <>
        <CoachPlan
          plan={plan}
          onStart={coach.start}
          onContinue={() => coach.open(plan.open.conversation_id)}
          onAsk={() => fieldRef.current?.focus()}
        />
        {coach.failed && <PageState kind="error" message={t("coach.error")} onRetry={coach.retry} className="mt-4" />}
      </>
    );
  }
  // Where a led session is read from: the learner's last question with its reply, else the
  // coach's last words.
  let readFrom = -1;
  if (led) {
    readFrom = messages.findLastIndex((m) => m.content);
    if (messages[readFrom]?.role === "assistant" && messages[readFrom - 1]?.role === "user") readFrom -= 1;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {restoredLine}
      {bar}

      <div className={cx(CHAT_PAGE, "flex min-h-0 flex-1 gap-4")}>
        {/* The agent's sessions beside the thread on wide screens (a phone
            opens them from the page bar). */}
        <ChatSideList
          label={t("agentRun.sessionsTitle")}
          items={runs.map((r) => ({ id: r.id, title: runTitle(r), note: runNote(r), active: r.conversation_id === conversationId }))}
          onSelect={resumeById}
          onNew={handleNewSession}
          newLabel={t("agentRun.newSession")}
          newBusy={starting || sending || coachBusy}
          emptyLabel={t("agentRun.noSessions")}
          footer={tip}
        />

        <ChatThread label={agent.name} composer={composer} foot={foot}>
          {plan ? null : <AgentIntro agent={agent} />}
          {!plan && messages.length === 0 && !sending && starters.length > 0 && (
            <StarterList label={t("agentRun.start")} starters={starters} onPick={(q) => handleSend(q)} />
          )}
          {messages.map((m, i) => (
            <div key={i} ref={i === readFrom ? readFromRef : undefined} className="scroll-mt-2">
              <RunMessage msg={m} agentName={agent.name} led={Boolean(led)} />
            </div>
          ))}
          {sending && <TypingIndicator />}
          {error && (
            <div ref={errorRef} className="scroll-mt-2">
              <PageState kind="error" message={error} />
            </div>
          )}
          {/* Only after messages: an empty thread stays at its top, the intro first. */}
          {messages.length > 0 && <div ref={messagesEndRef} />}
        </ChatThread>
      </div>

      <ChatDrawer
        open={sessionsOpen}
        onClose={() => setSessionsOpen(false)}
        side="right"
        title={t("agentRun.sessionsTitle")}
      >
        <div className="flex min-h-full flex-col">
          {runs.length === 0 ? (
            <p className="m-0 px-5 py-6 text-center text-small text-fg-2">{t("agentRun.noSessions")}</p>
          ) : (
            <ul className="space-y-0.5 px-2 py-3">
              {runs.map((r) => {
                const active = r.conversation_id === conversationId;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        handleResume(r);
                        setSessionsOpen(false);
                      }}
                      aria-current={active ? "true" : undefined}
                      className={cx(
                        "flex min-h-11 w-full flex-col items-start rounded-xl px-3 py-2 text-left",
                        "transition-colors duration-150 motion-reduce:transition-none",
                        active ? "bg-accent/10 ring-1 ring-accent" : "hover:bg-(--glass-fill)",
                        GLASS_FOCUS,
                      )}
                    >
                      <span className="block w-full truncate text-small font-semibold text-fg">{runTitle(r)}</span>
                      <span className="block w-full truncate text-caption text-fg-2">
                        {runNote(r)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="m-0 mt-auto border-t border-line px-5 py-4 text-caption text-fg-2 [overflow-wrap:anywhere]">
            {tip}
          </p>
        </div>
      </ChatDrawer>
    </div>
  );
}
