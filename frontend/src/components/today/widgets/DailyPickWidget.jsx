import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { saveWordToFlashcards } from "../../../api/progress";
import AudioPlayButton from "../../AudioPlayButton";
import { GLASS_FOCUS, cx } from "../../ui";

/*
 * Personalized Word or Trap of the day, frozen when the session was built
 * (`DailySession.daily_pick`). Shows its build-time reason on its own line
 * (never recomputed live), audio playback, 1-tap Save to flashcards for words
 * backed by a valid source, an expandable trap comparison (Escape restores
 * focus to the toggle button), and a fixed Ask the assistant link.
 */

const ACTION =
  "inline-flex min-h-9 cursor-pointer items-center rounded-sm border-0 bg-transparent p-0 text-left " +
  `text-caption font-medium text-accent-strong underline-offset-4 hover:underline ${GLASS_FOCUS}`;

const REASON_KEYS = new Set(["came_back", "due", "weak", "new_word", "new_trap", "at_your_level"]);

export function DailyPickWidget({ pick }) {
  const { t } = useTranslation();
  const titleId = useId();
  const tipId = useId();
  const toggleRef = useRef(null);

  const [savedState, setSavedState] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);

  if (!pick?.headword) return null;

  const isTrap = pick.kind === "trap";
  const reasonKey = pick.reason && REASON_KEYS.has(pick.reason) ? pick.reason : null;
  const saved = savedState ?? Boolean(pick.saved_to_srs);
  const canSave = !isTrap && Boolean(pick.source && pick.source_id);
  // Trap.pairs as the trap file has them: { wrong, right, lang }, lang "fr" or "en".
  const pairs = Array.isArray(pick.pairs)
    ? pick.pairs.filter((pair) => pair && typeof pair === "object" && pair.wrong && pair.right)
    : [];
  const hasTip = isTrap && Boolean(pick.explanation || pairs.length > 0);
  const askUrl = `/assistant?prompt=${encodeURIComponent(
    t("today.dailyPick.askPrompt", { point: pick.headword }),
  )}`;

  const handleSave = async () => {
    if (saved || saving || !canSave) return;
    setSaving(true);
    setSaveError(false);
    try {
      await saveWordToFlashcards({
        word: pick.headword,
        meaning: pick.meaning || pick.headword,
        example: pick.example || "",
        source: pick.source,
        sourceId: pick.source_id,
      });
      setSavedState(true);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape" && tipOpen) {
      e.stopPropagation();
      setTipOpen(false);
      toggleRef.current?.focus();
    }
  };

  return (
    <section
      aria-labelledby={titleId}
      data-widget="word_of_day"
      onKeyDown={onKeyDown}
      className="glass flex min-w-0 flex-col justify-between rounded-panel p-4"
    >
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
            {t(isTrap ? "today.dailyPick.trapTitle" : "today.dailyPick.wordTitle")}
          </h2>
          {isTrap && (
            <span className="shrink-0 rounded-full bg-warn-bg px-2 py-0.5 text-caption font-medium text-warn">
              {t("today.dailyPick.falseFriend")}
            </span>
          )}
        </div>

        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2">
          <p lang="fr" className="m-0 min-w-0 break-words text-h3 font-semibold text-fg">
            {pick.headword}
          </p>
          <AudioPlayButton text={pick.headword} lang="fr" />
        </div>

        {/* The normal text face: a monospace face lacks the IPA glyphs and
            misplaces combining marks ("ɑ̃"). */}
        {pick.pronunciation && (
          <p className="m-0 mt-0.5 text-caption text-fg-2">
            {pick.pronunciation.startsWith("/") ? pick.pronunciation : `/${pick.pronunciation}/`}
          </p>
        )}

        {pick.meaning && (
          <p className="m-0 mt-0.5 break-words text-small text-fg-2">{pick.meaning}</p>
        )}

        {reasonKey && (
          <p className="m-0 mt-1 text-caption text-fg-3">
            {t(`today.dailyPick.reason.${reasonKey}`)}
          </p>
        )}

        {hasTip && tipOpen && (
          <div id={tipId} className="mt-2 rounded-xl border border-line-soft bg-(--sheet-fill) p-2.5 text-caption text-fg-2">
            {pick.explanation && <p className="m-0 leading-relaxed">{pick.explanation}</p>}
            {pairs.length > 0 && (
              <ul role="list" className={cx("m-0 list-none space-y-1 p-0", pick.explanation && "mt-1.5")}>
                {pairs.map((pair, idx) => {
                  const lang = pair.lang === "en" ? "en" : "fr";
                  return (
                    <li key={idx} className="flex flex-wrap items-baseline gap-x-2">
                      <span className="sr-only">{t("today.dailyPick.pairWrong")}</span>
                      <s lang={lang} className="text-fg-3">{pair.wrong}</s>
                      <span className="sr-only">{t("today.dailyPick.pairRight")}</span>
                      <span lang={lang} className="font-medium text-fg">{pair.right}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 border-t border-line-soft pt-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          {canSave && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saved || saving}
              className={cx(
                ACTION,
                saved && "cursor-default text-ok no-underline hover:no-underline",
                saving && "opacity-60",
              )}
            >
              {t(saved ? "today.dailyPick.saved" : "today.dailyPick.save")}
            </button>
          )}
          {hasTip && (
            <button
              ref={toggleRef}
              type="button"
              aria-expanded={tipOpen}
              aria-controls={tipId}
              onClick={() => setTipOpen((v) => !v)}
              className={ACTION}
            >
              {t(tipOpen ? "today.dailyPick.hideTip" : "today.dailyPick.compare")}
            </button>
          )}
          <Link to={askUrl} className={ACTION}>
            {t("today.dailyPick.ask")}
          </Link>
        </div>
        {/* Always mounted and in the accessibility tree, so an error is
            announced when it arrives; empty, it takes no space. */}
        <p role="status" className="m-0 text-caption text-err">
          {saveError ? t("today.dailyPick.saveError") : ""}
        </p>
      </div>
    </section>
  );
}

export default DailyPickWidget;
