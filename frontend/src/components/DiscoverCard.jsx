import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { interactWithCard } from "../api/discover";
import AudioPlayButton from "./AudioPlayButton";
import { Example, Formula, Postcard, Prose, ReadingMarkdown, TranslationToggle } from "./ui";

// The notebook's fixed stamp words, French for everyone.
const STAMPS = { word: "Mot", grammar: "Grammaire", trivia: "Culture" };

// A grammar summary is the start of a markdown explanation: keep its first
// sentences as plain text, before any table, for the front of the card.
function plainSummary(text) {
  const head = String(text || "").split(/\s\|/)[0].replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim();
  return head.length > 160 ? `${head.slice(0, 157).trimEnd()}…` : head;
}

const exampleText = (ex) => (typeof ex === "string" ? ex : ex?.text || ex?.fr || ex?.example || "");

function Part({ label, children }) {
  return (
    <div>
      <p className="m-0 text-small text-fg-2">{label}</p>
      {children}
    </div>
  );
}

function WordBack({ card, lang, headword, translation }) {
  const { t } = useTranslation();
  const c = card.content_json || {};
  const words = (label, list) =>
    list?.length > 0 && (
      <Part label={label}>
        <p lang={lang} className="m-0 text-body text-fg">{list.join(", ")}</p>
      </Part>
    );
  return (
    <>
      {translation ? (
        <p lang={lang === "en" ? "fr" : "en"} className="m-0 text-body text-fg-2 [overflow-wrap:anywhere]">{translation}</p>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2">
        {headword ? <AudioPlayButton text={headword} lang={lang} /> : null}
        {c.part_of_speech ? <span className="text-small text-fg-2">{c.part_of_speech}</span> : null}
        {c.pronunciation ? (
          <span className="text-small text-fg-2">
            <span className="sr-only">{t("discover.pronunciation")}: </span>/{c.pronunciation}/
          </span>
        ) : null}
      </div>
      {c.example ? (
        <Part label={t("discover.example")}>
          <Example text={c.example} lang={lang} />
        </Part>
      ) : null}
      {words(t("discover.synonyms"), c.synonyms)}
      {words(t("discover.related"), c.related_words)}
      {c.usage_note ? (
        <Part label={t("discover.usageNote")}>
          <p className="m-0 max-w-[70ch] text-body text-fg">{c.usage_note}</p>
        </Part>
      ) : null}
    </>
  );
}

function GrammarBack({ card, lang }) {
  const { t } = useTranslation();
  const c = card.content_json || {};
  const examples = (c.examples || []).map(exampleText).filter(Boolean);
  const explanation = c.explanation || card.summary;
  // GrammarRule.exceptions is a list; an empty one shows nothing.
  const exceptions = (Array.isArray(c.exceptions) ? c.exceptions : [c.exceptions]).filter(Boolean);
  return (
    <>
      {explanation ? <ReadingMarkdown>{explanation}</ReadingMarkdown> : null}
      {c.formula ? (
        <Part label={t("discover.formula")}>
          <Formula>{c.formula}</Formula>
        </Part>
      ) : null}
      {examples.length > 0 ? (
        <Part label={t("discover.examples")}>
          <ul role="list" className="m-0 list-none space-y-2 p-0">
            {examples.map((ex, i) => (
              <li key={i}>
                <Example text={ex} lang={lang} />
              </li>
            ))}
          </ul>
        </Part>
      ) : null}
      {exceptions.length > 0 ? (
        <Part label={t("discover.exceptions")}>
          <ul className="m-0 max-w-[70ch] list-disc pl-6 text-body text-fg marker:text-fg-3">
            {exceptions.map((ex, i) => (
              <li key={i} className="my-1 leading-[1.6]">{ex}</li>
            ))}
          </ul>
        </Part>
      ) : null}
    </>
  );
}

function TriviaBack({ card, lang }) {
  const c = card.content_json || {};
  const other = lang === "en" ? "fr" : "en";
  const learned = lang === "en" ? c.fact_en : c.fact_fr;
  const translation = lang === "en" ? c.fact_fr : c.fact_en;
  // Only one of the two facts: it is the text, with nothing to hide.
  const text = learned || translation;
  const textLang = learned ? lang : other;
  return (
    <>
      {text ? (
        <div className="flex min-w-0 items-start gap-1">
          <Prose>
            <p lang={textLang} className="m-0">{text}</p>
          </Prose>
          <AudioPlayButton text={text} lang={textLang} />
        </div>
      ) : null}
      {learned && translation ? (
        <TranslationToggle>
          <p lang={other} className="m-0">{translation}</p>
        </TranslationToggle>
      ) : null}
    </>
  );
}

/**
 * One feed card as a postcard. The first time it is turned over, the
 * interaction is reported once (the XP call); `onInteracted` follows when it
 * lands. A report that failed is made again the next time the card is turned.
 */
export default function DiscoverPostcard({ card, learnedLanguage = "fr", onInteracted }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  // True from the moment a report is sent, so that no second one goes beside it.
  const reported = useRef(Boolean(card.interacted));
  const lang = card.language || learnedLanguage;
  const c = card.content_json || {};

  const toggle = () => {
    setExpanded((open) => !open);
    if (!reported.current) {
      reported.current = true;
      interactWithCard(card.id).then(
        () => onInteracted?.(card.id),
        () => {
          reported.current = false;
        },
      );
    }
  };

  // A word card is titled in the language being learned; its translation is the summary.
  const isWord = card.type === "word";
  const headword = lang === "en" ? c.english : c.french;
  const translation = lang === "en" ? c.french : c.english;
  const title = isWord ? <span lang={lang}>{headword || card.title}</span> : card.title;
  const summary = isWord ? <span lang={lang === "en" ? "fr" : "en"}>{translation}</span> : card.type === "grammar" ? plainSummary(card.summary) : card.summary;
  const stamp = STAMPS[card.type];

  let back = null;
  if (isWord) back = <WordBack card={card} lang={lang} headword={headword} translation={translation} />;
  else if (card.type === "grammar") back = <GrammarBack card={card} lang={lang} />;
  else if (card.type === "trivia") back = <TriviaBack card={card} lang={lang} />;

  return (
    <Postcard
      title={title}
      summary={summary}
      stamp={stamp}
      stampLabel={stamp ? t(`discover.stamp.${card.type}`) : undefined}
      seenLabel={card.interacted ? t("discover.seen") : undefined}
      back={back}
      expanded={expanded}
      onToggle={toggle}
    />
  );
}
