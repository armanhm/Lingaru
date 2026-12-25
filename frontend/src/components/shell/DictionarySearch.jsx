import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { lookupWord } from "../../api/dictionary";
import { useAuth } from "../../contexts/AuthContext";
import { LookupStatus } from "../../pages/dictionary/LookupStatus";
import { useLookup } from "../../pages/dictionary/useLookup";
import { SearchIcon } from "../icons";
import { Button, Dialog, IconButton, Input } from "../ui";

/*
 * The dictionary from every page: a glass search button at the top right
 * opens a panel with a search field and the entry found, the word and its
 * definitions with their translations. The field is the round glass field,
 * as tall as the primary Search button beside it, so the two read as one
 * family with the menu and the panels. On a phone the button goes under the
 * field and the panel's side padding is a little smaller, so the field has
 * room for its whole placeholder. The form keeps 4 px around the field and
 * the button, so the panel's scrolling body does not cut their focus rings. The full dictionary page stays at
 * /dictionary. Escape closes the panel and focus returns to the button
 * (Dialog does both). The shell passes `open` and `onOpenChange` when another
 * button opens the same panel too (the row in the left menu).
 */
export default function DictionarySearch({ open: given, onOpenChange }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const titleRef = useRef(null);
  const lookup = useLookup(lookupWord);
  const learnsEnglish = (user?.target_language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";
  const entry = lookup.status === "done" ? lookup.result : null;
  const fullPage = lookup.term ? `/dictionary?word=${encodeURIComponent(entry?.word || lookup.term)}` : "/dictionary";

  return (
    <>
      <IconButton
        variant="secondary"
        label={t("shell.searchDictionary")}
        icon={<SearchIcon mono size={20} />}
        onClick={() => setOpen(true)}
      />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("shell.searchDictionary")}
        className="max-sm:px-4"
        footer={
          <Link
            to={fullPage}
            onClick={() => setOpen(false)}
            className="inline-flex min-h-11 items-center rounded-full px-2 text-small font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t("shell.openDictionary")}
          </Link>
        }
      >
        <form
          role="search"
          className="flex flex-col gap-2 p-1 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            lookup.run(lookup.input);
          }}
        >
          <label htmlFor="dictionary-search-field" className="sr-only">
            {t(learnsEnglish ? "dictionary.searchLabelEn" : "dictionary.searchLabel")}
          </label>
          <Input
            id="dictionary-search-field"
            variant="glass"
            type="search"
            lang={lang}
            autoComplete="off"
            value={lookup.input}
            onChange={(e) => lookup.setInput(e.target.value)}
            placeholder={t(learnsEnglish ? "dictionary.searchPlaceholderEn" : "dictionary.searchPlaceholderFr")}
          />
          <Button type="submit" className="shrink-0" disabled={lookup.status === "loading"}>
            {t("shell.search")}
          </Button>
        </form>

        <LookupStatus
          status={lookup.status}
          term={lookup.term}
          message={lookup.message}
          loadingText={t("dictionary.lookingUp")}
          failedText={t("dictionary.lookupFailed")}
          onRetry={lookup.run}
          titleRef={titleRef}
        />

        {entry && <Entry entry={entry} learnsEnglish={learnsEnglish} titleRef={titleRef} />}
      </Dialog>
    </>
  );
}

// The word and up to three definitions: the language being learned first,
// its translation beneath (swapped for a learner of English).
function Entry({ entry, learnsEnglish, titleRef }) {
  const lang = learnsEnglish ? "en" : "fr";
  const definitions = (entry.definitions || []).slice(0, 3);
  return (
    <section className="mt-6">
      <h3 ref={titleRef} tabIndex={-1} lang={lang} className="m-0 text-h3 text-fg focus:outline-hidden">
        {entry.word}
      </h3>
      {definitions.length > 0 && (
        <ol className="m-0 mt-3 list-decimal space-y-3 pl-6 marker:text-fg-3">
          {definitions.map((def, i) => {
            const text = learnsEnglish ? def.en : def.fr;
            const translation = learnsEnglish ? def.fr : def.en;
            return (
              <li key={i} className="pl-1">
                <p lang={lang} className="m-0 text-body text-fg">
                  {text || translation}
                </p>
                {text && translation && (
                  <p lang={learnsEnglish ? "fr" : "en"} className="m-0 mt-0.5 text-small text-fg-2">
                    {translation}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
