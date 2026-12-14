import { useId } from "react";
import { useTranslation } from "react-i18next";

/*
 * "Practising today": the points today's session works on, as chips with
 * their French labels, and how many old mistakes came back in it. A panel
 * with neither hides itself.
 */
export function FocusPanel({ targets, returningMistakes = 0 }) {
  const { t } = useTranslation();
  const titleId = useId();
  const points = (targets || []).filter((point) => point?.label_fr);
  const back = returningMistakes > 0;
  if (points.length === 0 && !back) return null;

  return (
    <section aria-labelledby={titleId} className="glass min-w-0 rounded-panel p-4">
      <h2 id={titleId} className="m-0 mb-2 text-small font-semibold text-fg-2">
        {t("today.focus.title")}
      </h2>
      {points.length > 0 && (
        <ul role="list" aria-labelledby={titleId} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {points.map((point) => (
            <li
              key={point.key}
              lang="fr"
              className="min-w-0 break-words rounded-full border border-(--glass-edge) bg-(--glass-fill) px-2.5 py-0.5 text-small text-fg"
            >
              {point.label_fr}
            </li>
          ))}
        </ul>
      )}
      {back && (
        <p className="m-0 mt-2 text-small text-fg-2">{t("today.focus.back", { count: returningMistakes })}</p>
      )}
    </section>
  );
}

export default FocusPanel;
