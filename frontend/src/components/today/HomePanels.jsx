import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getStats } from "../../api/gamification";
import { getSRSDueCards } from "../../api/progress";
import { getRandomVocabulary, normalizeVocabResponse } from "../../api/content";
import { useAuth } from "../../contexts/AuthContext";
import AudioPlayButton from "../AudioPlayButton";
import { cx } from "../ui";

/*
 * The small panels of the home page, for every learner: the streak, the
 * flashcards due (a link to the review) and a word of the day with its
 * audio. The three calls start together when the panels mount and never
 * wait for anything else; each panel appears when its answer arrives and
 * stays hidden when its call fails or returns nothing. Each panel carries
 * `data-panel` (streak, cards, word), so a page can place them.
 */

// The due count is the number of cards the server sends back, at most this.
const DUE_LIMIT = 50;

const LABEL = "m-0 text-small font-semibold text-fg-2";

const LINK_PANEL =
  "glass block rounded-panel p-5 no-underline transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "hover:bg-(--sheet-fill) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

function Panel({ title, kind, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-panel={kind} className="glass min-w-0 rounded-panel p-5">
      <h2 id={id} className={LABEL}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function useHomeData() {
  const [streak, setStreak] = useState(null);
  const [due, setDue] = useState(null);
  const [word, setWord] = useState(null);

  useEffect(() => {
    let live = true;
    getStats()
      .then((res) => {
        const count = res.data?.current_streak;
        if (live && Number.isFinite(count)) setStreak(count);
      })
      .catch(() => {});
    getSRSDueCards(DUE_LIMIT)
      .then((res) => {
        const count = res.data?.count ?? res.data?.cards?.length;
        if (live && Number.isFinite(count)) setDue(count);
      })
      .catch(() => {});
    getRandomVocabulary(1)
      .then((res) => {
        const [entry] = normalizeVocabResponse(res.data);
        if (live && entry?.french) setWord(entry);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return { streak, due, word };
}

export function HomePanels({ className }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { streak, due, word } = useHomeData();
  if (streak === null && due === null && !word) return null;

  // The API names the learned word `french` whatever the language learned.
  const lang = (user?.target_language || "fr") === "en" ? "en" : "fr";
  const example = word?.example_sentence || word?.example || "";
  const pronunciation = word?.pronunciation || word?.ipa || "";

  return (
    <div className={cx("min-w-0", className)}>
      {streak !== null && (
        <Panel kind="streak" title={t("today.home.streak")}>
          <p className="m-0 mt-1 text-h2 text-fg tabular-nums">{t("today.home.streakDays", { count: streak })}</p>
        </Panel>
      )}
      {due !== null && (
        <Link to="/practice/srs" data-panel="cards" className={LINK_PANEL}>
          <span className={cx(LABEL, "block")}>{t("today.home.cards")}</span>
          <span className="mt-1 block text-h2 text-fg tabular-nums">{due >= DUE_LIMIT ? `${DUE_LIMIT}+` : due}</span>
          <span className="mt-1 block text-small text-accent-strong">
            {due > 0 ? t("today.home.cardsReview") : t("today.home.cardsNone")}
          </span>
        </Link>
      )}
      {word && (
        <Panel kind="word" title={t("today.home.word")}>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2">
            <p lang={lang} className="m-0 min-w-0 break-words text-h2 text-fg">
              {word.french}
            </p>
            <AudioPlayButton text={word.french} />
          </div>
          {pronunciation && (
            <p className="m-0 mt-1 font-mono text-caption text-fg-2">
              {pronunciation.startsWith("/") ? pronunciation : `/${pronunciation}/`}
            </p>
          )}
          {word.english && <p className="m-0 mt-1 break-words text-body text-fg">{word.english}</p>}
          {example && (
            <p lang={lang} className="m-0 mt-2 break-words text-small text-fg-2">
              {example}
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}

export default HomePanels;
