import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { useHomeData } from "../../hooks/useHomeData";
import { cardsLeftText } from "../../lib/flashcardRound";
import { frenchSpaces } from "../../lib/text";
import AudioPlayButton from "../AudioPlayButton";
import { cx } from "../ui";

/*
 * The small panels of the home page, for every learner: the streak, the
 * flashcards of the day (a link to them) and a word of the day with its
 * audio. Their data comes from useHomeData, whose calls start together and
 * never wait for anything else. Each panel is its own component 
 * and HomePanels lays all three out; each appears when its answer arrives and stays hidden when its
 * call fails or returns nothing; a streak of 0 is never shown. Each panel carries `data-panel` (streak,
 * cards, word).
 */

const LABEL = "m-0 text-small font-semibold text-fg-2";

const LINK_PANEL =
  "glass block min-w-0 rounded-panel p-5 no-underline transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "hover:bg-(--control-hover) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

function Panel({ title, kind, compact = false, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-panel={kind} className={cx("glass min-w-0 rounded-panel", compact ? "p-4" : "p-5")}>
      <h2 id={id} className={LABEL}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function StreakPanel({ streak }) {
  const { t } = useTranslation();
  if (!streak) return null;
  return (
    <Panel kind="streak" title={t("today.home.streak")}>
      <p className="m-0 mt-1 text-h2 text-fg tabular-nums">{t("today.home.streakDays", { count: streak })}</p>
    </Panel>
  );
}

// A day that never had a card says nothing, so the panel stays hidden.
export function CardsPanel({ cards }) {
  const { t } = useTranslation();
  if (!cards || (cards.finished && !cards.done)) return null;
  const left = cards.reviews + cards.new;
  return (
    <Link to="/practice/srs" data-panel="cards" className={LINK_PANEL}>
      <span className={cx(LABEL, "block")}>{t("today.home.cards")}</span>{" "}
      {cards.finished ? (
        <span className="mt-1 block text-h4 text-fg">{t("practice.srs.doneTitle")}</span>
      ) : (
        <>
          <span className="mt-1 block text-h2 text-fg tabular-nums">{left}</span>{" "}
          <span className="mt-1 block text-small text-accent-strong">
            {cardsLeftText(t, { reviews: cards.reviews, fresh: cards.new })}
          </span>
        </>
      )}
    </Link>
  );
}

// `compact` (the rail) keeps the word, its audio and its meaning only, the
// meaning on the same line when there is room.
export function WordPanel({ word, compact = false }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!word) return null;
  // English rows keep the English headword in `english` and its French meaning
  // in `french`; French rows the other way round.
  const learnsEnglish = (user?.target_language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";
  const meaningLang = learnsEnglish ? "fr" : undefined;
  const headword = learnsEnglish ? word.english : word.french;
  const meaning = learnsEnglish ? word.french : word.english;
  if (!headword) return null;
  const example = compact ? "" : word.example_sentence || word.example || "";
  const pronunciation = compact ? "" : word.pronunciation || word.ipa || "";
  return (
    <Panel kind="word" title={t("today.home.word")} compact={compact}>
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2">
        <p lang={lang} className={cx("m-0 min-w-0 break-words text-fg", compact ? "text-h3" : "text-h2")}>
          {headword}
        </p>
        <AudioPlayButton text={headword} lang={lang} />
        {compact && meaning && (
          <p lang={meaningLang} className="m-0 min-w-0 break-words text-body text-fg-2">
            {meaning}
          </p>
        )}
      </div>
      {pronunciation && (
        <p className="m-0 mt-1 font-mono text-caption text-fg-2">
          {pronunciation.startsWith("/") ? pronunciation : `/${pronunciation}/`}
        </p>
      )}
      {!compact && meaning && (
        <p lang={meaningLang} className="m-0 mt-1 break-words text-body text-fg">
          {meaning}
        </p>
      )}
      {example && (
        <p lang={lang} className="m-0 mt-2 break-words text-small text-fg-2">
          {frenchSpaces(example, lang)}
        </p>
      )}
    </Panel>
  );
}

export function HomePanels({ className }) {
  const { streak, cards, word } = useHomeData();
  if (!streak && !cards && !word) return null;
  return (
    <div className={cx("min-w-0", className)}>
      <StreakPanel streak={streak} />
      <CardsPanel cards={cards} />
      <WordPanel word={word} />
    </div>
  );
}

export default HomePanels;
