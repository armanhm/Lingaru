import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../../lib/text";
import AudioPlayButton from "../../AudioPlayButton";
import { READING_TOOL } from "./styles";

/*
 * The tools at the end of a reading text, out of the way while reading: one
 * row of round pills, then the translation once asked for.
 *   listen       { text, lang, label }: plays `text`, in `lang`; `label` names
 *                the button
 *   translation  { text, lang }: "Show the translation" opens it under the
 *                row (a disclosure button); it is plain text, never marked
 *   children     more tools (a page's questions), styled with `READING_TOOL`
 */
export function ReadingTools({ listen, translation, children }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const panelId = useId();

  return (
    <div className="mt-8">
      <div role="group" aria-label={t("reading.tools")} className="flex flex-wrap items-center gap-2">
        {listen && <AudioPlayButton text={listen.text} lang={listen.lang} label={listen.label} showLabel />}
        {translation && (
          <button
            type="button"
            aria-expanded={shown}
            aria-controls={panelId}
            onClick={() => setShown((s) => !s)}
            className={READING_TOOL}
          >
            {shown ? t("reading.hideTranslation") : t("reading.showTranslation")}
          </button>
        )}
        {children}
      </div>
      {translation && (
        <div
          id={panelId}
          hidden={!shown}
          lang={translation.lang}
          className="mt-5 whitespace-pre-line text-body leading-[1.7] text-fg-2"
        >
          {frenchSpaces(translation.text, translation.lang)}
        </div>
      )}
    </div>
  );
}

export default ReadingTools;
