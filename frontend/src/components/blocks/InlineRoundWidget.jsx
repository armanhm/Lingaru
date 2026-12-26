import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

/**
 * Shared shell for all inline practice widgets in the agentic chat.
 *
 * Each round happens entirely in this card: load → answer → result →
 * (optionally) next round → ... With Option A semantics: the next round
 * mutates this card in place rather than stacking new ones below.
 *
 * Children render the body of the current state. The shell handles:
 *  - the consistent header (title + score chip if scored)
 *  - the consistent footer ("Another one" + "Open the full session →")
 *  - the loading + empty-state skeletons
 *
 * Score is optional. Pass score={{correct, total}} only on result-phase.
 */
export default function InlineRoundWidget({
  title,
  loading = false,
  empty = false,
  emptyMessage,
  emptyHint,                     // optional second-line nudge (e.g. "Try Topics")
  emptyCtaTo,                    // optional deep-link for the empty state CTA
  emptyCtaLabel,
  score = null,                  // { correct, total } when showing a result
  fullSessionTo,                 // deep-link route (e.g. "/mini-games/word-scramble")
  fullSessionLabel,
  onAgain,                       // () => void, shows "Another one" button when provided
  againLabel,
  children,
}) {
  const { t } = useTranslation();
  return (
    <div className="card relative overflow-hidden border-2 border-surface-100 dark:border-surface-700/60">
      {/* Mode-tinted accent bar so the card visually belongs to the active persona */}
      <div className="absolute inset-x-0 top-0 h-1 mode-grad-band" />

      {/* Header */}
      <div className="px-4 pt-4 pb-3 flex items-center gap-3 border-b border-surface-100 dark:border-surface-700/50">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] uppercase tracking-[0.16em] font-bold text-surface-500 dark:text-surface-400">
            {title}
          </p>
        </div>
        {score && (
          <span className="text-[12px] font-mono font-bold mode-accent-text shrink-0">
            {score.correct}/{score.total}
          </span>
        )}
      </div>

      {/* Body */}
      <div className="px-4 py-4">
        {loading ? (
          <div className="flex items-center gap-2 text-[13px] text-surface-500 dark:text-surface-400">
            <span className="w-2 h-2 rounded-full mode-grad-bg animate-pulse" />
            {t("common.loading")}
          </div>
        ) : empty ? (
          <div className="py-3 flex flex-col items-center text-center gap-2">
            <p className="text-[13px] text-surface-700 dark:text-surface-200 font-medium">
              {emptyMessage || t("chat.rounds.nothing")}
            </p>
            {emptyHint && (
              <p className="text-[12px] text-surface-500 dark:text-surface-400 max-w-xs">
                {emptyHint}
              </p>
            )}
            {emptyCtaTo && emptyCtaLabel && (
              <Link
                to={emptyCtaTo}
                className="mt-1 inline-flex items-center gap-1 text-[12px] font-bold mode-accent-text hover:underline focus-ring rounded-sm px-2 py-1"
              >
                {emptyCtaLabel}
              </Link>
            )}
          </div>
        ) : (
          children
        )}
      </div>

      {/* Footer (only when not loading/empty) */}
      {!loading && !empty && (onAgain || fullSessionTo) && (
        <div className="px-4 py-3 border-t border-surface-100 dark:border-surface-700/50 flex items-center justify-between gap-3 flex-wrap bg-surface-50/60 dark:bg-surface-900/40">
          {onAgain ? (
            <button
              type="button"
              onClick={onAgain}
              className="px-3 py-1.5 rounded-lg text-[12px] font-bold mode-grad-bg text-white shadow-xs hover:shadow-md active:scale-95 transition-all focus-ring"
            >
              {againLabel || t("chat.rounds.again")}
            </button>
          ) : <span />}
          {fullSessionTo && (
            <Link
              to={fullSessionTo}
              className="text-[12px] font-bold mode-accent-text hover:underline focus-ring rounded-sm px-1"
            >
              {fullSessionLabel || t("chat.rounds.fullSession")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
