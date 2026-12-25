import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GLASS_FOCUS, cx } from "../ui";

/*
 * "Practising today": the points today's session works on, as interactive
 * chips with their French labels, and how many old mistakes came back in it.
 * Clicking a chip opens a compact inline detail card inside the panel showing
 * why the point is in today's session, its mastery percentage when practised,
 * and quick links to study or ask about it. Escape closes the card and gives
 * focus back to the chip that opened it. A card whose target leaves the
 * session closes. `onOpenChange(open)` tells the rail when a card opens or
 * closes. The card carries `data-rail-extra`, so the
 * rail leaves it out when it measures whether it fits. A panel with neither
 * hides itself.
 */

const ACTION_LINK =
  "inline-flex min-h-9 items-center rounded-sm text-small font-medium text-accent-strong underline-offset-4 " +
  `hover:underline ${GLASS_FOCUS}`;

const REASON_KEYS = new Set(["came_back", "due", "weak", "new_word", "new_trap", "new"]);

export function FocusPanel({ targets, returningMistakes = 0, onOpenChange }) {
  const { t } = useTranslation();
  const titleId = useId();
  const detailId = useId();
  const [activeKey, setActiveKey] = useState(null);
  const chips = useRef(new Map());

  const points = (targets || []).filter((point) => point?.label_fr);
  const back = returningMistakes > 0;
  const active = activeKey ? points.find((p) => p.key === activeKey) ?? null : null;
  // A card whose target is gone closes, so it never reopens by itself.
  if (activeKey !== null && !active) setActiveKey(null);
  const open = active !== null;

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  if (points.length === 0 && !back) return null;

  const showGloss =
    active?.label_en && active.label_en.trim().toLowerCase() !== active.label_fr.trim().toLowerCase();
  const reasonKey = active?.reason && REASON_KEYS.has(active.reason) ? active.reason : null;
  const percent = typeof active?.strength === "number" ? Math.round(active.strength * 100) : null;

  const onKeyDown = (e) => {
    if (e.key === "Escape" && active) {
      e.stopPropagation();
      const chip = chips.current.get(active.key);
      setActiveKey(null);
      chip?.focus();
    }
  };

  return (
    <section aria-labelledby={titleId} onKeyDown={onKeyDown} className="glass min-w-0 rounded-panel p-4">
      <h2 id={titleId} className="m-0 mb-2 text-small font-semibold text-fg-2">
        {t("today.focus.title")}
      </h2>
      {points.length > 0 && (
        <ul role="list" aria-labelledby={titleId} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {points.map((point) => {
            const selected = active?.key === point.key;
            return (
              <li key={point.key} lang="fr" className="min-w-0">
                <button
                  ref={(el) => {
                    if (el) chips.current.set(point.key, el);
                    else chips.current.delete(point.key);
                  }}
                  type="button"
                  aria-expanded={selected}
                  aria-controls={selected ? detailId : undefined}
                  onClick={() => setActiveKey(selected ? null : point.key)}
                  className={cx(
                    "max-w-full cursor-pointer break-words rounded-full border px-2.5 py-0.5 text-left text-small",
                    "transition-colors duration-150 ease-out motion-reduce:transition-none",
                    GLASS_FOCUS,
                    selected
                      ? "border-accent bg-(--sheet-fill) font-medium text-fg"
                      : "border-(--glass-edge) bg-(--glass-fill) text-fg hover:bg-(--control-hover)",
                  )}
                >
                  <span lang="fr">{point.label_fr}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {active && (
        <div
          id={detailId}
          data-rail-extra=""
          className="mt-2.5 rounded-xl border border-line-soft bg-(--sheet-fill) p-3 text-small"
        >
          {showGloss && <p className="m-0 font-medium text-fg">{active.label_en}</p>}
          {(reasonKey || percent !== null) && (
            <div className={cx("flex flex-col text-fg-2", showGloss && "mt-0.5")}>
              {reasonKey && <p className="m-0">{t(`today.focus.reason.${reasonKey}`)}</p>}
              {percent !== null && <p className="m-0 tabular-nums">{t("today.focus.strength", { percent })}</p>}
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
            {active.grammar_slug && (
              <Link to={`/grammar/topics/${active.grammar_slug}`} className={ACTION_LINK}>
                {t("today.focus.actions.grammar")}
              </Link>
            )}
            {active.kind === "word" && (
              <Link to={`/dictionary?word=${encodeURIComponent(active.label_fr)}`} className={ACTION_LINK}>
                {t("today.focus.actions.dictionary")}
              </Link>
            )}
            <Link
              to={`/assistant?prompt=${encodeURIComponent(t("today.focus.assistantPrompt", { point: active.label_fr }))}`}
              state={{ sendPrompt: true }}
              className={ACTION_LINK}
            >
              {t("today.focus.actions.assistant")}
            </Link>
          </div>
        </div>
      )}
      {back && (
        <p className="m-0 mt-2 text-small text-fg-2">{t("today.focus.back", { count: returningMistakes })}</p>
      )}
    </section>
  );
}

export default FocusPanel;
