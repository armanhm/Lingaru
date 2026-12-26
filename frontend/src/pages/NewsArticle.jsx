import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { useSaveWords } from "../hooks/useSaveWords";
import { getNewsArticle, interactWithNews } from "../api/news";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import { frenchSpaces } from "../lib/text";
import { fullDate } from "../lib/frenchDate";
import {
  Example,
  Formula,
  MarginNote,
  Prose,
  SheetHeading,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cx,
} from "../components/ui";
import { PageState } from "../components/patterns";
import { MarkedText, READING_FOCUS, ReadingMeta, ReadingSheet, ReadingTools } from "../components/patterns/reading";

/*
 * A news article, opened: the Reading pattern on the sky (<Surface sky> in
 * App.jsx). On the reading sheet: the way back to the news, the topic, level
 * and minutes as chips with the paper's name and the day, the title, the
 * summary and the source (a magazine article, which has none, says that an AI
 * wrote it, and shows no day); then the article in the language being learned,
 * with this article's vocabulary and expressions marked (a tap gives the
 * meaning, "Look it up" opens the dictionary at that word and "Save to
 * flashcards" adds it to the learner's own cards); then Listen
 * and the translation; then the vocabulary, expressions and grammar points
 * in tabs, under "Words in this article". For a learner of English the two
 * texts swap, and the English text is the one marked.
 */

function Empty({ children }) {
  return <p className="m-0 text-fg-2">{children}</p>;
}

// The generator writes examples in French only. A learner of French reads it
// as the lead sentence; for a learner of English it is a quieter translation
// line. Both can hear it, in French.
function FrenchExample({ text, learnsEnglish, className }) {
  if (!text) return null;
  return (
    <div className={cx("flex min-w-0 items-start gap-1", className)}>
      {learnsEnglish ? (
        <p lang="fr" className="m-0 max-w-[70ch] text-small leading-[1.5] text-fg-2">
          {frenchSpaces(text, "fr")}
        </p>
      ) : (
        <Example text={text} lang="fr" />
      )}
      <AudioPlayButton text={text} lang="fr" />
    </div>
  );
}

function Word({ item, learnsEnglish, lang }) {
  const headword = learnsEnglish ? item.english : item.french;
  const translation = learnsEnglish ? item.french : item.english;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span lang={lang} className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        {item.pos && <MarginNote full={item.pos} lang="fr" />}
        <AudioPlayButton text={headword} lang={lang} />
      </div>
      <p lang={learnsEnglish ? "fr" : "en"} className="m-0 text-body text-fg-2">{translation}</p>
      <FrenchExample text={item.example_fr} learnsEnglish={learnsEnglish} className="mt-2" />
    </li>
  );
}

function Expression({ item, learnsEnglish, lang }) {
  const headword = learnsEnglish ? item.en : item.fr;
  const translation = learnsEnglish ? item.fr : item.en;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span lang={lang} className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        <AudioPlayButton text={headword} lang={lang} />
      </div>
      <p lang={learnsEnglish ? "fr" : "en"} className="m-0 text-body text-fg-2">{translation}</p>
      {item.note && <p className="m-0 mt-1 max-w-[70ch] text-small text-fg-2">{item.note}</p>}
    </li>
  );
}

function GrammarPoint({ item, learnsEnglish }) {
  return (
    <article className="mb-8 min-w-0 last:mb-0">
      <SheetHeading level={3}>{item.title}</SheetHeading>
      {item.explanation && (
        <Prose>
          <p className="m-0">{item.explanation}</p>
        </Prose>
      )}
      {item.formula && <Formula>{item.formula}</Formula>}
      <FrenchExample text={item.example_fr} learnsEnglish={learnsEnglish} className="mt-3" />
    </article>
  );
}

// Keyed by id, so moving to another article starts from a clean state.
export default function NewsArticle() {
  const { id } = useParams();
  return <ArticleSheet key={id} id={id} />;
}

function ArticleSheet({ id }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [article, setArticle] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState("vocabulary");
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => {
    let live = true;
    getNewsArticle(id)
      .then((res) => {
        if (live) setArticle(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);

  // Award XP on first read (fire and forget)
  useEffect(() => {
    if (article && !article.interacted) {
      interactWithNews(article.id).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article?.id]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: article !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setArticle(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const back = { to: "/news", label: t("news.backToNews") };
  const learnsEnglish = (user?.target_language || "fr") === "en";

  // The words marked in the article: its vocabulary and expressions, in the
  // language being learned, each with its meaning in the other language.
  // Kept for the article, so MarkedText does not mark the text again on
  // every render (a tab switch below it, a word card opening).
  const known = useMemo(() => {
    if (!article) return [];
    return [
      ...(article.vocabulary || []).map((item) => ({ text: learnsEnglish ? item.english : item.french, meaning: learnsEnglish ? item.french : item.english })),
      ...(article.expressions || []).map((item) => ({ text: learnsEnglish ? item.en : item.fr, meaning: learnsEnglish ? item.fr : item.en })),
    ];
  }, [article, learnsEnglish]);
  const { saveAction } = useSaveWords({ words: known.map((k) => k.text), source: "news", sourceId: article?.id });

  if (failed) {
    return (
      <ReadingSheet back={back}>
        <PageState kind="error" on="panel" message={t("news.articleError")} onRetry={retry} messageRef={messageRef} />
      </ReadingSheet>
    );
  }

  if (!article) {
    return (
      <ReadingSheet back={back}>
        <PageState kind="loading" on="panel" message={t("news.loadingArticle")} />
      </ReadingSheet>
    );
  }

  const lang = learnsEnglish ? "en" : "fr";
  const text = learnsEnglish ? article.article_en : article.article_fr;
  const translation = learnsEnglish ? article.article_fr : article.article_en;
  const translationLang = learnsEnglish ? "fr" : "en";

  const vocabulary = article.vocabulary || [];
  const expressions = article.expressions || [];
  const grammarPoints = article.grammar_points || [];
  const counts = { vocabulary: vocabulary.length, expressions: expressions.length, grammar: grammarPoints.length };

  const lookUp = {
    label: t("reading.lookUp"),
    onClick: (item) => navigate(`/dictionary?word=${encodeURIComponent(item.text)}`),
  };

  // A magazine article is not news of a day: no date, and its source line says who wrote it.
  const day = article.generated_at && !article.is_magazine;
  const paper = ["Le Journal de Lingaru", day ? fullDate(article.generated_at) : null]
    .filter(Boolean)
    .join(" · ");
  const topic = article.topic ? t(`news.topics.${article.topic}`, { defaultValue: "" }) : "";
  const minutes = article.read_minutes ? t("news.readMinutes", { count: article.read_minutes }) : "";
  const hasSource = article.source_name || article.source_url;

  return (
    <ReadingSheet
      back={back}
      meta={
        <ReadingMeta chips={[topic, article.level, minutes]}>
          <span lang="fr">{paper}</span>
        </ReadingMeta>
      }
      title={<span lang={lang}>{frenchSpaces(article.title, lang)}</span>}
      titleRef={titleRef}
    >
      {article.summary && (
        <p lang={translationLang} className="m-0 mb-4 text-body leading-[1.6] text-fg-2">
          {frenchSpaces(article.summary, translationLang)}
        </p>
      )}

      {article.is_magazine && <p className="m-0 mb-8 text-small text-fg-2">{t("news.magazineSource")}</p>}

      {hasSource && (
        <p className="m-0 mb-8 flex min-w-0 flex-wrap items-baseline gap-x-3 text-small text-fg-2">
          <span>{t("news.sourceLabel")}</span>
          {article.source_name && <span className="text-fg">{article.source_name}</span>}
          {article.source_url && (
            <a
              href={article.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className={cx("sheet-hit relative rounded-sm text-accent-strong underline", READING_FOCUS)}
            >
              {t("news.readOriginal")}
              <span className="sr-only"> {t("news.opensInNewTab")}</span>
            </a>
          )}
        </p>
      )}

      <section aria-label={t("news.articleLabel")}>
        <MarkedText text={text} items={known} lang={lang} meaningLang={translationLang} actions={(item) => [lookUp, saveAction(item)]} />
        <ReadingTools
          listen={{ text, lang, label: t("news.listenArticle") }}
          translation={translation ? { text: translation, lang: translationLang } : null}
        />
      </section>

      <section aria-labelledby="article-words" className="mt-12">
        <SheetHeading>
          <span id="article-words">{t("news.wordsInArticle")}</span>
        </SheetHeading>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label={t("news.wordsInArticle")} className="flex-wrap">
            {["vocabulary", "expressions", "grammar"].map((key) => (
              <TabsTrigger key={key} value={key}>
                {t(`news.tabs.${key}`)}
                {counts[key] > 0 && (
                  <>
                    <span className="sr-only">, </span>
                    <span className="ml-1.5 text-small text-fg-3">{counts[key]}</span>
                  </>
                )}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="vocabulary">
            {vocabulary.length ? (
              <ul role="list" aria-label={t("news.tabs.vocabulary")} className="m-0 list-none p-0">
                {vocabulary.map((item, i) => (
                  <Word key={i} item={item} learnsEnglish={learnsEnglish} lang={lang} />
                ))}
              </ul>
            ) : (
              <Empty>{t("news.empty.vocabulary")}</Empty>
            )}
          </TabsContent>
          <TabsContent value="expressions">
            {expressions.length ? (
              <ul role="list" aria-label={t("news.tabs.expressions")} className="m-0 list-none p-0">
                {expressions.map((item, i) => (
                  <Expression key={i} item={item} learnsEnglish={learnsEnglish} lang={lang} />
                ))}
              </ul>
            ) : (
              <Empty>{t("news.empty.expressions")}</Empty>
            )}
          </TabsContent>
          <TabsContent value="grammar">
            {grammarPoints.length ? (
              grammarPoints.map((item, i) => <GrammarPoint key={i} item={item} learnsEnglish={learnsEnglish} />)
            ) : (
              <Empty>{t("news.empty.grammar")}</Empty>
            )}
          </TabsContent>
        </Tabs>
      </section>
    </ReadingSheet>
  );
}
