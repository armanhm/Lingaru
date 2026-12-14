import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { DUE_LIMIT, useHomeData } from "../../hooks/useHomeData";
import AudioPlayButton from "../AudioPlayButton";
import { cx } from "../ui";

/*
 * The small panels of the home page, for every learner: the streak, the
 * flashcards due (a link to the review) and a word of the day with its
 * audio. Their data comes from useHomeData, whose calls start together and
 * never wait for anything else. Each panel is its own component, so Today's
 * rail can place them; HomePanels lays all three out for a page without a
 * rail, and each appears when its answer arrives and stays hidden when its
 * call fails or returns nothing. Each panel carries `data-panel` (streak,
 * cards, word).
 */

const LABEL = "m-0 text-small font-semibold text-fg-2";

const LINK_PANEL =
  "glass block min-w-0 rounded-panel p-5 no-underline transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "hover:bg-(--sheet-fill) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

function Panel({ title, kind, className, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-panel={kind} className={cx("glass min-w-0 rounded-panel p-5", className)}>
      <h2 id={id} className={LABEL}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function StreakPanel({ streak, className }) {
  const { t } = useTranslation();
  if (streak === null) return null;
  return (
    <Panel kind="streak" title={t("today.home.streak")} className={className}>
      <p className="m-0 mt-1 text-h2 text-fg tabular-nums">{t("today.home.streakDays", { count: streak })}</p>
    </Panel>
  );
}

export function CardsPanel({ due, className }) {
  const { t } = useTranslation();
  if (due === null) return null;
  return (
    <Link to="/practice/srs" data-panel="cards" className={cx(LINK_PANEL, className)}>
      <span className={cx(LABEL, "block")}>{t("today.home.cards")}</span>
      <span className="mt-1 block text-h2 text-fg tabular-nums">{due >= DUE_LIMIT ? `${DUE_LIMIT}+` : due}</span>
      <span className="mt-1 block text-small text-accent-strong">
        {due > 0 ? t("today.home.cardsReview") : t("today.home.cardsNone")}
      </span>
    </Link>
  );
}

export function WordPanel({ word, className }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!word) return null;
  // The API names the learned word `french` whatever the language learned.
  const lang = (user?.target_language || "fr") === "en" ? "en" : "fr";
  const example = word.example_sentence || word.example || "";
  const pronunciation = word.pronunciation || word.ipa || "";
  return (
    <Panel kind="word" title={t("today.home.word")} className={className}>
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
  );
}

export function HomePanels({ className }) {
  const { streak, due, word } = useHomeData();
  if (streak === null && due === null && !word) return null;
  return (
    <div className={cx("min-w-0", className)}>
      <StreakPanel streak={streak} />
      <CardsPanel due={due} />
      <WordPanel word={word} />
    </div>
  );
}

export default HomePanels;
