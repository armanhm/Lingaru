import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { conjugateVerb, lookupWord } from "../../api/dictionary";
import { useAuth } from "../../contexts/AuthContext";
import { ComingSoonBadge } from "../../components/ui/ComingSoonBadge";
import { isAvailable } from "../../lib/featureAvailability";
import { ReadingSheet } from "../../components/patterns/reading";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui";
import { Conjugator } from "./Conjugator";
import { DictionaryEntry } from "./DictionaryEntry";
import { LookupStatus } from "./LookupStatus";
import { QuickPicks, SearchForm } from "./SearchForm";
import { useLookup } from "./useLookup";

/*
 * The dictionary, a Reading page (<Surface sky> at its route): one reading
 * sheet, with no way back and no title of its own, holding two tabs, the
 * dictionary and the verb conjugator. The word found (or the verb
 * conjugated) is the page's h1; until then a hidden h1 names the page.
 * A search happens on submit only (Enter or the button), from a quick pick,
 * or from the address: ?word= opens the dictionary on that word,
 * ?tab=conjugator (with an optional ?verb=) opens the conjugator.
 */

const QUICK_WORDS = {
  fr: ["bonjour", "amour", "liberté", "belle", "espoir", "joie"],
  en: ["hello", "freedom", "hope", "beauty", "love", "joy"],
};
const QUICK_VERBS = ["être", "avoir", "aller", "faire", "vouloir", "pouvoir", "prendre", "venir"];

export default function DictionaryPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const learnsEnglish = (user?.target_language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";

  // A word in the address wins over ?tab=, as before; a verb opens the conjugator.
  const [tab, setTab] = useState(
    !searchParams.get("word") && (searchParams.get("tab") === "conjugator" || searchParams.get("verb"))
      ? "conjugator"
      : "dictionary",
  );
  const dict = useLookup(lookupWord, searchParams.get("word") || "");
  const conj = useLookup(conjugateVerb, searchParams.get("verb") || "");

  const [shownParams, setShownParams] = useState(searchParams);
  if (shownParams !== searchParams) {
    setShownParams(searchParams);
    if (!searchParams.get("word") && searchParams.get("tab") === "conjugator") setTab("conjugator");
  }

  // A word or verb in the address is searched when the page opens.
  useEffect(() => {
    const word = searchParams.get("word");
    const verb = searchParams.get("verb");
    if (word) dict.run(word);
    else if (verb) conj.run(verb);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A quick pick or the Conjugate link unmounts itself while it searches, so
  // focus would fall to the page. Once the search ends it moves to the result's
  // title, or to the search field when there is no result.
  const titleRef = useRef(null);
  const dictInputRef = useRef(null);
  const conjInputRef = useRef(null);
  const moveFocus = useRef(false);
  const active = tab === "dictionary" ? dict : conj;
  useEffect(() => {
    if (!moveFocus.current || active.status === "loading" || active.status === "idle") return;
    moveFocus.current = false;
    const target = active.status === "done" ? titleRef.current : (tab === "dictionary" ? dictInputRef : conjInputRef).current;
    target?.focus();
  }, [active.status, tab]);

  const pick = (lookup) => (term) => {
    moveFocus.current = true;
    lookup.run(term);
  };
  const conjugate = (verb) => {
    moveFocus.current = true;
    setTab("conjugator");
    conj.run(verb);
  };

  const showsEntry = (tab === "dictionary" ? dict : conj).status === "done";

  return (
    <ReadingSheet>
      {!showsEntry && <h1 className="sr-only">{t("dictionary.pageTitle")}</h1>}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label={t("dictionary.pageTitle")}>
          <TabsTrigger value="dictionary">{t("dictionary.tabDictionary")}</TabsTrigger>
          <TabsTrigger value="conjugator">{t("dictionary.tabConjugator")}</TabsTrigger>
        </TabsList>

        <TabsContent value="dictionary">
          <SearchForm
            value={dict.input}
            onChange={dict.setInput}
            onSubmit={dict.run}
            inputRef={dictInputRef}
            loading={dict.status === "loading"}
            label={t(learnsEnglish ? "dictionary.searchLabelEn" : "dictionary.searchLabel")}
            placeholder={t(learnsEnglish ? "dictionary.searchPlaceholderEn" : "dictionary.searchPlaceholderFr")}
          />
          {(dict.status === "idle" || dict.status === "notfound") && (
            <QuickPicks
              title={t("dictionary.tryAWord")}
              picks={QUICK_WORDS[lang]}
              hrefFor={(w) => `/dictionary?word=${encodeURIComponent(w)}`}
              onPick={pick(dict)}
              lang={lang}
            />
          )}
          <LookupStatus
            status={dict.status}
            term={dict.term}
            message={dict.message}
            loadingText={t("dictionary.lookingUp")}
            failedText={t("dictionary.lookupFailed")}
            onRetry={dict.run}
            titleRef={titleRef}
          />
          {dict.status === "done" && (
            <div className="mt-8">
              <DictionaryEntry entry={dict.result} learnsEnglish={learnsEnglish} onConjugate={conjugate} titleRef={titleRef} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="conjugator">
          {learnsEnglish ? (
            <div className="min-w-0">
              <p className="m-0 mb-4 text-body text-fg">{t("common.comingSoonForEnglish")}</p>
              <p className="m-0 mb-4 text-body text-fg-2">{t("common.askAssistantInstead")}</p>
              <Button asChild>
                <Link to="/assistant">{t("dictionary.openAssistant")}</Link>
              </Button>
            </div>
          ) : (
            <ComingSoonBadge available={isAvailable("conjugation", user?.target_language)}>
              <SearchForm
                value={conj.input}
                onChange={conj.setInput}
                onSubmit={conj.run}
                inputRef={conjInputRef}
                loading={conj.status === "loading"}
                label={t("dictionary.conjugatorLabel")}
                placeholder={t("dictionary.conjugatorPlaceholder")}
              />
              {(conj.status === "idle" || conj.status === "notfound") && (
                <QuickPicks
                  title={t("dictionary.commonVerbs")}
                  picks={QUICK_VERBS}
                  hrefFor={(v) => `/dictionary?tab=conjugator&verb=${encodeURIComponent(v)}`}
                  onPick={pick(conj)}
                  lang="fr"
                />
              )}
              <LookupStatus
                status={conj.status}
                term={conj.term}
                message={conj.message}
                loadingText={t("dictionary.conjugating")}
                failedText={t("dictionary.conjugationFailed")}
                onRetry={conj.run}
                titleRef={titleRef}
              />
              {conj.status === "done" && (
                <div className="mt-8">
                  <Conjugator key={conj.result.verb} result={conj.result} titleRef={titleRef} />
                </div>
              )}
            </ComingSoonBadge>
          )}
        </TabsContent>
      </Tabs>
    </ReadingSheet>
  );
}
