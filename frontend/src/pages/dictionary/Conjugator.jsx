import { useState } from "react";
import { useTranslation } from "react-i18next";
import AudioPlayButton from "../../components/AudioPlayButton";
import { Button, SheetGap, SheetHeading, SheetTitle, cx } from "../../components/ui";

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

function TenseTable({ tense, forms }) {
  return (
    <div className="max-w-[70ch] overflow-x-auto">
      <table aria-label={tense} className="w-full border-collapse text-left">
        <tbody>
          {forms.map(([pronoun, form]) => (
            <tr key={pronoun} className="border-b border-line-soft">
              <th scope="row" lang="fr" className="w-2/5 py-1 pr-3 text-body font-normal text-fg-2">
                {pronoun}
              </th>
              <td className="py-1">
                <span className="flex items-center justify-between gap-2">
                  <span lang="fr" className="text-body font-semibold text-fg">
                    {form}
                  </span>
                  <AudioPlayButton text={`${pronoun} ${form}`} />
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
export function Conjugator({ result }) {
  const { t } = useTranslation();
  const { verb, auxiliary, past_participle, present_participle, tenses } = result;
  const available = TENSE_ORDER.filter((tense) => tenses?.[tense]);
  const [tense, setTense] = useState(available[0]);
  const [showAll, setShowAll] = useState(false);

  return (
    <article>
      <SheetTitle note={<AudioPlayButton text={verb} />}>
        <span lang="fr">{verb}</span>
      </SheetTitle>

      {(auxiliary || past_participle || present_participle) && (
        <dl className="m-0 mb-6 flex flex-wrap gap-x-6 gap-y-1">
          {auxiliary && <Fact label={t("dictionary.auxiliary")} value={auxiliary} />}
          {past_participle && <Fact label={t("dictionary.pastParticiple")} value={past_participle} />}
          {present_participle && <Fact label={t("dictionary.presentParticiple")} value={present_participle} />}
        </dl>
      )}

      {available.length > 0 && (
        <>
          <div role="group" aria-label={t("dictionary.tenses")} className="mb-6 flex flex-wrap gap-2">
            {available.map((name) => {
              const selected = name === tense;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTense(name)}
                  lang="fr"
                  className={cx(
                    "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-4 text-body font-medium transition-colors duration-150 ease-out",
                    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet",
                    selected
                      ? "border-accent bg-accent/10 text-accent-strong"
                      : "border-line text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>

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
              <TenseTable tense={name} forms={Object.entries(tenses[name])} />
            </section>
          ))}
          <SheetGap />
        </>
      )}
    </article>
  );
}
