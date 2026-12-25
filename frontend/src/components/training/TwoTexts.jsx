import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TextVersion } from "./TextVersion";

/**
 * The learner's text exists twice: `mine`, on this page and not saved, and `theirs`,
 * saved by another device or tab. Both can be read in full and copied, side by side
 * from md and one under the other on a phone; nothing is replaced before
 * `onKeep(text)`. The heading takes focus: the text that had it is gone.
 */
export function TwoTexts({ mine, theirs, onKeep }) {
  const { t } = useTranslation();
  const headingRef = useRef(null);
  useEffect(() => headingRef.current.focus(), []);
  return (
    <div>
      <h2 ref={headingRef} tabIndex={-1} className="m-0 text-h3 text-exam-ink focus:outline-hidden">
        {t("examTraining.versions.title")}
      </h2>
      <p className="m-0 mt-2 max-w-prose text-body text-exam-ink">{t("examTraining.versions.line")}</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <TextVersion title={t("examTraining.versions.here")} text={mine} onKeep={() => onKeep(mine)} />
        <TextVersion title={t("examTraining.versions.there")} text={theirs} onKeep={() => onKeep(theirs)} />
      </div>
    </div>
  );
}
