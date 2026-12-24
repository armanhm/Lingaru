import { useState } from "react";
import { useTranslation } from "react-i18next";
import AudioPlayButton from "../../components/AudioPlayButton";
import { Button, FilterChips, SheetGap, SheetHeading } from "../../components/ui";
import { EntryTitle } from "./EntryTitle";

/*
 * A verb conjugated: its auxiliary and participles, then one tense at a time
 * as a plain table. The tense strip is a group of filters over that one
 * table (not tabs), so each button says whether it is pressed.
 */

export const TENSE_ORDER = [
  "Présent",
  "Imparfait",
  "Passé composé",
  "Futur simple",
  "Conditionnel présent",
  "Subjonctif présent",
  "Impératif",
  "Plus-que-parfait",
];

// Rank of each person in a table, whatever order the cache returns them in
// (PostgreSQL jsonb keeps shorter keys first). The subjunctive's "que ..."
// persons and the imperative's tu, nous, vous share the same ranks.
const PERSON_RANK = {
  // Both apostrophes: the straight one and the typographic one (’).
  je: 0, "j'": 0, "j’": 0, "que je": 0, "que j'": 0, "que j’": 0,
  tu: 1, "que tu": 1,
  "il/elle": 2, "il/elle/on": 2,
  "qu'il/elle": 2, "qu'il/elle/on": 2, "qu’il/elle": 2, "qu’il/elle/on": 2,
  nous: 3, "que nous": 3,
  vous: 4, "que vous": 4,
  "ils/elles": 5, "qu'ils/elles": 5, "qu’ils/elles": 5,
};

// The persons of a tense in grammatical order; unknown keys last, in their order.
function orderedForms(forms) {
  const rank = (person) => PERSON_RANK[person.trim().toLowerCase()] ?? Infinity;
  return Object.entries(forms || {})
    .map((entry, index) => ({ entry, index, rank: rank(entry[0]) }))
    .sort((a, b) => (a.rank === b.rank ? a.index - b.index : a.rank < b.rank ? -1 : 1))
    .map(({ entry }) => entry);
}

const IMPERATIVE = "Impératif";

function TenseTable({ tense, forms }) {
  // The imperative has no subject pronoun: the form is shown and read alone,
  // and the person stays as a row header for screen readers only.
  const imperative = tense === IMPERATIVE;
  return (
    <div className="max-w-[70ch] overflow-x-auto">
      <table aria-label={tense} className="w-full border-collapse text-left">
        <tbody>
          {forms.map(([pronoun, form]) => (
            <tr key={pronoun} className="border-b border-line-soft">
              {/* The th stays a real cell (WebKit keeps the row-header role);
                  for the imperative only its text is hidden. */}
              <th
                scope="row"
                lang="fr"
                className={imperative ? "w-0 p-0" : "w-2/5 py-1 pr-3 text-body font-normal text-fg-2"}
              >
                {imperative ? <span className="sr-only">{pronoun}</span> : pronoun}
              </th>
              <td className="py-1">
                <span className="flex items-center justify-between gap-2">
                  <span lang="fr" className="text-body font-semibold text-fg">
                    {form}
                  </span>
                  <AudioPlayButton text={imperative ? form : `${pronoun} ${form}`} lang="fr" />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-small text-fg-2">{label}</dt>
      <dd lang="fr" className="m-0 text-body text-fg">
        {value}
      </dd>
    </div>
  );
}

// Keyed by the verb by the caller, so a new verb starts at the first tense.
export function Conjugator({ result, titleRef }) {
  const { t } = useTranslation();
  const { verb, auxiliary, past_participle, present_participle, tenses } = result;
  const available = TENSE_ORDER.filter((tense) => tenses?.[tense]);
  const [tense, setTense] = useState(available[0]);
  const [showAll, setShowAll] = useState(false);

  return (
    <article>
      <EntryTitle word={verb} lang="fr" titleRef={titleRef} />

      {(auxiliary || past_participle || present_participle) && (
        <dl className="m-0 mb-6 flex flex-wrap gap-x-6 gap-y-1">
          {auxiliary && <Fact label={t("dictionary.auxiliary")} value={auxiliary} />}
          {past_participle && <Fact label={t("dictionary.pastParticiple")} value={past_participle} />}
          {present_participle && <Fact label={t("dictionary.presentParticiple")} value={present_participle} />}
        </dl>
      )}

      {available.length > 0 && (
        <>
          <FilterChips
            label={t("dictionary.tenses")}
            options={available.map((name) => ({ key: name, label: name, lang: "fr" }))}
            value={tense}
            onChange={setTense}
            surface="sheet"
            className="mb-6"
          />

          <div className="mb-6">
            <Button variant="secondary" aria-pressed={showAll} onClick={() => setShowAll((on) => !on)}>
              {t("dictionary.showAllTenses")}
            </Button>
          </div>

          {(showAll ? available : [tense]).map((name) => (
            <section key={name} className="mb-6">
              <SheetHeading level={2}>
                <span lang="fr">{name}</span>
              </SheetHeading>
              <TenseTable tense={name} forms={orderedForms(tenses[name])} />
            </section>
          ))}
          <SheetGap />
        </>
      )}
    </article>
  );
}
