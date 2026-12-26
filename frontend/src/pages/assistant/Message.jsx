import { memo } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AudioPlayButton from "../../components/AudioPlayButton";
import QuizBlock from "../../components/QuizBlock";
import { splitChatMessage } from "../../lib/quizMarkdown";
import CardBoundary from "../../components/blocks/CardBoundary";
import { GrammarRoundLine, roundCard } from "../../components/blocks/GrammarRoundLine";
import MessageBlocks from "../../components/blocks/MessageBlocks";
import { Bubble, Correction } from "../../components/patterns/chat";
import { MENTION_KEYS, PROSE, TUTOR, plainText } from "./content";
import { FileImage } from "./FileImage";
import useMentions from "./useMentions";

/*
 * One message of the Assistant's thread, in the Chat pattern's Bubble
 * (moved from Assistant.jsx's ChatBubble). The tutor's replies keep their
 * markdown, quizzes, structured blocks, voice audio and the saved-to-memory
 * chip with Undo; the learner's messages keep their @agent pills. A message
 * that carries structured corrections (`issues`: id, from, to, note)
 * underlines each wrong part in the bubble and shows each as a Correction in
 * the bubble's footer, under the count line; one with an `id` (a stored
 * correction) offers "Not a mistake" (`onDismissCorrection(msg, issue)`;
 * `dismissing` is the Set of those on their way, as "messageId:correctionId").
 */

function MentionPill({ agentKey, children }) {
  const agent = useMentions().find((a) => a.key === agentKey);
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-accent/10 px-1.5 py-0.5 font-semibold text-fg ring-1 ring-accent/40"
      title={agent.hint}
    >
      {children}
    </span>
  );
}

/* Text with its @agent tokens drawn as pills (bubbles and the composer's preview). */
export function MentionedText({ text }) {
  const parts = [];
  const re = /(^|\s)(@[a-zA-Z]+)/g;
  let last = 0;
  let key = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const tagStart = m.index + m[1].length;
    const tag = m[2];
    const agentKey = tag.slice(1).toLowerCase();
    if (!MENTION_KEYS.includes(agentKey)) continue;
    if (tagStart > last) parts.push(<span key={key++}>{text.slice(last, tagStart)}</span>);
    parts.push(
      <MentionPill key={key++} agentKey={agentKey}>
        {tag}
      </MentionPill>
    );
    last = tagStart + tag.length;
  }
  if (last < text.length) parts.push(<span key={key++}>{text.slice(last)}</span>);
  return parts.length ? <>{parts}</> : <>{text}</>;
}

/* What the server stores for a picture begins with an English note; it is shown in the interface language. */
function withoutStoredNote(text, t) {
  if (text === "[Image uploaded for analysis]") return t("assistant.placeholderBubble.image");
  return text?.replace(/^\[Image uploaded\]/, () => t("assistant.placeholderBubble.imageAsked"));
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/*
 * Where each correction sits in the text: its first occurrence, in any
 * capitals, that no earlier correction already holds. Corrections not found
 * are left out; the spans come back in text order and never overlap.
 */
function correctionSpans(text, issues) {
  const spans = [];
  const overlaps = (start, end) => spans.some((s) => start < s.end && s.start < end);
  issues.forEach((iss) => {
    if (typeof iss.from !== "string" || !iss.from) return;
    for (const m of text.matchAll(new RegExp(escapeRegExp(iss.from), "giu"))) {
      const start = m.index;
      const end = start + m[0].length;
      if (!overlaps(start, end)) {
        spans.push({ start, end });
        break;
      }
    }
  });
  return spans.sort((a, b) => a.start - b.start);
}

/* The learner's text with each corrected part underlined (the fixes follow as Correction pieces). */
function CorrectedText({ text, issues }) {
  if (!issues || !issues.length) return <MentionedText text={text} />;
  const parts = [];
  let cursor = 0;
  let key = 0;
  correctionSpans(text, issues).forEach(({ start, end }) => {
    if (start > cursor) parts.push(<MentionedText key={key++} text={text.slice(cursor, start)} />);
    parts.push(
      <span key={key++} className="underline-wavy">
        {text.slice(start, end)}
      </span>
    );
    cursor = end;
  });
  if (cursor < text.length) parts.push(<MentionedText key={key++} text={text.slice(cursor)} />);
  return <>{parts}</>;
}

/* Held back while its props stay the same: what happens around it (a send, a drawer) does not render it. */
export const AssistantMessage = memo(function AssistantMessage({ msg, onUndoMemorySave, onDismissCorrection, dismissing }) {
  const { t } = useTranslation();
  const isUser = msg.role === "user";
  const speech = plainText(msg.content);
  const round = roundCard(msg);
  const issues = isUser && Array.isArray(msg.issues) ? msg.issues : [];

  const footer = (
    <>
      {/* Structured blocks (audio, vocab, conjugation table, quiz, ...) emitted
          by the agent in a fenced ```blocks segment render below the bubble as
          standalone cards, at the bubble's width, on the sheet fill they were
          drawn for (their own fills are see-through). */}
      {!isUser && Array.isArray(msg.blocks) && msg.blocks.length > 0 && (
        <div className="glass-sheet mt-2 w-full rounded-2xl px-2 pb-2">
          <MessageBlocks blocks={msg.blocks} />
        </div>
      )}
      {!isUser && msg.audioUrl && (
        <audio controls className="mt-2 w-full max-w-[280px]" src={msg.audioUrl}>
          {t("assistant.bubble.noAudio")}
        </audio>
      )}
      {!isUser && msg.ragUsed && (
        <p className="mt-1.5 flex items-center gap-1 px-1 text-caption font-semibold text-fg">
          <svg aria-hidden="true" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          {t("assistant.bubble.withDocs")}
        </p>
      )}
      {issues.length > 0 && (
        <p className="num mt-1 px-1 text-caption text-fg">
          {issues.length === 1
            ? t("assistant.bubble.correctionOne", { count: issues.length })
            : t("assistant.bubble.correctionOther", { count: issues.length })}
        </p>
      )}
      {issues.length > 0 && (
        <div className="mt-1.5 w-full space-y-1.5">
          {issues.map((iss, i) => (
            <Correction
              key={iss.id ?? i}
              wrong={iss.from}
              right={iss.to}
              why={iss.note}
              onDismiss={iss.id != null && msg.id != null && onDismissCorrection ? () => onDismissCorrection(msg, iss) : undefined}
              dismissing={!!dismissing?.has(`${msg.id}:${iss.id}`)}
            />
          ))}
        </div>
      )}
      {!isUser && msg.memory_saved && !msg.memory_undone && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 px-1 text-caption text-fg">
          <span>
            {t("assistant.memory.saved")}: <em>{msg.memory_saved.content}</em>
          </span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onUndoMemorySave?.(msg)}
            className="rounded-sm py-1 text-link-sky underline underline-offset-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t("assistant.memory.undo")}
          </button>
        </div>
      )}
      {!isUser && msg.memory_undone && (
        <p className="mt-2 px-1 text-caption text-fg italic">{t("assistant.memory.removed")}</p>
      )}
    </>
  );

  // A session of Grammar Coach opened here: its rounds are a line each.
  if (round) return <GrammarRoundLine card={round} />;

  return (
    <Bubble
      from={isUser ? "me" : "tutor"}
      label={isUser ? t("assistant.bubble.you") : TUTOR.name}
      action={
        speech ? (
          <div className="glass-control rounded-full">
            <AudioPlayButton text={speech} size="xs" />
          </div>
        ) : null
      }
      footer={footer}
    >
      {msg.picture && (
        <FileImage file={msg.picture} alt={t("assistant.bubble.imageAlt")} className="mb-2 max-h-48 max-w-full rounded-xl sm:max-w-[280px]" />
      )}
      {isUser ? (
        <p className="whitespace-pre-wrap">
          <CorrectedText text={withoutStoredNote(msg.content, t)} issues={issues} />
        </p>
      ) : (
        <div className={PROSE}>
          {splitChatMessage(msg.content || "").map((seg, i) =>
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
});

/* The tutor is writing: three quiet dots in a tutor bubble. */
export function TypingIndicator() {
  const { t } = useTranslation();
  return (
    <Bubble from="tutor">
      <span className="flex items-center gap-1 py-1.5">
        <span className="sr-only">{t("assistant.thinking")}</span>
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            aria-hidden="true"
            className="h-1.5 w-1.5 animate-pulse rounded-full bg-fg-2 motion-reduce:animate-none"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
    </Bubble>
  );
}
