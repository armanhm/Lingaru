import { useTranslation } from "react-i18next";
import { StruckAnswer } from "../StruckAnswer";

/*
 * One correction inside a bubble: what was written, struck through, the fix
 * beside it, and a short why below. A page renders it only for a reply that
 * carries structured correction data ({ wrong, right, why }), never by
 * guessing from prose. It brings its own sheet-filled inset, so err and ok
 * keep their contrast on any bubble (the learner's accent tint included:
 * gated as the sheet over the bubble) and in a drawer. The struck line is
 * StruckAnswer, shared with the Exercise's feedback; "you wrote" and
 * "correction" are said to a screen reader before each part.
 */
export function Correction({ wrong, right, why }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-xl bg-(--sheet-fill) px-3 py-2 text-small leading-snug text-fg">
      <StruckAnswer
        wrong={wrong}
        right={right}
        wrongLabel={t("chat.correction.wrong")}
        rightLabel={t("chat.correction.right")}
      />
      {why && <p className="mt-0.5 text-fg-2">{why}</p>}
    </div>
  );
}

export default Correction;
