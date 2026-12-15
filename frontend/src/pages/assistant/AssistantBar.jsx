import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GLASS_FOCUS, cx } from "../../components/ui";
import { CHAT_PAGE } from "../../components/patterns/chat";
import { TUTOR } from "./content";
import { ChevronGlyph, FlagGlyph, MenuGlyph, NoteGlyph, SparkleGlyph, TutorGlyph } from "./icons";

/*
 * The Assistant's page bar, straight on the sky (moved from the session
 * header of Assistant.jsx): the conversations (the History drawer, which
 * also holds the recent chats on a phone), New, the mode or scene as the
 * page's title, then the tutor (Tuteur drawer), the memory notes in use (a
 * popover) and the corrections of this session (Erreurs drawer). Its text
 * uses on-sky tokens; its buttons are glass.
 */

const ROUND_LOOK =
  "glass-control min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-small font-semibold text-fg " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--sheet-fill) " +
  GLASS_FOCUS;
const ROUND = "inline-flex " + ROUND_LOOK;

export function AssistantBar({
  title,
  level,
  line,
  onOpenHistory,
  onNewChat,
  onOpenTutor,
  onOpenCorrections,
  correctionCount,
  memory,
}) {
  const { t } = useTranslation();
  return (
    // One row at every width: on a phone the title and its line truncate and
    // the tutor shows as a drawn figure, so the thread keeps its room.
    <div className={cx(CHAT_PAGE, "flex shrink-0 items-center gap-1 pt-2 pb-3 sm:gap-2")}>
      <button
        type="button"
        onClick={onOpenHistory}
        title={t("assistant.header.conversations")}
        aria-label={t("assistant.header.conversations")}
        className={ROUND}
      >
        <MenuGlyph className="h-[18px] w-[18px]" />
      </button>

      <button
        type="button"
        onClick={onNewChat}
        title={t("assistant.header.newConversation")}
        className={cx(ROUND_LOOK, "hidden px-3 sm:inline-flex")}
      >
        <SparkleGlyph className="h-3.5 w-3.5" /> {t("assistant.header.newShort")}
      </button>

      <div className="ml-1 min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate font-editorial text-h4 leading-tight text-fg sm:text-h3">{title}</h1>
          {level && (
            <span className="glass-control shrink-0 rounded-md px-2 py-0.5 font-mono text-eyebrow uppercase tracking-[0.14em] text-fg">
              {level}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-caption text-fg">
          {t("assistant.header.with")} <span className="font-semibold">{TUTOR.name}</span>
          {` · ${line}`}
        </p>
      </div>

      {/* The memory popover hangs from this group on a phone (from the
         notes button from sm up), so it stays on screen at 320 px. */}
      <div className="relative flex shrink-0 items-center gap-1 sm:gap-2">
        <button type="button" onClick={onOpenTutor} title={t("assistant.header.tutor")} className={cx(ROUND, "sm:px-3")}>
          <TutorGlyph className="h-4 w-4 sm:hidden" />
          <span className="sr-only sm:not-sr-only">{TUTOR.name}</span>
          <ChevronGlyph className="hidden h-3 w-3 sm:inline" />
        </button>

        {memory}

        <button
          type="button"
          onClick={onOpenCorrections}
          title={t("assistant.header.corrections")}
          aria-label={`${t("assistant.header.corrections")} ${correctionCount}`}
          className={cx(ROUND, "px-2.5 sm:px-3")}
        >
          <FlagGlyph className="h-3.5 w-3.5 text-err" />
          <span className="num">{correctionCount}</span>
        </button>
      </div>
    </div>
  );
}

/*
 * How many memory notes the tutor uses, and the notes themselves in a
 * popover. Opening it moves focus into it; Escape, a tap outside or Close
 * shuts it and gives focus back to the button.
 */
export function MemoryNotes({ count, open, notes, onOpen, onClose }) {
  const { t } = useTranslation();
  const panelRef = useRef(null);
  const buttonRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus();
    const button = buttonRef.current;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (button?.isConnected) button.focus();
    };
    // Focus moves once per opening; a new onClose each render changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (count < 1) return null;
  const label = t("assistant.memory.notesActive", { count });
  return (
    <div className="sm:relative">
      <button ref={buttonRef} type="button" onClick={onOpen} aria-label={label} title={label} className={cx(ROUND, "px-3")}>
        <NoteGlyph className="h-4 w-4" />
        <span className="hidden sm:inline">{label}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <div
            ref={panelRef}
            role="dialog"
            tabIndex={-1}
            aria-label={t("assistant.memory.popoverLabel")}
            data-memory-popover=""
            className="glass-sheet absolute top-full right-0 z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl p-3 focus:outline-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {notes.length === 0 ? (
                <p className="text-small text-fg-2">{t("assistant.memory.noNotes")}</p>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="text-small">
                    <p className="text-fg">{n.content}</p>
                    <p className="text-caption text-fg-2">{n.category}</p>
                  </div>
                ))
              )}
            </div>
            <div className="mt-3 flex items-center justify-end gap-3 border-t border-line pt-2">
              <button
                type="button"
                onClick={onClose}
                className={cx("min-h-11 rounded-full px-3 text-small text-fg-2 hover:text-fg", GLASS_FOCUS)}
              >
                {t("common.close")}
              </button>
              <Link
                to="/settings/memory"
                className={cx("inline-flex min-h-11 items-center rounded-full px-3 text-small text-accent underline-offset-2 hover:underline", GLASS_FOCUS)}
              >
                {t("assistant.memory.manage")}
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
