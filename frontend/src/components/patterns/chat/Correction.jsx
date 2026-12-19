import { useTranslation } from "react-i18next";
import { GLASS_FOCUS, cx } from "../../ui";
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
 *
 * Optional: `onDismiss` shows "Not a mistake" under the why (the learner
 * takes the correction back); `dismissing` marks it aria-disabled while that
 * runs (it keeps the focus and ignores a press, where a disabled button would
 * drop the focus to the page).
 * Without them it renders as it always did. The button sits on the inset,
 * so its fg-2 has the sheet's contrast.
 */
export function Correction({ wrong, right, why, onDismiss, dismissing = false }) {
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
      {onDismiss && (
        <button
          type="button"
          onClick={() => {
            if (!dismissing) onDismiss();
          }}
          aria-disabled={dismissing || undefined}
          className={cx(
            "mt-1 inline-flex min-h-6 items-center rounded-sm text-caption text-fg-2 underline underline-offset-2",
            "hover:text-fg aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
            GLASS_FOCUS,
          )}
        >
          {t("chat.correction.notAMistake")}
        </button>
      )}
    </div>
  );
}

export default Correction;
