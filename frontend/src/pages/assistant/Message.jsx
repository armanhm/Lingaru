import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AudioPlayButton from "../../components/AudioPlayButton";
import QuizBlock, { splitChatMessage } from "../../components/QuizBlock";
import MessageBlocks from "../../components/blocks/MessageBlocks";
import { Bubble, Correction } from "../../components/patterns/chat";
import { AGENTS_BY_KEY, TUTOR, plainText } from "./content";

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

// The tutor's markdown on glass: the typography plugin's colours follow the
// app's text tokens, so it reads at every phase.
const PROSE =
  "prose max-w-none text-fg " +
  "[--tw-prose-body:var(--color-fg)] [--tw-prose-headings:var(--color-fg)] [--tw-prose-bold:var(--color-fg)] " +
  "[--tw-prose-bullets:var(--color-fg-2)] [--tw-prose-counters:var(--color-fg-2)] [--tw-prose-links:var(--color-accent)] " +
  "[--tw-prose-code:var(--color-fg)] [--tw-prose-quotes:var(--color-fg-2)] [--tw-prose-th-borders:var(--color-line)] " +
  "[--tw-prose-td-borders:var(--color-line)] [--tw-prose-hr:var(--color-line)] " +
  // Headings stay inside a bubble's scale: none above 18 px.
  "prose-p:my-1 prose-headings:mt-3 prose-headings:mb-1 prose-headings:font-semibold " +
  "prose-h1:text-lg prose-h2:text-lg prose-h3:text-base prose-h4:text-base " +
  "prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-strong:font-semibold prose-em:italic " +
  "prose-code:rounded-sm prose-code:bg-(--sheet-fill) prose-code:px-1 prose-code:text-xs " +
  "prose-table:my-2 prose-table:border-collapse prose-table:text-[12.5px] " +
  "prose-th:border prose-th:px-2 prose-th:py-1.5 prose-th:text-left prose-th:font-semibold " +
  "prose-td:border prose-td:px-2 prose-td:py-1";

/* Text with its @agent tokens drawn as pills (bubbles and the composer's preview). */
export function MentionedText({ text }) {
  const pillClass =
    "inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-accent/10 px-1.5 py-0.5 font-semibold text-fg ring-1 ring-accent/40";

  const parts = [];
  const re = /(^|\s)(@[a-zA-Z]+)/g;
  let last = 0;
  let key = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const tagStart = m.index + m[1].length;
    const tag = m[2];
    const agentKey = tag.slice(1).toLowerCase();
    const agent = AGENTS_BY_KEY[agentKey];
    if (!agent) continue;
    if (tagStart > last) parts.push(<span key={key++}>{text.slice(last, tagStart)}</span>);
    parts.push(
      <span key={key++} className={pillClass} title={agent.hint}>
        {tag}
      </span>
    );
    last = tagStart + tag.length;
  }
  if (last < text.length) parts.push(<span key={key++}>{text.slice(last)}</span>);
  return parts.length ? <>{parts}</> : <>{text}</>;
}

/* The learner's text with each corrected part underlined (the fixes follow as Correction pieces). */
function CorrectedText({ text, issues }) {
  if (!issues || !issues.length) return <MentionedText text={text} />;
  const parts = [];
  let cursor = 0;
  let key = 0;
  issues.forEach((iss) => {
    const idx = text.indexOf(iss.from, cursor);
    if (idx === -1) return;
    if (idx > cursor) parts.push(<MentionedText key={key++} text={text.slice(cursor, idx)} />);
    parts.push(
      <span key={key++} className="underline-wavy">
        {iss.from}
      </span>
    );
    cursor = idx + iss.from.length;
  });
  if (cursor < text.length) parts.push(<MentionedText key={key++} text={text.slice(cursor)} />);
  return <>{parts}</>;
}

export function AssistantMessage({ msg, onUndoMemorySave, onDismissCorrection, dismissing }) {
  const { t } = useTranslation();
  const isUser = msg.role === "user";
  const speech = plainText(msg.content);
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
          Your browser does not support audio.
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
      {msg.imagePreview && (
        <img src={msg.imagePreview} alt="Uploaded" className="mb-2 max-h-48 max-w-full rounded-xl sm:max-w-[280px]" />
      )}
      {isUser ? (
        <p className="whitespace-pre-wrap">
          <CorrectedText text={msg.content} issues={issues} />
        </p>
      ) : (
        <div className={PROSE}>
          {splitChatMessage(msg.content || "").map((seg, i) =>
            seg.type === "quiz" ? (
              <QuizBlock key={i} data={seg.data} />
            ) : (
              <ReactMarkdown key={i} remarkPlugins={[remarkGfm]}>{seg.content}</ReactMarkdown>
            )
          )}
        </div>
      )}
    </Bubble>
  );
}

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
