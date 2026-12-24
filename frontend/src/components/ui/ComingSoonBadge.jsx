import { useTranslation } from "react-i18next";

/**
 * Wraps a feature card / page in a "coming soon" treatment.
 *
 * Usage:
 *   <ComingSoonBadge available={isAvailable("exam_prep", user.target_language)}>
 *     <ExamPrepCard />
 *   </ComingSoonBadge>
 *
 * When `available` is true, renders children unchanged. When false,
 * renders children at 60% opacity, inert (no pointer, keyboard or screen
 * reader access), plus
 * a small paper pill in the top-right corner. The wrapper fills the height
 * it is given, so a card in a grid of equal cards keeps the row's height.
 */
export function ComingSoonBadge({ children, available }) {
  const { t } = useTranslation();
  if (available) return children;
  return (
    <div className="relative h-full">
      <div inert className="h-full opacity-60 pointer-events-none">
        {children}
      </div>
      <span
        aria-label={t("common.comingSoon")}
        className="absolute right-2 top-2 rounded-full border border-line-strong bg-card px-2 py-0.5 text-[11px] font-medium text-fg-2"
      >
        {t("common.comingSoon")}
      </span>
    </div>
  );
}
