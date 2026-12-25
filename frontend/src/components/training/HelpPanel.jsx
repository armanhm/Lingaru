import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { Disclosure } from "./Disclosure";
import { PhraseButton } from "./PhraseButton";

/**
 * The help beside a writing task in training: the tips, openings to start with
 * and phrases grouped by use, each put into the text on a tap. `help` is the
 * task's own ({ tips, starters, phrases }), `onInsert(french)` puts a phrase in
 * and answers false when there is no room left. `children(insert)` stands
 * between the tips and the phrases, with the same way to put a phrase in. Open from the start, closed at first on a phone.
 */
export function HelpPanel({ help, onInsert, disabled = false, children }) {
  const { t, i18n } = useTranslation();
  // Read once: turning the phone never closes what the learner opened.
  const [openAtFirst] = useState(useMediaQuery("(min-width: 48rem)", true));
  const [full, setFull] = useState(false);
  const french = i18n.language.startsWith("fr");
  const lang = french ? "fr" : "en";
  const insert = (phrase) => setFull(onInsert(phrase) === false);

  const groups = (list, open) =>
    list.map((group) => (
      <Disclosure
        key={group.use_fr}
        as="h4"
        title={french ? group.use_fr : group.use_en}
        defaultOpen={open}
        titleClass="text-small font-medium"
      >
        <ul role="list" className="m-0 grid list-none gap-2 p-0 pb-3">
          {group.items.map((item) => (
            <li key={item.fr}>
              <PhraseButton {...item} onInsert={insert} disabled={disabled} />
            </li>
          ))}
        </ul>
      </Disclosure>
    ));

  return (
    <Disclosure
      as="h2"
      title={t("examTraining.help.title")}
      defaultOpen={openAtFirst}
      titleClass="text-h4"
      className="min-w-0 rounded-lg border border-line px-3 py-1"
    >
      <h3 className="m-0 mt-2 px-1 text-small font-semibold text-fg-2">{t("examTraining.help.tips")}</h3>
      <ul className="m-0 mt-1 grid list-disc gap-1 pl-6 text-body text-fg">
        {help.tips.map((tip) => (
          <li key={tip.fr}>{tip[lang]}</li>
        ))}
      </ul>
      {children?.(insert)}
      <p className="m-0 mt-4 px-1 text-small text-fg-2">{t("examTraining.help.tap")}</p>
      <p role="status" className={full ? "m-0 mt-1 px-1 text-small font-medium text-warn" : "sr-only"}>
        {full ? t("examTraining.help.full") : ""}
      </p>
      <h3 className="m-0 mt-3 px-1 text-small font-semibold text-fg-2">{t("examTraining.help.starters")}</h3>
      {groups(help.starters, true)}
      <h3 className="m-0 mt-3 px-1 text-small font-semibold text-fg-2">{t("examTraining.help.phrases")}</h3>
      {groups(help.phrases, false)}
    </Disclosure>
  );
}
