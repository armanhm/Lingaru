import { useTranslation } from "react-i18next";
import { CheckIcon } from "../../icons";

/*
 * A sent writing or speaking answer (mockup A): the learner's text as written,
 * read only (after `givenLabel`, "What we heard:" for speaking), then
 * "Marking your answer..." until the mark is in, or the "Marking pending" line
 * once the page has stopped checking (`stalled`). The mark: the level large in
 * ink blue with the score muted beside it, then the corrections as a dotted
 * list (the learner's words struck through, the fix in red pen, the reason
 * under it with the point's French label), and one line in the ok colour for
 * a right use of the target point, with its French label (`target`, from the
 * item). That line is left out when a correction names the target point: the
 * learner model then records the target as wrong. A skipped item says only
 * that.
 *
 * The level is set in the sans face, so "B1" never reads as "Bl".
 */

const MAX_CORRECTIONS = 3;

function formatScore(score, language) {
  const value = Number(score);
  if (!Number.isFinite(value)) return null;
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);
}

function Correction({ correction }) {
  const { t } = useTranslation();
  const { original, corrected, reason, label_fr: label } = correction;
  return (
    <li className="min-w-0 border-b border-dotted border-line py-2 last:border-b-0">
      <p className="m-0 flex flex-wrap items-baseline gap-x-3 break-words">
        {original ? (
          <>
            <span className="sr-only">{t("today.mark.yourWords")}</span>
            <s lang="fr" className="text-fg decoration-pen">{original}</s>
          </>
        ) : null}
        {corrected ? (
          <>
            <span className="sr-only">{t("today.mark.fix")}</span>
            <span lang="fr" className="font-editorial italic text-pen">{corrected}</span>
          </>
        ) : null}
      </p>
      {reason || label ? (
        <p className="m-0 max-w-[70ch] break-words text-small leading-[1.5] text-fg-2">
          {reason}
          {label ? (
            <>
              {reason ? " " : ""}(<span lang="fr">{label}</span>)
            </>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

function Mark({ mark, target }) {
  const { t, i18n } = useTranslation();
  const all = mark.corrections || [];
  const corrections = all.slice(0, MAX_CORRECTIONS);
  const score = formatScore(mark.score, i18n.language);
  const targetKey = target?.key;
  const targetCorrected = Boolean(targetKey) && all.some((c) => c?.point === targetKey);
  const targetUsed = mark.target_used === true && !targetCorrected;
  const targetLabel = target?.label_fr;
  return (
    <div className="mt-3">
      <p className="m-0 flex flex-wrap items-baseline gap-x-3">
        {mark.level ? (
          <span className="font-sans text-[28px] font-semibold leading-[1.15] text-accent-strong">
            {t("today.mark.level", { level: mark.level })}
          </span>
        ) : null}
        {score !== null ? <span className="text-small text-fg-3">{t("today.mark.score", { score })}</span> : null}
      </p>
      {corrections.length > 0 || targetUsed ? (
        <ul role="list" aria-label={t("today.mark.corrections")} className="m-0 mt-1 list-none p-0">
          {corrections.map((c, i) => (
            <Correction key={`${i}-${c.original}`} correction={c} />
          ))}
          {targetUsed ? (
            <li className="flex min-w-0 items-center gap-2 border-b border-dotted border-line py-2 last:border-b-0">
              <CheckIcon size={18} className="shrink-0 text-ok" mono />
              <span className="min-w-0 break-words text-ok">
                {t("today.mark.targetUsed")}
                {targetLabel ? (
                  <>
                    {" "}(<span lang="fr">{targetLabel}</span>)
                  </>
                ) : null}
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

export default function PracticeMark({ answer, target = null, stalled = false, givenLabel, ref }) {
  const { t } = useTranslation();
  if (answer.status === "skipped") {
    return (
      <p ref={ref} tabIndex={-1} className="m-0 text-small text-fg-3 focus:outline-hidden">
        {t("today.mark.skipped")}
      </p>
    );
  }
  let status = null;
  if (answer.status === "pending") status = stalled ? t("today.mark.pending") : t("today.mark.marking");
  return (
    <div ref={ref} tabIndex={-1} className="min-w-0 focus:outline-hidden">
      {givenLabel ? <p className="m-0 mb-1 text-small text-fg-2">{givenLabel}</p> : null}
      <p
        lang="fr"
        className="m-0 max-w-[70ch] whitespace-pre-wrap break-words rounded-[6px] border border-line-soft bg-card px-3 py-2 text-body leading-[1.5] text-fg"
      >
        {answer.given}
      </p>
      {/* Always mounted, so the change from marking to the mark is announced. */}
      <div role="status" className="min-w-0">
        {status ? <p className="m-0 mt-3 text-small text-fg-2">{status}</p> : null}
        {answer.status === "marked" && answer.mark ? <Mark mark={answer.mark} target={target} /> : null}
      </div>
    </div>
  );
}
