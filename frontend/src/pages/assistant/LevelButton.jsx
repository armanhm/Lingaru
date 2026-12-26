import { useRef } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import { Button, GLASS_FOCUS, cx } from "../../components/ui";
import { ignoreToastInteraction } from "../../components/ui/overlay";
import { BAR_BUTTON, TUTOR } from "./content";
import { LEVELS } from "./useChatLevel";

// Off at the last level, but still there to keep the focus and to be read.
const STEP = "w-full aria-disabled:pointer-events-auto! aria-disabled:cursor-not-allowed";

/*
 * The level the tutor speaks at (`shown`, from useChatLevel.js), and a small
 * panel to make this chat simpler or harder: the same modal popover as the
 * notes' (MemoryNotes, AssistantBar.jsx), hanging from the bar's group on a
 * phone or a small tablet and from its button from md up (before that the bar
 * has no room for the whole label, nor the panel beside it). It stays open after a press, and its
 * heading, a status, reads the new level out.
 */
export function LevelButton({ shown, chosen, simpler, harder, automatic }) {
  const { t } = useTranslation();
  const panelRef = useRef(null);

  if (!shown) return null;
  const atMin = shown === LEVELS[0];
  const atMax = shown === LEVELS.at(-1);
  return (
    <div className="md:relative">
      <RadixDialog.Root>
        <RadixDialog.Trigger
          aria-label={t("assistant.level.change", { level: shown })}
          title={t("assistant.level.change", { level: shown })}
          className={cx("inline-flex", BAR_BUTTON, "md:px-3")}
        >
          <span className="num md:hidden">{shown}</span>
          <span className="hidden md:inline">{t("assistant.level.label", { level: shown })}</span>
        </RadixDialog.Trigger>
        <RadixDialog.Overlay data-level-beside="" className="fixed inset-0 z-50" />
        <RadixDialog.Content
          ref={panelRef}
          aria-modal="true"
          data-level-popover=""
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            e.currentTarget.focus({ preventScroll: true });
          }}
          onInteractOutside={ignoreToastInteraction}
          className="glass-sheet absolute top-full right-0 z-50 mt-2 max-h-[calc(100dvh-8.5rem)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl p-4 focus:outline-hidden"
        >
          <div role="status">
            <RadixDialog.Title className="text-body font-semibold text-fg">
              {t("assistant.level.title", { name: TUTOR.name, level: shown })}
            </RadixDialog.Title>
            <RadixDialog.Description className="mt-0.5 text-small text-fg-2">
              {chosen ? t("assistant.level.chosen") : t("assistant.level.automatic")}
            </RadixDialog.Description>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" className={STEP} aria-disabled={atMin || undefined} onClick={simpler}>
              {t("assistant.level.simpler")}
            </Button>
            <Button variant="secondary" className={STEP} aria-disabled={atMax || undefined} onClick={harder}>
              {t("assistant.level.harder")}
            </Button>
          </div>
          {chosen && (
            <button
              type="button"
              onClick={() => {
                // It goes with the choice: the focus stays in the panel.
                panelRef.current?.focus({ preventScroll: true });
                automatic();
              }}
              className={cx("mt-1 -ml-3 inline-flex min-h-11 items-center rounded-full px-3 text-small text-accent underline-offset-2 hover:underline", GLASS_FOCUS)}
            >
              {t("assistant.level.back")}
            </button>
          )}
          <p className="mt-2 text-caption text-fg-2">{t("assistant.level.note")}</p>
        </RadixDialog.Content>
      </RadixDialog.Root>
    </div>
  );
}
