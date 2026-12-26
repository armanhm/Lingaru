import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import useVoiceRecorder from "../../hooks/useVoiceRecorder";
import { cx } from "../../components/ui";
import { CHAT_TOOL, Composer } from "../../components/patterns/chat";
import { ImagePreviewBanner, MentionEcho, MentionPopover, RecordingLine } from "./ComposerParts";
import { findActiveMention, parseMentions } from "./content";
import { GlobeGlyph, ImageGlyph, MicGlyph } from "./icons";
import { focusField } from "./sendErrors";
import useMentions from "./useMentions";

/*
 * The Assistant's composer (moved from Assistant.jsx), with all that changes
 * while the learner writes: the draft, the "@" being typed, the picture and
 * the microphone. They live here, so a key renders the composer and not the
 * thread above it.
 *
 * `onSend(text, picture)` and `onRecording(blob)` hand over what is to be
 * sent; the draft and the picture go only when the page takes them, through
 * the `ref`, by which it also gives them back (Assistant.jsx's sends).
 * `onTyped(text)` hears every change of the draft, whoever made it.
 */
export function AssistantComposer({ ref, start, loading, placeholder, onSend, onRecording, onMicDenied, onTyped }) {
  const { t } = useTranslation();
  const [input, setInput] = useState(start);
  const [imageFile, setImageFile] = useState(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const mentionListId = useId();
  const { isRecording, startRecording, stopRecording } = useVoiceRecorder();

  useEffect(() => {
    onTyped(input);
  }, [onTyped, input]);

  // @-mention state
  const [mention, setMention] = useState(null); // { start, end, query } when active
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentions = useMentions();
  const mentionMatches = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    if (!q) return mentions;
    return mentions.filter((a) =>
      a.key.startsWith(q) || a.label.toLowerCase().startsWith(q)
    );
  }, [mention, mentions]);
  // A shorter list takes the choice back to its first agent.
  if (mentionIndex !== 0 && mentionIndex >= mentionMatches.length) setMentionIndex(0);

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

  // Image upload
  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) setImageFile(file);
  };
  const removeImage = () => {
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  useImperativeHandle(ref, () => ({
    setInput,
    setImageFile,
    removeImage,
    giveBack,
    focusBack: () => setBackCount((n) => n + 1),
    focus: () => textareaRef.current?.focus(),
  }), [giveBack]);

  const handleVoiceToggle = useCallback(async () => {
    if (isRecording) {
      const blob = await stopRecording();
      if (blob) await onRecording(blob);
    } else {
      try { await startRecording(); }
      catch { onMicDenied(); }
    }
  }, [isRecording, startRecording, stopRecording, onRecording, onMicDenied]);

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

  // The @-agent list, named from the field with the option the arrows are on.
  const mentionOpen = !!mention && mentionMatches.length > 0;
  const mentionField = {
    "aria-autocomplete": "list",
    "aria-controls": mentionOpen ? mentionListId : undefined,
    "aria-activedescendant": mentionOpen ? `${mentionListId}-${mentionMatches[mentionIndex]?.key}` : undefined,
  };
  return (
    <Composer
      value={input}
      onChange={handleInputChange}
      onKeyDown={handleKeyDown}
      onSend={() => onSend(input.trim(), imageFile)}
      disabled={loading}
      canSend={!!input.trim() || !!imageFile}
      label={t("assistant.composer.fieldLabel")}
      sendLabel={t("assistant.composer.send")}
      placeholder={imageFile ? t("assistant.placeholders.imageQuestion") : placeholder}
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
}
