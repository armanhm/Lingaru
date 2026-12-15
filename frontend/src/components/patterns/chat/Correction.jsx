import { useTranslation } from "react-i18next";

/*
 * One correction inside a bubble: what was written, struck through, the fix
 * beside it, and a short why below. A page renders it only for a reply that
 * carries structured correction data ({ wrong, right, why }), never by
 * guessing from prose. It brings its own sheet-filled inset, so err and ok
 * keep their contrast on any bubble (the learner's accent tint included:
 * gated as the sheet over the bubble) and in a drawer. The words "you wrote" and "correction" are there
 * for a screen reader, which does not hear the strike or the colour.
 */
export function Correction({ wrong, right, why }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-xl bg-(--sheet-fill) px-3 py-2 text-small leading-snug text-fg">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <del className="font-medium text-err line-through decoration-2">
          <span className="sr-only">{t("chat.correction.wrong")} </span>
          {wrong}
        </del>
        <ins className="font-semibold text-ok no-underline">
          <span className="sr-only">{t("chat.correction.right")} </span>
          {right}
        </ins>
      </p>
      {why && <p className="mt-0.5 text-fg-2">{why}</p>}
    </div>
  );
}

export default Correction;
