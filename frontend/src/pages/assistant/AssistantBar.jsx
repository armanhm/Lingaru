import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../../components/ui";
import { CHAT_FOCUS, CHAT_PAGE } from "../../components/patterns/chat";
import { TUTOR } from "./content";
import { ChevronGlyph, FlagGlyph, MenuGlyph, NoteGlyph, SparkleGlyph } from "./icons";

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
  CHAT_FOCUS;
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
    // On a phone the tutor, the notes and the corrections wrap to a second
    // row, so the title keeps its room.
    <div className={cx(CHAT_PAGE, "flex shrink-0 flex-wrap items-center gap-x-2 gap-y-2 pt-2 pb-3 sm:flex-nowrap")}>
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
          <h1 className="truncate font-editorial text-h3 leading-tight text-fg">{title}</h1>
          {level && (
            <span className="glass-control shrink-0 rounded-md px-2 py-0.5 font-mono text-eyebrow uppercase tracking-[0.14em] text-fg">
              {level}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-caption text-fg">
          {t("assistant.header.with")} <span className="font-semibold">{TUTOR.name}</span>
          <span className="hidden sm:inline">{` · ${line}`}</span>
        </p>
      </div>

      <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto sm:gap-2">
        <button type="button" onClick={onOpenTutor} title={t("assistant.header.tutor")} className={cx(ROUND, "px-3")}>
          {TUTOR.name}
          <ChevronGlyph className="h-3 w-3" />
        </button>

        {memory}

        <button
          type="button"
          onClick={onOpenCorrections}
          title={t("assistant.header.corrections")}
          aria-label={`${t("assistant.header.corrections")} ${correctionCount}`}
          className={cx(ROUND, "px-3")}
        >
          <FlagGlyph className="h-3.5 w-3.5 text-err" />
          <span className="num">{correctionCount}</span>
        </button>
      </div>
    </div>
  );
}

/* How many memory notes the tutor uses, and the notes themselves in a popover. */
export function MemoryNotes({ count, open, notes, onOpen, onClose }) {
  const { t } = useTranslation();
  if (count < 1) return null;
  const label = t("assistant.memory.notesActive", { count });
  return (
    <div className="relative">
      <button type="button" onClick={onOpen} aria-label={label} title={label} className={cx(ROUND, "px-3")}>
        <NoteGlyph className="h-4 w-4" />
        <span className="hidden sm:inline">{label}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <div
            role="dialog"
            aria-label={t("assistant.memory.popoverLabel")}
            className="glass-sheet absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl p-3"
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
                className={cx("min-h-11 rounded-full px-3 text-small text-fg-2 hover:text-fg", CHAT_FOCUS)}
              >
                {t("common.close")}
              </button>
              <Link
                to="/settings"
                className={cx("inline-flex min-h-11 items-center rounded-full px-3 text-small text-accent underline-offset-2 hover:underline", CHAT_FOCUS)}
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
