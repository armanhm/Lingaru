import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../../components/ui";
import { CHAT_FOCUS } from "../../components/patterns/chat";
import { MentionedText } from "./Message";
import { CloseGlyph } from "./icons";

/*
 * What the Assistant puts in the Composer's slots (moved from Assistant.jsx):
 * the @-mention list and the message preview above the field, the attached
 * image, and the line shown while the learner's voice is recorded.
 */

/* The image the next message will send, with a way to take it off. */
export function ImagePreviewBanner({ file, onRemove }) {
  const [preview, setPreview] = useState(null);
  const { t } = useTranslation();
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // The file goes before its preview does (the effect runs after): draw
  // nothing in between, or file.name would throw.
  if (!preview || !file) return null;

  return (
    <div className="glass-sheet mb-2 flex items-center gap-2.5 rounded-2xl px-3 py-2 animate-slide-in-down motion-reduce:animate-none">
      <img src={preview} alt="Preview" className="h-12 w-12 rounded-lg object-cover" />
      <span className="flex-1 truncate text-small font-medium text-fg">{file.name}</span>
      <button
        type="button"
        onClick={onRemove}
        className={cx(
          "inline-flex size-11 items-center justify-center rounded-full text-fg-2 hover:bg-(--glass-fill) hover:text-err",
          CHAT_FOCUS,
        )}
        title={t("assistant.composer.removeImage")}
        aria-label={t("assistant.composer.removeImage")}
      >
        <CloseGlyph className="h-4 w-4" />
      </button>
    </div>
  );
}

/* The agents an "@" can summon, filtered as the learner types. */
export function MentionPopover({ id, open, query, onPick, activeIndex, setActiveIndex, matches }) {
  const { t } = useTranslation();
  if (!open || matches.length === 0) return null;
  return (
    <div
      className="glass-sheet absolute right-0 bottom-full left-0 z-30 mb-2 overflow-hidden rounded-2xl animate-fade-in-up motion-reduce:animate-none"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="text-eyebrow font-semibold uppercase tracking-[0.14em] text-fg-2">
          {t("assistant.composer.agentsHeader", { query: query || "…" })}
        </div>
        <div className="hidden items-center gap-2 text-eyebrow text-fg-2 sm:flex">
          <span><kbd className="kbd">↑↓</kbd> {t("assistant.composer.navigate")}</span>
          <span><kbd className="kbd">Tab</kbd> {t("assistant.composer.complete")}</span>
          <span><kbd className="kbd">Esc</kbd> {t("assistant.composer.close")}</span>
        </div>
      </div>
      <ul id={id} role="listbox" aria-label={t("assistant.composer.agentsAvailable")} className="max-h-[min(18rem,40dvh)] overflow-y-auto py-1">
        {matches.map((a, i) => {
          const active = i === activeIndex;
          return (
            <li key={a.key} role="none">
              <button
                type="button"
                id={`${id}-${a.key}`}
                tabIndex={-1}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => onPick(a)}
                role="option"
                aria-selected={active}
                className={cx(
                  "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors motion-reduce:transition-none",
                  active ? "bg-accent/10" : "hover:bg-(--glass-fill)",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-small font-bold text-fg">
                    @{a.key}
                    <span className="font-mono text-eyebrow font-semibold uppercase tracking-[0.12em] text-fg-2">{a.label}</span>
                  </span>
                  <span className="block truncate text-caption leading-tight text-fg-2">{a.hint}</span>
                </span>
                {active && (
                  <span className="shrink-0 font-mono text-eyebrow font-semibold uppercase tracking-[0.12em] text-accent">
                    Tab ↵
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* The message as it will read, @agents drawn as pills: shown once one is typed. */
export function MentionEcho({ text }) {
  const { t } = useTranslation();
  return (
    <div className="glass-sheet mb-2 rounded-xl px-3 py-1.5 text-small leading-snug text-fg wrap-break-word">
      <span className="mr-2 font-mono text-eyebrow font-semibold uppercase tracking-[0.14em] text-accent">
        {t("assistant.composer.preview")}
      </span>
      <MentionedText text={text} />
    </div>
  );
}

/* While the learner's voice is recorded: on a phone it stands in the field's place. */
export function RecordingLine() {
  const { t } = useTranslation();
  return (
    <p role="status" className="flex items-center gap-1.5 pb-1 text-small font-semibold text-err">
      <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-err motion-reduce:animate-none" />
      {t("assistant.composer.recordingHint")}
    </p>
  );
}
