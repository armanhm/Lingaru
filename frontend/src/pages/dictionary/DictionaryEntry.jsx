import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AudioPlayButton from "../../components/AudioPlayButton";
import { READING_FOCUS } from "../../components/patterns/reading";
import { Example, MarginNote, SheetGap, SheetHeading, cx } from "../../components/ui";
import { EntryTitle } from "./EntryTitle";
import { isPlainClick } from "./SearchForm";

/*
 * A dictionary entry, on the reading sheet. The language being learned
 * comes first and its translation beneath; for a learner of English the pair
 * swaps. Definitions are numbered; synonyms and antonyms are short inline
 * lists; the etymology is a quiet paragraph.
 */

const filled = (value) => (value && value !== "null" ? value : null);

// One text in the language being learned, and the other one beneath it.
function pair(item, learnsEnglish) {
  const target = learnsEnglish ? item.en : item.fr;
  const other = learnsEnglish ? item.fr : item.en;
  if (target) return { text: target, translation: other, lang: learnsEnglish ? "en" : "fr" };
  return { text: other, translation: null, lang: learnsEnglish ? "fr" : "en" };
}

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id}>
      <SheetHeading>
        <span id={id}>{title}</span>
      </SheetHeading>
      {children}
      <SheetGap />
    </section>
  );
}

function WordList({ id, title, words, lang }) {
  return (
    <section aria-labelledby={id} className="mb-5">
      <h2 id={id} className="m-0 mb-1 text-small font-semibold text-fg-2">
        {title}
      </h2>
      <p lang={lang} className="m-0 text-body leading-[1.6] text-fg">
        {words.join(", ")}
      </p>
    </section>
  );
}

export function DictionaryEntry({ entry, learnsEnglish, onConjugate, titleRef }) {
  const { t } = useTranslation();
  const lang = learnsEnglish ? "en" : "fr";
  const { word, definitions, examples, synonyms, antonyms } = entry;
  const partOfSpeech = filled(entry.part_of_speech);
  const gender = filled(entry.gender);
  const register = entry.register && entry.register !== "neutral" ? entry.register : null;
  const etymology = filled(entry.etymology);

  return (
    <article>
      <EntryTitle word={word} lang={lang} titleRef={titleRef} />
      <div className="mb-6 flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        {partOfSpeech && <MarginNote full={t(`dictionary.pos.${partOfSpeech}`, { defaultValue: partOfSpeech })} />}
        {gender && <MarginNote full={t(`dictionary.gender.${gender}`, { defaultValue: gender })} />}
        {register && <MarginNote full={t(`dictionary.register.${register}`, { defaultValue: register })} />}
      </div>

      {definitions?.length > 0 && (
        <Section id="entry-definitions" title={t("dictionary.definitions")}>
          <ol className="m-0 list-decimal pl-6 marker:text-fg-3">
            {definitions.map((def, i) => {
              const d = pair(def, learnsEnglish);
              return (
                <li key={i} className="my-3 max-w-[70ch] pl-1">
                  <p lang={d.lang} className="m-0 text-body leading-[1.6] text-fg">
                    {d.text}
                  </p>
                  {d.translation && (
                    <p className="m-0 mt-0.5 text-small leading-[1.5] text-fg-2">{d.translation}</p>
                  )}
                </li>
              );
            })}
          </ol>
        </Section>
      )}

      {examples?.length > 0 && (
        <Section id="entry-examples" title={t("dictionary.examples")}>
          <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
            {examples.map((ex, i) => {
              const e = pair(ex, learnsEnglish);
              return (
                <li key={i} className="flex min-w-0 items-start gap-1">
                  <div className="min-w-0 flex-1">
                    <Example text={e.text} translation={e.translation} lang={e.lang} />
                  </div>
                  <AudioPlayButton text={e.text} />
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {(synonyms?.length > 0 || antonyms?.length > 0) && (
        <div className="mb-4">
          {synonyms?.length > 0 && (
            <WordList id="entry-synonyms" title={t("dictionary.synonyms")} words={synonyms} lang={lang} />
          )}
          {antonyms?.length > 0 && (
            <WordList id="entry-antonyms" title={t("dictionary.antonyms")} words={antonyms} lang={lang} />
          )}
        </div>
      )}

      {etymology && (
        <section aria-labelledby="entry-etymology" className="mb-5">
          <h2 id="entry-etymology" className="m-0 mb-1 text-small font-semibold text-fg-2">
            {t("dictionary.etymology")}
          </h2>
          <p className="m-0 max-w-[70ch] text-small leading-[1.6] text-fg-2">{etymology}</p>
        </section>
      )}

      {entry.part_of_speech === "verb" && !learnsEnglish && (
        <p className="m-0">
          <Link
            to={`/dictionary?tab=conjugator&verb=${encodeURIComponent(word)}`}
            onClick={(e) => {
              if (!isPlainClick(e)) return;
              e.preventDefault();
              onConjugate(word);
            }}
            className={cx("inline-flex min-h-11 items-center rounded-sm text-accent-strong underline", READING_FOCUS)}
          >
            {t("dictionary.conjugateLink", { word })}
          </Link>
        </p>
      )}
    </article>
  );
}
