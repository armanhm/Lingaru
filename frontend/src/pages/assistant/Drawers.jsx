import { useMemo, useState } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { GLASS_FOCUS, cx } from "../../components/ui";
import { CLOSE_BUTTON } from "../../components/ui/Dialog";
import { OVERLAY, PANEL, ignoreToastInteraction, useFocusRestore } from "../../components/ui/overlay";
import { Correction } from "../../components/patterns/chat";
import { MODE_OPTIONS, ROLEPLAY_SCENARIOS_EN, ROLEPLAY_SCENARIOS_FR, TUTOR } from "./content";
import { CloseGlyph, SearchGlyph, SparkleGlyph } from "./icons";

/*
 * The Assistant's three drawers, opened from its page bar: History (left:
 * new chat, search, modes, scenarios, the conversations), Tuteur (right: the
 * tutor's persona, the mode and the scene) and Erreurs (right: the
 * corrections of this session). Moved from Assistant.jsx onto the sky's
 * reading sheet; what each one does is unchanged.
 *
 * Each is a modal dialog built as the app's ui/Drawer is (Radix Dialog, the
 * same overlay, panel and focus handling): focus moves in on open and stays
 * in while it is open (Tab and Shift+Tab wrap), Escape or a tap outside
 * closes it, and focus goes back to the button that opened it. ui/Drawer
 * itself has no left side and a fixed padding and width, which these
 * narrower panels with their own sections cannot override.
 *
 * ChatDrawer, the frame the three share, is exported for an agent's run
 * (its Sessions drawer): `side` "left" or "right", `title` names the dialog.
 */

const EYEBROW = "text-eyebrow font-semibold uppercase tracking-[0.14em] text-fg-2";
const CHOICE =
  "rounded-xl border text-left transition-colors duration-150 ease-out motion-reduce:transition-none " + GLASS_FOCUS;
const choiceState = (active) => (active ? "border-accent bg-accent/10" : "border-line hover:border-line-strong");

export function ChatDrawer({ open, onClose, side = "left", title, children }) {
  const { t } = useTranslation();
  const focus = useFocusRestore();
  const left = side === "left";

  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={cx(OVERLAY, "animate-fade-in motion-reduce:animate-none")} />
        <RadixDialog.Content
          {...focus}
          onInteractOutside={ignoreToastInteraction}
          aria-describedby={undefined}
          className={cx(
            PANEL,
            "top-0 bottom-0 w-[340px] max-w-[90vw] motion-reduce:animate-none",
            left
              ? "left-0 rounded-r-panel border-l-0 animate-slide-in-left"
              : "right-0 rounded-l-panel border-r-0 animate-slide-in-right",
          )}
        >
          <div className="flex min-h-17 items-center border-b border-line pr-16 pl-4">
            <RadixDialog.Title className="text-h4 font-semibold text-fg">{title}</RadixDialog.Title>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          <RadixDialog.Close className={CLOSE_BUTTON} aria-label={t("assistant.drawer.close")}>
            <CloseGlyph className="h-4 w-4" />
          </RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/* History (left): new chat, search, modes, scenarios and the conversations. */
export function HistoryDrawer({
  open, onClose, mode, onModeChange, scenario, onScenarioChange,
  conversations, activeId, onPickConversation, onNewChat,
}) {
  const [search, setSearch] = useState("");
  const { t } = useTranslation();
  const { user } = useAuth();
  const isEn = user?.target_language === "en";
  const scenarios = isEn ? ROLEPLAY_SCENARIOS_EN : ROLEPLAY_SCENARIOS_FR;

  const filtered = useMemo(() => {
    if (!search.trim()) return conversations;
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => (c.title || "").toLowerCase().includes(q));
  }, [conversations, search]);

  return (
    <ChatDrawer open={open} onClose={onClose} side="left" title={t("assistant.drawer.conversationsTitle")}>
      <div className="space-y-3 border-b border-line p-3">
        <button
          type="button"
          onClick={() => { onNewChat(); onClose(); }}
          className={cx(
            "flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-accent px-3 text-small font-semibold text-on-accent",
            GLASS_FOCUS,
          )}
        >
          <SparkleGlyph className="h-3.5 w-3.5" /> {t("assistant.drawer.newConversation")}
        </button>
        <div className="relative">
          <SearchGlyph className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-fg-2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("assistant.drawer.search")}
            aria-label={t("assistant.drawer.search")}
            className="min-h-11 w-full rounded-full border border-line-strong bg-transparent py-2 pr-3 pl-8 text-small text-fg placeholder:text-fg-3 focus:border-accent focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
      </div>

      <p className={cx("px-4 pt-4 pb-2", EYEBROW)}>{t("assistant.drawer.modeLabel")}</p>
      <div className="mb-3 grid grid-cols-2 gap-1.5 px-3">
        {MODE_OPTIONS.map((m) => {
          const active = m.value === mode;
          return (
            <button
              type="button"
              key={m.value}
              onClick={() => onModeChange(m.value)}
              aria-pressed={active}
              className={cx("min-h-11 px-2.5 py-2", CHOICE, choiceState(active))}
              title={t(m.descriptionKey)}
            >
              <span className="block truncate text-small font-semibold text-fg">{t(m.labelKey)}</span>
            </button>
          );
        })}
      </div>

      {mode === "roleplay" && (
        <>
          <p className={cx("px-4 pt-3 pb-2", EYEBROW)}>{t("assistant.drawer.scenariosLabel")}</p>
          <div className="mb-3 grid grid-cols-2 gap-1.5 px-3">
            {scenarios.map((s) => {
              const active = s.value === scenario;
              return (
                <button
                  type="button"
                  key={s.value}
                  onClick={() => onScenarioChange(s.value)}
                  aria-pressed={active}
                  className={cx("px-2.5 py-2", CHOICE, choiceState(active))}
                >
                  <span className="block truncate text-small font-semibold text-fg">{s.label}</span>
                  <span className="num block text-caption text-fg-2">{s.level} · {t("today.plan.minutes", { count: s.minutes })}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      <p className={cx("px-4 pt-4 pb-2", EYEBROW)}>{t("assistant.drawer.historyLabel")}</p>
      <ul className="space-y-0.5 px-2 pb-3">
        {filtered.length === 0 && (
          <li className="px-3 py-4 text-center text-small text-fg-2">{t("assistant.drawer.noConversations")}</li>
        )}
        {filtered.map((c) => {
          const active = c.id === activeId;
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => { onPickConversation(c.id); onClose(); }}
                aria-current={active ? "true" : undefined}
                className={cx(
                  "flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left transition-colors duration-150 motion-reduce:transition-none",
                  active ? "bg-accent/10 ring-1 ring-accent" : "hover:bg-(--glass-fill)",
                  GLASS_FOCUS,
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-semibold text-fg">{c.title || t("assistant.drawer.untitled")}</span>
                  <span className="block truncate text-caption text-fg-2">
                    {t("assistant.drawer.messagesCount", { count: c.message_count ?? 0 })}
                  </span>
                </span>
                {active && <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
              </button>
            </li>
          );
        })}
      </ul>
    </ChatDrawer>
  );
}

/* Tuteur (right): the tutor's persona, the mode and the active scene. */
export function TuteurDrawer({ open, onClose, mode, onModeChange, scenario, onScenarioChange }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isEn = user?.target_language === "en";
  // A learner of English has an English tutor: the `_en` copy.
  const variant = { context: isEn ? "en" : undefined };
  const scenarios = isEn ? ROLEPLAY_SCENARIOS_EN : ROLEPLAY_SCENARIOS_FR;
  const scenariosByValue = useMemo(
    () => Object.fromEntries(scenarios.map((s) => [s.value, s])),
    [scenarios]
  );
  const sc = scenariosByValue[scenario] || scenarios[0];
  return (
    <ChatDrawer open={open} onClose={onClose} side="right" title={t("assistant.drawer.tuteurTitle")}>
      <div className="space-y-5 p-5">
        <div>
          <p className="text-h4 font-semibold text-fg">{TUTOR.name}</p>
          <p className="text-caption text-fg-2">{t("assistant.tutor.line", variant)}</p>
        </div>
        <p className="text-small leading-snug text-fg-2 italic">"{t("assistant.tutor.about", variant)}"</p>

        <div>
          <p className={cx("mb-2", EYEBROW)}>{t("assistant.drawer.modeLabel")}</p>
          <div className="grid grid-cols-2 gap-2">
            {MODE_OPTIONS.map((m) => {
              const active = m.value === mode;
              return (
                <button
                  type="button"
                  key={m.value}
                  onClick={() => onModeChange(m.value)}
                  aria-pressed={active}
                  className={cx("min-w-0 p-2.5", CHOICE, choiceState(active))}
                >
                  <span className="block truncate text-small font-semibold text-fg">{t(m.labelKey)}</span>
                  <span className="block truncate text-caption text-fg-2">{t(m.descriptionKey)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {mode === "roleplay" && (
          <div className="border-t border-line pt-4">
            <p className="mb-2 text-eyebrow font-semibold uppercase tracking-[0.14em] text-accent">
              {t("assistant.drawer.activeScenario")}
            </p>
            <div className="mb-3">
              <p className="text-body font-semibold text-fg">{sc.label}</p>
              <p className="text-caption text-fg-2">{sc.blurb || sc.sub} · {sc.level} · {t("today.plan.minutes", { count: sc.minutes })}</p>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {scenarios.map((s) => {
                const active = s.value === scenario;
                return (
                  <button
                    type="button"
                    key={s.value}
                    onClick={() => onScenarioChange(s.value)}
                    aria-pressed={active}
                    className={cx("min-h-11 truncate px-2.5 py-1.5 text-small font-semibold text-fg", CHOICE, choiceState(active))}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ChatDrawer>
  );
}

/* Erreurs (right): every correction of this session, as Correction pieces. */
export function ErreursDrawer({ open, onClose, mistakes }) {
  const { t } = useTranslation();
  return (
    <ChatDrawer open={open} onClose={onClose} side="right" title={t("assistant.drawer.erreursTitle")}>
      <div className="p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <p className={EYEBROW}>{t("assistant.drawer.erreursCount")}</p>
          <span className="num text-h3 font-semibold text-err">{mistakes.length}</span>
        </div>
        {mistakes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong px-4 py-8 text-center">
            <p className="text-small text-fg-2">{t("assistant.drawer.noMistakes")}</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {mistakes.map((iss, i) => (
              <li key={i} className="border-l-2 border-err pl-3">
                <Correction wrong={iss.from} right={iss.to} why={iss.note} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </ChatDrawer>
  );
}
