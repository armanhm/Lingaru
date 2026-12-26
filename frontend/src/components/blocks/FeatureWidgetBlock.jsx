import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import client from "../../api/client";
import WordScrambleInline from "./inline/WordScrambleInline";
import GenderSnapInline from "./inline/GenderSnapInline";
import MissingLetterInline from "./inline/MissingLetterInline";
import SpeedRoundInline from "./inline/SpeedRoundInline";
import DictationInline from "./inline/DictationInline";
import MatchPairsInline from "./inline/MatchPairsInline";
import ListeningChallengeInline from "./inline/ListeningChallengeInline";
import ConjugationInline from "./inline/ConjugationInline";
import FlashcardsInline from "./inline/FlashcardsInline";
import GrammarTopicInline from "./inline/GrammarTopicInline";

/**
 * Dispatcher for inline feature widgets, the agentic-mode bridge between
 * "give me X" and X actually rendering inside the conversation.
 *
 * Each widget is a small, self-contained card. Anything that can't fit
 * comfortably in a chat bubble (multi-step quiz flow, long-form article
 * reader) deep-links via a header CTA instead. Backend validates the
 * `widget` slug against ALLOWED_FEATURE_WIDGETS so we don't render
 * something the LLM made up.
 */

// The inline widgets manage their own card chrome via InlineRoundWidget,
// so they show up here as plain functional components ignoring the
// `config`/`title` props the older preview-only widgets used.
const REGISTRY = {
  // News is bespoke (no "round" semantics; just shows an article).
  news: NewsWidget,
  // Inline practice widgets (Tier 1, mutate-in-place, one round per invocation).
  // These supersede the older preview cards for the same concept.
  dictation:           () => <DictationInline />,
  flashcard:           () => <FlashcardsInline />,
  conjugation:         () => <ConjugationInline />,
  word_scramble:       () => <WordScrambleInline />,
  gender_snap:         () => <GenderSnapInline />,
  missing_letter:      () => <MissingLetterInline />,
  speed_round:         () => <SpeedRoundInline />,
  match_pairs:         () => <MatchPairsInline />,
  listening_challenge: () => <ListeningChallengeInline />,
  grammar_topic:       (props) => <GrammarTopicInline {...props} />,
  // Generic "pick a mini-game" fallback (preview card → deep link).
  minigame: MiniGameWidget,
};

export default function FeatureWidgetBlock({ block }) {
  const Widget = REGISTRY[block.widget];
  if (!Widget) return null;
  return <Widget config={block.config || {}} title={block.title} />;
}

// ── Shared shell ─────────────────────────────────────────────
function WidgetCard({ title, ctaTo, ctaLabel, children }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 overflow-hidden shadow-xs">
      <div className="mode-grad-band h-1" />
      <div className="px-4 py-3 border-b border-surface-100 dark:border-surface-800 flex items-center justify-between gap-3">
        <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-surface-500 dark:text-surface-400">
          {title}
        </p>
        {ctaTo && (
          <Link
            to={ctaTo}
            className="text-[12px] font-bold mode-accent-text hover:underline focus-ring rounded-sm px-1"
          >
            {ctaLabel || t("chat.blocks.open")}
          </Link>
        )}
      </div>
      <div className="px-4 py-3.5">{children}</div>
    </div>
  );
}

// ── News ─────────────────────────────────────────────────────
function NewsWidget({ config, title }) {
  const { t } = useTranslation();
  // Pulls one fresh news article from /api/news/ (or, without unread news, a
  // magazine article, which says that an AI wrote it). Optional config.topic
  // narrows by topic. The agent sets this when the user says "show me
  // news about politics", it's a hint, not a hard filter.
  const [article, setArticle] = useState(null);
  // The topic whose request has answered: until then the card is loading.
  const [settled, setSettled] = useState(null);
  const topic = config.topic || "";
  const loading = settled !== topic;

  useEffect(() => {
    // An answer for a topic no longer shown changes nothing.
    let alive = true;
    client
      .get("/news/", { params: { topic: topic || undefined, page: 1 } })
      .then((res) => {
        if (!alive) return;
        // /api/news/ ships the list inside a paginator wrapper:
        //   { count, next, previous, results: { articles: [...], topics: [...] } }
        // Be defensive in case the wrapper changes, fall back to flat shapes.
        const data = res.data || {};
        const list =
          data.results?.articles ||
          data.articles ||
          data.results ||
          [];
        setArticle(Array.isArray(list) ? list[0] || null : null);
      })
      .catch(() => alive && setArticle(null))
      .finally(() => alive && setSettled(topic));
    return () => { alive = false; };
  }, [topic]);

  return (
    <WidgetCard
      title={article?.is_magazine ? t("news.magazine") : title || t("chat.blocks.news.title")}
      ctaTo="/news"
      ctaLabel={t("chat.blocks.news.all")}
    >
      {loading ? (
        <p className="text-[13px] text-surface-500 dark:text-surface-400 italic">
          {t("common.loading")}
        </p>
      ) : !article ? (
        <div className="py-3 flex flex-col items-center text-center gap-2">
          <p className="text-[13px] text-surface-700 dark:text-surface-200 font-medium">
            {t("chat.blocks.news.empty")}
          </p>
          <p className="text-[12px] text-surface-500 dark:text-surface-400 max-w-xs">
            {t("chat.blocks.news.emptyHint")}
          </p>
          <Link
            to="/news"
            className="mt-1 inline-flex items-center gap-1 text-[12px] font-bold mode-accent-text hover:underline focus-ring rounded-sm px-2 py-1"
          >
            {t("chat.blocks.news.seeAll")}
          </Link>
        </div>
      ) : (
        <Link
          to={`/news/${article.id}`}
          className="block group hover:bg-surface-50 dark:hover:bg-surface-800/50 -mx-2 px-2 py-1.5 rounded-lg transition-colors"
        >
          <h4 className="font-editorial text-[16px] leading-tight text-surface-900 dark:text-surface-50 group-hover:text-primary-600 dark:group-hover:text-primary-400">
            {article.title}
          </h4>
          {article.summary && (
            <p className="text-[12.5px] text-surface-600 dark:text-surface-400 mt-1 line-clamp-2 leading-snug">
              {article.summary}
            </p>
          )}
          <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-surface-500 dark:text-surface-400 mt-1.5">
            {article.is_magazine ? t("chat.blocks.news.byAi") : article.source_name || article.topic} · {t("news.readMinutes", { count: article.read_minutes || 1 })}
          </p>
        </Link>
      )}
    </WidgetCard>
  );
}

// ── MiniGame ─────────────────────────────────────────────────
function MiniGameWidget({ title }) {
  const { t } = useTranslation();
  return (
    <WidgetCard title={title || t("chat.blocks.miniGame.title")} ctaTo="/mini-games" ctaLabel={t("chat.blocks.miniGame.all")}>
      <p className="text-[13px] text-surface-700 dark:text-surface-300 leading-snug">
        {t("chat.blocks.miniGame.line")}
      </p>
      <Link
        to="/mini-games"
        className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-bold mode-grad-bg text-white shadow-xs hover:shadow-glow-primary active:scale-95 transition-all focus-ring"
      >
        {t("chat.blocks.miniGame.choose")}
      </Link>
    </WidgetCard>
  );
}
