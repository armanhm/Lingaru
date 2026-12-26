import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../lib/text";
import { SHEET_FOCUS } from "./Sheet";

// react-markdown and its plugins are heavy and only some views need them:
// load them on demand so they stay out of the first page load.
const ReadingMarkdownImpl = lazy(() => import("./ReadingMarkdownImpl"));

/** A block of reading text: at most 70ch wide, with a comfortable line height. */
export function Prose({ children }) {
  return <div className="max-w-[70ch] text-body leading-[1.7] text-fg">{children}</div>;
}

/**
 * A sentence in the language being learned (ink, with `lang` set) and its
 * translation beneath in `fg-2`. Stacked at every width. No translation, no
 * second line.
 */
export function Example({ text, translation, lang }) {
  // The pairs are French and English: the translation is the other one.
  const other = { fr: "en", en: "fr" }[lang];
  return (
    <div className="max-w-[70ch]">
      <p lang={lang} className="m-0 text-body leading-[1.6] text-accent-strong">
        {frenchSpaces(text, lang)}
      </p>
      {translation ? (
        <p lang={other} className="m-0 mt-0.5 text-small leading-[1.5] text-fg-2">
          {frenchSpaces(translation, other)}
        </p>
      ) : null}
    </div>
  );
}

/** A closed `<details>`: "Show the translation" opens it, "Hide the translation" closes it. */
export function TranslationToggle({ children }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="max-w-[70ch]">
      <summary
        className={`flex min-h-[44px] cursor-pointer items-center text-small text-accent-strong underline ${SHEET_FOCUS}`}
      >
        {open ? t("reading.hideTranslation") : t("reading.showTranslation")}
      </summary>
      <div className="pb-2 text-small leading-[1.5] text-fg-2">{children}</div>
    </details>
  );
}

/** A grammar formula: indented, a rule on its left, wrapping at any width (never scrolling sideways). */
export function Formula({ children }) {
  return (
    <pre className="my-3 ml-4 max-w-[70ch] whitespace-pre-wrap border-l-2 border-line-strong pl-4 font-mono text-body text-fg [overflow-wrap:anywhere]">
      {children}
    </pre>
  );
}

/**
 * Markdown (with GFM tables) set for a sheet: plain tables with hairline row
 * separators. `demoteHeadings` moves its headings one level down, for text
 * under a page title (a learner's shared note), so the page keeps one h1.
 * The renderer loads on demand; a quiet empty block holds the place meanwhile.
 */
export function ReadingMarkdown(props) {
  return (
    <Suspense fallback={<div className="min-h-[3lh] max-w-[70ch] text-body" aria-busy="true" />}>
      <ReadingMarkdownImpl {...props} />
    </Suspense>
  );
}
